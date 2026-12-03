import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newDb } from 'pg-mem';
import type { FastifyInstance } from 'fastify';
import { RoleSchema, type Role } from '@ops/contracts';
import type { DbPool } from '../src/db/connection.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';

const ADMIN_USER_ID = '11111111-1111-4111-8111-111111111111';
const RECEIVER_USER_ID = '22222222-2222-4222-8222-222222222222';
const SUPERVISOR_USER_ID = '33333333-3333-4333-8333-333333333333';

const wh04TestPrincipalResolver: TestPrincipalResolver = async (request) => {
  if (request.headers['x-unauthenticated'] === 'true') return;
  const actorIdHeader = request.headers['x-actor-id'];
  const actorRoleHeader = request.headers['x-actor-role'];
  const globalHeader = request.headers['x-global-warehouse-access'];
  const whIdsHeader = request.headers['x-warehouse-ids'];

  const rawRoles =
    typeof actorRoleHeader === 'string' && actorRoleHeader.trim().length > 0
      ? actorRoleHeader.split(',').map((r) => r.trim())
      : ['warehouse_admin'];
  const roles = rawRoles
    .map((r) => RoleSchema.safeParse(r))
    .filter((r): r is { success: true; data: Role } => r.success)
    .map((r) => r.data);

  const hasGlobalWarehouseAccess = globalHeader === 'false' ? false : true;
  const warehouseIds =
    typeof whIdsHeader === 'string' && whIdsHeader.trim().length > 0
      ? whIdsHeader
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  request.principal = {
    userId:
      typeof actorIdHeader === 'string' && actorIdHeader.trim()
        ? actorIdHeader.trim()
        : ADMIN_USER_ID,
    roles: roles.length > 0 ? roles : ['warehouse_admin'],
    hasGlobalWarehouseAccess,
    warehouseIds,
  };
};

function createInMemoryPgPool(): DbPool {
  const mem = newDb({ noAstCoverageCheck: true });
  const pgAdapter = mem.adapters.createPg();
  const PoolCtor = pgAdapter.Pool as unknown as new () => DbPool;
  return new PoolCtor();
}

