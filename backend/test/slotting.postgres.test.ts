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

describePg('WMS-SLOT01: Dynamic Slotting & Re-slotting Live PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let operatorUserId: string;
  let viewerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let reserveZoneId: string;
  let forwardZoneId: string;
  let reserveLocId: string;
  let forwardLocId: string;
  let productId: string;
  let recId: string;
  let recVersion: number;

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
    viewerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    reserveZoneId = randomUUID();
    forwardZoneId = randomUUID();
    reserveLocId = randomUUID();
    forwardLocId = randomUUID();
    productId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
         ($1, $2, 'hash', 'Slot Admin', true, true),
         ($3, $4, 'hash', 'Slot Op', true, false),
         ($5, $6, 'hash', 'Slot Viewer', true, false)`,
      [
        adminUserId, `slt-adm-${suffix}@ops.local`,
        operatorUserId, `slt-op-${suffix}@ops.local`,
        viewerUserId, `slt-vw-${suffix}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES ($1, 'warehouse_admin'), ($2, 'picking_operator'), ($3, 'viewer')`,
      [adminUserId, operatorUserId, viewerUserId],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES
         ($1, $2, 'Slot WH 1', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Slot St', 'Bengaluru', 'KA', '560001', 'IN', 4),
         ($3, $4, 'Slot WH 2', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Slot St', 'Delhi', 'DL', '110001', 'IN', 4)`,
      [warehouseId, `SWH1-${suffix}`, otherWarehouseId, `SWH2-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'Slot Client', 'Slot Client', 'active', 'slot@ops.local', '1 St')`,
      [clientId, `SCL-${suffix}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1, $2, $3, 'shared_allowed', true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES
         ($1, $2, $3, 'Reserve Zone', 'ambient', 'non_hazardous', 'active'),
         ($4, $2, $5, 'Forward Pick Zone', 'ambient', 'non_hazardous', 'active')`,
      [reserveZoneId, warehouseId, `SRZ-${suffix}`, forwardZoneId, `SFZ-${suffix}`],
    );

    // Reserve location is NOT picking eligible; Forward location IS picking eligible with max_units = 50
    await pool.query(
      `INSERT INTO locations (
         id, warehouse_id, zone_id, location_code, barcode_value, qr_payload,
         level_type, location_type, is_picking_eligible, is_putaway_eligible,
         max_units, unit_of_measure, status
       ) VALUES
         ($1, $2, $3, $4, $4, $5, 'bin', 'storage', false, true, 100, 'unit', 'active'),
         ($6, $2, $7, $8, $8, $9, 'bin', 'storage', true, true, 50, 'unit', 'active')`,
      [
        reserveLocId, warehouseId, reserveZoneId, `RES-${suffix}`, `LOC:SWH1-${suffix}:RES-${suffix}`,
        forwardLocId, forwardZoneId, `FWD-${suffix}`, `LOC:SWH1-${suffix}:FWD-${suffix}`,
      ],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, 'Fast Mover SKU', 'unit', 'ambient', 'non_hazardous', 'active')`,
      [productId, clientId, `SKU-SLT-${suffix}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1.0, true)`,
      [randomUUID(), productId],
    );

    // Seed 10 available units in reserveLocId + 6 recent pick_out ledger entries (Class A)
    const balId = randomUUID();
    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id, stock_state,
         base_uom, on_hand_qty_base, reserved_qty_base
       ) VALUES ($1, $2, $3, $4, $5, 'available', 'unit', 10, 0)`,
      [balId, warehouseId, clientId, productId, reserveLocId],
    );

    for (let i = 0; i < 6; i += 1) {
      await pool.query(
        `INSERT INTO inventory_ledger_entries (
           id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id, stock_state,
           movement_type, qty_delta_base, balance_after_base, base_uom, actor_id, actor_role,
           source_module, source_entity_type, source_entity_id, idempotency_key
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'available', 'pick_out', -1, 10, 'unit', $8, 'picking_operator', 'WH-09', 'pick_task', $9, $10)`,
        [
          randomUUID(),
          `LED-SLT-${suffix}-${i}`,
          warehouseId,
          clientId,
          productId,
          reserveLocId,
          balId,
          operatorUserId,
          randomUUID(),
          `slt-seed-${suffix}-${i}`,
        ],
      );
    }

    app = await buildApp({ pool, testPrincipalResolver: resolver });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('rejects analysis run for viewer role (403) and generates Class A velocity recommendation for admin', async () => {
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/slotting/analyze',
      headers: { 'x-actor-id': viewerUserId, 'x-actor-role': 'viewer' },
      payload: { warehouseId },
    });
    expect(blocked.statusCode).toBe(403);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/slotting/analyze',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: { warehouseId },
    });
    expect(res.statusCode).toBe(201);
    const data = res.json().data;
    expect(data.recommendations.length).toBe(1);
    const rec = data.recommendations[0];
    recId = rec.id;
    recVersion = rec.version;
    expect(rec.reasonCode).toBe('velocity_mismatch');
    expect(rec.abcClass).toBe('A');
    expect(rec.pickCount30d).toBe(6);
    expect(rec.fromLocationId).toBe(reserveLocId);
    expect(rec.toLocationId).toBe(forwardLocId);
    expect(rec.status).toBe('draft');
  });

  it('blocks execution before approval (409), approves recommendation, and executes via WH-07 into WH-06 ledger', async () => {
    // Cannot execute while draft
    const preExec = await app.inject({
      method: 'POST',
      url: `/api/v1/slotting/recommendations/${recId}/execute`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: { idempotencyKey: `slt-exec-pre-${suffix}`, version: recVersion },
    });
    expect(preExec.statusCode).toBe(409);

    // Viewer cannot approve (403)
    const blockApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/slotting/recommendations/${recId}/approve`,
      headers: { 'x-actor-id': viewerUserId, 'x-actor-role': 'viewer' },
      payload: { notes: 'Nope', version: recVersion },
    });
    expect(blockApprove.statusCode).toBe(403);

    // Admin approves
    const appRes = await app.inject({
      method: 'POST',
      url: `/api/v1/slotting/recommendations/${recId}/approve`,
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: { notes: 'Approved for forward pick face', version: recVersion },
    });
    expect(appRes.statusCode).toBe(200);
    recVersion = appRes.json().data.version;
    expect(appRes.json().data.status).toBe('approved');

    // Operator executes relocation via WH-07
    const execRes = await app.inject({
      method: 'POST',
      url: `/api/v1/slotting/recommendations/${recId}/execute`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: { idempotencyKey: `slt-exec-${suffix}`, version: recVersion },
    });
    expect(execRes.statusCode).toBe(200);
    const executed = execRes.json().data;
    expect(executed.status).toBe('executed');
    expect(executed.movementExecutionId).toBeTruthy();

    // Duplicate execution is rejected with 409
    const dupExec = await app.inject({
      method: 'POST',
      url: `/api/v1/slotting/recommendations/${recId}/execute`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: { idempotencyKey: `slt-exec-2-${suffix}`, version: executed.version },
    });
    expect(dupExec.statusCode).toBe(409);

    // Verify WH-06 inventory moved from reserveLocId (0) to forwardLocId (10)
    const balRes = await pool.query(
      `SELECT location_id, on_hand_qty_base FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2`,
      [warehouseId, productId],
    );
    const byLoc = new Map(balRes.rows.map((r) => [r.location_id, Number(r.on_hand_qty_base)]));
    expect(byLoc.get(reserveLocId) ?? 0).toBe(0);
    expect(byLoc.get(forwardLocId)).toBe(10);
  });

  it('detects stale recommendation during revalidation and marks status=stale (409)', async () => {
    // Lower forwardLocId max_units or deplete reserve stock? Let's make forwardLocId over capacity for a new manual draft/approved rec
    const staleRecId = randomUUID();
    await pool.query(
      `INSERT INTO slotting_recommendations (
         id, recommendation_number, run_id, warehouse_id, client_id, product_id,
         from_location_id, to_location_id, stock_state, recommended_qty_base,
         reason_code, abc_class, pick_count_30d, priority, explanation, expected_benefit, status
       ) VALUES (
         $1, $2, (SELECT id FROM slotting_analysis_runs WHERE warehouse_id = $3 LIMIT 1),
         $3, $4, $5, $6, $7, 'available', 999,
         'over_capacity', 'A', 6, 'high', 'Stale test', 'Stale benefit', 'approved'
       )`,
      [staleRecId, `REC-STALE-${suffix}`, warehouseId, clientId, productId, forwardLocId, reserveLocId],
    );

    const staleRes = await app.inject({
      method: 'POST',
      url: `/api/v1/slotting/recommendations/${staleRecId}/execute`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: { idempotencyKey: `slt-stale-${suffix}`, version: 1 },
    });
    expect(staleRes.statusCode).toBe(409);

    const check = await pool.query(`SELECT status FROM slotting_recommendations WHERE id = $1`, [staleRecId]);
    expect(check.rows[0].status).toBe('stale');
  });

  it('enforces warehouse isolation (403)', async () => {
    const iso = await app.inject({
      method: 'GET',
      url: `/api/v1/slotting/recommendations/${recId}`,
      headers: {
        'x-actor-id': operatorUserId,
        'x-actor-role': 'picking_operator',
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': otherWarehouseId,
      },
    });
    expect(iso.statusCode).toBe(403);
  });
});
