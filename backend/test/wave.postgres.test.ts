import type { Role } from '@ops/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WMS-WAVE01: Wave Management & Batch/Cluster Picking Live PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let pickerUserId: string;
  let viewerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let zoneId: string;
  let locationId: string;
  let productId: string;
  let order1Id: string;
  let order2Id: string;
  let draftOrderId: string;
  let waveId: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? adminUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    const global = req.headers['x-global-warehouse-access'] !== 'false';
    const whHeader = req.headers['x-warehouse-ids'] as string | undefined;
    req.principal = {
      userId: actorId,
      roles: [actorRole as Role],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader ? whHeader.split(',') : [warehouseId],
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL!, NODE_ENV: 'test' });
    await runMigrations(pool);

    adminUserId = randomUUID();
    pickerUserId = randomUUID();
    viewerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    zoneId = randomUUID();
    locationId = randomUUID();
    productId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
         ($1, $2, 'hash', 'Wave Admin', true, true),
         ($3, $4, 'hash', 'Wave Picker', true, false),
         ($5, $6, 'hash', 'Wave Viewer', true, false)`,
      [
        adminUserId, `wav-adm-${suffix}@ops.local`,
        pickerUserId, `wav-pkr-${suffix}@ops.local`,
        viewerUserId, `wav-vw-${suffix}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES ($1, 'warehouse_admin'), ($2, 'picking_operator'), ($3, 'viewer')`,
      [adminUserId, pickerUserId, viewerUserId],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES
         ($1, $2, 'Wave WH 1', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Wave St', 'Bengaluru', 'KA', '560001', 'IN', 4),
         ($3, $4, 'Wave WH 2', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Wave St', 'Delhi', 'DL', '110001', 'IN', 4)`,
      [warehouseId, `WW1-${suffix}`, otherWarehouseId, `WW2-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'Wave Client', 'Wave Client', 'active', 'wave@ops.local', '1 St')`,
      [clientId, `WCL-${suffix}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1, $2, $3, 'shared_allowed', true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, 'Wave Storage', 'ambient', 'general', 'active')`,
      [zoneId, warehouseId, `WZN-${suffix}`],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $5, 'bin', 'storage', true, 'active')`,
      [locationId, warehouseId, zoneId, `A01-W01-${suffix}`, `LOC:WW1-${suffix}:A01-W01-${suffix}`],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, 'Wave Test SKU', 'unit', 'ambient', 'non_hazardous', 'active')`,
      [productId, clientId, `SKU-WAV-${suffix}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1.0, true)`,
      [randomUUID(), productId],
    );

    // Seed 20 available units at locationId in WH-06 inventory_balances
    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id, stock_state,
         base_uom, on_hand_qty_base, reserved_qty_base
       ) VALUES ($1, $2, $3, $4, $5, 'available', 'unit', 20, 0)`,
      [randomUUID(), warehouseId, clientId, productId, locationId],
    );

    app = await buildApp({ pool, testPrincipalResolver: resolver });

    const admH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const createOrd = async (ref: string, qty: number) => {
      const o = (
        await app.inject({
          method: 'POST',
          url: '/api/v1/orders',
          headers: admH,
          payload: {
            warehouseId,
            clientId,
            orderReference: ref,
            priority: 'high',
            lines: [{ productId, orderedQty: qty }],
          },
        })
      ).json().data.order;
      return o;
    };

    const o1 = await createOrd(`WAV-ORD1-${suffix}`, 3);
    const o2 = await createOrd(`WAV-ORD2-${suffix}`, 4);
    const o3 = await createOrd(`WAV-ORD3-${suffix}`, 1);
    order1Id = o1.id;
    order2Id = o2.id;
    draftOrderId = o3.id;

    for (const o of [o1, o2]) {
      const c = (
        await app.inject({
          method: 'POST',
          url: `/api/v1/orders/${o.id}/confirm`,
          headers: admH,
          payload: { version: o.version },
        })
      ).json().data;
      const a = (
        await app.inject({
          method: 'POST',
          url: `/api/v1/orders/${o.id}/allocate`,
          headers: admH,
          payload: { version: c.version },
        })
      ).json().data;
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${o.id}/release-to-picking`,
        headers: admH,
        payload: { version: a.order.version },
      });
    }
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('rejects wave creation for viewer role (403) and for non-released draft order (409)', async () => {
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/waves',
      headers: { 'x-actor-id': viewerUserId, 'x-actor-role': 'viewer' },
      payload: {
        warehouseId,
        waveType: 'cluster',
        orders: [{ orderId: order1Id, toteCode: 'TOTE-01' }],
      },
    });
    expect(blocked.statusCode).toBe(403);

    const draftErr = await app.inject({
      method: 'POST',
      url: '/api/v1/waves',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId,
        waveType: 'batch',
        orders: [{ orderId: draftOrderId }],
      },
    });
    expect(draftErr.statusCode).toBe(409);
  });

  it('creates a cluster wave, prevents duplicate active wave membership (409), and releases into WH-09 tasks', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/waves',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId,
        waveType: 'cluster',
        priority: 'high',
        notes: 'Afternoon courier cutoff',
        orders: [
          { orderId: order1Id, toteCode: 'TOTE-01' },
          { orderId: order2Id, toteCode: 'TOTE-02' },
        ],
      },
    });
    expect(res.statusCode).toBe(201);
    const wave = res.json().data;
    waveId = wave.id;
    expect(wave.status).toBe('draft');
    expect(wave.orders.length).toBe(2);

    // Duplicate order in another wave returns 409
    const dup = await app.inject({
      method: 'POST',
      url: '/api/v1/waves',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId,
        waveType: 'batch',
        orders: [{ orderId: order1Id }],
      },
    });
    expect(dup.statusCode).toBe(409);

    // Release wave -> materializes WH-09 pick_tasks and aggregates 3 + 4 = 7 units into 1 consolidated line
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${waveId}/release`,
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
    });
    expect(rel.statusCode).toBe(200);
    const relWave = rel.json().data;
    expect(relWave.status).toBe('released');
    expect(relWave.consolidatedLines.length).toBe(1);
    expect(relWave.consolidatedLines[0].totalRequiredQty).toBe(7);
    expect(relWave.consolidatedLines[0].allocations.length).toBe(2);
  });

  it('executes consolidated batch pick via authoritative Wh09Service, decrements WH-06 inventory, and completes wave', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${waveId}/confirm-pick`,
      headers: { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' },
      payload: {
        locationId,
        productId,
        pickedQtyBase: 7,
        idempotencyKey: `wpick-${suffix}`,
      },
    });
    expect(res.statusCode).toBe(200);
    const completedWave = res.json().data;
    expect(completedWave.status).toBe('completed');
    expect(completedWave.consolidatedLines[0].remainingQty).toBe(0);

    // Verify WH-06 balance decremented from 20 -> 13 and reserved_qty_base is 0
    const bal = await pool.query(
      `SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE location_id = $1 AND product_id = $2`,
      [locationId, productId],
    );
    expect(Number(bal.rows[0].on_hand_qty_base)).toBe(13);
    expect(Number(bal.rows[0].reserved_qty_base)).toBe(0);

    // Verify both WH-09 pick tasks transitioned to 'completed'
    const taskRes = await pool.query(
      `SELECT status FROM pick_tasks WHERE wave_id = $1`,
      [waveId],
    );
    expect(taskRes.rows.length).toBe(2);
    expect(taskRes.rows.every((r) => r.status === 'completed')).toBe(true);
  });

  it('enforces warehouse isolation on wave access (403)', async () => {
    const iso = await app.inject({
      method: 'GET',
      url: `/api/v1/waves/${waveId}`,
      headers: {
        'x-actor-id': pickerUserId,
        'x-actor-role': 'picking_operator',
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': otherWarehouseId,
      },
    });
    expect(iso.statusCode).toBe(403);
  });

  it('P6-01, P6-02, P6-03, P6-08: excludes short-closed lines, rolls back failed batch pick atomically, and blocks cancelled wave actions', async () => {
    const adminH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const pickH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    // Create 2 released orders (3 + 4 units)
    const mkReleasedOrder = async (qty: number) => {
      const created = (
        await app.inject({
          method: 'POST',
          url: '/api/v1/orders',
          headers: adminH,
          payload: {
            warehouseId,
            clientId,
            orderReference: `REF-P6-${qty}-${randomUUID().slice(0, 6)}`,
            lines: [{ productId, orderedQty: qty }],
          },
        })
      ).json().data;
      const conf = (
        await app.inject({
          method: 'POST',
          url: `/api/v1/orders/${created.order.id}/confirm`,
          headers: adminH,
          payload: { version: created.order.version },
        })
      ).json().data;
      const alloc = (
        await app.inject({
          method: 'POST',
          url: `/api/v1/orders/${created.order.id}/allocate`,
          headers: adminH,
          payload: { version: conf.version },
        })
      ).json().data.order;
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${created.order.id}/release-to-picking`,
        headers: adminH,
        payload: { version: alloc.version },
      });
      return created.order.id as string;
    };

    const ordA = await mkReleasedOrder(3);
    const ordB = await mkReleasedOrder(4);

    // P6-03 & P6-08: Cancelled wave cannot be cancelled twice (409) or assigned (409)
    const draftWave = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/waves',
        headers: adminH,
        payload: { warehouseId, waveType: 'cluster', orders: [{ orderId: ordA }] },
      })
    ).json().data;
    const cancel1 = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${draftWave.id}/cancel`,
      headers: adminH,
      payload: { reason: 'P6-08 test' },
    });
    expect(cancel1.statusCode).toBe(200);

    const cancel2 = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${draftWave.id}/cancel`,
      headers: adminH,
      payload: { reason: 'Duplicate cancel' },
    });
    expect(cancel2.statusCode).toBe(409);

    const assignCancelled = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${draftWave.id}/assign`,
      headers: adminH,
      payload: { assignToUserId: pickerUserId },
    });
    expect(assignCancelled.statusCode).toBe(409);

    // Now create wave with ordA (3) + ordB (4) and release it
    const w2 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/waves',
        headers: adminH,
        payload: { warehouseId, waveType: 'cluster', orders: [{ orderId: ordA }, { orderId: ordB }] },
      })
    ).json().data;
    const relW2 = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${w2.id}/release`,
      headers: adminH,
      payload: {},
    });
    expect(relW2.statusCode).toBe(200);

    // P6-01: Short-close ordA's pick_task_lines -> wave remainingQty must drop from 7 to 4
    const pwoRows = await pool.query<{ order_id: string; pick_task_id: string }>(
      `SELECT order_id, pick_task_id FROM pick_wave_orders WHERE wave_id = $1 AND is_active = true`,
      [w2.id],
    );
    const taskAId = pwoRows.rows.find((r) => r.order_id === ordA)!.pick_task_id;
    const taskBId = pwoRows.rows.find((r) => r.order_id === ordB)!.pick_task_id;

    await pool.query(`UPDATE pick_task_lines SET status = 'short_closed' WHERE task_id = $1`, [taskAId]);

    const detailAfterShort = await app.inject({
      method: 'GET',
      url: `/api/v1/waves/${w2.id}`,
      headers: adminH,
    });
    expect(detailAfterShort.json().data.consolidatedLines[0].remainingQty).toBe(4);

    // P6-02: Re-open taskAId, assign taskBId to adminUserId so pickerUserId fails 403 on taskBId -> whole batch pick must roll back!
    await pool.query(`UPDATE pick_task_lines SET status = 'pending' WHERE task_id = $1`, [taskAId]);
    await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${taskBId}/assign`,
      headers: adminH,
      payload: { assignToUserId: adminUserId, version: 1 },
    });

    const balBefore = await pool.query(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE location_id = $1 AND product_id = $2`,
      [locationId, productId],
    );
    const onHandBefore = Number(balBefore.rows[0].on_hand_qty_base);

    const failBatch = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${w2.id}/confirm-pick`,
      headers: pickH,
      payload: {
        locationId,
        productId,
        pickedQtyBase: 7,
        idempotencyKey: `p602-fail-${Date.now()}`,
      },
    });
    expect(failBatch.statusCode).toBe(403);

    const balAfter = await pool.query(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE location_id = $1 AND product_id = $2`,
      [locationId, productId],
    );
    expect(Number(balAfter.rows[0].on_hand_qty_base)).toBe(onHandBefore);
  });
});