describe('WH-04 Inbound & Receiving API + DB Integration', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let warehouseAId: string;
  let warehouseBId: string;
  let receivingLocId: string;
  let quarantineLocId: string;
  let storageLocId: string;
  let clientAId: string;
  let productUnitId: string;
  let productSerialId: string;
  let productBatchExpiryId: string;

  beforeAll(async () => {
    pool = createInMemoryPgPool();
    await runMigrations(pool, {
      maxMigration: '0020_wh03_product_media.sql',
      excludeFiles: [
        '0002_wh01_audit_immutability_trigger.sql',
        '0004_wh02_wh01_client_fk_conversion.sql',
        '0007_wh04_inbound_receiving.sql',
        '0008_wh04_inbound_closed_short_status.sql',
        '0009_wh05_putaway_storage.sql',
        '0010_wh06_inventory_control.sql',
        '0011_wh07_replenishment_internal_movement.sql',
        '0012_wh08_order_fulfillment.sql',
        '0013_wh09_picking_execution.sql',
        '0014_wh10_packing_execution.sql',
        '0015_wh11_dispatch_shipping.sql',
        '0016_wh12_returns_rma.sql',
        '0017_wh13_billing_reconciliation.sql',
        '0018_wh14_reporting_indexes.sql',
        '0019_wh15_integrations_automation.sql',
      ],
    });

    // Execute 0007 DDL without the PL/pgSQL trigger + 0008 additive constraint (full migrations tested in wh04.postgres.test.ts)
    const migration0007Path = fileURLToPath(
      new URL('../src/db/migrations/0007_wh04_inbound_receiving.sql', import.meta.url),
    );
    const sql0007 = await readFile(migration0007Path, 'utf8');
    const ddlOnly = sql0007.split('-- Immutability trigger for completed GRNs')[0]!;
    await pool.query(ddlOnly);

    const migration0008Path = fileURLToPath(
      new URL('../src/db/migrations/0008_wh04_inbound_closed_short_status.sql', import.meta.url),
    );
    const sql0008 = await readFile(migration0008Path, 'utf8');
    await pool.query(sql0008);

    // Seed users referenced by FK
    for (const [id, email, name] of [
      [ADMIN_USER_ID, 'admin@test.local', 'Test Admin'],
      [RECEIVER_USER_ID, 'receiver@test.local', 'Test Receiver'],
      [SUPERVISOR_USER_ID, 'supervisor@test.local', 'Test Supervisor'],
    ] as const) {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
         VALUES ($1, $2, 'hash', $3, true, true)`,
        [id, email, name],
      );
    }

    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: wh04TestPrincipalResolver,
    });

    // Create Warehouses A and B
    const whARes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: 'WH-04-A',
        name: 'Warehouse A',
        addressLine1: 'Plot 1',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560058',
        activateImmediately: true,
      },
    });
    warehouseAId = whARes.json().data.id;

    const whBRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: 'WH-04-B',
        name: 'Warehouse B',
        addressLine1: 'Plot 2',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400001',
        activateImmediately: true,
      },
    });
    warehouseBId = whBRes.json().data.id;

    // Create Zone + Receiving, Quarantine, and Storage Locations in WH-A
    const zoneRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/zones`,
      payload: {
        code: 'RCV-Z1',
        name: 'Receiving Zone',
        environmentType: 'ambient',
        hazardClass: 'non_hazardous',
        clientAllocationMode: 'shared',
      },
    });
    const zoneId = zoneRes.json().data.id;

    const rcvLocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/locations`,
      payload: {
        zoneId,
        locationCode: 'RCV-DOCK-01',
        levelType: 'dock',
        locationType: 'receiving',
        isReceivingEligible: true,
        isPutawayEligible: false,
        isPickingEligible: false,
      },
    });
    receivingLocId = rcvLocRes.json().data.id;

    const qLocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/locations`,
      payload: {
        zoneId,
        locationCode: 'QRN-01',
        levelType: 'floor_bay',
        locationType: 'quarantine',
        isReceivingEligible: false,
        isPutawayEligible: false,
        isPickingEligible: false,
      },
    });
    quarantineLocId = qLocRes.json().data.id;

    const stLocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/locations`,
      payload: {
        zoneId,
        locationCode: 'STG-01',
        levelType: 'floor_bay',
        locationType: 'storage',
        isReceivingEligible: false,
        isPutawayEligible: true,
        isPickingEligible: true,
      },
    });
    storageLocId = stLocRes.json().data.id;

    // Create Client A and allocate to WH-A
    const cRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: 'CLI-04-A',
        legalName: 'Client A Pvt Ltd',
        displayName: 'Client A',
        billingEmail: 'a@client.in',
        billingAddress: 'Bengaluru',
      },
    });
    clientAId = cRes.json().data.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientAId}/allocations`,
      payload: { warehouseId: warehouseAId, isPrimary: true },
    });

    // Create Products: unit+carton UOM, serial, batch+expiry
    const p1 = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId: clientAId,
        skuCode: 'SKU-UNIT-01',
        name: 'Standard Unit Item',
        baseUom: 'unit',
        status: 'active',
      },
    });
    productUnitId = p1.json().data.id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productUnitId}/uoms`,
      payload: { uomCode: 'carton', baseQuantityMultiplier: 12 },
    });

    const p2 = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId: clientAId,
        skuCode: 'SKU-SER-01',
        name: 'Serialized Item',
        baseUom: 'unit',
        trackSerial: true,
        status: 'active',
      },
    });
    productSerialId = p2.json().data.id;

    const p3 = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId: clientAId,
        skuCode: 'SKU-EXP-01',
        name: 'Batch & Expiry Item',
        baseUom: 'kg',
        trackBatch: true,
        trackExpiry: true,
        shelfLifeDays: 180,
        minRemainingShelfLifeDays: 30,
        status: 'active',
      },
    });
    productBatchExpiryId = p3.json().data.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('runs inbound lifecycle (draft -> expected -> arrived -> receiving -> completed) with exact receipt & awaiting_putaway handoff', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        referenceType: 'PO',
        referenceNumber: 'PO-1001',
        lines: [{ productId: productUnitId, expectedUomCode: 'carton', expectedQty: 2 }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const inbound = createRes.json().data;
    expect(inbound.status).toBe('draft');
    expect(inbound.lines[0].expectedBaseQty).toBe(24);
    const inboundLineId = inbound.lines[0].id;

    // Release draft -> expected
    const relRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/release`,
      payload: { version: inbound.version },
    });
    expect(relRes.statusCode).toBe(200);
    expect(relRes.json().data.status).toBe('expected');

    // Check-in expected -> arrived
    const chkRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/check-in`,
      payload: { carrierName: 'BlueDart', vehicleNumber: 'KA01AB1234', version: relRes.json().data.version },
    });
    expect(chkRes.statusCode).toBe(200);
    expect(chkRes.json().data.status).toBe('arrived');

    // Non-eligible location rejected
    const badLocRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        inboundOrderId: inbound.id,
        receivingLocationId: storageLocId,
      },
    });
    expect(badLocRes.statusCode).toBe(409);

    // Start receiving session as receiving_operator
    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        inboundOrderId: inbound.id,
        receivingLocationId: receivingLocId,
      },
    });
    expect(startRes.statusCode).toBe(201);
    const receipt = startRes.json().data;
    expect(receipt.status).toBe('in_progress');
    expect(receipt.receivedBy).toBe(RECEIVER_USER_ID);

    // Record exact line (2 cartons = 24 units)
    const lineRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/lines`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        inboundLineId,
        productId: productUnitId,
        countedUomCode: 'carton',
        countedQty: 2,
        acceptedQty: 2,
        damagedQty: 0,
        rejectedQty: 0,
        idempotencyKey: 'line-key-1',
        expectedReceiptVersion: receipt.version,
      },
    });
    expect(lineRes.statusCode).toBe(201);
    expect(lineRes.json().data.acceptedBaseQty).toBe(24);

    // Idempotent line replay
    const lineReplayRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/lines`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        inboundLineId,
        productId: productUnitId,
        countedUomCode: 'carton',
        countedQty: 2,
        acceptedQty: 2,
        damagedQty: 0,
        rejectedQty: 0,
        idempotencyKey: 'line-key-1',
        expectedReceiptVersion: receipt.version,
      },
    });
    expect(lineReplayRes.statusCode).toBe(201);
    expect(lineReplayRes.json().data.id).toBe(lineRes.json().data.id);

    // Exact, discrepancy-free receipt can be completed by receiving_operator
    const completeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/complete`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: { version: receipt.version, completionIdempotencyKey: 'comp-key-1' },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json().data.status).toBe('completed');

    // Idempotent completion replay returns same completed GRN
    const compReplay = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/complete`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: { version: receipt.version, completionIdempotencyKey: 'comp-key-1' },
    });
    expect(compReplay.statusCode).toBe(200);
    expect(compReplay.json().data.grnNumber).toBe(completeRes.json().data.grnNumber);

    // Check awaiting_putaway handoff status on receipt line and completed inbound order
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/receipts/${receipt.id}`,
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().data.lines[0].putawayHandoffStatus).toBe('awaiting_putaway');

    const inboundDetailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/inbound/${inbound.id}`,
    });
    expect(inboundDetailRes.json().data.status).toBe('completed');

    // Verify audit logs generated
    const auditRes = await pool.query(
      `SELECT action FROM audit_logs WHERE entity_id IN ($1, $2)`,
      [inbound.id, receipt.id],
    );
    const actions = auditRes.rows.map((r) => r.action);
    expect(actions).toContain('create');
    expect(actions).toContain('release');
    expect(actions).toContain('check_in');
    expect(actions).toContain('line_record');
    expect(actions).toContain('complete');
  });

  it('enforces blind receiving role restriction and protects expected quantities in blind mode while keeping normal receiving visible', async () => {
    // receiving_operator cannot start blind receipt
    const deniedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        isBlindReceiving: true,
        receivingLocationId: receivingLocId,
      },
    });
    expect(deniedRes.statusCode).toBe(403);

    // operations_supervisor can start blind receipt
    const supRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: { 'x-actor-id': SUPERVISOR_USER_ID, 'x-actor-role': 'operations_supervisor' },
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        isBlindReceiving: true,
        receivingLocationId: receivingLocId,
      },
    });
    expect(supRes.statusCode).toBe(201);
    const blindReceiptId = supRes.json().data.id;
    expect(supRes.json().data.isBlindReceiving).toBe(true);

    // Blind receipt detail hides expectedLines from receiving_operator
    const blindOpView = await app.inject({
      method: 'GET',
      url: `/api/v1/receipts/${blindReceiptId}`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
    });
    expect(blindOpView.statusCode).toBe(200);
    expect(blindOpView.json().data.expectedLines).toBeUndefined();

    // Normal receiving: receiving_operator CAN see expected quantities on inbound detail & normal receipt detail
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        referenceType: 'ASN',
        referenceNumber: 'ASN-NORM-1',
        lines: [{ productId: productUnitId, expectedUomCode: 'unit', expectedQty: 50 }],
      },
    });
    const inboundId = inRes.json().data.id;
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inboundId}/release`,
      payload: { version: inRes.json().data.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inboundId}/check-in`,
      payload: { version: rel.json().data.version },
    });

    const opInboundView = await app.inject({
      method: 'GET',
      url: `/api/v1/inbound/${inboundId}`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
    });
    expect(opInboundView.statusCode).toBe(200);
    expect(opInboundView.json().data.lines[0].expectedQty).toBe(50);
    expect(opInboundView.json().data.lines[0].expectedBaseQty).toBe(50);

    const normReceiptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        inboundOrderId: inboundId,
        receivingLocationId: receivingLocId,
      },
    });
    const normReceiptView = await app.inject({
      method: 'GET',
      url: `/api/v1/receipts/${normReceiptRes.json().data.id}`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
    });
    expect(normReceiptView.statusCode).toBe(200);
    expect(normReceiptView.json().data.expectedLines[0].expectedQty).toBe(50);
  });

  it('enforces discrepancy approval, non-self-approval, and blocks completion until approved', async () => {
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        referenceType: 'PO',
        referenceNumber: 'PO-OVER-1',
        lines: [{ productId: productUnitId, expectedUomCode: 'unit', expectedQty: 10 }],
      },
    });
    const inbound = inRes.json().data;
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/release`,
      payload: { version: inbound.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/check-in`,
      payload: { version: rel.json().data.version },
    });

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        inboundOrderId: inbound.id,
        receivingLocationId: receivingLocId,
        quarantineLocationId: quarantineLocId,
      },
    });
    const receipt = startRes.json().data;

    // Record overage + damage (expected 10, counted 15: 13 accepted + 2 damaged)
    const lineRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/lines`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        inboundLineId: inbound.lines[0].id,
        productId: productUnitId,
        countedUomCode: 'unit',
        countedQty: 15,
        acceptedQty: 13,
        damagedQty: 2,
        rejectedQty: 0,
        damageReason: 'Crushed outer box',
        expectedReceiptVersion: receipt.version,
      },
    });
    expect(lineRes.statusCode).toBe(201);

    // Submit for approval
    const subRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/submit`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: { version: receipt.version },
    });
    expect(subRes.statusCode).toBe(200);
    expect(subRes.json().data.status).toBe('pending_approval');

    // Receiver cannot complete when discrepancies exist
    const blockedComp = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/complete`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'receiving_operator' },
      payload: { version: subRes.json().data.version },
    });
    expect(blockedComp.statusCode).toBe(403);

    // Receiver with elevated role still cannot self-approve
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/receipts/${receipt.id}`,
    });
    const discrepancies = detail.json().data.discrepancies;
    expect(discrepancies.length).toBeGreaterThanOrEqual(2);

    const selfResolve = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/discrepancies/${discrepancies[0].id}/resolve`,
      headers: { 'x-actor-id': RECEIVER_USER_ID, 'x-actor-role': 'operations_supervisor' },
      payload: { resolutionStatus: 'approved', resolutionNotes: 'Self approve attempt' },
    });
    expect(selfResolve.statusCode).toBe(403);

    // Cannot complete while discrepancies remain pending
    const unapprovedComp = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/complete`,
      headers: { 'x-actor-id': SUPERVISOR_USER_ID, 'x-actor-role': 'operations_supervisor' },
      payload: { version: subRes.json().data.version, approvalReason: 'Try early' },
    });
    expect(unapprovedComp.statusCode).toBe(409);

    // Non-self supervisor approves all discrepancies
    for (const d of discrepancies) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/receipts/${receipt.id}/discrepancies/${d.id}/resolve`,
        headers: { 'x-actor-id': SUPERVISOR_USER_ID, 'x-actor-role': 'operations_supervisor' },
        payload: { resolutionStatus: 'approved', resolutionNotes: 'Verified at dock' },
      });
      expect(res.statusCode).toBe(200);
    }

    // Now supervisor completes the receipt
    const finalComp = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/complete`,
      headers: { 'x-actor-id': SUPERVISOR_USER_ID, 'x-actor-role': 'operations_supervisor' },
      payload: { version: subRes.json().data.version, approvalReason: 'Approved overage & quarantine' },
    });
    expect(finalComp.statusCode).toBe(200);
    expect(finalComp.json().data.status).toBe('completed');
    expect(finalComp.json().data.receivedBy).toBe(RECEIVER_USER_ID);
    expect(finalComp.json().data.approvedBy).toBe(SUPERVISOR_USER_ID);
  });

  it('validates serial, batch, expiry tracking and shelf-life override rules', async () => {
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        referenceType: 'PO',
        referenceNumber: 'PO-TRACK-1',
        lines: [
          { productId: productSerialId, expectedUomCode: 'unit', expectedQty: 2 },
          { productId: productBatchExpiryId, expectedUomCode: 'kg', expectedQty: 5 },
        ],
      },
    });
    const inbound = inRes.json().data;
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/release`,
      payload: { version: inbound.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/check-in`,
      payload: { version: rel.json().data.version },
    });
    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        inboundOrderId: inbound.id,
        receivingLocationId: receivingLocId,
      },
    });
    const receiptId = startRes.json().data.id;
    const receiptVersion = startRes.json().data.version;

    // Missing serial fails
    const noSer = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receiptId}/lines`,
      payload: {
        inboundLineId: inbound.lines[0].id,
        productId: productSerialId,
        countedUomCode: 'unit',
        countedQty: 2,
        acceptedQty: 2,
        expectedReceiptVersion: receiptVersion,
      },
    });
    expect(noSer.statusCode).toBe(422);

    // Valid serials (qtyBase = 1 each) succeed
    const okSer = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receiptId}/lines`,
      payload: {
        inboundLineId: inbound.lines[0].id,
        productId: productSerialId,
        countedUomCode: 'unit',
        countedQty: 2,
        acceptedQty: 2,
        expectedReceiptVersion: receiptVersion,
        tracking: [
          { disposition: 'accepted', serialNumber: 'SN-001', qtyBase: 1 },
          { disposition: 'accepted', serialNumber: 'SN-002', qtyBase: 1 },
        ],
      },
    });
    expect(okSer.statusCode).toBe(201);

    // Below min shelf life without override fails
    const tomorrow = new Date(Date.now() + 86400000 * 5).toISOString().substring(0, 10);
    const noOverride = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receiptId}/lines`,
      payload: {
        inboundLineId: inbound.lines[1].id,
        productId: productBatchExpiryId,
        countedUomCode: 'kg',
        countedQty: 5,
        acceptedQty: 5,
        expectedReceiptVersion: receiptVersion,
        tracking: [
          { disposition: 'accepted', batchNumber: 'B-100', expiryDate: tomorrow, qtyBase: 5 },
        ],
      },
    });
    expect(noOverride.statusCode).toBe(422);

    // With shelfLifeOverrideReason succeeds and creates shelf_life_override discrepancy
    const okOverride = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receiptId}/lines`,
      payload: {
        inboundLineId: inbound.lines[1].id,
        productId: productBatchExpiryId,
        countedUomCode: 'kg',
        countedQty: 5,
        acceptedQty: 5,
        expectedReceiptVersion: receiptVersion,
        tracking: [
          {
            disposition: 'accepted',
            batchNumber: 'B-100',
            expiryDate: tomorrow,
            qtyBase: 5,
            shelfLifeOverrideReason: 'Urgent promo stock approved by QA',
          },
        ],
      },
    });
    expect(okOverride.statusCode).toBe(201);

    const detail = await app.inject({ method: 'GET', url: `/api/v1/receipts/${receiptId}` });
    expect(detail.json().data.hasDiscrepancies).toBe(true);
    expect(
      detail.json().data.discrepancies.some((d: { discrepancyType: string }) => d.discrepancyType === 'shelf_life_override'),
    ).toBe(true);
  });

  it('supports partial delivery, short-close, warehouse-scope isolation, and optimistic concurrency', async () => {
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        referenceType: 'PO',
        referenceNumber: 'PO-PARTIAL-1',
        lines: [{ productId: productUnitId, expectedUomCode: 'unit', expectedQty: 20 }],
      },
    });
    const inbound = inRes.json().data;

    // Warehouse scope check: user scoped only to WH-B gets 403 on WH-A inbound
    const scopedDeny = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/release`,
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': warehouseBId,
      },
      payload: { version: inbound.version },
    });
    expect(scopedDeny.statusCode).toBe(403);

    // Stale version conflict returns 409
    const staleRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/inbound/${inbound.id}`,
      payload: { notes: 'stale', version: 99 },
    });
    expect(staleRes.statusCode).toBe(409);

    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/release`,
      payload: { version: inbound.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/check-in`,
      payload: { version: rel.json().data.version },
    });

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      payload: {
        warehouseId: warehouseAId,
        clientId: clientAId,
        inboundOrderId: inbound.id,
        receivingLocationId: receivingLocId,
      },
    });
    const receipt = startRes.json().data;

    // Partial receive: 10 of 20
    const partLine = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/lines`,
      payload: {
        inboundLineId: inbound.lines[0].id,
        productId: productUnitId,
        countedUomCode: 'unit',
        countedQty: 10,
        acceptedQty: 10,
        expectedReceiptVersion: receipt.version,
      },
    });
    expect(partLine.statusCode).toBe(201);
    await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/complete`,
      payload: { version: receipt.version },
    });

    const afterPartial = await app.inject({ method: 'GET', url: `/api/v1/inbound/${inbound.id}` });
    expect(afterPartial.json().data.status).toBe('partially_received');

    // Invalid: cannot complete directly from partially_received without closing short
    const badComplete = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/complete`,
      payload: { version: afterPartial.json().data.version },
    });
    expect(badComplete.statusCode).toBe(409);

    // Invalid: close-short without valid reason fails validation (400)
    const missingReason = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/close-short`,
      payload: { reason: 'no', version: afterPartial.json().data.version },
    });
    expect(missingReason.statusCode).toBe(400);

    // Short-close: partially_received -> closed_short (distinct intermediate state)
    const shortRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/close-short`,
      headers: { 'x-actor-id': SUPERVISOR_USER_ID, 'x-actor-role': 'operations_supervisor' },
      payload: {
        reason: 'Supplier confirmed remaining 10 units cancelled',
        version: afterPartial.json().data.version,
      },
    });
    expect(shortRes.statusCode).toBe(200);
    expect(shortRes.json().data.status).toBe('closed_short');
    expect(shortRes.json().data.closedShort).toBe(true);
    expect(shortRes.json().data.closeShortReason).toBe('Supplier confirmed remaining 10 units cancelled');
    expect(shortRes.json().data.closedShortBy).toBe(SUPERVISOR_USER_ID);
    expect(shortRes.json().data.completedAt).toBeNull();

    // Complete after short-close: closed_short -> completed
    const compAfterShort = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/complete`,
      headers: { 'x-actor-id': SUPERVISOR_USER_ID, 'x-actor-role': 'operations_supervisor' },
      payload: { version: shortRes.json().data.version },
    });
    expect(compAfterShort.statusCode).toBe(200);
    expect(compAfterShort.json().data.status).toBe('completed');
    expect(compAfterShort.json().data.closedShort).toBe(true);
    expect(compAfterShort.json().data.completedAt).not.toBeNull();

    // Verify audit events for close_short and complete
    const auditRes = await pool.query(
      `SELECT action, actor_id, reason FROM audit_logs WHERE entity_id = $1`,
      [inbound.id],
    );
    const closeShortAudit = auditRes.rows.find((r) => r.action === 'close_short');
    const completeAudit = auditRes.rows.find((r) => r.action === 'complete');
    expect(closeShortAudit?.actor_id).toBe(SUPERVISOR_USER_ID);
    expect(closeShortAudit?.reason).toBe('Supplier confirmed remaining 10 units cancelled');
    expect(completeAudit?.actor_id).toBe(SUPERVISOR_USER_ID);
  });
});
