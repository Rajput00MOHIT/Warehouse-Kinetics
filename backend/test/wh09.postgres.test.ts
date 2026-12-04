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

describePg('WH-09 Live PostgreSQL HTTP Integration (M09-D01-E)', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let sessionApp: FastifyInstance;

  let managerUserId: string;
  let pickerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let binAId: string;
  let binBId: string;
  let productId: string;

  const suffix = String(Date.now()).slice(-6);
  const managerEmail = `wh09-http-mgr-${suffix}@example.com`;
  const testPassword = 'OpsTestPassword@2026!';

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? managerUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_manager';
    const global = req.headers['x-global-warehouse-access'] === 'true';
    const whHeader = (req.headers['x-warehouse-ids'] as string | undefined) ?? warehouseId;
    req.principal = {
      userId: actorId,
      roles: [actorRole as 'warehouse_manager'],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader.split(',').filter(Boolean),
    };
  };

  async function seedAndReleaseOrder(qtyA: number, qtyB: number): Promise<string> {
    const h = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };

    for (const [locId, qty] of [
      [binAId, qtyA],
      [binBId, qtyB],
    ] as const) {
      await pool.query(
        `INSERT INTO inventory_balances (
           id, warehouse_id, client_id, product_id, location_id,
           base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at
         ) VALUES ($1, $2, $3, $4, $5, 'unit', 'available', $6, 0, NOW())
         ON CONFLICT (warehouse_id, client_id, product_id, location_id, stock_state, COALESCE(batch_number, ''), COALESCE(serial_number, ''), COALESCE(expiry_date, DATE '9999-12-31'))
         DO UPDATE SET on_hand_qty_base = inventory_balances.on_hand_qty_base + EXCLUDED.on_hand_qty_base`,
        [randomUUID(), warehouseId, clientId, productId, locId, qty],
      );
    }

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: h,
      payload: {
        warehouseId,
        clientId,
        orderReference: `W9-ORD-${randomUUID().slice(0, 8)}`,
        priority: 'high',
        lines: [{ productId, orderedQty: qtyA + qtyB }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const order = createRes.json().data.order;

    const confRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/confirm`,
      headers: h,
      payload: { version: order.version },
    });
    expect(confRes.statusCode).toBe(200);

    const allocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/allocate`,
      headers: h,
      payload: { version: confRes.json().data.version },
    });
    expect(allocRes.statusCode).toBe(200);

    const relRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/release-to-picking`,
      headers: h,
      payload: { version: allocRes.json().data.order.version },
    });
    expect(relRes.statusCode).toBe(200);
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

    sessionApp = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
    });
    await sessionApp.ready();

    managerUserId = randomUUID();
    pickerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $2, $3, 'WH09 HTTP Manager'),
       ($4, $5, $3, 'WH09 HTTP Picker')`,
      [
        managerUserId,
        managerEmail,
        await hashPassword(testPassword),
        pickerUserId,
        `wh09-http-pkr-${suffix}@example.com`,
      ],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_manager'), ($2, 'picking_operator')`,
      [managerUserId, pickerUserId],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'WH09 HTTP Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
              ($3, $4, 'WH09 HTTP Other', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `W9H1-${suffix}`, otherWarehouseId, `W9H2-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $3), ($2, $3)`,
      [managerUserId, pickerUserId, warehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'Z9', 'Pick Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );

    binAId = randomUUID();
    binBId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_picking_eligible, status)
       VALUES
       ($1, $3, $4, $5, $5, $5, 'bin', true, true, 'active'),
       ($2, $3, $4, $6, $6, $6, 'bin', true, true, 'active')`,
      [binAId, binBId, warehouseId, zoneId, `A01-H01-${suffix}`, `B01-H01-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'WH09 HTTP Client', 'WH09 HTTP Client', 'active', 'c9h@example.com', '100 Main')`,
      [clientId, `C9H-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status) VALUES ($1, $2, $3, 'WH09 HTTP SKU', 'unit', 'active')`,
      [productId, clientId, `SKU9H-${suffix}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier) VALUES ($1, $2, 'unit', 1)`,
      [randomUUID(), productId],
    );
  });

  afterAll(async () => {
    await app?.close();
    await sessionApp?.close();
    await pool?.end();
  });

  it('executes full WH-08 -> WH-09 HTTP-to-PostgreSQL lifecycle with 5-way commit, idempotency, and immutability', async () => {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    const orderId = await seedAndReleaseOrder(5, 3);

    // 1. Materialize (201) + replay (200)
    const mat1 = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      headers: mgrH,
      payload: { orderId },
    });
    expect([200, 201]).toContain(mat1.statusCode);
    const task = mat1.json().data;
    expect(task.lines).toHaveLength(2);
    expect(task.lines[0].locationId).toBe(binAId);
    expect(task.lines[1].locationId).toBe(binBId);

    const matReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      headers: mgrH,
      payload: { orderId },
    });
    expect(matReplay.statusCode).toBe(200);
    expect(matReplay.json().data.idempotentReplay).toBe(true);

    // 2. List tasks & operators
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/tasks?warehouseId=${warehouseId}&orderId=${orderId}`,
      headers: pkrH,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().data.items).toHaveLength(1);

    const opsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/operators?warehouseId=${warehouseId}`,
      headers: mgrH,
    });
    expect(opsRes.statusCode).toBe(200);
    expect(opsRes.json().data.items.some((u: { id: string }) => u.id === pickerUserId)).toBe(true);

    // 3. Assign -> Start
    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${task.id}/assign`,
      headers: mgrH,
      payload: { assignToUserId: pickerUserId, version: task.version },
    });
    expect(assignRes.statusCode).toBe(200);

    const startRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${task.id}/start`,
      headers: pkrH,
      payload: { version: assignRes.json().data.version },
    });
    expect(startRes.statusCode).toBe(200);
    const started = startRes.json().data;

    // 4. Partial pick (2 of 5 on bin A) with 83-char frontend-style key -> 201, replay -> 200, conflict -> 409
    const key1 = `wh09-pick-${randomUUID()}-${randomUUID()}`;
    const p1 = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${task.id}/confirm-pick`,
      headers: pkrH,
      payload: {
        taskLineId: started.lines[0].id,
        pickedQtyBase: 2,
        locationId: binAId,
        productId,
        idempotencyKey: key1,
        version: started.version,
      },
    });
    expect(p1.statusCode).toBe(201);
    const exec1 = p1.json().data.execution;

    const p1Replay = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${task.id}/confirm-pick`,
      headers: pkrH,
      payload: {
        taskLineId: started.lines[0].id,
        pickedQtyBase: 2,
        locationId: binAId,
        productId,
        idempotencyKey: key1,
        version: started.version,
      },
    });
    expect(p1Replay.statusCode).toBe(200);
    expect(p1Replay.json().data.execution.id).toBe(exec1.id);

    const p1Conflict = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${task.id}/confirm-pick`,
      headers: pkrH,
      payload: {
        taskLineId: started.lines[0].id,
        pickedQtyBase: 3,
        locationId: binAId,
        productId,
        idempotencyKey: key1,
        version: started.version,
      },
    });
    expect(p1Conflict.statusCode).toBe(409);

    // 5. Complete remaining picks -> task completed
    const p2 = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${task.id}/confirm-pick`,
      headers: pkrH,
      payload: {
        taskLineId: started.lines[0].id,
        pickedQtyBase: 3,
        locationId: binAId,
        productId,
        idempotencyKey: `http-pick-${randomUUID()}`,
        version: p1.json().data.task.version,
      },
    });
    expect(p2.statusCode).toBe(201);

    const p3 = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${task.id}/confirm-pick`,
      headers: pkrH,
      payload: {
        taskLineId: started.lines[1].id,
        pickedQtyBase: 3,
        locationId: binBId,
        productId,
        idempotencyKey: `http-pick-${randomUUID()}`,
        version: p2.json().data.task.version,
      },
    });
    expect(p3.statusCode).toBe(201);
    expect(p3.json().data.task.status).toBe('completed');

    // 6. Verify executions endpoint & DB immutability triggers
    const execList = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/executions?taskId=${task.id}`,
      headers: pkrH,
    });
    expect(execList.statusCode).toBe(200);
    expect(execList.json().data.items).toHaveLength(3);

    await expect(
      pool.query(`UPDATE pick_executions SET picked_qty_base = 99 WHERE id = $1`, [exec1.id]),
    ).rejects.toThrow(/immutable/i);

    await expect(
      pool.query(`UPDATE pick_tasks SET priority = 'normal' WHERE id = $1`, [task.id]),
    ).rejects.toThrow(/immutable/i);
  });

  it('executes HTTP exception reporting, non-self short_close, and cancellation rules', async () => {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    // Cancel eligible task (0 picks)
    const o1 = await seedAndReleaseOrder(2, 1);
    const t1 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/picking/tasks/materialize',
        headers: mgrH,
        payload: { orderId: o1 },
      })
    ).json().data;
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${t1.id}/cancel`,
      headers: mgrH,
      payload: { cancelReason: 'Cancelled via HTTP test', version: t1.version },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().data.status).toBe('cancelled');

    // Short-close via exception
    const o2 = await seedAndReleaseOrder(4, 2);
    const t2 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/picking/tasks/materialize',
        headers: mgrH,
        payload: { orderId: o2 },
      })
    ).json().data;

    const claimRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${t2.id}/claim`,
      headers: pkrH,
      payload: { version: t2.version },
    });
    expect(claimRes.statusCode).toBe(200);

    const startRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${t2.id}/start`,
      headers: pkrH,
      payload: { version: claimRes.json().data.version },
    });
    expect(startRes.statusCode).toBe(200);
    const started = startRes.json().data;

    const excRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${t2.id}/report-exception`,
      headers: pkrH,
      payload: {
        taskLineId: started.lines[0].id,
        exceptionType: 'stock_short',
        affectedQtyBase: 4,
        reason: 'Bin empty during HTTP test',
        version: started.version,
      },
    });
    expect(excRes.statusCode).toBe(201);
    const exc = excRes.json().data;

    const excList = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/exceptions?taskId=${t2.id}`,
      headers: mgrH,
    });
    expect(excList.statusCode).toBe(200);
    expect(excList.json().data.items).toHaveLength(1);

    const resolveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/exceptions/${exc.id}/resolve`,
      headers: mgrH,
      payload: {
        resolutionAction: 'short_close',
        resolutionNotes: 'Short-closed via HTTP test',
      },
    });
    expect(resolveRes.statusCode).toBe(200);
    expect(resolveRes.json().data.exception.resolutionStatus).toBe('short_closed');
  });

  it('enforces real cookie + CSRF session authentication on WH-09 endpoints', async () => {
    const loginRes = await sessionApp.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: managerEmail, password: testPassword },
    });
    expect(loginRes.statusCode).toBe(200);
    const csrfToken = loginRes.json().data.csrfToken as string;
    const cookieHeader = loginRes.cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    // Missing CSRF rejected on mutation (403)
    const noCsrf = await sessionApp.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      headers: { cookie: cookieHeader },
      payload: { orderId: randomUUID() },
    });
    expect(noCsrf.statusCode).toBe(403);

    // Valid cookie + CSRF reaches service (404 for unknown order)
    const withCsrf = await sessionApp.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
      payload: { orderId: randomUUID() },
    });
    expect(withCsrf.statusCode).toBe(404);
  });
});
