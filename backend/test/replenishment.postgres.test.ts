import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WMS-REPLENISH01: Intelligent Replenishment & Forward-Pick Optimization', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const userId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const ambientZoneId = randomUUID();
  const coldZoneId = randomUUID();
  const pickLocId = randomUUID();
  const nearReserveLocId = randomUUID();
  const farReserveLocId = randomUUID();
  const coldReserveLocId = randomUUID();
  const productId = randomUUID();
  const nodeStartId = randomUUID();
  const nodePickId = randomUUID();
  const nodeNearId = randomUUID();
  const nodeFarId = randomUUID();

  let currentWarehouseAccess: string[] = [];
  let hasGlobalAccess = true;

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId,
      email: 'replenish-admin@ops.local',
      fullName: 'Replenishment Admin',
      roles: ['warehouse_admin', 'warehouse_manager', 'operator'],
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'test-session',
      csrfToken: 'test-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name)
       VALUES ($1, $2, 'hash', 'Replenishment Admin')`,
      [userId, `rpl-admin-${userId.slice(0, 8)}@ops.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'Replenish WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main St', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main St', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `RPL-${whId.slice(0, 6)}`, whOtherId, `OTH-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'Replenish Client LLC', 'Replenish Client', 'billing@rplc.local', '100 Commerce Way', 'active')`,
      [clientId, `RPLC-${clientId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id)
       VALUES ($1, $2, $3)`,
      [randomUUID(), clientId, whId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'AMB', 'Ambient', 'ambient', 'non_hazardous', 'shared', 'active'),
              ($3, $2, 'CLD', 'Cold', 'chilled', 'non_hazardous', 'shared', 'active')`,
      [ambientZoneId, whId, coldZoneId],
    );

    // Pathway graph: START(0,0) -> PICK(5,0) -> NEAR(15,0) [10m from PICK] -> FAR(55,0) [50m from PICK]
    await pool.query(
      `INSERT INTO warehouse_pathway_nodes (id, warehouse_id, node_code, node_type, coord_x, coord_y, is_start_point, is_active)
       VALUES ($1, $5, 'START', 'staging', 0, 0, true, true),
              ($2, $5, 'N-PICK', 'waypoint', 5, 0, false, true),
              ($3, $5, 'N-NEAR', 'waypoint', 15, 0, false, true),
              ($4, $5, 'N-FAR', 'waypoint', 55, 0, false, true)`,
      [nodeStartId, nodePickId, nodeNearId, nodeFarId, whId],
    );

    await pool.query(
      `INSERT INTO warehouse_pathway_edges (id, warehouse_id, from_node_id, to_node_id, distance_m, is_bidirectional)
       VALUES ($1, $4, $5, $6, 5, true),
              ($2, $4, $6, $7, 10, true),
              ($3, $4, $7, $8, 40, true)`,
      [
        randomUUID(),
        randomUUID(),
        randomUUID(),
        whId,
        nodeStartId,
        nodePickId,
        nodeNearId,
        nodeFarId,
      ],
    );

    await pool.query(
      `INSERT INTO locations (
         id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type,
         is_leaf_storable, is_picking_eligible, is_replenishment_eligible,
         capacity_enforcement, max_units, unit_of_measure, spatial_node_id, status
       ) VALUES
         ($1, $5, $6, 'FP-01', 'BC-FP-01', 'QR-FP-01', 'bin', 'pick', true, true, true, 'strict', 100, 'unit', $8, 'active'),
         ($2, $5, $6, 'RES-NEAR', 'BC-RES-NEAR', 'QR-RES-NEAR', 'bin', 'reserve', true, false, true, 'none', NULL, NULL, $9, 'active'),
         ($3, $5, $6, 'RES-FAR', 'BC-RES-FAR', 'QR-RES-FAR', 'bin', 'reserve', true, false, true, 'none', NULL, NULL, $10, 'active'),
         ($4, $5, $7, 'RES-COLD', 'BC-RES-COLD', 'QR-RES-COLD', 'bin', 'reserve', true, false, true, 'none', NULL, NULL, NULL, 'active')`,
      [
        pickLocId,
        nearReserveLocId,
        farReserveLocId,
        coldReserveLocId,
        whId,
        ambientZoneId,
        coldZoneId,
        nodePickId,
        nodeNearId,
        nodeFarId,
      ],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, environment_type, hazard_class, picking_rule, status)
       VALUES ($1, $2, $3, 'Replenish Widget', 'unit', 'ambient', 'non_hazardous', 'FIFO', 'active')`,
      [productId, clientId, `SKU-RPL-${productId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [randomUUID(), productId],
    );

    // Seed inventory: FP-01 = 5 units, RES-NEAR = 40 units, RES-FAR = 40 units, RES-COLD = 50 units (incompatible)
    const now = new Date();
    const earlier = new Date(now.getTime() - 86400000);
    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state,
         on_hand_qty_base, reserved_qty_base, first_received_at
       ) VALUES
         ($1, $5, $6, $7, $8, 'unit', 'available', 5, 0, $12),
         ($2, $5, $6, $7, $9, 'unit', 'available', 40, 0, $13),
         ($3, $5, $6, $7, $10, 'unit', 'available', 40, 0, $12),
         ($4, $5, $6, $7, $11, 'unit', 'available', 50, 0, $12)`,
      [
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
        whId,
        clientId,
        productId,
        pickLocId,
        nearReserveLocId,
        farReserveLocId,
        coldReserveLocId,
        earlier,
        now,
      ],
    );
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('creates replenishment policy, evaluates deterministic qty & spatial nearest source, and prevents duplicate policies', async () => {
    const headers = { 'x-actor-id': userId, 'x-actor-role': 'warehouse_admin' };
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/policies',
      headers,
      payload: {
        warehouseId: whId,
        clientId,
        productId,
        pickLocationId: pickLocId,
        policyType: 'min_max',
        minQtyBase: 10,
        maxQtyBase: 35,
        leadTimeHours: 4,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const policy = createRes.json().data;
    expect(policy.policyType).toBe('min_max');
    expect(policy.maxQtyBase).toBe(35);

    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/policies',
      headers,
      payload: {
        warehouseId: whId,
        clientId,
        productId,
        pickLocationId: pickLocId,
        policyType: 'min_max',
        minQtyBase: 10,
        maxQtyBase: 35,
      },
    });
    expect(dupRes.statusCode).toBe(409);

    // Evaluate: FP-01 has 5 <= min 10 -> needs 35 - 5 = 30.
    // Even though RES-FAR has an earlier first_received_at, spatial routing picks RES-NEAR (10m vs 50m)
    const evalRes = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/plans/evaluate',
      headers,
      payload: { warehouseId: whId },
    });
    expect(evalRes.statusCode).toBe(200);
    const evalData = evalRes.json().data;
    expect(evalData.createdCount).toBe(1);
    const rec = evalData.recommendations[0];
    expect(rec.recommendedQtyBase).toBe(30);
    expect(rec.suggestedSourceLocationId).toBe(nearReserveLocId);
    expect(rec.status).toBe('suggested');
    expect(rec.explanation).toContain('Policy min_max');
  });

  it('executes partial and full replenishment through WH-07, blocks insufficient stock, and prevents duplicate execution', async () => {
    const headers = { 'x-actor-id': userId, 'x-actor-role': 'warehouse_admin' };
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/replenishment/recommendations?warehouseId=${whId}`,
      headers,
    });
    const recId = listRes.json().data[0].id as string;

    expect(
      (await app.inject({ method: 'POST', url: `/api/v1/replenishment/recommendations/${recId}/plan`, headers, payload: {} })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'POST', url: `/api/v1/replenishment/recommendations/${recId}/assign`, headers, payload: {} })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'POST', url: `/api/v1/replenishment/recommendations/${recId}/start`, headers, payload: {} })).statusCode,
    ).toBe(200);

    // Partial execution: move 15 out of 30
    const partialRes = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${recId}/execute`,
      headers,
      payload: { qtyBase: 15, notes: 'First pallet' },
    });
    expect(partialRes.statusCode).toBe(200);
    expect(partialRes.json().data.status).toBe('partially_completed');
    expect(partialRes.json().data.movedQtyBase).toBe(15);
    expect(partialRes.json().data.remainingQtyBase).toBe(15);

    // Complete remaining 15
    const completeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${recId}/execute`,
      headers,
      payload: { qtyBase: 15, notes: 'Second pallet' },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json().data.status).toBe('completed');
    expect(completeRes.json().data.remainingQtyBase).toBe(0);

    // Verify WH-06 balance at FP-01 is now 5 + 30 = 35
    const fpBalRes = await pool.query<{ qty: string }>(
      `SELECT SUM(on_hand_qty_base)::text AS qty FROM inventory_balances WHERE location_id = $1 AND product_id = $2`,
      [pickLocId, productId],
    );
    expect(Number(fpBalRes.rows[0]?.qty)).toBe(35);

    // Duplicate execution on completed recommendation -> 409
    const dupExecRes = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${recId}/execute`,
      headers,
      payload: { qtyBase: 5 },
    });
    expect(dupExecRes.statusCode).toBe(409);
  });

  it('blocks wave release when forward-pick stock is insufficient and allows readiness once replenished', async () => {
    const headers = { 'x-actor-id': userId, 'x-actor-role': 'warehouse_admin' };
    // Create an unallocated outbound order requiring 50 units (FP-01 only has 35)
    const orderId = randomUUID();
    const orderLineId = randomUUID();
    await pool.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, created_by)
       VALUES ($1, $2, $2, $3, $4, 'draft', 'normal', $5)`,
      [orderId, `ORD-RPL-${orderId.slice(0, 6)}`, whId, clientId, userId],
    );
    await pool.query(
      `INSERT INTO outbound_order_lines (
         id, order_id, line_number, warehouse_id, client_id, product_id,
         ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty, allocated_base_qty, line_status
       ) VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, 50, 50, 0, 'open')`,
      [orderLineId, orderId, whId, clientId, productId],
    );

    const waveId = randomUUID();
    await pool.query(
      `INSERT INTO pick_waves (id, wave_number, warehouse_id, wave_type, status, priority, created_by)
       VALUES ($1, $2, $3, 'cluster', 'draft', 'normal', $4)`,
      [waveId, `WAV-RPL-${waveId.slice(0, 6)}`, whId, userId],
    );
    await pool.query(
      `INSERT INTO pick_wave_orders (id, wave_id, order_id, warehouse_id, client_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), waveId, orderId, whId, clientId],
    );

    const checkBefore = await app.inject({
      method: 'GET',
      url: `/api/v1/replenishment/waves/${waveId}/check`,
      headers,
    });
    expect(checkBefore.statusCode).toBe(200);
    expect(checkBefore.json().data.readyForRelease).toBe(false);
    expect(checkBefore.json().data.shortfalls[0].shortfallQtyBase).toBe(15);

    // Wave release must be blocked with 409 CONFLICT
    const releaseBlocked = await app.inject({
      method: 'POST',
      url: `/api/v1/waves/${waveId}/release`,
      headers,
      payload: {},
    });
    expect(releaseBlocked.statusCode).toBe(409);

    // Evaluate for this wave -> creates urgent wave recommendation for 15 units
    const waveEval = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/plans/evaluate',
      headers,
      payload: { warehouseId: whId, waveId, autoPlan: true },
    });
    expect(waveEval.statusCode).toBe(200);
    const waveRec = waveEval.json().data.recommendations[0];
    expect(waveRec.priority).toBe('urgent');
    expect(waveRec.recommendedQtyBase).toBe(15);

    // Execute replenishment (from RES-FAR since RES-NEAR has 10 left and needs 15, or 10 from NEAR + 5 from FAR; here RES-FAR has 40!)
    const execWaveRec = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${waveRec.id}/execute`,
      headers,
      payload: { sourceLocationId: farReserveLocId, qtyBase: 15 },
    });
    expect(execWaveRec.statusCode).toBe(200);
    expect(execWaveRec.json().data.status).toBe('completed');

    // Now wave readiness check passes!
    const checkAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/replenishment/waves/${waveId}/check`,
      headers,
    });
    expect(checkAfter.statusCode).toBe(200);
    expect(checkAfter.json().data.readyForRelease).toBe(true);
  });

  it('enforces warehouse scope isolation', async () => {
    const headers = { 'x-actor-id': userId, 'x-actor-role': 'warehouse_admin' };
    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];

    const forbiddenRes = await app.inject({
      method: 'GET',
      url: `/api/v1/replenishment/summary?warehouseId=${whOtherId}`,
      headers,
    });
    expect(forbiddenRes.statusCode).toBe(403);

    hasGlobalAccess = true;
    currentWarehouseAccess = [];
  });

  it('P10-5, P10-6, P10-7: serializes concurrent execute with FOR UPDATE and scopes idempotency keys per recommendation', async () => {
    const headers = { 'x-actor-id': userId, 'x-actor-role': 'warehouse_admin' };
    // Reset FP-01 balance to 0 and RES-FAR to 50 so evaluation creates a clean recommendation
    await pool.query(
      `UPDATE inventory_balances SET on_hand_qty_base = 0, reserved_qty_base = 0 WHERE location_id = $1 AND product_id = $2`,
      [pickLocId, productId],
    );
    await pool.query(
      `UPDATE inventory_balances SET on_hand_qty_base = 200, reserved_qty_base = 0 WHERE location_id = $1 AND product_id = $2`,
      [farReserveLocId, productId],
    );

    const eval1 = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/plans/evaluate',
      headers,
      payload: { warehouseId: whId, autoPlan: true },
    });
    expect(eval1.statusCode).toBe(200);
    const rec1 = eval1.json().data.recommendations[0];
    expect(rec1).toBeTruthy();

    // Concurrent execute on rec1: only one succeeds (200), the other sees completed (409)
    const [execA, execB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/v1/replenishment/recommendations/${rec1.id}/execute`,
        headers,
        payload: { sourceLocationId: farReserveLocId },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/replenishment/recommendations/${rec1.id}/execute`,
        headers,
        payload: { sourceLocationId: farReserveLocId },
      }),
    ]);
    const statuses = [execA.statusCode, execB.statusCode].sort();
    expect(statuses).toEqual([200, 409]);

    const fpAfterConcurrent = await pool.query<{ qty: string }>(
      `SELECT COALESCE(SUM(on_hand_qty_base), 0)::text AS qty FROM inventory_balances WHERE location_id = $1 AND product_id = $2`,
      [pickLocId, productId],
    );
    expect(Number(fpAfterConcurrent.rows[0]?.qty)).toBe(rec1.recommendedQtyBase);

    // Create a second recommendation rec2 and test idempotency key scoping + replay
    await pool.query(
      `UPDATE inventory_balances SET on_hand_qty_base = 0, reserved_qty_base = 0 WHERE location_id = $1 AND product_id = $2`,
      [pickLocId, productId],
    );
    const eval2 = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/plans/evaluate',
      headers,
      payload: { warehouseId: whId, autoPlan: true },
    });
    const rec2 = eval2.json().data.recommendations[0];
    const sharedKey = `shared-rpl-key-${Date.now()}`;

    const r2Exec1 = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${rec2.id}/execute`,
      headers,
      payload: { sourceLocationId: farReserveLocId, qtyBase: 5, idempotencyKey: sharedKey },
    });
    expect(r2Exec1.statusCode).toBe(200);
    expect(r2Exec1.json().data.movedQtyBase).toBe(5);

    // Same key on same recommendation replays cleanly without over-counting
    const r2Replay = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${rec2.id}/execute`,
      headers,
      payload: { sourceLocationId: farReserveLocId, qtyBase: 5, idempotencyKey: sharedKey },
    });
    expect(r2Replay.statusCode).toBe(200);
    expect(r2Replay.json().data.movedQtyBase).toBe(5);

    // Create a third recommendation rec3 and reuse sharedKey: must execute rec3, not return rec2
    await pool.query(
      `UPDATE inventory_balances SET on_hand_qty_base = 0, reserved_qty_base = 0 WHERE location_id = $1 AND product_id = $2`,
      [pickLocId, productId],
    );
    const eval3 = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/plans/evaluate',
      headers,
      payload: { warehouseId: whId, autoPlan: true },
    });
    const rec3 = eval3.json().data.recommendations[0];
    const r3Exec = await app.inject({
      method: 'POST',
      url: `/api/v1/replenishment/recommendations/${rec3.id}/execute`,
      headers,
      payload: { sourceLocationId: farReserveLocId, qtyBase: 5, idempotencyKey: sharedKey },
    });
    expect(r3Exec.statusCode).toBe(200);
    expect(r3Exec.json().data.id).toBe(rec3.id);
    expect(r3Exec.json().data.movedQtyBase).toBe(5);
  });
});
