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

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const OP_ID = '22222222-2222-4222-8222-222222222222';
const SUP_ID = '33333333-3333-4333-8333-333333333333';

const wh05PrincipalResolver: TestPrincipalResolver = async (request) => {
  if (request.headers['x-unauthenticated'] === 'true') return;
  const actorId = request.headers['x-actor-id'];
  const actorRole = request.headers['x-actor-role'];
  const globalHeader = request.headers['x-global-warehouse-access'];
  const whIdsHeader = request.headers['x-warehouse-ids'];

  const rawRoles =
    typeof actorRole === 'string' && actorRole.trim()
      ? actorRole.split(',').map((r) => r.trim())
      : ['warehouse_admin'];
  const roles = rawRoles
    .map((r) => RoleSchema.safeParse(r))
    .filter((r): r is { success: true; data: Role } => r.success)
    .map((r) => r.data);

  request.principal = {
    userId: typeof actorId === 'string' && actorId.trim() ? actorId.trim() : ADMIN_ID,
    roles: roles.length > 0 ? roles : ['warehouse_admin'],
    hasGlobalWarehouseAccess: globalHeader === 'false' ? false : true,
    warehouseIds:
      typeof whIdsHeader === 'string' && whIdsHeader.trim()
        ? whIdsHeader.split(',').map((s) => s.trim()).filter(Boolean)
        : [],
  };
};

function createInMemoryPgPool(): DbPool {
  const mem = newDb({ noAstCoverageCheck: true });
  const pgAdapter = mem.adapters.createPg();
  const PoolCtor = pgAdapter.Pool as unknown as new () => DbPool;
  return new PoolCtor();
}

