import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Task #48 (Backlog 09 · R05/DM-08): Order Promise & Release Optimization PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const userId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const zoneId = randomUUID();
  const locId = randomUUID();
  const productId = randomUUID();
  const dummyOrderId = randomUUID();

  let currentWarehouseAccess: string[] = [];
  let hasGlobalAccess = true;
  let currentRoles: string[] = ['warehouse_admin', 'warehouse_manager'];

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId,
      email: 'orderpromise@ops.local',
      fullName: 'Order Promise Manager',
      roles: currentRoles,
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'op-session',
      csrfToken: 'op-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'OP Manager', true, true)`,
      [userId, `op-${userId.slice(0, 6)}@ops.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'OP WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'New York', 'NY', '10001', 'America/New_York', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78701', 'America/Chicago', 'active')`,
      [whId, `OP-${whId.slice(0, 6)}`, whOtherId, `OPO-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'OP Client', 'OP Client', 'bill@op.local', '100 Way', 'active')`,
      [clientId, `OPC-${clientId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, whId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'AMB', 'Ambient', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, whId],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, 'OP-01', 'B-OP-01', 'Q-OP-01', 'bin', 'storage', true, 'active')`,
      [locId, whId, zoneId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, track_expiry, shelf_life_days, min_remaining_shelf_life_days, picking_rule, status)
       VALUES ($1, $2, $3, 'Shelf Life SKU', 'unit', true, 180, 10, 'FEFO', 'active')`,
      [productId, clientId, `SKU-OP-${productId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [randomUUID(), productId],
    );

    const now = new Date();
    const pastDate = new Date(now.getTime() - 10 * 86_400_000).toISOString().slice(0, 10);
    const shortDate = new Date(now.getTime() + 20 * 86_400_000).toISOString().slice(0, 10);
    const goodDate = new Date(now.getTime() + 120 * 86_400_000).toISOString().slice(0, 10);

    // Mixed lots: 5 expired, 10 below 60d MRSL, 5 missing expiry, 15 eligible
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, on_hand_qty_base, reserved_qty_base, stock_state, batch_number, expiry_date)
       VALUES ($1, $2, $3, $4, $5, 'unit', 5, 0, 'available', 'LOT-EXP', $6),
              ($7, $2, $3, $4, $5, 'unit', 10, 0, 'available', 'LOT-SHORT', $8),
              ($9, $2, $3, $4, $5, 'unit', 5, 0, 'available', 'LOT-NOEXP', NULL),
              ($10, $2, $3, $4, $5, 'unit', 15, 0, 'available', 'LOT-GOOD', $11)`,
      [
        randomUUID(),
        whId,
        clientId,
        productId,
        locId,
        pastDate,
        randomUUID(),
        shortDate,
        randomUUID(),
        randomUUID(),
        goodDate,
      ],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('evaluates client shelf-life rules, classifies mixed lots, and detects missed cutoff priority', async () => {
    // Configure client MRSL: 60 days
    const ruleRes = await app.inject({
      method: 'POST',
      url: '/api/v1/order-promise/shelf-life-rules',
      payload: {
        warehouseId: whId,
        clientId,
        minRemainingShelfLifeDays: 60,
        allowMissingExpiry: false,
        allowOverride: true,
      },
    });
    expect(ruleRes.statusCode).toBe(201);

    // Create WH-08 order for 20 units (only 15 eligible -> blocked_shelf_life)
    const ord1Id = randomUUID();
    const line1Id = randomUUID();
    await pool.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, allow_partial_allocation, cutoff_at, created_by)
       VALUES ($1, $2, $3, $4, $5, 'confirmed', 'normal', false, CURRENT_TIMESTAMP - INTERVAL '1 hour', $6)`,
      [ord1Id, `ORD-OP1-${ord1Id.slice(0, 6)}`, `REF-OP1-${ord1Id.slice(0, 6)}`, whId, clientId, userId],
    );
    await pool.query(
      `INSERT INTO outbound_order_lines (id, order_id, line_number, warehouse_id, client_id, product_id, ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty)
       VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, 20, 20)`,
      [line1Id, ord1Id, whId, clientId, productId],
    );

    const eval1 = await app.inject({
      method: 'POST',
      url: `/api/v1/order-promise/orders/${ord1Id}/evaluate`,
      payload: {},
    });
    expect(eval1.statusCode).toBe(201);
    const e1 = eval1.json().data;
    expect(e1.promiseStatus).toBe('blocked_shelf_life');
    expect(e1.shelfLifePassed).toBe(false);
    expect(e1.cutoffStatus).toBe('missed');
    expect(e1.totalEligibleQty).toBe(15);
    expect(e1.lineEvaluations[0].expiredQty).toBe(5);
    expect(e1.lineEvaluations[0].belowShelfLifeQty).toBe(10);
    expect(e1.lineEvaluations[0].missingExpiryQty).toBe(5);
  });

  it('throttles release on capacity exhaustion, re-evaluates after capacity frees, and prevents duplicate release', async () => {
    // Configure release policy: maxActivePickTasks = 1
    const polRes = await app.inject({
      method: 'POST',
      url: '/api/v1/order-promise/release-policies',
      payload: {
        warehouseId: whId,
        policyName: 'Strict Pick Cap',
        cutoffTimeLocal: '16:00',
        maxActivePickTasks: 1,
        allowUrgentBypassCapacity: false,
      },
    });
    expect(polRes.statusCode).toBe(201);

    // Create dummy order + 1 active pick task to saturate capacity
    await pool.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, released_by, released_at, created_by)
       VALUES ($1, $2, $3, $4, $5, 'released_to_picking', 'normal', $6, CURRENT_TIMESTAMP, $6)`,
      [dummyOrderId, `ORD-DUM-${dummyOrderId.slice(0, 6)}`, `REF-DUM-${dummyOrderId.slice(0, 6)}`, whId, clientId, userId],
    );
    const pickTaskId = randomUUID();
    await pool.query(
      `INSERT INTO pick_tasks (id, task_number, warehouse_id, client_id, order_id, status, created_by)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6)`,
      [pickTaskId, `PCK-OP-${pickTaskId.slice(0, 6)}`, whId, clientId, dummyOrderId, userId],
    );

    // Create eligible order via WH-08 allocateOrder (10 units <= 15 eligible)
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        warehouseId: whId,
        clientId,
        orderReference: `OP-REL-${randomUUID().slice(0, 6)}`,
        priority: 'high',
        lines: [{ productId, orderedUomCode: 'unit', orderedQty: 10 }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const ord2Id = createRes.json().data.order.id;
    let ver = createRes.json().data.order.version;

    const confRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ord2Id}/confirm`,
      payload: { version: ver },
    });
    expect(confRes.statusCode).toBe(200);
    ver = confRes.json().data.version;

    const allocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ord2Id}/allocate`,
      payload: { version: ver },
    });
    expect(allocRes.statusCode).toBe(200);

    // Attempt throttled release while capacity is exhausted -> deferred_capacity
    const relDeferred = await app.inject({
      method: 'POST',
      url: `/api/v1/order-promise/orders/${ord2Id}/release`,
      payload: {},
    });
    expect(relDeferred.statusCode).toBe(200);
    expect(relDeferred.json().data.released).toBe(false);
    expect(relDeferred.json().data.decision.decision).toBe('deferred_capacity');

    // Complete active pick task to free capacity
    await pool.query(
      `UPDATE pick_tasks SET status = 'completed', completed_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [pickTaskId],
    );

    // Re-evaluate deferred orders -> readyCount = 1
    const reEvalRes = await app.inject({
      method: 'POST',
      url: '/api/v1/order-promise/re-evaluate',
      payload: { warehouseId: whId },
    });
    expect(reEvalRes.statusCode).toBe(200);
    expect(reEvalRes.json().data.readyCount).toBe(1);

    // Release now succeeds via WH-08
    const relOk = await app.inject({
      method: 'POST',
      url: `/api/v1/order-promise/orders/${ord2Id}/release`,
      payload: {},
    });
    expect(relOk.statusCode).toBe(200);
    expect(relOk.json().data.released).toBe(true);
    expect(relOk.json().data.decision.decision).toBe('released');

    // Duplicate release attempt -> 409 CONFLICT
    const dupRel = await app.inject({
      method: 'POST',
      url: `/api/v1/order-promise/orders/${ord2Id}/release`,
      payload: {},
    });
    expect(dupRel.statusCode).toBe(409);
  });

  it('enforces RBAC 403 for viewer and cross-warehouse isolation', async () => {
    const origRoles = currentRoles;
    currentRoles = ['viewer'];

    const rbacRule = await app.inject({
      method: 'POST',
      url: '/api/v1/order-promise/shelf-life-rules',
      payload: { warehouseId: whId, clientId, minRemainingShelfLifeDays: 30 },
    });
    expect(rbacRule.statusCode).toBe(403);

    const rbacPol = await app.inject({
      method: 'POST',
      url: '/api/v1/order-promise/release-policies',
      payload: { warehouseId: whId, policyName: 'Blocked' },
    });
    expect(rbacPol.statusCode).toBe(403);

    const rbacReEval = await app.inject({
      method: 'POST',
      url: '/api/v1/order-promise/re-evaluate',
      payload: { warehouseId: whId },
    });
    expect(rbacReEval.statusCode).toBe(403);

    currentRoles = origRoles;

    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];
    const crossWh = await app.inject({
      method: 'GET',
      url: `/api/v1/order-promise/overview?warehouseId=${whOtherId}`,
    });
    expect(crossWh.statusCode).toBe(403);
    hasGlobalAccess = true;
  });
});
