import type { Role } from '@ops/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { solveMultiStopRoute } from '../src/modules/routing/routing.engine.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describe('WMS-ROUTE01: Pure Graph Engine Unit Tests', () => {
  it('optimizes multi-stop visit order over code order and respects blocked edges', () => {
    const nodes = [
      { id: 'S', nodeCode: 'START', coordX: 0, coordY: 0, isStartPoint: true, isActive: true },
      { id: 'N1', nodeCode: 'N1', coordX: 10, coordY: 0, isStartPoint: false, isActive: true },
      { id: 'N2', nodeCode: 'N2', coordX: 2, coordY: 0, isStartPoint: false, isActive: true },
    ];
    const edges = [
      { fromNodeId: 'S', toNodeId: 'N2', distanceM: 2, isBidirectional: true, isBlocked: false, penaltyFactor: 1 },
      { fromNodeId: 'N2', toNodeId: 'N1', distanceM: 8, isBidirectional: true, isBlocked: false, penaltyFactor: 1 },
    ];

    // Location A01 is at N1 (far, 10m), Location Z99 is at N2 (near, 2m)
    // Code order visits A01 (10m) then Z99 (8m back) = 18m; Spatial visits Z99 (2m) then A01 (8m) = 10m!
    const res = solveMultiStopRoute({
      nodes,
      edges,
      stops: [
        { locationId: 'loc-a', locationCode: 'A01', spatialNodeId: 'N1' },
        { locationId: 'loc-z', locationCode: 'Z99', spatialNodeId: 'N2' },
      ],
    });
    expect(res.routeMode).toBe('spatial_optimized');
    expect(res.algorithmUsed).toBe('dijkstra_exact_tsp');
    expect(res.orderedLocationCodes).toEqual(['Z99', 'A01']);
    expect(res.totalDistanceM).toBe(10);
    expect(res.baselineCodeOrderDistanceM).toBe(18);
    expect(res.distanceSavedM).toBe(8);

    // Block edge N2 <-> N1 -> A01 becomes unreachable -> explicit fallback
    const blockedRes = solveMultiStopRoute({
      nodes,
      edges: [
        { fromNodeId: 'S', toNodeId: 'N2', distanceM: 2, isBidirectional: true, isBlocked: false, penaltyFactor: 1 },
        { fromNodeId: 'N2', toNodeId: 'N1', distanceM: 8, isBidirectional: true, isBlocked: true, penaltyFactor: 1 },
      ],
      stops: [
        { locationId: 'loc-a', locationCode: 'A01', spatialNodeId: 'N1' },
        { locationId: 'loc-z', locationCode: 'Z99', spatialNodeId: 'N2' },
      ],
    });
    expect(blockedRes.routeMode).toBe('fallback_code_order');
    expect(blockedRes.unreachableLocationCodes).toEqual(['A01']);
  });
});

