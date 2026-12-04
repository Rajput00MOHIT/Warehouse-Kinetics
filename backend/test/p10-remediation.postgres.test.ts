import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const sfx = `P10reg${String(Date.now()).slice(-7)}`;

describe('P10 remediation regression tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let whId = '';
  let zoneId = '';
  let clientId = '';
  let adminId = '';
  let supId = '';
  let rcvLocId = '';
  let storageLocId = '';
  let productId = '';

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? adminId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    req.principal = {
      userId: actorId,
      roles: [actorRole as 'warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    } as never;
  };

  async function mkLoc(code: string, extra: Record<string, unknown> = {}) {
    const r = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${whId}/locations`,
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        zoneId,
        locationCode: code,
        levelType: 'floor_bay',
        locationType: 'storage',
        isPutawayEligible: true,
        isPickingEligible: true,
        ...extra,
      },
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data.id as string;
  }

  async function receiveAndStartTask(qty: number) {
    const inbRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId: whId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-${sfx}-${randomUUID().slice(0, 6)}`,
        lines: [{ productId, expectedUomCode: 'unit', expectedQty: qty }],
      },
    });
    expect(inbRes.statusCode, inbRes.body).toBe(201);
    const inb = inbRes.json().data;

    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inb.id}/release`,
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: { version: inb.version },
    });
    expect(rel.statusCode, rel.body).toBe(200);

    const chk = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inb.id}/check-in`,
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: { version: rel.json().data.version },
    });
    expect(chk.statusCode, chk.body).toBe(200);

    const rec = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId: whId,
        clientId,
        inboundOrderId: inb.id,
        receivingLocationId: rcvLocId,
      },
    });
    expect(rec.statusCode, rec.body).toBe(201);
    const receipt = rec.json().data;

    const rl = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/lines`,
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        inboundLineId: inb.lines[0].id,
        productId,
        countedUomCode: 'unit',
        countedQty: qty,
        acceptedQty: qty,
        expectedReceiptVersion: receipt.version,
      },
    });
    expect(rl.statusCode, rl.body).toBe(201);
    const lineId = rl.json().data.id as string;

    const done = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receipt.id}/complete`,
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: { version: receipt.version },
    });
    expect(done.statusCode, done.body).toBe(200);

    const mat = await app.inject({
      method: 'POST',
      url: '/api/v1/putaway/tasks',
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: { receiptLineId: lineId },
    });
    expect(mat.statusCode, mat.body).toBe(201);
    const t = mat.json().data;

    const claim = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/claim`,
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: { version: t.version },
    });
    expect(claim.statusCode, claim.body).toBe(200);

    const st = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/start`,
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: { version: claim.json().data.version },
    });
    expect(st.statusCode, st.body).toBe(200);
    return st.json().data;
  }

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL!, NODE_ENV: 'test' } as never)!;
    adminId = randomUUID();
    supId = randomUUID();
    whId = randomUUID();
    clientId = randomUUID();
    zoneId = randomUUID();
    productId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, full_name, password_hash, has_global_warehouse_access)
       VALUES ($1, $2, 'P10 Admin', 'hash', true), ($3, $4, 'P10 Sup', 'hash', true)`,
      [adminId, `p10adm-${sfx.toLowerCase()}@harda-qa.local`, supId, `p10sup-${sfx.toLowerCase()}@harda-qa.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, $3, 'fulfillment', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'Harda', 'MP', '461331')`,
      [whId, `WH-${sfx}`, `WH ${sfx}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, $3, $3, 'active', 'p10@harda-qa.local', '100 Main', 'INR')`,
      [clientId, `CL-${sfx}`, `Client ${sfx}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active)
       VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, whId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, status)
       VALUES ($1, $2, $3, 'Main Zone', 'active')`,
      [zoneId, whId, `Z-${sfx}`],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, picking_rule, status)
       VALUES ($1, $2, $3, 'P10 Widget', 'unit', 'FIFO', 'active')`,
      [productId, clientId, `SKU-${sfx}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [randomUUID(), productId],
    );

    app = await buildApp({
      pool,
      testPrincipalResolver: resolver,
      config: { NODE_ENV: 'test' },
    } as never);

    rcvLocId = await mkLoc(`RCV-${sfx}`, {
      locationType: 'receiving',
      isPutawayEligible: false,
      isPickingEligible: false,
      isReceivingEligible: true,
    });
    storageLocId = await mkLoc(`STG-${sfx}`, { isPickingEligible: false });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('P10-2: cumulative strict max_units enforced in both WH-05 putaway and WH-07 transfer', async () => {
    const strictBin = await mkLoc(`STR-${sfx}`, {
      capacity: { capacityEnforcement: 'strict', maxUnits: 5, unitOfMeasure: 'unit' },
    });
    const t = await receiveAndStartTask(10);

    const p1 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/placements`,
      payload: { actualLocationId: strictBin, placedUomCode: 'unit', placedQty: 5, expectedTaskVersion: t.version },
    });
    expect(p1.statusCode, p1.body).toBe(201);

    const p2 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/placements`,
      payload: { actualLocationId: strictBin, placedUomCode: 'unit', placedQty: 5, expectedTaskVersion: t.version + 1 },
    });
    expect(p2.statusCode, p2.body).toBe(409);

    const mv = await app.inject({
      method: 'POST',
      url: '/api/v1/movements/ad-hoc',
      payload: {
        warehouseId: whId,
        clientId,
        productId,
        fromLocationId: strictBin,
        toLocationId: storageLocId,
        stockState: 'available',
        qty: 2,
        reasonCode: 'reslot',
      },
    });
    expect(mv.statusCode, mv.body).toBe(201);

    const mvOver = await app.inject({
      method: 'POST',
      url: '/api/v1/movements/ad-hoc',
      payload: {
        warehouseId: whId,
        clientId,
        productId,
        fromLocationId: storageLocId,
        toLocationId: strictBin,
        stockState: 'available',
        qty: 3,
        reasonCode: 'reslot',
      },
    });
    expect(mvOver.statusCode, mvOver.body).toBe(409);
  });

  it('P10-3 & P10-4: escalated_to_wh06 releases hold and quarantined resolution permits quarantine placement', async () => {
    const qLoc = await mkLoc(`QRN-${sfx}`, { locationType: 'quarantine', isPickingEligible: false });
    const t = await receiveAndStartTask(10);

    const ex1 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/exceptions`,
      payload: { exceptionType: 'shortfall', affectedQtyBase: 2, reason: 'short 2', expectedTaskVersion: t.version },
    });
    expect(ex1.statusCode, ex1.body).toBe(201);

    const res1 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/exceptions/${ex1.json().data.id}/resolve`,
      headers: { 'x-actor-id': supId, 'x-actor-role': 'warehouse_manager' },
      payload: { resolutionStatus: 'escalated_to_wh06', resolutionNotes: 'escalated' },
    });
    expect(res1.statusCode, res1.body).toBe(200);

    // Task returns to in_progress so remaining good units can be placed
    const placeGood = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/placements`,
      payload: { actualLocationId: storageLocId, placedUomCode: 'unit', placedQty: 6, expectedTaskVersion: t.version + 2 },
    });
    expect(placeGood.statusCode, placeGood.body).toBe(201);

    // Report damaged_in_staging 2 and resolve as quarantined, then place into quarantine location
    const ex2 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/exceptions`,
      payload: {
        exceptionType: 'damaged_in_staging',
        affectedQtyBase: 2,
        quarantineLocationId: qLoc,
        reason: 'damaged 2',
        expectedTaskVersion: t.version + 3,
      },
    });
    expect(ex2.statusCode, ex2.body).toBe(201);

    const res2 = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/exceptions/${ex2.json().data.id}/resolve`,
      headers: { 'x-actor-id': supId, 'x-actor-role': 'warehouse_manager' },
      payload: { resolutionStatus: 'quarantined', quarantineLocationId: qLoc, resolutionNotes: 'quarantine' },
    });
    expect(res2.statusCode, res2.body).toBe(200);

    const placeQ = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/placements`,
      payload: { actualLocationId: qLoc, placedUomCode: 'unit', placedQty: 2, expectedTaskVersion: t.version + 5 },
    });
    expect(placeQ.statusCode, placeQ.body).toBe(201);
  });

  it('P10-10: resolving a pending exception on a cancelled putaway or movement task returns 409', async () => {
    const t = await receiveAndStartTask(4);
    const ex = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/exceptions`,
      payload: { exceptionType: 'shortfall', affectedQtyBase: 2, reason: 'missing', expectedTaskVersion: t.version },
    });
    expect(ex.statusCode, ex.body).toBe(201);

    const cancel = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/cancel`,
      payload: { version: t.version + 1, reason: 'cancel putaway' },
    });
    expect(cancel.statusCode).toBe(200);

    const resEx = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${t.id}/exceptions/${ex.json().data.id}/resolve`,
      headers: { 'x-actor-id': supId, 'x-actor-role': 'warehouse_manager' },
      payload: { resolutionStatus: 'escalated_to_wh06', resolutionNotes: 'late resolution', expectedTaskVersion: t.version + 2 },
    });
    expect(resEx.statusCode, resEx.body).toBe(409);
  });

  it('P10-6, P10-8 & P10-9: replenishment idempotent replay does not double-count, partial rec blocks duplicates, and WH-07 evaluate tracks reserve', async () => {
    const repProdId = randomUUID();
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, picking_rule, status)
       VALUES ($1, $2, $3, 'P10 Replen Widget', 'unit', 'FIFO', 'active')`,
      [repProdId, clientId, `SKUR-${sfx}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [randomUUID(), repProdId],
    );

    const reserve = await mkLoc(`RES-${sfx}`, { isPickingEligible: false });
    const pickA = await mkLoc(`PKA-${sfx}`, { isPickingEligible: true, isReplenishmentEligible: true });
    const pickB = await mkLoc(`PKB-${sfx}`, { isPickingEligible: true, isReplenishmentEligible: true });

    const adjRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/adjustments',
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId: whId,
        clientId,
        productId: repProdId,
        locationId: reserve,
        stockState: 'available',
        direction: 'increase',
        qtyBase: 10,
        reasonCode: 'SEED',
        reasonNotes: 'seed stock',
      },
    });
    expect(adjRes.statusCode, adjRes.body).toBe(201);
    const appRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/adjustments/${adjRes.json().data.id}/approve`,
      headers: { 'x-actor-id': supId, 'x-actor-role': 'operations_supervisor' },
      payload: { version: adjRes.json().data.version },
    });
    expect(appRes.statusCode, appRes.body).toBe(200);

    await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/slotting-rules',
      payload: { warehouseId: whId, clientId, productId: repProdId, pickLocationId: pickA, minQtyBase: 5, maxQtyBase: 10 },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/slotting-rules',
      payload: { warehouseId: whId, clientId, productId: repProdId, pickLocationId: pickB, minQtyBase: 5, maxQtyBase: 10 },
    });

    // P10-9: WH-07 evaluate plans at most 10 total from reserve
    const wh07Eval = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/evaluate',
      payload: { warehouseId: whId, clientId },
    });
    expect(wh07Eval.statusCode, wh07Eval.body).toBe(200);
    const totalPlanned = wh07Eval.json().data.tasksCreated.reduce(
      (s: number, t: { targetQtyBase: number }) => s + t.targetQtyBase,
      0,
    );
    expect(totalPlanned).toBeLessThanOrEqual(10);
    expect(wh07Eval.json().data.shortageAlerts.length).toBeGreaterThanOrEqual(1);

    // P10-6 & P10-8: Replenishment module evaluate -> execute K1 -> execute K2 -> replay K1 -> re-evaluate
    const pol = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/policies',
      payload: {
        warehouseId: whId,
        clientId,
        productId: repProdId,
        pickLocationId: pickA,
        policyType: 'min_max',
        minQtyBase: 5,
        maxQtyBase: 10,
      },
    });
    expect([200, 201]).toContain(pol.statusCode);

    const ev1 = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/plans/evaluate',
      payload: { warehouseId: whId, clientId },
    });
    expect(ev1.statusCode).toBe(200);
    const rec = ev1.json().data.recommendations.find((r: { destinationLocationId: string }) => r.destinationLocationId === pickA);
    expect(rec).toBeDefined();

    const k1 = `k1-${sfx}`;
    const k2 = `k2-${sfx}`;
    const ex1 = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${rec.id}/execute`,
      payload: { sourceLocationId: reserve, qtyBase: 3, idempotencyKey: k1 },
    });
    expect(ex1.statusCode, ex1.body).toBe(200);
    expect(ex1.json().data.movedQtyBase).toBe(3);

    const ex2 = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${rec.id}/execute`,
      payload: { sourceLocationId: reserve, qtyBase: 3, idempotencyKey: k2 },
    });
    expect(ex2.statusCode, ex2.body).toBe(200);
    expect(ex2.json().data.movedQtyBase).toBe(6);

    const replay1 = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${rec.id}/execute`,
      payload: { sourceLocationId: reserve, qtyBase: 3, idempotencyKey: k1 },
    });
    expect(replay1.statusCode, replay1.body).toBe(200);
    expect(replay1.json().data.movedQtyBase).toBe(6);

    // P10-8: partially_completed recommendation blocks duplicate recommendation on re-evaluate
    const ev2 = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/plans/evaluate',
      payload: { warehouseId: whId, clientId },
    });
    expect(ev2.statusCode).toBe(200);
    const dup = ev2.json().data.recommendations.filter((r: { destinationLocationId: string }) => r.destinationLocationId === pickA);
    expect(dup).toHaveLength(0);
  });
});
