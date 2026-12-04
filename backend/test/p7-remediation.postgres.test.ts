import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { ShiprocketAdapter } from '../src/modules/carrier/shiprocket.adapter.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('P7 dispatch & carrier remediation tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const adminId = randomUUID();
  const supId = randomUUID();
  const whId = randomUUID();
  const zoneId = randomUUID();
  const pickLocId = randomUUID();
  const stageLocId = randomUUID();
  const clientId = randomUUID();
  let prodId = '';
  let carrierAcctId = '';

  const H = (userId = adminId) => ({
    'x-actor-id': userId,
    'x-actor-role': 'warehouse_admin',
  });

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! } as AppConfig)!;
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: process.env.DATABASE_URL! } as AppConfig,
      pool,
      testPrincipalResolver: async (req) => {
        req.principal = {
          userId: (req.headers['x-actor-id'] as string) ?? adminId,
          roles: ['warehouse_admin'],
          hasGlobalWarehouseAccess: true,
          warehouseIds: [whId],
        };
      },
    });
    await app.ready();

    const sfx = `P7R${randomUUID().slice(0, 6)}`;
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES ($1, $2, 'x', 'P7 Admin')`,
      [adminId, `${sfx}@qa.local`],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'P7 WH', 'fulfillment', 'active', '["mon"]'::jsonb, 'QA', 'Harda', 'MP', '000000')`,
      [whId, sfx],
    );
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'ZP7R', 'Z', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, whId],
    );
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status) VALUES
       ($1, $3, $5, $7, $7, $7, 'floor_bay', 'storage', true, true, true, 'active'),
       ($2, $4, $6, $8, $8, $8, 'floor_bay', 'staging', true, false, false, 'active')`,
      [pickLocId, stageLocId, whId, whId, zoneId, zoneId, `PK-${sfx}`, `STG-${sfx}`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'P7 Client', 'P7 Client', 'active', 'p7@qa.local', 'QA', 'INR')`,
      [clientId, sfx],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, whId],
    );

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: H(),
      payload: { clientId, skuCode: `P7S-${sfx}`, name: 'P7 Item', baseUom: 'unit', status: 'active' },
    });
    expect(pRes.statusCode).toBe(201);
    prodId = pRes.json().data.id as string;

    const adjReq = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/adjustments',
      headers: H(),
      payload: {
        warehouseId: whId,
        clientId,
        productId: prodId,
        locationId: pickLocId,
        stockState: 'available',
        direction: 'increase',
        qtyBase: 20,
        reasonCode: 'audit_correction',
        reasonNotes: 'seed stock p7',
        idempotencyKey: `p7r-seed-${randomUUID()}`,
      },
    });
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES ($1, $2, 'x', 'P7 Sup')`,
      [supId, `${sfx}-sup@qa.local`],
    );
    await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/adjustments/${adjReq.json().data.id}/approve`,
      headers: H(supId),
      payload: { version: adjReq.json().data.version },
    });

    const acctRes = await app.inject({
      method: 'POST',
      url: '/api/v1/carriers/accounts',
      headers: H(),
      payload: {
        warehouseId: whId,
        providerCode: 'shiprocket',
        accountName: `P7 SR ${sfx}`,
        accountCode: `SR-${sfx}`,
        environment: 'sandbox',
        webhookSecret: 'p7-secret-123456',
      },
    });
    expect(acctRes.statusCode).toBe(201);
    carrierAcctId = acctRes.json().data.id as string;
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
    await pool.end();
  });

  async function createStagedShipment(loadId?: string) {
    const oRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: H(),
      payload: {
        warehouseId: whId,
        clientId,
        orderReference: `ORD-${randomUUID().slice(0, 8)}`,
        lines: [{ productId: prodId, orderedQty: 1, orderedUomCode: 'unit' }],
      },
    });
    const o = oRes.json().data.order;
    const cf = await app.inject({ method: 'POST', url: `/api/v1/orders/${o.id}/confirm`, headers: H(), payload: { version: o.version } });
    const al = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o.id}/allocate`,
      headers: H(),
      payload: { version: (cf.json().data.order ?? cf.json().data).version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o.id}/release-to-picking`,
      headers: H(),
      payload: { version: (al.json().data.order ?? al.json().data).version },
    });
    const mat = await app.inject({ method: 'POST', url: '/api/v1/picking/tasks/materialize', headers: H(), payload: { orderId: o.id } });
    const task = mat.json().data;
    const clm = await app.inject({ method: 'POST', url: `/api/v1/picking/tasks/${task.id}/claim`, headers: H(), payload: { version: task.version } });
    const str = await app.inject({ method: 'POST', url: `/api/v1/picking/tasks/${task.id}/start`, headers: H(), payload: { version: clm.json().data.version } });
    await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${task.id}/confirm-pick`,
      headers: H(),
      payload: {
        taskLineId: task.lines[0].id,
        locationId: pickLocId,
        productId: prodId,
        pickedQtyBase: 1,
        idempotencyKey: `p7r-pk-${randomUUID()}`,
        version: str.json().data.version,
      },
    });

    const pMat = await app.inject({ method: 'POST', url: '/api/v1/packing/tasks/materialize', headers: H(), payload: { orderId: o.id } });
    const pt = pMat.json().data;
    const pClm = await app.inject({ method: 'POST', url: `/api/v1/packing/tasks/${pt.id}/claim`, headers: H(), payload: { version: pt.version } });
    await app.inject({ method: 'POST', url: `/api/v1/packing/tasks/${pt.id}/start`, headers: H(), payload: { version: pClm.json().data.version } });
    const pStr = await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${pt.id}`, headers: H() });
    const pkg = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${pt.id}/packages`,
      headers: H(),
      payload: { packageType: 'carton', version: pStr.json().data.version },
    });
    expect(pkg.statusCode, pkg.body).toBe(201);
    const pkgId = pkg.json().data.id as string;
    const pkgVer = pkg.json().data.version as number;
    const lpnCode = pkg.json().data.lpnCode as string;
    const pBeforeItem = await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${pt.id}`, headers: H() });
    const pkgItem = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${pt.id}/pack-item`,
      headers: H(),
      payload: {
        packageId: pkgId,
        taskLineId: pt.lines[0].id,
        productId: prodId,
        packedQtyBase: 1,
        idempotencyKey: `p7r-pi-${randomUUID()}`,
        version: pBeforeItem.json().data.version,
      },
    });
    expect(pkgItem.statusCode, pkgItem.body).toBe(201);
    const sealRes = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/packages/${pkgId}/seal`,
      headers: H(),
      payload: { grossWeightKg: 1, version: pkgVer },
    });
    expect(sealRes.statusCode, sealRes.body).toBe(200);
    const pFresh = await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${pt.id}`, headers: H() });
    const pComp = await app.inject({ method: 'POST', url: `/api/v1/packing/tasks/${pt.id}/complete`, headers: H(), payload: { version: pFresh.json().data.version } });
    expect(pComp.statusCode, pComp.body).toBe(200);

    const sMat = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/shipments',
      headers: H(),
      payload: {
        orderId: o.id,
        consigneeName: 'QA Consignee',
        deliveryCity: 'Harda',
        deliveryPostalCode: '000000',
        ...(loadId ? { loadId } : {}),
      },
    });
    expect(sMat.statusCode, sMat.body).toBe(201);
    const shp = sMat.json().data as { id: string; version: number };

    const verRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${shp.id}/verify-lpn`,
      headers: H(),
      payload: { packageId: pkgId, lpnCode, version: shp.version },
    });
    expect(verRes.statusCode, verRes.body).toBe(200);
    return verRes.json().data as { id: string; version: number };
  }

  it('P7-05, P7-06, P7-07: carrier idempotency rejects mismatched shipment, dispatched shipment returns 409, and cancel voids booking', async () => {
    const s1 = await createStagedShipment();
    const s2 = await createStagedShipment();
    const sharedKey = `p7r-book-${randomUUID()}`;

    const b1 = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/shipments/${s1.id}/book`,
      headers: H(),
      payload: { carrierAccountId: carrierAcctId, serviceCode: 'SR_SURFACE', idempotencyKey: sharedKey },
    });
    expect(b1.statusCode).toBe(201);

    const b2 = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/shipments/${s2.id}/book`,
      headers: H(),
      payload: { carrierAccountId: carrierAcctId, serviceCode: 'SR_SURFACE', idempotencyKey: sharedKey },
    });
    expect(b2.statusCode).toBe(409);

    // P7-07: cancel s1 -> booking_status becomes cancelled
    const s1Fresh = await app.inject({ method: 'GET', url: `/api/v1/dispatch/shipments/${s1.id}`, headers: H() });
    const c1 = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${s1.id}/cancel`,
      headers: H(),
      payload: { version: s1Fresh.json().data.version, cancelReason: 'QA cancel' },
    });
    expect(c1.statusCode).toBe(200);
    const bkRes = await pool.query<{ booking_status: string }>(
      `SELECT booking_status FROM carrier_bookings WHERE shipment_id = $1`,
      [s1.id],
    );
    expect(bkRes.rows[0]?.booking_status).toBe('cancelled');

    // P7-06: dispatch s2 then attempt carrier book -> 409
    const d2 = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${s2.id}/confirm`,
      headers: H(),
      payload: { version: s2.version, idempotencyKey: `p7r-disp-${randomUUID()}` },
    });
    expect(d2.statusCode, d2.body).toBe(200);

    const bDisp = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/shipments/${s2.id}/book`,
      headers: H(),
      payload: { carrierAccountId: carrierAcctId, serviceCode: 'SR_SURFACE', idempotencyKey: `p7r-bk-${randomUUID()}` },
    });
    expect(bDisp.statusCode).toBe(409);
  });

  it('P7-09: production Shiprocket adapter passes AbortSignal and calls tracking/cancel endpoints', async () => {
    const calls: Array<{ url: string; hasSignal: boolean }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        calls.push({ url: String(url), hasSignal: Boolean(init?.signal) });
        if (String(url).includes('/track/')) {
          return new Response(JSON.stringify({ tracking_data: { shipment_track_activities: [] } }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const adapter = new ShiprocketAdapter();
    const events = await adapter.getTracking({
      awbTrackingNumber: 'SR123456',
      environment: 'production',
      credentials: { apiTokenOrKey: 'tok' },
    });
    expect(events).toEqual([]);

    const cancel = await adapter.cancelShipment({
      carrierOrderRef: 'SR-ORD-1',
      awbTrackingNumber: 'SR123456',
      environment: 'production',
      credentials: { apiTokenOrKey: 'tok' },
    });
    expect(cancel.cancelled).toBe(true);
    expect(calls.length).toBe(2);
    expect(calls.every((c) => c.hasSignal)).toBe(true);
  });

  it('P7-10 & P7-11: load member individual dispatch returns 409, and exception cancel cannot be reopened', async () => {
    const loadRes = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/loads',
      headers: H(),
      payload: { warehouseId: whId, carrierName: 'QA Carrier' },
    });
    expect(loadRes.statusCode).toBe(201);
    const load = loadRes.json().data;
    const sA = await createStagedShipment(load.id);
    await createStagedShipment(load.id);

    const sAFresh = await app.inject({ method: 'GET', url: `/api/v1/dispatch/shipments/${sA.id}`, headers: H() });
    const indiv = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sA.id}/confirm`,
      headers: H(),
      payload: { version: sAFresh.json().data.version, idempotencyKey: `p7r-ind-${randomUUID()}` },
    });
    expect(indiv.statusCode).toBe(409);

    const loadFresh = await app.inject({ method: 'GET', url: `/api/v1/dispatch/loads/${load.id}`, headers: H() });
    const loadConfirm = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/loads/${load.id}/confirm`,
      headers: H(),
      payload: { version: loadFresh.json().data.version, idempotencyKey: `p7r-ld-${randomUUID()}` },
    });
    expect(loadConfirm.statusCode, loadConfirm.body).toBe(200);

    // P7-11: two exceptions, #1 cancel then #2 reopen -> shipment stays cancelled
    const sC = await createStagedShipment();
    const e1 = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sC.id}/report-exception`,
      headers: H(),
      payload: { exceptionType: 'damaged_at_dock', reason: 'Exception 1', version: sC.version },
    });
    expect(e1.statusCode, e1.body).toBeLessThan(300);
    const sCFresh = await app.inject({ method: 'GET', url: `/api/v1/dispatch/shipments/${sC.id}`, headers: H() });
    const e2 = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${sC.id}/report-exception`,
      headers: H(),
      payload: { exceptionType: 'other', reason: 'Exception 2', version: sCFresh.json().data.version },
    });
    expect(e2.statusCode, e2.body).toBeLessThan(300);
    const r1 = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/exceptions/${e1.json().data.id}/resolve`,
      headers: H(supId),
      payload: { resolutionAction: 'cancel', resolutionNotes: 'Cancel shipment' },
    });
    expect(r1.statusCode).toBe(200);
    const r2 = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/exceptions/${e2.json().data.id}/resolve`,
      headers: H(supId),
      payload: { resolutionAction: 'reopen', resolutionNotes: 'Try reopen' },
    });
    expect(r2.statusCode).toBe(200);

    const finalSt = await pool.query<{ status: string }>(`SELECT status FROM shipments WHERE id = $1`, [sC.id]);
    expect(finalSt.rows[0]?.status).toBe('cancelled');
  });
});
