import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Task #49 (Backlog 10 · R06/DM-09): Advanced Picking Extensions PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const userId = randomUUID();
  const whId = randomUUID();
  const clientId = randomUUID();
  const zoneAId = randomUUID();
  const zoneBId = randomUUID();
  const locAId = randomUUID();
  const locBId = randomUUID();
  const prodAId = randomUUID();
  const prodBId = randomUUID();

  let currentRoles: string[] = ['warehouse_admin', 'warehouse_manager', 'picking_operator', 'inventory_controller'];

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId,
      email: 'advpick@ops.local',
      fullName: 'Adv Pick Manager',
      roles: currentRoles,
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
      sessionId: 'ap-session',
      csrfToken: 'ap-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Adv Picker', true, true)`,
      [userId, `ap-${userId.slice(0, 6)}@ops.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'AP WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active')`,
      [whId, `AP-${whId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'AP Client', 'AP Client', 'bill@ap.local', '100 Way', 'active')`,
      [clientId, `APC-${clientId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, whId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $3, 'Z-A', 'Zone A', 'ambient', 'non_hazardous', 'shared', 'active'),
              ($2, $3, 'Z-B', 'Zone B', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneAId, zoneBId, whId],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $3, $4, 'A-01', 'B-A01', 'Q-A01', 'bin', 'storage', true, 'active'),
              ($2, $3, $5, 'B-01', 'B-B01', 'Q-B01', 'bin', 'storage', true, 'active')`,
      [locAId, locBId, whId, zoneAId, zoneBId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $3, $4, 'SKU A', 'unit', 'active'),
              ($2, $3, $5, 'SKU B', 'unit', 'active')`,
      [prodAId, prodBId, clientId, `SKUA-${prodAId.slice(0, 6)}`, `SKUB-${prodBId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $3, 'unit', 1, true), ($2, $4, 'unit', 1, true)`,
      [randomUUID(), randomUUID(), prodAId, prodBId],
    );

    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, on_hand_qty_base, reserved_qty_base, stock_state)
       VALUES ($1, $3, $4, $5, $7, 'unit', 50, 0, 'available'),
              ($2, $3, $4, $6, $8, 'unit', 50, 0, 'available')`,
      [randomUUID(), randomUUID(), whId, clientId, prodAId, prodBId, locAId, locBId],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('creates strategy rules, recommends zone pick-and-pass, enforces sequential zone handoff and WH-10 multi-zone gate', async () => {
    const ruleRes = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/strategy/rules',
      payload: {
        warehouseId: whId,
        ruleName: 'Multi-Zone Pick-and-Pass',
        strategyType: 'zone_pick_and_pass',
        minLines: 2,
        requireMultiZone: true,
        priorityOrder: 10,
      },
    });
    expect(ruleRes.statusCode).toBe(201);

    // Create, confirm, allocate, release multi-zone order
    const ordRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        warehouseId: whId,
        clientId,
        orderReference: `AP-ORD-${randomUUID().slice(0, 6)}`,
        lines: [
          { productId: prodAId, orderedUomCode: 'unit', orderedQty: 2 },
          { productId: prodBId, orderedUomCode: 'unit', orderedQty: 2 },
        ],
      },
    });
    expect(ordRes.statusCode).toBe(201);
    const orderId = ordRes.json().data.order.id;
    let ver = ordRes.json().data.order.version;

    const conf = await app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/confirm`, payload: { version: ver } });
    ver = conf.json().data.version;
    const alloc = await app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/allocate`, payload: { version: ver } });
    ver = alloc.json().data.order.version;
    await app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/release-to-picking`, payload: { version: ver } });

    const recRes = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/strategy/recommend',
      payload: { warehouseId: whId, orderIds: [orderId] },
    });
    expect(recRes.statusCode).toBe(200);
    expect(recRes.json().data.recommendedStrategy).toBe('zone_pick_and_pass');
    expect(recRes.json().data.distinctZones).toBe(2);

    // Materialize WH-09 pick task
    const matRes = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      payload: { orderId },
    });
    expect(matRes.statusCode).toBe(201);
    const taskId = matRes.json().data.id;
    let taskVer = matRes.json().data.version;

    // Initialize pick_and_pass zone segments -> Zone 1 pending, Zone 2 locked
    const initZones = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${taskId}/zones/initialize`,
      payload: { executionMode: 'pick_and_pass' },
    });
    expect(initZones.statusCode).toBe(201);
    const segs = initZones.json().data;
    expect(segs.length).toBe(2);
    expect(segs[0].status).toBe('pending');
    expect(segs[1].status).toBe('locked');

    // Zone 2 cannot handoff while locked -> 409
    const lockedHandoff = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${taskId}/zones/${segs[1].id}/handoff`,
      payload: { toteCode: 'TOTE-Z1', version: segs[1].version },
    });
    expect(lockedHandoff.statusCode).toBe(409);

    // Claim, start, and confirm all picks on WH-09 task
    const clm = await app.inject({ method: 'POST', url: `/api/v1/picking/tasks/${taskId}/claim`, payload: { version: taskVer } });
    taskVer = clm.json().data.version;
    const strt = await app.inject({ method: 'POST', url: `/api/v1/picking/tasks/${taskId}/start`, payload: { version: taskVer } });
    taskVer = strt.json().data.version;
    const lines = strt.json().data.lines;

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const cf = await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${taskId}/confirm-pick`,
        payload: {
          taskLineId: l.id,
          locationId: l.locationId,
          productId: l.productId,
          pickedQtyBase: l.targetBaseQty,
          idempotencyKey: `ap-pk-${taskId}-${i}`,
          version: taskVer,
        },
      });
      expect(cf.statusCode).toBe(201);
      taskVer = cf.json().data.task.version;
    }

    // WH-10 materializePackTask MUST be blocked (409) until zone segments are completed!
    const packBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/packing/tasks/materialize',
      payload: { orderId },
    });
    expect(packBlocked.statusCode).toBe(409);

    // Handoff Zone 1 -> unlocks Zone 2
    const h1 = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${taskId}/zones/${segs[0].id}/handoff`,
      payload: { toteCode: 'TOTE-Z1', version: segs[0].version },
    });
    expect(h1.statusCode).toBe(200);
    expect(h1.json().data.unlockedSegment.status).toBe('pending');

    // Handoff Zone 2 -> completes all zones
    const h2 = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${taskId}/zones/${segs[1].id}/handoff`,
      payload: { toteCode: 'TOTE-Z1', version: h1.json().data.unlockedSegment.version },
    });
    expect(h2.statusCode).toBe(200);

    // WH-10 materializePackTask now succeeds (201)
    const packOk = await app.inject({
      method: 'POST',
      url: '/api/v1/packing/tasks/materialize',
      payload: { orderId },
    });
    expect(packOk.statusCode).toBe(201);

    // Productivity endpoint returns operator stats
    const prodRes = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/productivity?warehouseId=${whId}`,
    });
    expect(prodRes.statusCode).toBe(200);
    expect(prodRes.json().data.length).toBeGreaterThanOrEqual(1);
  });

  it('reports mobile short-pick exception with Backlog 08 count trigger and enforces viewer RBAC 403', async () => {
    const ordRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        warehouseId: whId,
        clientId,
        orderReference: `AP-EXC-${randomUUID().slice(0, 6)}`,
        lines: [{ productId: prodAId, orderedUomCode: 'unit', orderedQty: 1 }],
      },
    });
    const orderId = ordRes.json().data.order.id;
    let ver = ordRes.json().data.order.version;
    ver = (await app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/confirm`, payload: { version: ver } })).json().data.version;
    ver = (await app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/allocate`, payload: { version: ver } })).json().data.order.version;
    await app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/release-to-picking`, payload: { version: ver } });

    const mat = await app.inject({ method: 'POST', url: '/api/v1/picking/tasks/materialize', payload: { orderId } });
    const taskId = mat.json().data.id;
    let tVer = mat.json().data.version;
    tVer = (await app.inject({ method: 'POST', url: `/api/v1/picking/tasks/${taskId}/claim`, payload: { version: tVer } })).json().data.version;
    const strt = await app.inject({ method: 'POST', url: `/api/v1/picking/tasks/${taskId}/start`, payload: { version: tVer } });
    tVer = strt.json().data.version;
    const lineId = strt.json().data.lines[0].id;

    const excRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${taskId}/mobile-exception`,
      payload: {
        taskLineId: lineId,
        exceptionType: 'short_pick',
        affectedQtyBase: 1,
        reason: 'Bin empty during mobile pick',
        version: tVer,
        fireCountTrigger: true,
      },
    });
    expect(excRes.statusCode).toBe(201);
    expect(excRes.json().data.countTriggerId).toBeTruthy();

    const origRoles = currentRoles;
    currentRoles = ['viewer'];
    const rbacRule = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/strategy/rules',
      payload: { warehouseId: whId, ruleName: 'Viewer Blocked', strategyType: 'batch', priorityOrder: 99 },
    });
    expect(rbacRule.statusCode).toBe(403);
    currentRoles = origRoles;
  });
});
