import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { createPool, type DbPool } from '../src/db/connection.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('P6 picking, waves & advanced picking remediation tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const adminId = randomUUID();
  const pk1Id = randomUUID();
  const pk2Id = randomUUID();
  const whId = randomUUID();
  const zoneId = randomUUID();
  const locId = randomUUID();
  const clientId = randomUUID();
  let prodId = '';

  const H = (userId: string, role = 'warehouse_admin') => ({
    'x-actor-id': userId,
    'x-actor-role': role,
  });

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! } as AppConfig)!;
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: process.env.DATABASE_URL! } as AppConfig,
      pool,
      testPrincipalResolver: async (req) => {
        const userId = (req.headers['x-actor-id'] as string) ?? adminId;
        const role = (req.headers['x-actor-role'] as string) ?? 'warehouse_admin';
        req.principal = {
          userId,
          roles: [role as 'warehouse_admin' | 'picking_operator'],
          hasGlobalWarehouseAccess: role === 'warehouse_admin',
          warehouseIds: [whId],
        };
      },
    });
    await app.ready();

    const sfx = `P6R${randomUUID().slice(0, 6)}`;
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $4, 'x', 'P6 Admin'), ($2, $5, 'x', 'P6 Picker 1'), ($3, $6, 'x', 'P6 Picker 2')`,
      [adminId, pk1Id, pk2Id, `${sfx}-a@qa.local`, `${sfx}-1@qa.local`, `${sfx}-2@qa.local`],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'P6 WH', 'fulfillment', 'active', '["mon"]'::jsonb, 'QA', 'Harda', 'MP', '000000')`,
      [whId, sfx],
    );
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'ZP6R', 'Z', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, whId],
    );
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'floor_bay', true, true, true, 'active')`,
      [locId, whId, zoneId, `P6-${sfx}`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'P6 Client', 'P6 Client', 'active', 'p6@qa.local', 'QA', 'INR')`,
      [clientId, sfx],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, whId],
    );

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: H(adminId),
      payload: { clientId, skuCode: `P6S-${sfx}`, name: 'P6 Item', baseUom: 'unit', status: 'active' },
    });
    expect(pRes.statusCode).toBe(201);
    prodId = pRes.json().data.id as string;

    const adjReq = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/adjustments',
      headers: H(adminId),
      payload: {
        warehouseId: whId,
        clientId,
        productId: prodId,
        locationId: locId,
        stockState: 'available',
        direction: 'increase',
        qtyBase: 30,
        reasonCode: 'audit_correction',
        reasonNotes: 'seed stock for p6',
        idempotencyKey: `p6r-seed-${randomUUID()}`,
      },
    });
    expect(adjReq.statusCode).toBe(201);
    const adjApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/adjustments/${adjReq.json().data.id}/approve`,
      headers: H(pk1Id),
      payload: { version: adjReq.json().data.version },
    });
    expect(adjApp.statusCode).toBe(200);
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  async function createReleasedOrderWithPickTask(qty: number) {
    const c = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: H(adminId),
      payload: {
        warehouseId: whId,
        clientId,
        orderReference: `ORD-${randomUUID().slice(0, 8)}`,
        lines: [{ productId: prodId, orderedQty: qty, orderedUomCode: 'unit' }],
      },
    });
    expect(c.statusCode).toBe(201);
    const o = c.json().data.order;
    const cf = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o.id}/confirm`,
      headers: H(adminId),
      payload: { version: o.version },
    });
    expect(cf.statusCode, cf.body).toBe(200);
    const cfVer = (cf.json().data.order ?? cf.json().data).version as number;
    const al = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o.id}/allocate`,
      headers: H(adminId),
      payload: { version: cfVer },
    });
    expect(al.statusCode, al.body).toBe(200);
    const alVer = (al.json().data.order ?? al.json().data).version as number;
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o.id}/release-to-picking`,
      headers: H(adminId),
      payload: { version: alVer },
    });
    expect(rel.statusCode).toBe(200);
    const mat = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      headers: H(adminId),
      payload: { orderId: o.id },
    });
    return {
      orderId: o.id as string,
      task: mat.json().data as { id: string; version: number; lines: Array<{ id: string }> },
    };
  }

  it('P6-04 & P6-08: batch-pick idempotency replays 200 without mutating sibling task, and cancelWave rejects when tasks are in_progress', async () => {
    const a = await createReleasedOrderWithPickTask(2);
    const b = await createReleasedOrderWithPickTask(2);

    const wRes = await app.inject({
      method: 'POST',
      url: '/api/v1/waves',
      headers: H(adminId),
      payload: {
        warehouseId: whId,
        orders: [{ orderId: a.orderId }, { orderId: b.orderId }],
        waveType: 'batch',
      },
    });
    expect(wRes.statusCode, wRes.body).toBe(201);
    const wave = wRes.json().data;

    const relWave = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${wave.id}/release`,
      headers: H(adminId),
      payload: { version: wave.version },
    });
    expect(relWave.statusCode).toBe(200);

    const batchKey = `p6r-bp-${randomUUID()}`;
    const bp1 = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${wave.id}/confirm-pick`,
      headers: H(pk1Id, 'picking_operator'),
      payload: { locationId: locId, productId: prodId, pickedQtyBase: 2, idempotencyKey: batchKey },
    });
    expect(bp1.statusCode, bp1.body).toBe(200);

    const bp2 = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${wave.id}/confirm-pick`,
      headers: H(pk1Id, 'picking_operator'),
      payload: { locationId: locId, productId: prodId, pickedQtyBase: 2, idempotencyKey: batchKey },
    });
    expect(bp2.statusCode).toBe(200);

    const tbRes = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/tasks/${b.task.id}`,
      headers: H(adminId),
    });
    expect(tbRes.json().data.status).toBe('pending');

    // Wave cancel rejected (409) because order A's task is completed / wave is in_progress
    const c1 = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${wave.id}/cancel`,
      headers: H(adminId),
      payload: { reason: 'should reject' },
    });
    expect(c1.statusCode).toBe(409);

    // Also verify released wave whose task was started directly via WH-09 cannot be cancelled (409)
    const cOrd = await createReleasedOrderWithPickTask(1);
    const w2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/waves',
      headers: H(adminId),
      payload: { warehouseId: whId, orders: [{ orderId: cOrd.orderId }], waveType: 'batch' },
    });
    const w2 = w2Res.json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${w2.id}/release`,
      headers: H(adminId),
      payload: { version: w2.version },
    });
    const clm = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${cOrd.task.id}/claim`,
      headers: H(pk1Id, 'picking_operator'),
      payload: { version: cOrd.task.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${cOrd.task.id}/start`,
      headers: H(pk1Id, 'picking_operator'),
      payload: { version: clm.json().data.version },
    });
    const c2 = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${w2.id}/cancel`,
      headers: H(adminId),
      payload: { reason: 'task in_progress' },
    });
    expect(c2.statusCode).toBe(409);
  });

  it('P6-06 & P6-07: productivity avoids join fan-out and zone handoff blocks non-assigned/unpicked segments', async () => {
    const o1 = await createReleasedOrderWithPickTask(2);
    const o2 = await createReleasedOrderWithPickTask(1);
    const o3 = await createReleasedOrderWithPickTask(1);

    // Claim & start all 3 tasks for pk2, but only pick 2 units on o1
    for (const o of [o1, o2, o3]) {
      const clm = await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${o.task.id}/claim`,
        headers: H(pk2Id, 'picking_operator'),
        payload: { version: o.task.version },
      });
      await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${o.task.id}/start`,
        headers: H(pk2Id, 'picking_operator'),
        payload: { version: clm.json().data.version },
      });
    }
    const t1Fresh = await app.inject({ method: 'GET', url: `/api/v1/picking/tasks/${o1.task.id}`, headers: H(adminId) });
    await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${o1.task.id}/confirm-pick`,
      headers: H(pk2Id, 'picking_operator'),
      payload: {
        taskLineId: o1.task.lines[0]!.id,
        locationId: locId,
        productId: prodId,
        pickedQtyBase: 2,
        idempotencyKey: `p6r-prod-${randomUUID()}`,
        version: t1Fresh.json().data.version,
      },
    });

    const prodRes = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/productivity?warehouseId=${whId}`,
      headers: H(adminId),
    });
    expect(prodRes.statusCode).toBe(200);
    const rows = (prodRes.json().data.items ?? prodRes.json().data) as Array<{
      operatorId: string;
      totalUnitsPicked: number;
      executionsCount: number;
    }>;
    const pk2Row = rows.find((r) => r.operatorId === pk2Id);
    expect(pk2Row?.totalUnitsPicked).toBe(2);
    expect(pk2Row?.executionsCount).toBe(1);

    // P6-07: Zone handoff on o2 (assigned to pk2, unpicked) by pk1 -> 403, and by pk2 while unpicked -> 409
    const segs = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${o2.task.id}/zones/initialize`,
      headers: H(adminId),
      payload: { executionMode: 'pick_and_pass' },
    });
    expect(segs.statusCode).toBeLessThan(300);
    const seg = (segs.json().data.items ?? segs.json().data)[0] as { id: string; version: number };

    const hWrongPicker = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${o2.task.id}/zones/${seg.id}/handoff`,
      headers: H(pk1Id, 'picking_operator'),
      payload: { toteCode: 'T1', version: seg.version },
    });
    expect(hWrongPicker.statusCode).toBe(403);

    const hUnpicked = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${o2.task.id}/zones/${seg.id}/handoff`,
      headers: H(pk2Id, 'picking_operator'),
      payload: { toteCode: 'T1', version: seg.version },
    });
    expect(hUnpicked.statusCode).toBe(409);
  });
});
