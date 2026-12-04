import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

const hasLiveDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasLiveDb)('WH-04 Live PostgreSQL Migration 0007 & Receiving Integration', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const suffix = Date.now().toString(36).toUpperCase();
  let warehouseId: string;
  let receivingLocId: string;
  let clientId: string;
  let productId: string;
  let actorUserId: string;

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: headerTestPrincipalResolver,
    });

    const userRes = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE is_active = true LIMIT 1`,
    );
    actorUserId = userRes.rows[0]!.id;

    const adminHeaders = { 'x-actor-id': actorUserId, 'x-actor-role': 'warehouse_admin' };

    const whRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      headers: adminHeaders,
      payload: {
        code: `PG04-${suffix}`,
        name: 'Live PG WH04',
        addressLine1: 'Plot 4',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560058',
        activateImmediately: true,
      },
    });
    warehouseId = whRes.json().data.id;

    const zRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/zones`,
      headers: adminHeaders,
      payload: {
        code: 'Z-RCV',
        name: 'Receiving Zone',
        environmentType: 'ambient',
        hazardClass: 'non_hazardous',
        clientAllocationMode: 'shared',
      },
    });
    const lRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      headers: adminHeaders,
      payload: {
        zoneId: zRes.json().data.id,
        locationCode: 'DOCK-1',
        levelType: 'dock',
        locationType: 'receiving',
        isReceivingEligible: true,
        isPutawayEligible: false,
        isPickingEligible: false,
      },
    });
    receivingLocId = lRes.json().data.id;

    const cRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: adminHeaders,
      payload: {
        code: `PGC04-${suffix}`,
        legalName: 'Live PG WH04 Client',
        displayName: 'Live PG WH04 Client',
        billingEmail: 'pg04@client.in',
        billingAddress: 'Bengaluru',
      },
    });
    clientId = cRes.json().data.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/allocations`,
      headers: adminHeaders,
      payload: { warehouseId, isPrimary: true },
    });

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: adminHeaders,
      payload: {
        clientId,
        skuCode: `PG04-SKU-${suffix}`,
        name: 'Live PG WH04 SKU',
        baseUom: 'unit',
        status: 'active',
      },
    });
    productId = pRes.json().data.id;
  });

  afterAll(async () => {
    if (warehouseId) {
      await pool.query('DELETE FROM putaway_tasks WHERE receipt_line_id IN (SELECT id FROM receipt_lines WHERE receipt_id IN (SELECT id FROM receipts WHERE warehouse_id = $1))', [warehouseId]).catch(() => {});
      await pool.query('DELETE FROM receipt_discrepancies WHERE receipt_id IN (SELECT id FROM receipts WHERE warehouse_id = $1)', [warehouseId]);
      await pool.query('DELETE FROM receipt_lines WHERE receipt_id IN (SELECT id FROM receipts WHERE warehouse_id = $1)', [warehouseId]).catch(() => {});
      // Note: completed receipts are protected by immutability trigger, so skip deleting completed receipts if trigger fires
      await pool.query('DELETE FROM receipts WHERE warehouse_id = $1 AND status <> $2', [warehouseId, 'completed']).catch(() => {});
      await pool.query('DELETE FROM inbound_orders WHERE warehouse_id = $1', [warehouseId]).catch(() => {});
    }
    await app?.close();
    await pool?.end();
  });

  it('completes a live PostgreSQL receiving flow and enforces GRN immutability trigger', async () => {
    const adminHeaders = { 'x-actor-id': actorUserId, 'x-actor-role': 'warehouse_admin' };
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: adminHeaders,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-PG-${suffix}`,
        lines: [{ productId, expectedUomCode: 'unit', expectedQty: 5 }],
      },
    });
    expect(inRes.statusCode).toBe(201);
    const inbound = inRes.json().data;

    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/release`,
      headers: adminHeaders,
      payload: { version: inbound.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/check-in`,
      headers: adminHeaders,
      payload: { version: rel.json().data.version },
    });

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: adminHeaders,
      payload: {
        warehouseId,
        clientId,
        inboundOrderId: inbound.id,
        receivingLocationId: receivingLocId,
      },
    });
    expect(startRes.statusCode).toBe(201);
    const receipt = startRes.json().data;

    const lineRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/lines`,
      headers: adminHeaders,
      payload: {
        inboundLineId: inbound.lines[0].id,
        productId,
        countedUomCode: 'unit',
        countedQty: 5,
        acceptedQty: 5,
        expectedReceiptVersion: receipt.version,
      },
    });
    expect(lineRes.statusCode).toBe(201);

    const compRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/complete`,
      headers: adminHeaders,
      payload: { version: receipt.version },
    });
    expect(compRes.statusCode).toBe(200);
    expect(compRes.json().data.status).toBe('completed');

    // Immutability trigger must reject direct UPDATE on completed GRN
    await expect(
      pool.query(`UPDATE receipts SET cancel_reason = 'hack' WHERE id = $1`, [receipt.id]),
    ).rejects.toThrow(/immutable/i);

    // Immutability trigger must reject direct DELETE on completed GRN
    await expect(
      pool.query(`DELETE FROM receipts WHERE id = $1`, [receipt.id]),
    ).rejects.toThrow(/immutable/i);
  });

  it('enforces 0008 closed_short status constraint and partially_received -> closed_short -> completed lifecycle on live PostgreSQL', async () => {
    const adminHeaders = { 'x-actor-id': actorUserId, 'x-actor-role': 'warehouse_admin' };
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: adminHeaders,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-PG-SHORT-${suffix}`,
        lines: [{ productId, expectedUomCode: 'unit', expectedQty: 10 }],
      },
    });
    expect(inRes.statusCode).toBe(201);
    const inbound = inRes.json().data;

    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/release`,
      headers: adminHeaders,
      payload: { version: inbound.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/check-in`,
      headers: adminHeaders,
      payload: { version: rel.json().data.version },
    });

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: adminHeaders,
      payload: {
        warehouseId,
        clientId,
        inboundOrderId: inbound.id,
        receivingLocationId: receivingLocId,
      },
    });
    const receipt = startRes.json().data;

    await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/lines`,
      headers: adminHeaders,
      payload: {
        inboundLineId: inbound.lines[0].id,
        productId,
        countedUomCode: 'unit',
        countedQty: 4,
        acceptedQty: 4,
        expectedReceiptVersion: receipt.version,
      },
    });

    await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/complete`,
      headers: adminHeaders,
      payload: { version: receipt.version },
    });

    const partial = await app.inject({
      method: 'GET',
      url: `/api/v1/inbound/${inbound.id}`,
      headers: adminHeaders,
    });
    expect(partial.json().data.status).toBe('partially_received');

    const closeShort = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/close-short`,
      headers: adminHeaders,
      payload: { reason: 'Short shipped by vendor', version: partial.json().data.version },
    });
    expect(closeShort.statusCode).toBe(200);
    expect(closeShort.json().data.status).toBe('closed_short');

    const comp = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/complete`,
      headers: adminHeaders,
      payload: { version: closeShort.json().data.version },
    });
    expect(comp.statusCode).toBe(200);
    expect(comp.json().data.status).toBe('completed');
    expect(comp.json().data.closedShort).toBe(true);
  });

  it('verifies draft edit, cancel, cross-module integrity, idempotency payload mismatch, and concurrent receiving on live PostgreSQL', async () => {
    const adminHeaders = { 'x-actor-id': actorUserId, 'x-actor-role': 'warehouse_admin' };

    // Create second client (not allocated to warehouseId) & draft product for cross-module checks
    const otherClientRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: adminHeaders,
      payload: {
        code: `PGC04-OTH-${suffix}`,
        legalName: 'Other Client',
        displayName: 'Other Client',
        billingEmail: 'other04@client.in',
        billingAddress: 'Mumbai',
      },
    });
    const otherClientId = otherClientRes.json().data.id;

    const draftProdRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: adminHeaders,
      payload: {
        clientId,
        skuCode: `PG04-DRF-${suffix}`,
        name: 'Draft SKU',
        baseUom: 'unit',
        status: 'draft',
      },
    });
    const draftProductId = draftProdRes.json().data.id;

    // Cross-module: unallocated client rejected (409)
    const unallocRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: adminHeaders,
      payload: {
        warehouseId,
        clientId: otherClientId,
        referenceType: 'PO',
        referenceNumber: `PO-UNALLOC-${suffix}`,
      },
    });
    expect(unallocRes.statusCode).toBe(409);

    // Cross-module: draft product rejected (409)
    const draftProdInbound = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: adminHeaders,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-DRF-${suffix}`,
        lines: [{ productId: draftProductId, expectedUomCode: 'unit', expectedQty: 5 }],
      },
    });
    expect(draftProdInbound.statusCode).toBe(409);

    // Draft edit + cancel flow
    const draftIn = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: adminHeaders,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-EDIT-${suffix}`,
      },
    });
    expect(draftIn.statusCode).toBe(201);
    const edited = await app.inject({
      method: 'PATCH',
      url: `/api/v1/inbound/${draftIn.json().data.id}`,
      headers: adminHeaders,
      payload: { notes: 'Updated dock instructions', version: draftIn.json().data.version },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json().data.notes).toBe('Updated dock instructions');

    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${draftIn.json().data.id}/cancel`,
      headers: adminHeaders,
      payload: { reason: 'Duplicate PO created by mistake', version: edited.json().data.version },
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().data.status).toBe('cancelled');

    // Concurrent receiving against same inbound line + idempotency key mismatch check
    const concIn = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: adminHeaders,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-CONC-${suffix}`,
        lines: [{ productId, expectedUomCode: 'unit', expectedQty: 10 }],
      },
    });
    const concInbound = concIn.json().data;
    const concLineId = concInbound.lines[0].id;

    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${concInbound.id}/release`,
      headers: adminHeaders,
      payload: { version: concInbound.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${concInbound.id}/check-in`,
      headers: adminHeaders,
      payload: { version: rel.json().data.version },
    });

    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/receipts',
        headers: adminHeaders,
        payload: { warehouseId, clientId, inboundOrderId: concInbound.id, receivingLocationId: receivingLocId },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/receipts',
        headers: adminHeaders,
        payload: { warehouseId, clientId, inboundOrderId: concInbound.id, receivingLocationId: receivingLocId },
      }),
    ]);
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(201);
    const rec1 = r1.json().data;
    const rec2 = r2.json().data;

    // Concurrent line recording against the same inboundLineId
    const [l1, l2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/v1/receipts/${rec1.id}/lines`,
        headers: adminHeaders,
        payload: {
          inboundLineId: concLineId,
          productId,
          countedUomCode: 'unit',
          countedQty: 4,
          acceptedQty: 4,
          idempotencyKey: `conc-k1-${suffix}`,
          expectedReceiptVersion: rec1.version,
        },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/receipts/${rec2.id}/lines`,
        headers: adminHeaders,
        payload: {
          inboundLineId: concLineId,
          productId,
          countedUomCode: 'unit',
          countedQty: 6,
          acceptedQty: 6,
          idempotencyKey: `conc-k2-${suffix}`,
          expectedReceiptVersion: rec2.version,
        },
      }),
    ]);
    expect(l1.statusCode).toBe(201);
    expect(l2.statusCode).toBe(201);

    // Idempotency key reuse with different payload must return 409 CONFLICT
    const reuseMismatch = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec1.id}/lines`,
      headers: adminHeaders,
      payload: {
        inboundLineId: concLineId,
        productId,
        countedUomCode: 'unit',
        countedQty: 99,
        acceptedQty: 99,
        idempotencyKey: `conc-k1-${suffix}`,
        expectedReceiptVersion: rec1.version,
      },
    });
    expect(reuseMismatch.statusCode).toBe(409);

    // Verify cumulative inbound line receivedAcceptedBaseQty === 4 + 6 === 10
    const afterConc = await app.inject({
      method: 'GET',
      url: `/api/v1/inbound/${concInbound.id}`,
      headers: adminHeaders,
    });
    expect(afterConc.json().data.lines[0].receivedAcceptedBaseQty).toBe(10);

    // Complete rec1 with completionIdempotencyKey and verify reusing key on rec2 fails with 409
    const compKey = `pg-comp-${suffix}`;
    const c1 = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec1.id}/complete`,
      headers: adminHeaders,
      payload: { version: rec1.version, completionIdempotencyKey: compKey },
    });
    expect(c1.statusCode).toBe(200);

    const c2Mismatch = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec2.id}/complete`,
      headers: adminHeaders,
      payload: { version: rec2.version, completionIdempotencyKey: compKey },
    });
    expect(c2Mismatch.statusCode).toBe(409);

    // Cancel rec2 before completion
    const cancelRec2 = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec2.id}/cancel`,
      headers: adminHeaders,
      payload: { reason: 'Duplicate session cancelled', version: rec2.version },
    });
    expect(cancelRec2.statusCode).toBe(200);
    expect(cancelRec2.json().data.status).toBe('cancelled');
  });

  it('executes full 15-step operational journey with add-line, batch/expiry tracking, damage/overage discrepancy, non-self approval, awaiting_putaway, and audit trail on live PostgreSQL', async () => {
    const usersRes = await pool.query<{ id: string; email: string }>(
      `SELECT id, email FROM users WHERE email IN ('receiver@ops.local', 'manager@ops.local')`,
    );
    const receiverId = usersRes.rows.find((u) => u.email === 'receiver@ops.local')?.id ?? actorUserId;
    const managerId = usersRes.rows.find((u) => u.email === 'manager@ops.local')?.id ?? actorUserId;
    const receiverHeaders = { 'x-actor-id': receiverId, 'x-actor-role': 'receiving_operator' };
    const managerHeaders = { 'x-actor-id': managerId, 'x-actor-role': 'warehouse_manager' };

    // Create quarantine location & batch/expiry product
    const zRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/zones`,
      headers: managerHeaders,
      payload: {
        code: `Z-QRN-${suffix}`,
        name: 'Quarantine Zone',
        environmentType: 'ambient',
        hazardClass: 'non_hazardous',
        clientAllocationMode: 'shared',
      },
    });
    const qLocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      headers: managerHeaders,
      payload: {
        zoneId: zRes.json().data.id,
        locationCode: `QRN-${suffix}`,
        levelType: 'floor_bay',
        locationType: 'quarantine',
        isReceivingEligible: false,
        isPutawayEligible: false,
        isPickingEligible: false,
      },
    });
    const qLocId = qLocRes.json().data.id;

    const pTrackRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: managerHeaders,
      payload: {
        clientId,
        skuCode: `PG04-TRK-${suffix}`,
        name: 'Tracked Batch Expiry SKU',
        baseUom: 'kg',
        trackBatch: true,
        trackExpiry: true,
        shelfLifeDays: 180,
        minRemainingShelfLifeDays: 15,
        status: 'active',
      },
    });
    const trackedProdId = pTrackRes.json().data.id;

    // 1-4: Create draft -> add line -> edit draft -> release -> check-in
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: managerHeaders,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'ASN',
        referenceNumber: `ASN-E2E-${suffix}`,
      },
    });
    expect(inRes.statusCode).toBe(201);
    const draft = inRes.json().data;

    const addLineRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${draft.id}/lines`,
      headers: managerHeaders,
      payload: { productId: trackedProdId, expectedUomCode: 'kg', expectedQty: 10 },
    });
    expect(addLineRes.statusCode).toBe(201);
    const lineId = addLineRes.json().data.id;

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/inbound/${draft.id}`,
      headers: managerHeaders,
      payload: { supplierName: 'Verified Supplier Ltd', version: draft.version },
    });
    expect(patchRes.statusCode).toBe(200);

    const relRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${draft.id}/release`,
      headers: managerHeaders,
      payload: { version: patchRes.json().data.version },
    });
    expect(relRes.statusCode).toBe(200);

    const chkRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${draft.id}/check-in`,
      headers: managerHeaders,
      payload: { carrierName: 'Delhivery', vehicleNumber: 'KA05XY9999', version: relRes.json().data.version },
    });
    expect(chkRes.statusCode).toBe(200);
    expect(chkRes.json().data.status).toBe('arrived');

    // 6-9: Start receiving session -> record counted=13 (accepted=11, damaged=1, rejected=1) with batch/expiry
    const recRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: receiverHeaders,
      payload: {
        warehouseId,
        clientId,
        inboundOrderId: draft.id,
        receivingLocationId: receivingLocId,
        quarantineLocationId: qLocId,
      },
    });
    expect(recRes.statusCode).toBe(201);
    const rec = recRes.json().data;

    const futureDate = new Date(Date.now() + 86400000 * 60).toISOString().substring(0, 10);
    const recLineRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec.id}/lines`,
      headers: receiverHeaders,
      payload: {
        inboundLineId: lineId,
        productId: trackedProdId,
        countedUomCode: 'kg',
        countedQty: 13,
        acceptedQty: 11,
        damagedQty: 1,
        rejectedQty: 1,
        damageReason: 'Torn inner bag',
        expectedReceiptVersion: rec.version,
        tracking: [
          { disposition: 'accepted', batchNumber: 'LOT-A1', expiryDate: futureDate, qtyBase: 11 },
          { disposition: 'damaged', batchNumber: 'LOT-A1', expiryDate: futureDate, qtyBase: 1 },
        ],
      },
    });
    expect(recLineRes.statusCode).toBe(201);

    // 10: Submit for approval
    const subRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec.id}/submit`,
      headers: receiverHeaders,
      payload: { version: rec.version },
    });
    expect(subRes.statusCode).toBe(200);
    expect(subRes.json().data.status).toBe('pending_approval');

    // 11-12: Non-self manager resolves all discrepancies and completes GRN
    const recDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/receipts/${rec.id}`,
      headers: managerHeaders,
    });
    const discrepancies = recDetail.json().data.discrepancies;
    expect(discrepancies.length).toBeGreaterThanOrEqual(2);

    for (const d of discrepancies) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/receipts/${rec.id}/discrepancies/${d.id}/resolve`,
        headers: managerHeaders,
        payload: { resolutionStatus: 'approved', resolutionNotes: 'Verified at dock by manager' },
      });
      expect(res.statusCode).toBe(200);
    }

    const compRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec.id}/complete`,
      headers: managerHeaders,
      payload: { version: subRes.json().data.version, approvalReason: 'Approved overage and quarantine' },
    });
    expect(compRes.statusCode).toBe(200);
    expect(compRes.json().data.status).toBe('completed');
    expect(compRes.json().data.approvedBy).toBe(managerId);
    expect(compRes.json().data.receivedBy).toBe(receiverId);

    // 13-15: Verify awaiting_putaway, inbound completed, and audit trail
    const finalRec = await app.inject({
      method: 'GET',
      url: `/api/v1/receipts/${rec.id}`,
      headers: managerHeaders,
    });
    expect(finalRec.json().data.lines[0].putawayHandoffStatus).toBe('awaiting_putaway');
    expect(finalRec.json().data.lines[0].acceptedBaseQty).toBe(11);
    expect(finalRec.json().data.lines[0].damagedBaseQty).toBe(1);
    expect(finalRec.json().data.lines[0].rejectedBaseQty).toBe(1);

    const finalIn = await app.inject({
      method: 'GET',
      url: `/api/v1/inbound/${draft.id}`,
      headers: managerHeaders,
    });
    expect(finalIn.json().data.status).toBe('completed');

    const auditRes = await pool.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE entity_id IN ($1, $2)`,
      [draft.id, rec.id],
    );
    const actions = auditRes.rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['create', 'line_add', 'update', 'release', 'check_in', 'line_record', 'submit_for_approval', 'discrepancy_resolve', 'complete']),
    );
  });

  it('P4-02, P4-03, P4-04: reverses received qty on receipt cancel and validates tracking totals and expiry', async () => {
    const adminHeaders = { 'x-actor-id': actorUserId, 'x-actor-role': 'warehouse_admin' };
    const ts = Date.now();

    // Create batch-tracked and expiry-tracked products
    const batchProdRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: adminHeaders,
      payload: { clientId, skuCode: `P403-BATCH-${ts}`, name: 'P403 Batch', baseUom: 'unit', status: 'active', trackBatch: true },
    });
    expect(batchProdRes.statusCode).toBe(201);
    const batchProdId = batchProdRes.json().data.id as string;

    const expProdRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: adminHeaders,
      payload: { clientId, skuCode: `P404-EXP-${ts}`, name: 'P404 Expiry', baseUom: 'unit', status: 'active', trackExpiry: true },
    });
    expect(expProdRes.statusCode).toBe(201);
    const expProdId = expProdRes.json().data.id as string;

    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: adminHeaders,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-P4-${ts}`,
        lines: [
          { productId: batchProdId, expectedUomCode: 'unit', expectedQty: 5 },
          { productId: expProdId, expectedUomCode: 'unit', expectedQty: 5 },
        ],
      },
    });
    expect(inRes.statusCode).toBe(201);
    const inbound = inRes.json().data;
    const rel = await app.inject({ method: 'POST', url: `/api/v1/inbound/${inbound.id}/release`, headers: adminHeaders, payload: { version: inbound.version } });
    await app.inject({ method: 'POST', url: `/api/v1/inbound/${inbound.id}/check-in`, headers: adminHeaders, payload: { version: rel.json().data.version } });

    const rec1 = (await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: adminHeaders,
      payload: { warehouseId, clientId, inboundOrderId: inbound.id, receivingLocationId: receivingLocId },
    })).json().data;

    // P4-03: batch tracking sum != acceptedBaseQty -> 422
    const badBatch = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec1.id}/lines`,
      headers: adminHeaders,
      payload: {
        inboundLineId: inbound.lines[0].id,
        productId: batchProdId,
        countedUomCode: 'unit',
        countedQty: 5,
        acceptedQty: 5,
        expectedReceiptVersion: rec1.version,
        tracking: [{ batchNumber: 'B-1', qtyBase: 2 }],
      },
    });
    expect(badBatch.statusCode).toBe(422);

    // P4-04: expiry-tracked product with no tracking/expiry -> 422
    const badExp = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec1.id}/lines`,
      headers: adminHeaders,
      payload: {
        inboundLineId: inbound.lines[1].id,
        productId: expProdId,
        countedUomCode: 'unit',
        countedQty: 5,
        acceptedQty: 5,
        expectedReceiptVersion: rec1.version,
      },
    });
    expect(badExp.statusCode).toBe(422);

    // Record valid batch line on rec1, then cancel rec1 -> received qty must reverse to 0
    const okBatch = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec1.id}/lines`,
      headers: adminHeaders,
      payload: {
        inboundLineId: inbound.lines[0].id,
        productId: batchProdId,
        countedUomCode: 'unit',
        countedQty: 5,
        acceptedQty: 5,
        expectedReceiptVersion: rec1.version,
        tracking: [{ batchNumber: 'B-1', qtyBase: 5 }],
      },
    });
    expect(okBatch.statusCode).toBe(201);

    const rec1Detail = await app.inject({ method: 'GET', url: `/api/v1/receipts/${rec1.id}`, headers: adminHeaders });
    const cancel1 = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec1.id}/cancel`,
      headers: adminHeaders,
      payload: { reason: 'P4-02 cancel reversal test', version: rec1Detail.json().data.version },
    });
    expect(cancel1.statusCode).toBe(200);

    const inAfterCancel = await app.inject({ method: 'GET', url: `/api/v1/inbound/${inbound.id}`, headers: adminHeaders });
    expect(inAfterCancel.json().data.lines[0].receivedAcceptedBaseQty).toBe(0);
    expect(inAfterCancel.json().data.lines[0].lineStatus).toBe('open');

    // Completing an empty rec2 must NOT complete the inbound order
    const rec2 = (await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: adminHeaders,
      payload: { warehouseId, clientId, inboundOrderId: inbound.id, receivingLocationId: receivingLocId },
    })).json().data;
    const comp2 = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec2.id}/complete`,
      headers: adminHeaders,
      payload: { version: rec2.version },
    });
    expect(comp2.statusCode).toBe(200);
    const inAfterEmpty = await app.inject({ method: 'GET', url: `/api/v1/inbound/${inbound.id}`, headers: adminHeaders });
    expect(inAfterEmpty.json().data.status).not.toBe('completed');
  });
});