describePg('WMS-ROUTE01: Spatial Mapping, Wave & Slotting Live PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let operatorUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let zoneId: string;
  let locNearId: string;
  let locFarId: string;
  let locUnmappedId: string;
  let productId: string;
  let startNodeId: string;
  let nearNodeId: string;
  let farNodeId: string;
  let edgeId: string;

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
    operatorUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    zoneId = randomUUID();
    locNearId = randomUUID();
    locFarId = randomUUID();
    locUnmappedId = randomUUID();
    productId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Route Admin', true, true), ($3, $4, 'hash', 'Route Op', true, false)`,
      [adminUserId, `rt-adm-${suffix}@ops.local`, operatorUserId, `rt-op-${suffix}@ops.local`],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_admin'), ($2, 'picking_operator')`,
      [adminUserId, operatorUserId],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES
         ($1, $2, 'Route WH 1', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Route St', 'Bengaluru', 'KA', '560001', 'IN', 4),
         ($3, $4, 'Route WH 2', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Route St', 'Delhi', 'DL', '110001', 'IN', 4)`,
      [warehouseId, `RTW1-${suffix}`, otherWarehouseId, `RTW2-${suffix}`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'Route Client', 'Route Client', 'active', 'rt@ops.local', '1 St')`,
      [clientId, `RTC-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1, $2, $3, 'shared_allowed', true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, 'Route Zone', 'ambient', 'non_hazardous', 'active')`,
      [zoneId, warehouseId, `RTZ-${suffix}`],
    );
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_picking_eligible, is_putaway_eligible, status)
       VALUES
         ($1, $2, $3, $4, $4, $5, 'bin', 'storage', true, true, 'active'),
         ($6, $2, $3, $7, $7, $8, 'bin', 'storage', false, true, 'active'),
         ($9, $2, $3, $10, $10, $11, 'bin', 'storage', true, true, 'active')`,
      [
        locFarId, warehouseId, zoneId, `A01-FAR-${suffix}`, `LOC:RTW1:A01-${suffix}`,
        locNearId, `Z99-NEAR-${suffix}`, `LOC:RTW1:Z99-${suffix}`,
        locUnmappedId, `U01-UNMAP-${suffix}`, `LOC:RTW1:U01-${suffix}`,
      ],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, 'Route SKU', 'unit', 'ambient', 'non_hazardous', 'active')`,
      [productId, clientId, `SKU-RT-${suffix}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1.0, true)`,
      [randomUUID(), productId],
    );

    app = await buildApp({ pool, testPrincipalResolver: resolver });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('creates pathway nodes/edges, maps location coordinates, and rejects cross-warehouse node mapping', async () => {
    const admH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    startNodeId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/routing/nodes',
        headers: admH,
        payload: { warehouseId, nodeCode: 'START', nodeType: 'staging', coordX: 0, coordY: 0, isStartPoint: true },
      })
    ).json().data.id;

    nearNodeId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/routing/nodes',
        headers: admH,
        payload: { warehouseId, nodeCode: 'N-NEAR', nodeType: 'aisle_entry', coordX: 3, coordY: 0 },
      })
    ).json().data.id;

    farNodeId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/routing/nodes',
        headers: admH,
        payload: { warehouseId, nodeCode: 'N-FAR', nodeType: 'aisle_entry', coordX: 12, coordY: 0 },
      })
    ).json().data.id;

    await app.inject({
      method: 'POST',
      url: '/api/v1/routing/edges',
      headers: admH,
      payload: { warehouseId, fromNodeId: startNodeId, toNodeId: nearNodeId, distanceM: 3 },
    });

    edgeId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/routing/edges',
        headers: admH,
        payload: { warehouseId, fromNodeId: nearNodeId, toNodeId: farNodeId, distanceM: 9 },
      })
    ).json().data.id;

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/routing/locations/${locNearId}/spatial`,
      headers: admH,
      payload: { aisleCode: 'Z99', coordX: 3, coordY: 0, spatialNodeId: nearNodeId },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/routing/locations/${locFarId}/spatial`,
      headers: admH,
      payload: { aisleCode: 'A01', coordX: 12, coordY: 0, spatialNodeId: farNodeId },
    });

    // Cross-warehouse isolation on layout
    const iso = await app.inject({
      method: 'GET',
      url: `/api/v1/routing/warehouses/${otherWarehouseId}/layout`,
      headers: {
        'x-actor-id': operatorUserId,
        'x-actor-role': 'picking_operator',
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': warehouseId,
      },
    });
    expect(iso.statusCode).toBe(403);
  });

  it('calculates optimal multi-stop route and explicitly falls back when unmapped or blocked', async () => {
    const optRes = await app.inject({
      method: 'POST',
      url: '/api/v1/routing/calculate',
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: { warehouseId, locationIds: [locFarId, locNearId] },
    });
    expect(optRes.statusCode).toBe(200);
    const opt = optRes.json().data;
    expect(opt.routeMode).toBe('spatial_optimized');
    expect(opt.orderedLocationIds).toEqual([locNearId, locFarId]);
    expect(opt.totalDistanceM).toBe(12);
    expect(opt.baselineCodeOrderDistanceM).toBe(21);
    expect(opt.distanceSavedM).toBe(9);

    // Unmapped location triggers explicit fallback
    const fbRes = await app.inject({
      method: 'POST',
      url: '/api/v1/routing/calculate',
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: { warehouseId, locationIds: [locNearId, locUnmappedId] },
    });
    expect(fbRes.json().data.routeMode).toBe('fallback_code_order');
    expect(fbRes.json().data.missingLocationCodes).toContain(`U01-UNMAP-${suffix}`);

    // Block edge -> unreachable fallback -> unblock afterwards
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/routing/edges/${edgeId}`,
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: { isBlocked: true, blockReason: 'Spill cleanup' },
    });
    const blkRes = await app.inject({
      method: 'POST',
      url: '/api/v1/routing/calculate',
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: { warehouseId, locationIds: [locNearId, locFarId] },
    });
    expect(blkRes.json().data.routeMode).toBe('fallback_code_order');
    expect(blkRes.json().data.unreachableLocationCodes).toContain(`A01-FAR-${suffix}`);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/routing/edges/${edgeId}`,
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: { isBlocked: false, blockReason: null },
    });
  });

  it('freezes spatial route snapshot on Wave release (active task safety) and computes Slotting distance reduction', async () => {
    const admH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    // Seed 10 units at locNearId (far from start? No, locNearId is 3m, locFarId is 12m, locNearId is non-picking-eligible!)
    // Actually for slotting: locNearId (3m, non-picking) -> locFarId (12m, picking-eligible) gives current=6m, proposed=24m, or let's seed at locFarId?
    // Let's seed 10 units at locNearId (non-picking) + 6 pick_out ledger entries -> slotting recommends locNearId -> locFarId with round-trip distances!
    const balId = randomUUID();
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, stock_state, base_uom, on_hand_qty_base, reserved_qty_base)
       VALUES ($1, $2, $3, $4, $5, 'available', 'unit', 10, 0)`,
      [balId, warehouseId, clientId, productId, locNearId],
    );
    for (let i = 0; i < 6; i += 1) {
      await pool.query(
        `INSERT INTO inventory_ledger_entries (
           id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id, stock_state,
           movement_type, qty_delta_base, balance_after_base, base_uom, actor_id, actor_role,
           source_module, source_entity_type, source_entity_id, idempotency_key
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'available', 'pick_out', -1, 10, 'unit', $8, 'picking_operator', 'WH-09', 'pick_task', $9, $10)`,
        [randomUUID(), `LED-RT-${suffix}-${i}`, warehouseId, clientId, productId, locNearId, balId, operatorUserId, randomUUID(), `rt-seed-${suffix}-${i}`],
      );
    }

    const slotRes = await app.inject({
      method: 'POST',
      url: '/api/v1/slotting/analyze',
      headers: admH,
      payload: { warehouseId },
    });
    expect(slotRes.statusCode).toBe(201);
    const rec = slotRes.json().data.recommendations[0];
    expect(rec.currentDistanceM).toBe(6);
    expect(rec.proposedDistanceM).toBe(24);
    expect(rec.distanceReductionM).toBe(-18);

    // Wave integration + active task safety:
    // Create & release an order at locNearId + another at locFarId -> wave freezes routeMode = 'spatial_optimized', routeDistanceM = 12
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, stock_state, base_uom, on_hand_qty_base, reserved_qty_base)
       VALUES ($1, $2, $3, $4, $5, 'available', 'unit', 10, 0)`,
      [randomUUID(), warehouseId, clientId, productId, locFarId],
    );
    const ord = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: admH,
        payload: { warehouseId, clientId, orderReference: `RT-ORD-${suffix}`, priority: 'high', lines: [{ productId, orderedQty: 2 }] },
      })
    ).json().data.order;
    const conf = (await app.inject({ method: 'POST', url: `/api/v1/orders/${ord.id}/confirm`, headers: admH, payload: { version: ord.version } })).json().data;
    const alloc = (await app.inject({ method: 'POST', url: `/api/v1/orders/${ord.id}/allocate`, headers: admH, payload: { version: conf.version } })).json().data;
    await app.inject({ method: 'POST', url: `/api/v1/orders/${ord.id}/release-to-picking`, headers: admH, payload: { version: alloc.order.version } });

    const wave = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/waves',
        headers: admH,
        payload: { warehouseId, waveType: 'batch', orders: [{ orderId: ord.id }] },
      })
    ).json().data;

    const relWave = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/waves/${wave.id}/release`,
        headers: admH,
      })
    ).json().data;
    expect(relWave.routeMode).toBe('spatial_optimized');
    expect(relWave.routeDistanceM).toBeGreaterThan(0);
    const frozenDist = relWave.routeDistanceM;

    // Blocking edge AFTER wave release does NOT alter already-released wave's frozen snapshot!
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/routing/edges/${edgeId}`,
      headers: admH,
      payload: { isBlocked: true, blockReason: 'Post-release block' },
    });
    const afterFetch = (
      await app.inject({ method: 'GET', url: `/api/v1/waves/${wave.id}`, headers: admH })
    ).json().data;
    expect(afterFetch.routeMode).toBe('spatial_optimized');
    expect(afterFetch.routeDistanceM).toBe(frozenDist);
  });
});
