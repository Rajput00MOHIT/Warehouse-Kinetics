import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

const hasLiveDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasLiveDb)('WH-05 Live PostgreSQL Migration 0009, Triggers & Concurrency', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const suffix = Date.now().toString(36).toUpperCase();
  let warehouseId: string;
  let rcvLocId: string;
  let binAId: string;
  let binBId: string;
  let clientId: string;
  let productId: string;
  let adminUserId: string;
  let opUserId: string;

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: headerTestPrincipalResolver,
    });

    const users = await pool.query<{ id: string; email: string }>(
      `SELECT id, email FROM users ORDER BY created_at ASC`,
    );
    adminUserId = users.rows.find((u) => u.email === 'admin@ops.local')?.id ?? users.rows[0]!.id;
    opUserId =
      users.rows.find((u) => u.email === 'receiver@ops.local')?.id ??
      users.rows.find((u) => u.id !== adminUserId)?.id ??
      adminUserId;
    const h = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };

    const whRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      headers: h,
      payload: { code: `PG05-${suffix}`, name: 'Live PG WH05', addressLine1: 'P5', city: 'BLR', state: 'KA', postalCode: '560058', activateImmediately: true },
    });
    warehouseId = whRes.json().data.id;

    const zRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/zones`,
      headers: h,
      payload: { code: 'Z-05', name: 'Storage Zone', environmentType: 'ambient', hazardClass: 'non_hazardous', clientAllocationMode: 'shared' },
    });
    const zoneId = zRes.json().data.id;

    const rRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      headers: h,
      payload: { zoneId, locationCode: 'RCV-5', levelType: 'dock', locationType: 'receiving', isReceivingEligible: true, isPutawayEligible: false, isPickingEligible: false },
    });
    rcvLocId = rRes.json().data.id;

    const b1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      headers: h,
      payload: { zoneId, locationCode: 'BIN-5A', levelType: 'floor_bay', locationType: 'storage', isPutawayEligible: true, isPickingEligible: true },
    });
    binAId = b1Res.json().data.id;

    const b2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      headers: h,
      payload: { zoneId, locationCode: 'BIN-5B', levelType: 'floor_bay', locationType: 'storage', isPutawayEligible: true, isPickingEligible: true },
    });
    binBId = b2Res.json().data.id;

    const cRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: h,
      payload: { code: `PGC05-${suffix}`, legalName: 'Live PG WH05 Client', displayName: 'PG WH05', billingEmail: 'pg05@c.in', billingAddress: 'Bengaluru' },
    });
    clientId = cRes.json().data.id;
    await app.inject({ method: 'POST', url: `/api/v1/clients/${clientId}/allocations`, headers: h, payload: { warehouseId, isPrimary: true } });

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: h,
      payload: { clientId, skuCode: `PG05-SKU-${suffix}`, name: 'Live PG WH05 SKU', baseUom: 'unit', status: 'active' },
    });
    productId = pRes.json().data.id;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('executes concurrent claim safety, multi-bin placement, putaway_completed handoff, and immutability triggers on live PostgreSQL', async () => {
    const hAdmin = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const hOp = { 'x-actor-id': opUserId, 'x-actor-role': 'receiving_operator' };

    // Receive 8 units via WH-04
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: hAdmin,
      payload: { warehouseId, clientId, referenceType: 'PO', referenceNumber: `PO-05-${suffix}`, lines: [{ productId, expectedUomCode: 'unit', expectedQty: 8 }] },
    });
    const inbound = inRes.json().data;
    const rel = await app.inject({ method: 'POST', url: `/api/v1/inbound/${inbound.id}/release`, headers: hAdmin, payload: { version: inbound.version } });
    await app.inject({ method: 'POST', url: `/api/v1/inbound/${inbound.id}/check-in`, headers: hAdmin, payload: { version: rel.json().data.version } });
    const recRes = await app.inject({ method: 'POST', url: '/api/v1/receipts', headers: hAdmin, payload: { warehouseId, clientId, inboundOrderId: inbound.id, receivingLocationId: rcvLocId } });
    const rec = recRes.json().data;
    const rlRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec.id}/lines`,
      headers: hAdmin,
      payload: { inboundLineId: inbound.lines[0].id, productId, countedUomCode: 'unit', countedQty: 8, acceptedQty: 8, expectedReceiptVersion: rec.version },
    });
    const receiptLineId = rlRes.json().data.id;
    await app.inject({ method: 'POST', url: `/api/v1/receipts/${rec.id}/complete`, headers: hAdmin, payload: { version: rec.version } });

    // Materialize task
    const matRes = await app.inject({ method: 'POST', url: '/api/v1/putaway/tasks', headers: hOp, payload: { receiptLineId } });
    expect(matRes.statusCode).toBe(201);
    const task = matRes.json().data;

    // Concurrent claim: one succeeds (200), one fails (409)
    const [c1, c2] = await Promise.all([
      app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${task.id}/claim`, headers: hOp, payload: { version: task.version } }),
      app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${task.id}/claim`, headers: hAdmin, payload: { version: task.version } }),
    ]);
    const statuses = [c1.statusCode, c2.statusCode].sort();
    expect(statuses).toEqual([200, 409]);

    const winnerHeaders = c1.statusCode === 200 ? hOp : hAdmin;
    const claimed = (c1.statusCode === 200 ? c1 : c2).json().data;
    const start = await app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${task.id}/start`, headers: winnerHeaders, payload: { version: claimed.version } });
    const v = start.json().data.version;

    // Multi-bin placement: 5 + 3 = 8
    const p1 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: winnerHeaders,
      payload: { actualLocationId: binAId, placedUomCode: 'unit', placedQty: 5, expectedTaskVersion: v },
    });
    expect(p1.statusCode).toBe(201);
    const placementId = p1.json().data.id;

    const p2 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: winnerHeaders,
      payload: { actualLocationId: binBId, placedUomCode: 'unit', placedQty: 3, expectedTaskVersion: v + 1 },
    });
    expect(p2.statusCode).toBe(201);

    // Immutability triggers block UPDATE/DELETE on placement & completed task
    await expect(pool.query(`UPDATE putaway_placements SET placed_qty = 99 WHERE id = $1`, [placementId])).rejects.toThrow(/immutable/i);
    await expect(pool.query(`DELETE FROM putaway_placements WHERE id = $1`, [placementId])).rejects.toThrow(/immutable/i);
    await expect(pool.query(`UPDATE putaway_tasks SET cancel_reason = 'hack' WHERE id = $1`, [task.id])).rejects.toThrow(/immutable/i);

    // WH-04 completed GRN remains immutable
    await expect(pool.query(`UPDATE receipts SET status = 'cancelled' WHERE id = $1`, [rec.id])).rejects.toThrow(/immutable/i);
  });

  it('validates enriched awaiting/task fields, warehouse-scoped operator lookup, RBAC, and exception/cancel lifecycle on live PostgreSQL', async () => {
    const hAdmin = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const hOp = { 'x-actor-id': opUserId, 'x-actor-role': 'receiving_operator' };
    const hViewer = { 'x-actor-id': opUserId, 'x-actor-role': 'viewer' };

    // Receive 6 units via WH-04
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-PG2-${Date.now()}`,
        lines: [{ productId, expectedUomCode: 'unit', expectedQty: 6 }],
      },
    });
    const inbound = inRes.json().data;
    const rel = await app.inject({ method: 'POST', url: `/api/v1/inbound/${inbound.id}/release`, headers: hAdmin, payload: { version: inbound.version } });
    await app.inject({ method: 'POST', url: `/api/v1/inbound/${inbound.id}/check-in`, headers: hAdmin, payload: { version: rel.json().data.version } });

    const rStart = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: hAdmin,
      payload: { warehouseId, clientId, inboundOrderId: inbound.id, receivingLocationId: rcvLocId },
    });
    const recId = rStart.json().data.id;
    const recVersion = rStart.json().data.version;
    const inLineId = inbound.lines[0].id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${recId}/lines`,
      headers: hAdmin,
      payload: { inboundLineId: inLineId, productId, countedUomCode: 'unit', countedQty: 6, acceptedQty: 6, expectedReceiptVersion: recVersion },
    });
    await app.inject({ method: 'POST', url: `/api/v1/receipts/${recId}/complete`, headers: hAdmin, payload: { version: recVersion } });

    // Enriched awaiting-putaway check
    const awaitingRes = await app.inject({ method: 'GET', url: `/api/v1/putaway/awaiting?warehouseId=${warehouseId}`, headers: hOp });
    expect(awaitingRes.statusCode).toBe(200);
    const awaitingLine = awaitingRes.json().data.items.find((i: { receiptId: string }) => i.receiptId === recId);
    expect(awaitingLine).toBeDefined();
    expect(awaitingLine.warehouseCode).toContain('PG05-');
    expect(awaitingLine.clientName).toBe('PG WH05');
    expect(awaitingLine.sourceLocationCode).toBe('RCV-5');
    expect(awaitingLine.trackBatch).toBe(false);

    // RBAC: viewer cannot materialize
    const viewerMat = await app.inject({
      method: 'POST',
      url: '/api/v1/putaway/tasks',
      headers: hViewer,
      payload: { receiptLineId: awaitingLine.receiptLineId },
    });
    expect(viewerMat.statusCode).toBe(403);

    // Operator lookup: restricted to WH05_MANAGE_ROLES & warehouse-scoped, no sensitive fields
    const opDenied = await app.inject({ method: 'GET', url: `/api/v1/putaway/operators?warehouseId=${warehouseId}`, headers: hOp });
    expect(opDenied.statusCode).toBe(403);
    const opList = await app.inject({ method: 'GET', url: `/api/v1/putaway/operators?warehouseId=${warehouseId}`, headers: hAdmin });
    expect(opList.statusCode).toBe(200);
    expect(opList.json().data.items.length).toBeGreaterThan(0);
    expect(opList.json().data.items[0].email).toBeUndefined();
    expect(opList.json().data.items[0].passwordHash).toBeUndefined();

    // Materialize idempotently with plannedLocationId -> verify plannedLocationCode
    const matRes = await app.inject({
      method: 'POST',
      url: '/api/v1/putaway/tasks',
      headers: hAdmin,
      payload: { receiptLineId: awaitingLine.receiptLineId, plannedLocationId: binAId, priority: 'high', idempotencyKey: `idem-pg2-${Date.now()}` },
    });
    expect(matRes.statusCode).toBe(201);
    const task = matRes.json().data;

    // Assign & verify assignedToName + plannedLocationCode in task detail & list
    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/assign`,
      headers: hAdmin,
      payload: { assignedTo: opUserId, version: task.version },
    });
    expect(assignRes.statusCode).toBe(200);
    const detailRes = await app.inject({ method: 'GET', url: `/api/v1/putaway/tasks/${task.id}`, headers: hOp });
    expect(detailRes.json().data.plannedLocationCode).toBe('BIN-5A');
    expect(detailRes.json().data.sourceLocationCode).toBe('RCV-5');
    expect(detailRes.json().data.assignedToName).toBeTruthy();

    // Start -> place 2 units -> report shortfall of 2 -> non-self resolve -> cancel remaining 2
    const started = await app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${task.id}/start`, headers: hOp, payload: { version: assignRes.json().data.version } });
    const placed = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: hOp,
      payload: { actualLocationId: binBId, placedUomCode: 'unit', placedQty: 2, expectedTaskVersion: started.json().data.version },
    });
    expect(placed.statusCode).toBe(201);
    expect(placed.json().data.wh06PostingStatus).toBe('posted');
    expect(placed.json().data.wh06LedgerRefId).toBeTruthy();

    const exc = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/exceptions`,
      headers: hOp,
      payload: { exceptionType: 'shortfall', affectedQtyBase: 2, reason: 'Missing 2 units in staging', expectedTaskVersion: started.json().data.version + 1 },
    });
    expect(exc.statusCode).toBe(201);

    // Operator cannot resolve, and admin (non-reporter) escalates to WH-06
    const resRes = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/exceptions/${exc.json().data.id}/resolve`,
      headers: hAdmin,
      payload: { resolutionStatus: 'escalated_to_wh06', resolutionNotes: 'Confirmed shortfall for WH-06' },
    });
    expect(resRes.statusCode).toBe(200);

    const afterResDetail = await app.inject({ method: 'GET', url: `/api/v1/putaway/tasks/${task.id}`, headers: hAdmin });
    expect(afterResDetail.json().data.placedQtyBase).toBe(2);
    expect(afterResDetail.json().data.adjustmentPendingQtyBase).toBe(2);
    expect(afterResDetail.json().data.reconciledQtyBase).toBe(0);

    // Partially placed task cannot be cancelled (409)
    const cancelBlocked = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/cancel`,
      headers: hAdmin,
      payload: { reason: 'Cannot cancel partial task', version: afterResDetail.json().data.version },
    });
    expect(cancelBlocked.statusCode).toBe(409);

    // Eligible cancellation: materialize a fresh task with 0 placements and cancel it
    const in2 = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-PG3-${Date.now()}`,
        lines: [{ productId, expectedUomCode: 'unit', expectedQty: 4 }],
      },
    });
    const ib2 = in2.json().data;
    const rel2 = await app.inject({ method: 'POST', url: `/api/v1/inbound/${ib2.id}/release`, headers: hAdmin, payload: { version: ib2.version } });
    await app.inject({ method: 'POST', url: `/api/v1/inbound/${ib2.id}/check-in`, headers: hAdmin, payload: { version: rel2.json().data.version } });
    const rec2 = (await app.inject({ method: 'POST', url: '/api/v1/receipts', headers: hAdmin, payload: { warehouseId, clientId, inboundOrderId: ib2.id, receivingLocationId: rcvLocId } })).json().data;
    const rl2 = (await app.inject({ method: 'POST', url: `/api/v1/receipts/${rec2.id}/lines`, headers: hAdmin, payload: { inboundLineId: ib2.lines[0].id, productId, countedUomCode: 'unit', countedQty: 4, acceptedQty: 4, expectedReceiptVersion: rec2.version } })).json().data;
    await app.inject({ method: 'POST', url: `/api/v1/receipts/${rec2.id}/complete`, headers: hAdmin, payload: { version: rec2.version } });
    const task2 = (await app.inject({ method: 'POST', url: '/api/v1/putaway/tasks', headers: hAdmin, payload: { receiptLineId: rl2.id } })).json().data;

    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task2.id}/cancel`,
      headers: hAdmin,
      payload: { reason: 'Cancelled before placement', version: task2.version },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().data.status).toBe('cancelled');
  });

  it('P10-1: rejects batch putaway when tracking slice sum != placedBaseQty and books exact placedBaseQty', async () => {
    const hAdmin = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const batchSkuRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: hAdmin,
      payload: {
        clientId,
        skuCode: `P101-BATCH-${Date.now()}`,
        name: 'P10-1 Batch Product',
        baseUom: 'unit',
        status: 'active',
        environmentType: 'ambient',
        trackBatch: true,
      },
    });
    expect(batchSkuRes.statusCode).toBe(201);
    const batchProductId = batchSkuRes.json().data.id as string;

    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-P101-${Date.now()}`,
        lines: [{ productId: batchProductId, expectedUomCode: 'unit', expectedQty: 10 }],
      },
    });
    expect(inRes.statusCode).toBe(201);
    const ib = inRes.json().data;
    const rel = await app.inject({ method: 'POST', url: `/api/v1/inbound/${ib.id}/release`, headers: hAdmin, payload: { version: ib.version } });
    await app.inject({ method: 'POST', url: `/api/v1/inbound/${ib.id}/check-in`, headers: hAdmin, payload: { version: rel.json().data.version } });
    const rec = (await app.inject({ method: 'POST', url: '/api/v1/receipts', headers: hAdmin, payload: { warehouseId, clientId, inboundOrderId: ib.id, receivingLocationId: rcvLocId } })).json().data;
    const rl = (await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec.id}/lines`,
      headers: hAdmin,
      payload: {
        inboundLineId: ib.lines[0].id,
        productId: batchProductId,
        countedUomCode: 'unit',
        countedQty: 10,
        acceptedQty: 10,
        expectedReceiptVersion: rec.version,
        tracking: [{ batchNumber: 'BATCH-P101-A', qtyBase: 10 }],
      },
    })).json().data;
    await app.inject({ method: 'POST', url: `/api/v1/receipts/${rec.id}/complete`, headers: hAdmin, payload: { version: rec.version } });
    const task = (await app.inject({ method: 'POST', url: '/api/v1/putaway/tasks', headers: hAdmin, payload: { receiptLineId: rl.id } })).json().data;
    const claimed = (await app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${task.id}/claim`, headers: hAdmin, payload: { version: task.version } })).json().data;
    const started = (await app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${task.id}/start`, headers: hAdmin, payload: { version: claimed.version } })).json().data;

    // Place 4 units with tracking slice of 10 -> must be rejected with 422
    const badPlace = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: hAdmin,
      payload: {
        actualLocationId: binAId,
        placedUomCode: 'unit',
        placedQty: 4,
        expectedTaskVersion: started.version,
        tracking: [{ batchNumber: 'BATCH-P101-A', qtyBase: 10 }],
      },
    });
    expect(badPlace.statusCode).toBe(422);

    // Place 4 units with tracking slice of 4 -> 201 and ledger books exactly +4
    const okPlace = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: hAdmin,
      payload: {
        actualLocationId: binAId,
        placedUomCode: 'unit',
        placedQty: 4,
        expectedTaskVersion: started.version,
        tracking: [{ batchNumber: 'BATCH-P101-A', qtyBase: 4 }],
      },
    });
    expect(okPlace.statusCode).toBe(201);

    const balRes = await pool!.query(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE product_id = $1 AND location_id = $2`,
      [batchProductId, binAId],
    );
    expect(Number(balRes.rows[0].on_hand_qty_base)).toBe(4);
  });
});