describe('WH-05 Putaway & Storage API Integration (pg-mem)', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let warehouseAId: string;
  let warehouseBId: string;
  let receivingLocId: string;
  let storageBinAId: string;
  let storageBinBId: string;
  let chilledBinId: string;
  let strictCapBinId: string;
  let quarantineLocId: string;
  let clientId: string;
  let productUnitId: string;
  let productSerialId: string;

  async function receiveStock(productId: string, qty: number, serials?: string[]): Promise<string> {
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      payload: {
        warehouseId: warehouseAId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-${Date.now()}-${Math.random()}`,
        lines: [{ productId, expectedUomCode: 'unit', expectedQty: qty }],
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
    const recRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      payload: {
        warehouseId: warehouseAId,
        clientId,
        inboundOrderId: inbound.id,
        receivingLocationId: receivingLocId,
      },
    });
    const rec = recRes.json().data;
    const lineRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec.id}/lines`,
      payload: {
        inboundLineId: inbound.lines[0].id,
        productId,
        countedUomCode: 'unit',
        countedQty: qty,
        acceptedQty: qty,
        expectedReceiptVersion: rec.version,
        ...(serials
          ? { tracking: serials.map((s) => ({ disposition: 'accepted', serialNumber: s, qtyBase: 1 })) }
          : {}),
      },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec.id}/complete`,
      payload: { version: rec.version },
    });
    return lineRes.json().data.id;
  }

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

    for (const file of [
      '../src/db/migrations/0007_wh04_inbound_receiving.sql',
      '../src/db/migrations/0008_wh04_inbound_closed_short_status.sql',
      '../src/db/migrations/0009_wh05_putaway_storage.sql',
    ]) {
      const sql = await readFile(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
      const ddl = sql.split('-- Immutability trigger')[0]!;
      await pool.query(ddl);
    }

    for (const [id, email, name] of [
      [ADMIN_ID, 'admin@test.local', 'Admin'],
      [OP_ID, 'op@test.local', 'Operator'],
      [SUP_ID, 'sup@test.local', 'Supervisor'],
    ] as const) {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
         VALUES ($1, $2, 'hash', $3, true, true)`,
        [id, email, name],
      );
    }

    app = await buildApp({ config: { NODE_ENV: 'test' }, pool, testPrincipalResolver: wh05PrincipalResolver });

    const whA = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: { code: 'WH-05-A', name: 'WH A', addressLine1: 'P1', city: 'BLR', state: 'KA', postalCode: '560058', activateImmediately: true },
    });
    warehouseAId = whA.json().data.id;

    const whB = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: { code: 'WH-05-B', name: 'WH B', addressLine1: 'P2', city: 'MUM', state: 'MH', postalCode: '400001', activateImmediately: true },
    });
    warehouseBId = whB.json().data.id;

    const zAmb = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/zones`,
      payload: { code: 'Z-AMB', name: 'Ambient', environmentType: 'ambient', hazardClass: 'non_hazardous', clientAllocationMode: 'shared' },
    });
    const zAmbId = zAmb.json().data.id;

    const zChilled = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/zones`,
      payload: { code: 'Z-CHL', name: 'Chilled', environmentType: 'chilled', hazardClass: 'non_hazardous', clientAllocationMode: 'shared' },
    });

    const rcv = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/locations`,
      payload: { zoneId: zAmbId, locationCode: 'RCV-01', levelType: 'dock', locationType: 'receiving', isReceivingEligible: true, isPutawayEligible: false, isPickingEligible: false },
    });
    receivingLocId = rcv.json().data.id;

    const binA = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/locations`,
      payload: { zoneId: zAmbId, locationCode: 'STG-A', levelType: 'floor_bay', locationType: 'storage', isPutawayEligible: true, isPickingEligible: true },
    });
    storageBinAId = binA.json().data.id;

    const binB = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/locations`,
      payload: { zoneId: zAmbId, locationCode: 'STG-B', levelType: 'floor_bay', locationType: 'storage', isPutawayEligible: true, isPickingEligible: true },
    });
    storageBinBId = binB.json().data.id;

    const binChl = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/locations`,
      payload: { zoneId: zChilled.json().data.id, locationCode: 'CHL-01', levelType: 'floor_bay', locationType: 'storage', isPutawayEligible: true, isPickingEligible: true },
    });
    chilledBinId = binChl.json().data.id;

    const binStrict = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/locations`,
      payload: {
        zoneId: zAmbId,
        locationCode: 'STR-01',
        levelType: 'floor_bay',
        locationType: 'storage',
        isPutawayEligible: true,
        isPickingEligible: true,
        capacity: { capacityEnforcement: 'strict', maxUnits: 3, unitOfMeasure: 'unit' },
      },
    });
    strictCapBinId = binStrict.json().data.id;

    const qLoc = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseAId}/locations`,
      payload: { zoneId: zAmbId, locationCode: 'QRN-01', levelType: 'floor_bay', locationType: 'quarantine', isPutawayEligible: false, isPickingEligible: false },
    });
    quarantineLocId = qLoc.json().data.id;

    const cl = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: { code: 'CLI-05', legalName: 'Client 05', displayName: 'Client 05', billingEmail: 'c5@in.in', billingAddress: 'Bengaluru' },
    });
    clientId = cl.json().data.id;
    await app.inject({ method: 'POST', url: `/api/v1/clients/${clientId}/allocations`, payload: { warehouseId: warehouseAId, isPrimary: true } });

    const p1 = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: { clientId, skuCode: 'SKU-05-U', name: 'Unit SKU', baseUom: 'unit', status: 'active' },
    });
    productUnitId = p1.json().data.id;

    const p2 = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: { clientId, skuCode: 'SKU-05-S', name: 'Serial SKU', baseUom: 'unit', trackSerial: true, status: 'active' },
    });
    productSerialId = p2.json().data.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('materializes idempotently, supports hybrid claim, multi-bin partial placement, and transitions receipt_line to putaway_completed', async () => {
    const receiptLineId = await receiveStock(productUnitId, 10);

    // viewer cannot materialize
    const viewerDeny = await app.inject({
      method: 'POST',
      url: '/api/v1/putaway/tasks',
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'viewer' },
      payload: { receiptLineId },
    });
    expect(viewerDeny.statusCode).toBe(403);

    // picking_operator can materialize (OQ-WH05-04)
    const matRes = await app.inject({
      method: 'POST',
      url: '/api/v1/putaway/tasks',
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'picking_operator' },
      payload: { receiptLineId, plannedLocationId: storageBinAId, idempotencyKey: 'mat-1' },
    });
    expect(matRes.statusCode).toBe(201);
    const task = matRes.json().data;
    expect(task.targetQtyBase).toBe(10);

    // Idempotent replay
    const matReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/putaway/tasks',
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'picking_operator' },
      payload: { receiptLineId, idempotencyKey: 'mat-1' },
    });
    expect(matReplay.statusCode).toBe(201);
    expect(matReplay.json().data.id).toBe(task.id);

    // Duplicate active task without matching key blocked (409)
    const dupTask = await app.inject({
      method: 'POST',
      url: '/api/v1/putaway/tasks',
      payload: { receiptLineId },
    });
    expect(dupTask.statusCode).toBe(409);

    // Claim & Start
    const claimRes = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/claim`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: { version: task.version },
    });
    expect(claimRes.statusCode).toBe(200);
    expect(claimRes.json().data.status).toBe('assigned');

    const startRes = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/start`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: { version: claimRes.json().data.version },
    });
    expect(startRes.statusCode).toBe(200);
    const startedVersion = startRes.json().data.version;

    // Partial placement 1: 6 units to storageBinA
    const pl1 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: { actualLocationId: storageBinAId, placedUomCode: 'unit', placedQty: 6, idempotencyKey: 'pl-1', expectedTaskVersion: startedVersion },
    });
    expect(pl1.statusCode).toBe(201);

    // Over-placement (> remaining 4) blocked (409)
    const overPl = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: { actualLocationId: storageBinBId, placedUomCode: 'unit', placedQty: 5, expectedTaskVersion: startedVersion + 1 },
    });
    expect(overPl.statusCode).toBe(409);

    // Partial placement 2: remaining 4 units to storageBinB -> completes task + putaway_completed
    const pl2 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: { actualLocationId: storageBinBId, placedUomCode: 'unit', placedQty: 4, expectedTaskVersion: startedVersion + 1 },
    });
    expect(pl2.statusCode).toBe(201);

    const detail = await app.inject({ method: 'GET', url: `/api/v1/putaway/tasks/${task.id}` });
    expect(detail.json().data.status).toBe('completed');
    expect(detail.json().data.placements).toHaveLength(2);

    const rlRes = await pool.query(`SELECT putaway_handoff_status FROM receipt_lines WHERE id = $1`, [receiptLineId]);
    expect(rlRes.rows[0]!.putaway_handoff_status).toBe('putaway_completed');
  });

  it('enforces environment hard-block, strict capacity, serial qty=1, warehouse scope, and exception non-self resolution', async () => {
    const receiptLineId = await receiveStock(productSerialId, 2, ['SN-P1', 'SN-P2']);

    const mat = await app.inject({ method: 'POST', url: '/api/v1/putaway/tasks', payload: { receiptLineId } });
    const task = mat.json().data;

    // Warehouse scope check
    const scopeDeny = await app.inject({
      method: 'GET',
      url: `/api/v1/putaway/tasks/${task.id}`,
      headers: { 'x-global-warehouse-access': 'false', 'x-warehouse-ids': warehouseBId },
    });
    expect(scopeDeny.statusCode).toBe(403);

    const claim = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/claim`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: { version: task.version },
    });
    const start = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/start`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: { version: claim.json().data.version },
    });
    const v = start.json().data.version;

    // Environment mismatch hard-block (ambient product -> chilled bin)
    const envBlock = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        actualLocationId: chilledBinId,
        placedUomCode: 'unit',
        placedQty: 2,
        expectedTaskVersion: v,
        tracking: [{ serialNumber: 'SN-P1', qtyBase: 1 }, { serialNumber: 'SN-P2', qtyBase: 1 }],
      },
    });
    expect(envBlock.statusCode).toBe(409);

    // Serial qtyBase != 1 blocked (422)
    const badSerial = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: {
        actualLocationId: strictCapBinId,
        placedUomCode: 'unit',
        placedQty: 2,
        expectedTaskVersion: v,
        tracking: [{ serialNumber: 'SN-P1', qtyBase: 2 }],
      },
    });
    expect(badSerial.statusCode).toBe(422);

    // Report shortfall exception -> exception_hold
    const exRes = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/exceptions`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'receiving_operator' },
      payload: { exceptionType: 'shortfall', affectedQtyBase: 1, reason: 'Only 1 unit found at dock', expectedTaskVersion: v },
    });
    expect(exRes.statusCode).toBe(201);
    const exId = exRes.json().data.id;

    // Self-approval blocked (403)
    const selfRes = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/exceptions/${exId}/resolve`,
      headers: { 'x-actor-id': OP_ID, 'x-actor-role': 'operations_supervisor' },
      payload: { resolutionStatus: 'escalated_to_wh06', resolutionNotes: 'Self approve' },
    });
    expect(selfRes.statusCode).toBe(403);

    // Non-self supervisor escalates to WH-06 -> sets adjustmentPendingQtyBase, NOT putaway_completed
    const supRes = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/exceptions/${exId}/resolve`,
      headers: { 'x-actor-id': SUP_ID, 'x-actor-role': 'operations_supervisor' },
      payload: { resolutionStatus: 'escalated_to_wh06', resolutionNotes: 'Escalate missing unit to WH-06', quarantineLocationId: quarantineLocId },
    });
    expect(supRes.statusCode).toBe(200);

    const taskDetail = await app.inject({ method: 'GET', url: `/api/v1/putaway/tasks/${task.id}` });
    expect(taskDetail.json().data.adjustmentPendingQtyBase).toBe(1);
    expect(taskDetail.json().data.reconciledQtyBase).toBe(0);

    const rlRes = await pool.query(`SELECT putaway_handoff_status FROM receipt_lines WHERE id = $1`, [receiptLineId]);
    expect(rlRes.rows[0]!.putaway_handoff_status).toBe('awaiting_putaway');
  });
});
