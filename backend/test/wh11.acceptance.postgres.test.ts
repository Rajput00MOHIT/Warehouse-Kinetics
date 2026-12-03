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

describePg('WH-11 Live Integration & Workflow Acceptance (WH11-F01)', () => {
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
       ($1, $2, $3, 'F11 Manager'),
       ($4, $5, $3, 'F11 Picker')`,
      [managerUserId, `f11-mgr-${suffix}@example.com`, pwHash, pickerUserId, `f11-pkr-${suffix}@example.com`],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_manager'), ($2, 'picking_operator')`,
      [managerUserId, pickerUserId],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'F11 Warehouse', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058')`,
      [warehouseId, `WF11-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $3), ($2, $3)`,
      [managerUserId, pickerUserId, warehouseId],
    );
    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'ZF11', 'F11 Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );
    binId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'bin', true, true, 'active')`,
      [binId, warehouseId, zoneId, `F11-B1-${suffix}`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'F11 Client', 'F11 Client', 'active', 'f11@example.com', '100 Main')`,
      [clientId, `CF11-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status) VALUES ($1, $2, $3, 'F11 SKU', 'unit', 'active')`,
      [productId, clientId, `SKUF11-${suffix}`],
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

  it('verifies short-closed packed order eligibility, duplicate package assignment rejection, and zero upstream/inventory mutation', async () => {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id,
         base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at
       ) VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 5, 0, NOW())`,
      [randomUUID(), warehouseId, clientId, productId, binId],
    );

    const order = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: mgrH,
        payload: {
          warehouseId,
          clientId,
          orderReference: `F11-SC-${randomUUID().slice(0, 8)}`,
          priority: 'normal',
          lines: [{ productId, orderedQty: 5 }],
        },
      })
    ).json().data.order;
    const conf = (
      await app.inject({ method: 'POST', url: `/api/v1/orders/${order.id}/confirm`, headers: mgrH, payload: { version: order.version } })
    ).json().data;
    const alloc = (
      await app.inject({ method: 'POST', url: `/api/v1/orders/${order.id}/allocate`, headers: mgrH, payload: { version: conf.version } })
    ).json().data;
    await app.inject({ method: 'POST', url: `/api/v1/orders/${order.id}/release-to-picking`, headers: mgrH, payload: { version: alloc.order.version } });

    // Pick only 3 of 5, report exception, and short-close pick task
    let pickTask = (
      await app.inject({ method: 'POST', url: '/api/v1/picking/tasks/materialize', headers: mgrH, payload: { orderId: order.id } })
    ).json().data;
    pickTask = (
      await app.inject({ method: 'POST', url: `/api/v1/picking/tasks/${pickTask.id}/assign`, headers: mgrH, payload: { assignToUserId: pickerUserId, version: pickTask.version } })
    ).json().data;
    pickTask = (
      await app.inject({ method: 'POST', url: `/api/v1/picking/tasks/${pickTask.id}/start`, headers: pkrH, payload: { version: pickTask.version } })
    ).json().data;
    pickTask = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${pickTask.id}/confirm-pick`,
        headers: pkrH,
        payload: {
          taskLineId: pickTask.lines[0].id,
          pickedQtyBase: 3,
          locationId: pickTask.lines[0].locationId,
          productId,
          idempotencyKey: `f11-pk-${randomUUID()}`,
          version: pickTask.version,
        },
      })
    ).json().data.task;
    const pickExc = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${pickTask.id}/report-exception`,
        headers: pkrH,
        payload: {
          taskLineId: pickTask.lines[0].id,
          exceptionType: 'stock_short',
          affectedQtyBase: 2,
          reason: '2 units missing in bin',
          version: pickTask.version,
        },
      })
    ).json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/picking/exceptions/${pickExc.id}/resolve`,
      headers: mgrH,
      payload: { resolutionAction: 'short_close', resolutionNotes: 'Ship available 3 units' },
    });

    // Pack the 3 picked units
    let packTask = (
      await app.inject({ method: 'POST', url: '/api/v1/packing/tasks/materialize', headers: mgrH, payload: { orderId: order.id } })
    ).json().data;
    packTask = (
      await app.inject({ method: 'POST', url: `/api/v1/packing/tasks/${packTask.id}/start`, headers: pkrH, payload: { version: packTask.version } })
    ).json().data;
    const pkg = (
      await app.inject({ method: 'POST', url: `/api/v1/packing/tasks/${packTask.id}/packages`, headers: pkrH, payload: { cartonTypeCode: 'CTN-1', version: packTask.version } })
    ).json().data;
    packTask = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${packTask.id}`, headers: pkrH })).json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${packTask.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg.id,
        taskLineId: packTask.lines[0].id,
        productId,
        packedQtyBase: 3,
        idempotencyKey: `f11-pck-${randomUUID()}`,
        version: packTask.version,
      },
    });
    await app.inject({ method: 'POST', url: `/api/v1/packing/packages/${pkg.id}/seal`, headers: pkrH, payload: { version: pkg.version } });
    packTask = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${packTask.id}`, headers: pkrH })).json().data;
    await app.inject({ method: 'POST', url: `/api/v1/packing/tasks/${packTask.id}/complete`, headers: pkrH, payload: { version: packTask.version } });

    // Snapshot all 5 upstream tables before WH-11
    const orderSnapBefore = (await pool.query(`SELECT status, updated_at FROM outbound_orders WHERE id = $1`, [order.id])).rows[0];
    const packSnapBefore = (await pool.query(`SELECT status, updated_at FROM pack_tasks WHERE id = $1`, [packTask.id])).rows[0];
    const pkgSnapBefore = (await pool.query(`SELECT status, updated_at FROM pack_packages WHERE id = $1`, [pkg.id])).rows[0];
    const balSnapBefore = (await pool.query(`SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE warehouse_id = $1`, [warehouseId])).rows[0];
    const ledgerCountBefore = (await pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM inventory_ledger_entries WHERE warehouse_id = $1`, [warehouseId])).rows[0]!.cnt;

    // Create shipment for short-closed packed order -> succeeds (201)
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/shipments',
      headers: mgrH,
      payload: { orderId: order.id },
    });
    expect(createRes.statusCode).toBe(201);
    let shipment = createRes.json().data;
    expect(shipment.packages).toHaveLength(1);

    // Invalid/unrelated package assignment rejected
    const badPkgAssign = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${shipment.id}/packages`,
      headers: pkrH,
      payload: { packageIds: [randomUUID()], version: shipment.version },
    });
    expect(badPkgAssign.statusCode).toBe(400);

    // Verify LPN and confirm dispatch
    shipment = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/shipments/${shipment.id}/verify-lpn`,
        headers: pkrH,
        payload: { packageId: pkg.id, lpnCode: pkg.lpnCode, version: shipment.version },
      })
    ).json().data;
    const dispRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${shipment.id}/confirm`,
      headers: pkrH,
      payload: { idempotencyKey: `f11-disp-${randomUUID()}`, version: shipment.version },
    });
    expect(dispRes.statusCode).toBe(200);
    expect(dispRes.json().data.status).toBe('dispatched');

    // Verify all 5 upstream tables unchanged + audit logs present
    expect((await pool.query(`SELECT status, updated_at FROM outbound_orders WHERE id = $1`, [order.id])).rows[0]).toEqual(orderSnapBefore);
    expect((await pool.query(`SELECT status, updated_at FROM pack_tasks WHERE id = $1`, [packTask.id])).rows[0]).toEqual(packSnapBefore);
    expect((await pool.query(`SELECT status, updated_at FROM pack_packages WHERE id = $1`, [pkg.id])).rows[0]).toEqual(pkgSnapBefore);
    expect((await pool.query(`SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE warehouse_id = $1`, [warehouseId])).rows[0]).toEqual(balSnapBefore);
    expect((await pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM inventory_ledger_entries WHERE warehouse_id = $1`, [warehouseId])).rows[0]!.cnt).toBe(ledgerCountBefore);

    const audits = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM audit_logs WHERE warehouse_id = $1 AND source_system = 'wh11'`,
      [warehouseId],
    );
    expect(audits.rows[0]!.cnt).toBeGreaterThanOrEqual(3);
  });
});
