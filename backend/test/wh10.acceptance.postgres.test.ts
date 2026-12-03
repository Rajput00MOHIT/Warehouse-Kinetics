import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { hashPassword } from '../src/modules/auth/password.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-10 Live Integration & Workflow Acceptance (WH10-F01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let managerUserId: string;
  let pickerUserId: string;
  let warehouseId: string;
  let clientId: string;
  let binId: string;
  let productId: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? managerUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_manager';
    req.principal = {
      userId: actorId,
      roles: [actorRole as 'warehouse_manager'],
      hasGlobalWarehouseAccess: false,
      warehouseIds: [warehouseId],
    };
  };

  async function seedPickedOrder(qty: number): Promise<string> {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id,
         base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at
       ) VALUES ($1, $2, $3, $4, $5, 'unit', 'available', $6, 0, NOW())
       ON CONFLICT (warehouse_id, client_id, product_id, location_id, stock_state, COALESCE(batch_number, ''), COALESCE(serial_number, ''), COALESCE(expiry_date, DATE '9999-12-31'))
       DO UPDATE SET on_hand_qty_base = inventory_balances.on_hand_qty_base + EXCLUDED.on_hand_qty_base`,
      [randomUUID(), warehouseId, clientId, productId, binId, qty],
    );

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: mgrH,
      payload: {
        warehouseId,
        clientId,
        orderReference: `F01-ORD-${randomUUID().slice(0, 8)}`,
        priority: 'normal',
        lines: [{ productId, orderedQty: qty }],
      },
    });
    const order = createRes.json().data.order;
    const conf = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/confirm`,
      headers: mgrH,
      payload: { version: order.version },
    });
    const alloc = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/allocate`,
      headers: mgrH,
      payload: { version: conf.json().data.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/release-to-picking`,
      headers: mgrH,
      payload: { version: alloc.json().data.order.version },
    });

    const matPick = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      headers: mgrH,
      payload: { orderId: order.id },
    });
    let pickTask = matPick.json().data;
    const assignPick = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${pickTask.id}/assign`,
      headers: mgrH,
      payload: { assignToUserId: pickerUserId, version: pickTask.version },
    });
    pickTask = assignPick.json().data;
    const startPick = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${pickTask.id}/start`,
      headers: pkrH,
      payload: { version: pickTask.version },
    });
    pickTask = startPick.json().data;

    for (const line of pickTask.lines) {
      const c = await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${pickTask.id}/confirm-pick`,
        headers: pkrH,
        payload: {
          taskLineId: line.id,
          pickedQtyBase: line.targetBaseQty,
          locationId: line.locationId,
          productId,
          idempotencyKey: `f01p-${randomUUID()}`,
          version: pickTask.version,
        },
      });
      pickTask = c.json().data.task;
    }
    expect(pickTask.status).toBe('completed');
    return order.id;
  }

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
      testPrincipalResolver: resolver,
    });
    await app.ready();

    managerUserId = randomUUID();
    pickerUserId = randomUUID();
    warehouseId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();

    const pwHash = await hashPassword('OpsTestPassword@2026!');
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $2, $3, 'F01 Manager'),
       ($4, $5, $3, 'F01 Picker')`,
      [managerUserId, `f01-mgr-${suffix}@example.com`, pwHash, pickerUserId, `f01-pkr-${suffix}@example.com`],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_manager'), ($2, 'picking_operator')`,
      [managerUserId, pickerUserId],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'F01 Warehouse', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058')`,
      [warehouseId, `WF01-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $3), ($2, $3)`,
      [managerUserId, pickerUserId, warehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'ZF1', 'F01 Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );
    binId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'bin', true, true, 'active')`,
      [binId, warehouseId, zoneId, `F01-B1-${suffix}`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'F01 Client', 'F01 Client', 'active', 'f01@example.com', '100 Main')`,
      [clientId, `CF01-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status) VALUES ($1, $2, $3, 'F01 SKU', 'unit', 'active')`,
      [productId, clientId, `SKUF01-${suffix}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier) VALUES ($1, $2, 'unit', 1)`,
      [randomUUID(), productId],
    );
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('verifies completion guards (unpacked qty & open package), WH-11 readiness, cancel when 0 packed, and DB inventory/audit invariants', async () => {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    // Order 1: Completion guards + DB invariants
    const orderId1 = await seedPickedOrder(4);

    // Snapshot inventory balance & ledger after WH-09 pick_out
    const balBefore = await pool.query<{ on_hand_qty_base: string; reserved_qty_base: string }>(
      `SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2`,
      [warehouseId, productId],
    );
    const ledgerBefore = await pool.query<{ movement_type: string; source_module: string }>(
      `SELECT movement_type, source_module FROM inventory_ledger_entries WHERE warehouse_id = $1`,
      [warehouseId],
    );
    expect(ledgerBefore.rows.every((r) => r.movement_type === 'pick_out' && r.source_module === 'wh09')).toBe(true);

    const mat1 = await app.inject({
      method: 'POST',
      url: '/api/v1/packing/tasks/materialize',
      headers: mgrH,
      payload: { orderId: orderId1 },
    });
    let task = mat1.json().data;
    task = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/packing/tasks/${task.id}/start`,
        headers: pkrH,
        payload: { version: task.version },
      })
    ).json().data;

    const pkg = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/packing/tasks/${task.id}/packages`,
        headers: pkrH,
        payload: { cartonTypeCode: 'CTN-SM', weightKg: 1.2, version: task.version },
      })
    ).json().data;

    // Pack 2 of 4 -> completion rejected (unpacked qty remaining)
    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg.id,
        taskLineId: task.lines[0].id,
        productId,
        packedQtyBase: 2,
        idempotencyKey: `f01-k1-${randomUUID()}`,
        version: task.version,
      },
    });

    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    const incompleteQtyComplete = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/complete`,
      headers: pkrH,
      payload: { version: task.version },
    });
    expect(incompleteQtyComplete.statusCode).toBe(409);

    // Pack remaining 2 of 4, leave package open -> completion rejected (open package)
    await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg.id,
        taskLineId: task.lines[0].id,
        productId,
        packedQtyBase: 2,
        idempotencyKey: `f01-k2-${randomUUID()}`,
        version: task.version,
      },
    });
    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    const openPkgComplete = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/complete`,
      headers: pkrH,
      payload: { version: task.version },
    });
    expect(openPkgComplete.statusCode).toBe(409);

    // Seal package -> complete succeeds -> WH-11 readiness verified
    await app.inject({
      method: 'POST',
      url: `/api/v1/packing/packages/${pkg.id}/seal`,
      headers: pkrH,
      payload: { version: pkg.version },
    });
    const completed = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/complete`,
      headers: pkrH,
      payload: { version: task.version },
    });
    expect(completed.statusCode).toBe(200);
    expect(completed.json().data.status).toBe('packed');

    // Verify DB invariants: zero inventory balance/ledger mutation, audit logs recorded
    const balAfter = await pool.query<{ on_hand_qty_base: string; reserved_qty_base: string }>(
      `SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2`,
      [warehouseId, productId],
    );
    expect(balAfter.rows[0]).toEqual(balBefore.rows[0]);

    const wh10Ledger = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM inventory_ledger_entries WHERE warehouse_id = $1 AND source_module = 'wh10'`,
      [warehouseId],
    );
    expect(wh10Ledger.rows[0]!.cnt).toBe(0);

    const audits = await pool.query<{ action: string; source_system: string }>(
      `SELECT action, source_system FROM audit_logs WHERE warehouse_id = $1 AND source_system = 'wh10'`,
      [warehouseId],
    );
    expect(audits.rows.length).toBeGreaterThanOrEqual(4);

    // Order 2: Cancel succeeds when 0 packed
    const orderId2 = await seedPickedOrder(2);
    const mat2 = await app.inject({
      method: 'POST',
      url: '/api/v1/packing/tasks/materialize',
      headers: mgrH,
      payload: { orderId: orderId2 },
    });
    const task2 = mat2.json().data;
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task2.id}/cancel`,
      headers: mgrH,
      payload: { cancelReason: 'Order cancelled prior to packing', version: task2.version },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().data.status).toBe('cancelled');
  });
});
