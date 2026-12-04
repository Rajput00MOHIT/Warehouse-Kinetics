import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Task #47 (Backlog 08 · R04/DM-06): Advanced Inventory Count Governance PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let currentUserId = randomUUID();
  const counterTwoId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const zoneId = randomUUID();
  const locId = randomUUID();
  const productId = randomUUID();

  let currentWarehouseAccess: string[] = [];
  let hasGlobalAccess = true;
  let currentRoles: string[] = ['warehouse_admin', 'inventory_controller'];

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId: currentUserId,
      email: 'countgov@ops.local',
      fullName: 'Inventory Controller',
      roles: currentRoles,
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'cg-session',
      csrfToken: 'cg-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Counter One', true, true),
              ($3, $4, 'hash', 'Counter Two', true, true)`,
      [
        currentUserId,
        `cg1-${currentUserId.slice(0, 6)}@ops.local`,
        counterTwoId,
        `cg2-${counterTwoId.slice(0, 6)}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'CG WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `CG-${whId.slice(0, 6)}`, whOtherId, `CGO-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'CG Client', 'CG Client', 'bill@cg.local', '100 Way', 'active')`,
      [clientId, `CGC-${clientId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id) VALUES ($1, $2, $3)`,
      [randomUUID(), clientId, whId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'AMB', 'Ambient', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, whId],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, 'CG-01', 'B-CG-01', 'Q-CG-01', 'bin', 'storage', true, 'active')`,
      [locId, whId, zoneId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'Count Gov SKU', 'unit', 'active')`,
      [productId, clientId, `SKU-CG-${productId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, on_hand_qty_base, reserved_qty_base, stock_state)
       VALUES ($1, $2, $3, $4, $5, 'unit', 25, 0, 'available')`,
      [randomUUID(), whId, clientId, productId, locId],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('creates count policies, enforces duplicate rejection, and manages wall-to-wall freezes', async () => {
    const polRes = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/policies',
      payload: {
        warehouseId: whId,
        policyName: 'Zero Pick Trigger',
        policyType: 'event_triggered',
        triggerEvent: 'zero_pick_confirmation',
        isBlind: true,
        dualCountRequired: true,
      },
    });
    expect(polRes.statusCode).toBe(201);

    const dupPol = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/policies',
      payload: {
        warehouseId: whId,
        policyName: 'Zero Pick Trigger',
        policyType: 'event_triggered',
      },
    });
    expect(dupPol.statusCode).toBe(409);

    const frz1 = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/freezes',
      payload: {
        warehouseId: whId,
        freezeScope: 'warehouse',
        reason: 'Annual stock-take freeze',
      },
    });
    expect(frz1.statusCode).toBe(201);

    const dupFrz = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/freezes',
      payload: {
        warehouseId: whId,
        zoneId,
        freezeScope: 'zone',
        reason: 'Overlapping zone freeze',
      },
    });
    expect(dupFrz.statusCode).toBe(409);

    const relFrz = await app.inject({
      method: 'POST',
      url: `/api/v1/count-governance/freezes/${frz1.json().data.id}/release`,
      payload: {},
    });
    expect(relFrz.statusCode).toBe(200);
    expect(relFrz.json().data.status).toBe('released');
  });

  it('fires perpetual trigger into WH-06 blind cycle count, enforces distinct dual-blind counters, and isolates warehouses', async () => {
    const trigRes = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/triggers/fire',
      payload: {
        warehouseId: whId,
        triggerType: 'zero_pick_confirmation',
        productId,
        locationId: locId,
      },
    });
    expect(trigRes.statusCode).toBe(201);
    const sessionId = trigRes.json().data.cycleCountSessionId;
    expect(sessionId).toBeTruthy();

    const lineRes = await pool.query<{ id: string }>(
      `SELECT id FROM cycle_count_lines WHERE session_id = $1`,
      [sessionId],
    );
    const lineId = lineRes.rows[0]!.id;

    // Counter 1 submits 24
    const c1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/dual-verifications',
      payload: { warehouseId: whId, sessionId, cycleCountLineId: lineId, countedQtyBase: 24 },
    });
    expect(c1Res.statusCode).toBe(201);
    expect(c1Res.json().data.status).toBe('awaiting_second_count');

    // Same user cannot submit second independent count -> 409
    const sameCounter = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/dual-verifications',
      payload: { warehouseId: whId, sessionId, cycleCountLineId: lineId, countedQtyBase: 24 },
    });
    expect(sameCounter.statusCode).toBe(409);

    // Second counter submits 23 -> discrepancy_escalated
    const orig = currentUserId;
    currentUserId = counterTwoId;
    const c2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/dual-verifications',
      payload: { warehouseId: whId, sessionId, cycleCountLineId: lineId, countedQtyBase: 23 },
    });
    expect(c2Res.statusCode).toBe(201);
    expect(c2Res.json().data.status).toBe('discrepancy_escalated');
    expect(c2Res.json().data.discrepancyDetected).toBe(true);
    currentUserId = orig;

    // Warehouse isolation -> 403
    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];
    const forbidden = await app.inject({
      method: 'GET',
      url: `/api/v1/count-governance/overview?warehouseId=${whOtherId}`,
    });
    expect(forbidden.statusCode).toBe(403);
    hasGlobalAccess = true;
  });

  it('records matched dual-count verification when independent counters agree and enforces RBAC 403 for viewer', async () => {
    const trig2 = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/triggers/fire',
      payload: {
        warehouseId: whId,
        triggerType: 'pick_discrepancy',
        productId,
        locationId: locId,
      },
    });
    expect(trig2.statusCode).toBe(201);
    const session2Id = trig2.json().data.cycleCountSessionId;

    const line2Res = await pool.query<{ id: string }>(
      `SELECT id FROM cycle_count_lines WHERE session_id = $1`,
      [session2Id],
    );
    const line2Id = line2Res.rows[0]!.id;

    const c1Match = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/dual-verifications',
      payload: { warehouseId: whId, sessionId: session2Id, cycleCountLineId: line2Id, countedQtyBase: 25 },
    });
    expect(c1Match.statusCode).toBe(201);
    expect(c1Match.json().data.status).toBe('awaiting_second_count');

    const orig = currentUserId;
    currentUserId = counterTwoId;
    const c2Match = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/dual-verifications',
      payload: { warehouseId: whId, sessionId: session2Id, cycleCountLineId: line2Id, countedQtyBase: 25 },
    });
    expect(c2Match.statusCode).toBe(201);
    expect(c2Match.json().data.status).toBe('matched');
    expect(c2Match.json().data.discrepancyDetected).toBe(false);
    currentUserId = orig;

    // RBAC 403 for viewer on write endpoints
    const origRoles = currentRoles;
    currentRoles = ['viewer'];

    const rbacPolicy = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/policies',
      payload: { warehouseId: whId, policyName: 'Viewer Blocked', policyType: 'abc_periodic' },
    });
    expect(rbacPolicy.statusCode).toBe(403);

    const rbacFreeze = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/freezes',
      payload: { warehouseId: whId, freezeScope: 'warehouse', reason: 'Viewer Blocked' },
    });
    expect(rbacFreeze.statusCode).toBe(403);

    const rbacTrigger = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/triggers/fire',
      payload: { warehouseId: whId, triggerType: 'zero_pick_confirmation', productId, locationId: locId },
    });
    expect(rbacTrigger.statusCode).toBe(403);

    const rbacDual = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/dual-verifications',
      payload: { warehouseId: whId, sessionId: session2Id, cycleCountLineId: line2Id, countedQtyBase: 25 },
    });
    expect(rbacDual.statusCode).toBe(403);

    currentRoles = origRoles;
  });

  it('P3-08 & S7: preserves per-batch lines on count trigger and blocks cross-warehouse dual-count spoofing', async () => {
    // S7: User scoped to whOtherId cannot submit dual count for whId's line by passing warehouseId=whOtherId
    const trig = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/triggers/fire',
      payload: { warehouseId: whId, triggerType: 'pick_discrepancy', productId, locationId: locId },
    });
    expect(trig.statusCode).toBe(201);
    const sId = trig.json().data.cycleCountSessionId as string;
    const lRes = await pool.query<{ id: string }>(`SELECT id FROM cycle_count_lines WHERE session_id = $1 LIMIT 1`, [sId]);
    const lId = lRes.rows[0]!.id;

    hasGlobalAccess = false;
    currentWarehouseAccess = [whOtherId];
    const spoofRes = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/dual-verifications',
      payload: { warehouseId: whOtherId, sessionId: sId, cycleCountLineId: lId, countedQtyBase: 10 },
    });
    expect(spoofRes.statusCode).toBe(403);
    hasGlobalAccess = true;
    currentWarehouseAccess = [];

    // P3-08: Batch-tracked product with 2 batches creates 2 cycle_count_lines with exact batch_number
    const batchProdId = randomUUID();
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status, track_batch)
       VALUES ($1, $2, $3, 'Batch Trigger SKU', 'unit', 'active', true)`,
      [batchProdId, clientId, `BATCH-TRIG-${Date.now()}`],
    );
    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, batch_number, on_hand_qty_base, reserved_qty_base
       ) VALUES
         ($1, $3, $4, $5, $6, 'unit', 'available', 'BATCH-A', 6, 0),
         ($2, $3, $4, $5, $6, 'unit', 'available', 'BATCH-B', 10, 0)`,
      [randomUUID(), randomUUID(), whId, clientId, batchProdId, locId],
    );

    const batchTrig = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/triggers/fire',
      payload: { warehouseId: whId, triggerType: 'zero_pick_confirmation', productId: batchProdId, locationId: locId },
    });
    expect(batchTrig.statusCode).toBe(201);
    const batchSessionId = batchTrig.json().data.cycleCountSessionId as string;
    const batchLines = await pool.query<{ batch_number: string | null; system_qty_snapshot: string }>(
      `SELECT batch_number, system_qty_snapshot FROM cycle_count_lines WHERE session_id = $1 ORDER BY batch_number`,
      [batchSessionId],
    );
    expect(batchLines.rows.map((r) => ({ batch: r.batch_number, qty: Number(r.system_qty_snapshot) }))).toEqual([
      { batch: 'BATCH-A', qty: 6 },
      { batch: 'BATCH-B', qty: 10 },
    ]);
  });
});
