import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Task #45 (Backlog 06 · R02/DM-01/DM-05/DM-17): Warehouse Capacity & Environmental PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const userId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const chilledZoneId = randomUUID();
  const ambientZoneId = randomUUID();
  const chilledLocId = randomUUID();
  const ambientLocId = randomUUID();
  const dedicatedLocId = randomUUID();
  const productChilledId = randomUUID();
  const productAmbientId = randomUUID();

  let currentWarehouseAccess: string[] = [];
  let hasGlobalAccess = true;

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId,
      email: 'cap@ops.local',
      fullName: 'Capacity Admin',
      roles: ['warehouse_admin', 'warehouse_manager', 'operator'],
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'cap-session',
      csrfToken: 'cap-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Capacity Admin', true, true)`,
      [userId, `cap-${userId.slice(0, 6)}@ops.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'Cap WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `CAP-${whId.slice(0, 6)}`, whOtherId, `CPO-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'Cap Client LLC', 'Cap Client', 'bill@cap.local', '100 Way', 'active')`,
      [clientId, `CPC-${clientId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id) VALUES ($1, $2, $3)`,
      [randomUUID(), clientId, whId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status, env_temp_min_c, env_temp_max_c, is_food_grade)
       VALUES ($1, $3, 'CHL', 'Chilled Zone', 'ambient', 'non_hazardous', 'shared', 'active', 2, 8, true),
              ($2, $3, 'AMB', 'Ambient Zone', 'ambient', 'non_hazardous', 'shared', 'active', 15, 25, false)`,
      [chilledZoneId, ambientZoneId, whId],
    );

    await pool.query(
      `INSERT INTO locations (
         id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type,
         is_leaf_storable, is_putaway_eligible, capacity_enforcement, usable_capacity_pct, max_volume, volume_unit, max_weight, weight_unit, max_units, unit_of_measure, is_mixed_sku_allowed, status
       ) VALUES
         ($1, $4, $5, 'CHL-01', 'BAR-CHL-01', 'QR-CHL-01', 'bin', 'storage', true, true, 'strict', 80, 1.0, 'm3', 100, 'kg', 50, 'unit', true, 'active'),
         ($2, $4, $6, 'AMB-01', 'BAR-AMB-01', 'QR-AMB-01', 'bin', 'storage', true, true, 'strict', 100, 2.0, 'm3', 200, 'kg', 100, 'unit', true, 'active'),
         ($3, $4, $6, 'DED-01', 'BAR-DED-01', 'QR-DED-01', 'bin', 'storage', true, true, 'strict', 100, 2.0, 'm3', 200, 'kg', 100, 'unit', false, 'active')`,
      [chilledLocId, ambientLocId, dedicatedLocId, whId, chilledZoneId, ambientZoneId],
    );

    await pool.query(
      `INSERT INTO products (
         id, client_id, sku_code, name, base_uom, status,
         weight_kg, length_cm, width_cm, height_cm,
         is_temperature_sensitive, storage_temp_min_c, storage_temp_max_c, is_food_grade
       ) VALUES
         ($1, $3, $4, 'Chilled Yogurt', 'unit', 'active', 5, 50, 40, 40, true, 2, 8, true),
         ($2, $3, $5, 'Ambient Box', 'unit', 'active', 2, 20, 20, 20, false, null, null, false)`,
      [
        productChilledId,
        productAmbientId,
        clientId,
        `SKU-CH-${productChilledId.slice(0, 6)}`,
        `SKU-AM-${productAmbientId.slice(0, 6)}`,
      ],
    );

    // Seed 5 units of Chilled Yogurt at CHL-01 (5 * 0.08m3 = 0.40m3 of 0.80m3 usable = 50% volume, 25kg of 100kg = 25% weight)
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, on_hand_qty_base, reserved_qty_base, stock_state)
       VALUES ($1, $2, $3, $4, $5, 'unit', 5, 0, 'available'),
              ($6, $2, $3, $7, $8, 'unit', 10, 0, 'available')`,
      [randomUUID(), whId, clientId, productChilledId, chilledLocId, randomUUID(), productAmbientId, dedicatedLocId],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('computes usable capacity and separate volume, weight, and unit utilization', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/capacity/locations?warehouseId=${whId}`,
    });
    expect(res.statusCode).toBe(200);
    const chl = res.json().data.find((l: { locationId: string }) => l.locationId === chilledLocId);
    expect(chl.usableCapacityPct).toBe(80);
    expect(chl.usableMaxVolumeM3).toBe(0.8);
    expect(chl.occupiedVolumeM3).toBe(0.4);
    expect(chl.volumeUtilizationPct).toBe(50);
    expect(chl.weightUtilizationPct).toBe(25);
    expect(chl.unitUtilizationPct).toBe(10);

    const ovRes = await app.inject({
      method: 'GET',
      url: `/api/v1/capacity/overview?warehouseId=${whId}`,
    });
    expect(ovRes.statusCode).toBe(200);
    expect(ovRes.json().data.configuredCapacityLocations).toBe(3);
  });

  it('evaluates product-location compatibility across temperature, food-grade, mixed-SKU, and usable volume', async () => {
    // Compatible chilled placement (2 units * 0.08m3 = 0.16m3 -> 0.56/0.80 = 70%)
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/capacity/compatibility-check',
      payload: { warehouseId: whId, locationId: chilledLocId, productId: productChilledId, qtyBase: 2 },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.outcome).toBe('compatible');

    // Over usable volume (6 units * 0.08m3 = 0.48m3 + 0.40 = 0.88 > 0.80 usable)
    const overVol = await app.inject({
      method: 'POST',
      url: '/api/v1/capacity/compatibility-check',
      payload: { warehouseId: whId, locationId: chilledLocId, productId: productChilledId, qtyBase: 6 },
    });
    expect(overVol.statusCode).toBe(200);
    expect(overVol.json().data.outcome).toBe('incompatible');
    expect(overVol.json().data.reasons.some((r: { code: string }) => r.code === 'MAX_VOLUME_EXCEEDED')).toBe(true);

    // Chilled food-grade product in ambient non-food-grade zone
    const badEnv = await app.inject({
      method: 'POST',
      url: '/api/v1/capacity/compatibility-check',
      payload: { warehouseId: whId, locationId: ambientLocId, productId: productChilledId, qtyBase: 1 },
    });
    expect(badEnv.statusCode).toBe(200);
    expect(badEnv.json().data.outcome).toBe('incompatible');
    expect(badEnv.json().data.reasons.some((r: { code: string }) => r.code === 'TEMPERATURE_INCOMPATIBLE')).toBe(true);
    expect(badEnv.json().data.reasons.some((r: { code: string }) => r.code === 'FOOD_GRADE_REQUIRED')).toBe(true);

    // Dedicated-SKU location rejects second SKU
    const badMix = await app.inject({
      method: 'POST',
      url: '/api/v1/capacity/compatibility-check',
      payload: { warehouseId: whId, locationId: dedicatedLocId, productId: productChilledId, qtyBase: 1 },
    });
    expect(badMix.statusCode).toBe(200);
    expect(badMix.json().data.reasons.some((r: { code: string }) => r.code === 'MIXED_SKU_NOT_ALLOWED')).toBe(true);
  });

  it('records environmental readings, creates & resolves violations without mutating inventory, and enforces 403 isolation', async () => {
    const readRes = await app.inject({
      method: 'POST',
      url: '/api/v1/capacity/environmental-readings',
      payload: {
        warehouseId: whId,
        locationId: chilledLocId,
        sourceSystem: 'sensor_gateway',
        deviceId: 'TH-01',
        recordedTempC: 12.5,
      },
    });
    expect(readRes.statusCode).toBe(201);
    const viols = readRes.json().data.violationsCreated;
    expect(viols.length).toBe(1);
    expect(viols[0].violationType).toBe('temperature_high');
    expect(viols[0].affectedSkuCount).toBe(1);
    expect(viols[0].affectedQtyBase).toBe(5);

    // Verify inventory_balances was NOT mutated
    const invCheck = await pool.query(
      `SELECT on_hand_qty_base, stock_state FROM inventory_balances WHERE location_id = $1 AND product_id = $2`,
      [chilledLocId, productChilledId],
    );
    expect(Number(invCheck.rows[0]?.on_hand_qty_base)).toBe(5);
    expect(invCheck.rows[0]?.stock_state).toBe('available');

    // Acknowledge -> Resolve
    const ackRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/capacity/environmental-violations/${viols[0].id}`,
      payload: { status: 'acknowledged', expectedVersion: viols[0].version },
    });
    expect(ackRes.statusCode).toBe(200);
    expect(ackRes.json().data.status).toBe('acknowledged');

    // Stale version conflict
    const staleRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/capacity/environmental-violations/${viols[0].id}`,
      payload: { status: 'resolved', expectedVersion: viols[0].version },
    });
    expect(staleRes.statusCode).toBe(409);

    const resolveRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/capacity/environmental-violations/${viols[0].id}`,
      payload: {
        status: 'resolved',
        resolutionNotes: 'Door seal closed; temperature restored to 4°C.',
        expectedVersion: ackRes.json().data.version,
      },
    });
    expect(resolveRes.statusCode).toBe(200);
    expect(resolveRes.json().data.status).toBe('resolved');

    // Warehouse isolation check
    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];
    const forbidden = await app.inject({
      method: 'GET',
      url: `/api/v1/capacity/overview?warehouseId=${whOtherId}`,
    });
    expect(forbidden.statusCode).toBe(403);
    hasGlobalAccess = true;
  });
});
