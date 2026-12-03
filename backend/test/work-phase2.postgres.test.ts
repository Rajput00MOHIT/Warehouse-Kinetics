import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Task #42 (Backlog 03 · WMS-WORK01 Phase 2): Six Remaining Source Adapters', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const userId = randomUUID();
  const whId = randomUUID();
  const clientId = randomUUID();
  const zoneId = randomUUID();
  const stageLocId = randomUUID();
  const inboundId = randomUUID();
  const ccSessionId = randomUUID();
  const rmaId = randomUUID();
  const gatePassId = randomUUID();
  const equipId = randomUUID();
  const maintId = randomUUID();

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId,
      email: 'work-p2@ops.local',
      fullName: 'Phase 2 Supervisor',
      roles: ['warehouse_admin', 'warehouse_manager', 'supervisor', 'operator'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
      sessionId: 'work-p2-session',
      csrfToken: 'work-p2-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Phase 2 Supervisor', true, true)`,
      [userId, `wp2-${userId.slice(0, 6)}@ops.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'Phase 2 WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active')`,
      [whId, `WP2-${whId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'P2 Client LLC', 'P2 Client', 'bill@p2.local', '100 Way', 'active')`,
      [clientId, `P2C-${clientId.slice(0, 6)}`],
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
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_dispatch_eligible, status)
       VALUES ($1, $2, $3, 'STG-P2', 'BC-STG-P2', 'QR-STG-P2', 'floor_bay', 'staging', true, true, 'active')`,
      [stageLocId, whId, zoneId],
    );

    // 1. Receiving (WH-04)
    await pool.query(
      `INSERT INTO inbound_orders (id, warehouse_id, client_id, inbound_number, reference_type, reference_number, status, created_by)
       VALUES ($1, $2, $3, $4, 'ASN', 'ASN-P2-01', 'arrived', $5)`,
      [inboundId, whId, clientId, `INB-P2-${inboundId.slice(0, 6)}`, userId],
    );

    // 2. Cycle Count (WH-06)
    await pool.query(
      `INSERT INTO cycle_count_sessions (id, count_number, warehouse_id, client_id, scope_type, is_blind, status, created_by)
       VALUES ($1, $2, $3, $4, 'location', true, 'in_progress', $5)`,
      [ccSessionId, `CC-P2-${ccSessionId.slice(0, 6)}`, whId, clientId, userId],
    );

    // 3. Returns (WH-12)
    await pool.query(
      `INSERT INTO rma_requests (id, rma_number, warehouse_id, client_id, return_type, status, created_by)
       VALUES ($1, $2, $3, $4, 'customer_return', 'expected', $5)`,
      [rmaId, `RMA-P2-${rmaId.slice(0, 6)}`, whId, clientId, userId],
    );

    // 4. Gate & Yard (WMS-GATE01)
    await pool.query(
      `INSERT INTO gate_passes (id, pass_number, warehouse_id, direction, vehicle_number, driver_name, status, checked_in_at, checked_in_by, created_by)
       VALUES ($1, $2, $3, 'inbound', 'TRK-P2-01', 'John Driver', 'checked_in', CURRENT_TIMESTAMP, $4, $4)`,
      [gatePassId, `GP-P2-${gatePassId.slice(0, 6)}`, whId, userId],
    );

    // 5. Equipment (WMS-EQUIP01)
    await pool.query(
      `INSERT INTO equipment (id, warehouse_id, asset_tag, name, category, status, condition)
       VALUES ($1, $2, $3, 'Forklift P2', 'forklift', 'under_maintenance', 'fair')`,
      [equipId, whId, `EQ-P2-${equipId.slice(0, 6)}`],
    );
    await pool.query(
      `INSERT INTO equipment_maintenance_logs (id, equipment_id, warehouse_id, type, status, priority, title, reported_by)
       VALUES ($1, $2, $3, 'breakdown', 'scheduled', 'high', 'Hydraulic Leak Repair', $4)`,
      [maintId, equipId, whId, userId],
    );
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('synchronizes all remaining operational source adapters idempotently without duplicating records', async () => {
    const sync1 = await app.inject({
      method: 'POST',
      url: '/api/v1/work/sync',
      payload: { warehouseId: whId },
    });
    expect(sync1.statusCode).toBe(200);
    expect(sync1.json().data.createdCount).toBe(5);

    // Repeated sync must not duplicate work items
    const sync2 = await app.inject({
      method: 'POST',
      url: '/api/v1/work/sync',
      payload: { warehouseId: whId },
    });
    expect(sync2.statusCode).toBe(200);
    expect(sync2.json().data.createdCount).toBe(0);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/work/items?warehouseId=${whId}`,
    });
    const categories = (listRes.json().data as Array<{ workCategory: string }>).map(
      (i) => i.workCategory,
    );
    expect(categories).toContain('receiving');
    expect(categories).toContain('cycle_count');
    expect(categories).toContain('returns');
    expect(categories).toContain('gate_yard');
    expect(categories).toContain('equipment');
  });

  it('propagates source completion and cancellation safely', async () => {
    await pool.query(`UPDATE inbound_orders SET status = 'completed', completed_at = CURRENT_TIMESTAMP WHERE id = $1`, [inboundId]);
    await pool.query(`UPDATE gate_passes SET status = 'cancelled', cancelled_by = $2, cancel_reason = 'No show' WHERE id = $1`, [gatePassId, userId]);

    const syncRes = await app.inject({
      method: 'POST',
      url: '/api/v1/work/sync',
      payload: { warehouseId: whId },
    });
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.json().data.updatedCount).toBeGreaterThanOrEqual(2);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/work/items?warehouseId=${whId}`,
    });
    const items = listRes.json().data as Array<{ workCategory: string; status: string }>;
    expect(items.find((i) => i.workCategory === 'receiving')?.status).toBe('completed');
    expect(items.find((i) => i.workCategory === 'gate_yard')?.status).toBe('cancelled');
  });
});
