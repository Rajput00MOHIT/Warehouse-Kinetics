import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WMS-GATE01: Gate & Yard Management Live PostgreSQL Integration Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let managerUserId: string;
  let operatorUserId: string;
  let viewerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let dockLocation1Id: string;
  let dockLocation2Id: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? adminUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    const global = req.headers['x-global-warehouse-access'] !== 'false';
    const whHeader = req.headers['x-warehouse-ids'] as string | undefined;
    req.principal = {
      userId: actorId,
      roles: [actorRole as 'warehouse_admin'],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader ? whHeader.split(',') : [warehouseId],
    };
  };

  beforeAll(async () => {
    pool = createPool({
      DATABASE_URL: DATABASE_URL!,
      NODE_ENV: 'test',
    });
    await runMigrations(pool);

    adminUserId = randomUUID();
    managerUserId = randomUUID();
    operatorUserId = randomUUID();
    viewerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    dockLocation1Id = randomUUID();
    dockLocation2Id = randomUUID();

    // Seed test users
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
        ($1, $5, 'hash', 'Gate Admin', true, true),
        ($2, $6, 'hash', 'Gate Manager', true, false),
        ($3, $7, 'hash', 'Gate Receiver', true, false),
        ($4, $8, 'hash', 'Gate Viewer', true, false)`,
      [
        adminUserId,
        managerUserId,
        operatorUserId,
        viewerUserId,
        `gate-admin-${suffix}@ops.local`,
        `gate-mgr-${suffix}@ops.local`,
        `gate-op-${suffix}@ops.local`,
        `gate-view-${suffix}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES
        ($1, 'warehouse_admin'),
        ($2, 'warehouse_manager'),
        ($3, 'receiving_operator'),
        ($4, 'viewer')`,
      [adminUserId, managerUserId, operatorUserId, viewerUserId],
    );

    // Seed warehouses
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES
        ($1, $3, 'Gate Test Warehouse', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue"]'::jsonb, 'Street 1', 'City', 'State', '123456', 'IN', 4),
        ($2, $4, 'Other Test Warehouse', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue"]'::jsonb, 'Street 2', 'City', 'State', '123456', 'IN', 2)`,
      [warehouseId, otherWarehouseId, `WH-GATE-${suffix}`, `WH-OTHER-${suffix}`],
    );

    // Seed zone & dock locations
    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, 'Inbound Dock Zone', 'ambient', 'non_hazardous', 'active')`,
      [zoneId, warehouseId, `Z-DOCK-${suffix}`],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, status)
       VALUES
        ($1, $3, $4, $5, $7, $7, 'dock', true, 'active'),
        ($2, $3, $4, $6, $8, $8, 'dock', true, 'active')`,
      [
        dockLocation1Id,
        dockLocation2Id,
        warehouseId,
        zoneId,
        `DOCK-01-${suffix}`,
        `DOCK-02-${suffix}`,
        `BC-DOCK-01-${suffix}`,
        `BC-DOCK-02-${suffix}`,
      ],
    );

    app = await buildApp({
      config: { DATABASE_URL: DATABASE_URL!, NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: resolver,
    });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) {
      await pool.query(`DELETE FROM gate_movements WHERE warehouse_id IN ($1, $2)`, [warehouseId, otherWarehouseId]).catch(() => {});
      await pool.query(`DELETE FROM gate_passes WHERE warehouse_id IN ($1, $2)`, [warehouseId, otherWarehouseId]).catch(() => {});
      await pool.query(`DELETE FROM locations WHERE warehouse_id IN ($1, $2)`, [warehouseId, otherWarehouseId]).catch(() => {});
      await pool.query(`DELETE FROM zones WHERE warehouse_id IN ($1, $2)`, [warehouseId, otherWarehouseId]).catch(() => {});
      await pool.query(`DELETE FROM warehouses WHERE id IN ($1, $2)`, [warehouseId, otherWarehouseId]).catch(() => {});
      await pool.query(`DELETE FROM user_roles WHERE user_id IN ($1, $2, $3, $4)`, [
        adminUserId,
        managerUserId,
        operatorUserId,
        viewerUserId,
      ]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id IN ($1, $2, $3, $4)`, [
        adminUserId,
        managerUserId,
        operatorUserId,
        viewerUserId,
      ]).catch(() => {});
      await pool.end();
    }
  });

  it('1. Pre-registers a gate pass, then checks in, assigns dock, marks arrived, completes work, and checks out', async () => {
    // 1. Create / pre-register gate pass
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/gate/passes',
      headers: {
        'x-actor-id': adminUserId,
        'x-actor-role': 'warehouse_admin',
      },
      payload: {
        warehouseId,
        direction: 'inbound',
        vehicleNumber: `TRUCK-${suffix}`,
        trailerNumber: `TRL-${suffix}`,
        vehicleType: 'truck',
        carrierName: 'Swift Logistics',
        driverName: 'John Doe',
        driverPhone: '+919876543210',
        purposeDescription: 'PO Delivery 100 units',
        yardSlot: 'YARD-B01',
      },
    });

    expect(createRes.statusCode).toBe(201);
    const pass = JSON.parse(createRes.payload).data;
    expect(pass.id).toBeTruthy();
    expect(pass.passNumber).toMatch(/^GP-/);
    expect(pass.status).toBe('registered');
    expect(pass.vehicleNumber).toBe(`TRUCK-${suffix}`);
    expect(pass.checkedInAt).toBeNull();

    // 2. Check in at gate
    const checkInRes = await app.inject({
      method: 'POST',
      url: `/api/v1/gate/passes/${pass.id}/check-in`,
      headers: {
        'x-actor-id': operatorUserId,
        'x-actor-role': 'receiving_operator',
      },
      payload: {
        securitySealIn: 'SEAL-IN-9876',
        odometerIn: 45200,
        yardSlot: 'YARD-BAY-03',
        notes: 'Driver passed physical inspection',
      },
    });

    expect(checkInRes.statusCode).toBe(200);
    const checkedInPass = JSON.parse(checkInRes.payload).data;
    expect(checkedInPass.status).toBe('checked_in');
    expect(checkedInPass.checkedInAt).toBeTruthy();
    expect(checkedInPass.securitySealIn).toBe('SEAL-IN-9876');
    expect(checkedInPass.yardSlot).toBe('YARD-BAY-03');

    // 3. Assign dock
    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/gate/passes/${pass.id}/assign-dock`,
      headers: {
        'x-actor-id': operatorUserId,
        'x-actor-role': 'receiving_operator',
      },
      payload: {
        dockLocationId: dockLocation1Id,
        notes: 'Cleared for Dock 01',
      },
    });

    expect(assignRes.statusCode).toBe(200);
    const dockAssignedPass = JSON.parse(assignRes.payload).data;
    expect(dockAssignedPass.status).toBe('dock_assigned');
    expect(dockAssignedPass.dockLocationId).toBe(dockLocation1Id);

    // 4. Verify Dock is now occupied / reserved
    const docksRes = await app.inject({
      method: 'GET',
      url: `/api/v1/gate/docks?warehouseId=${warehouseId}`,
      headers: {
        'x-actor-id': adminUserId,
        'x-actor-role': 'warehouse_admin',
      },
    });
    expect(docksRes.statusCode).toBe(200);
    const docks = JSON.parse(docksRes.payload).data;
    const dock1 = docks.find((d: { id: string }) => d.id === dockLocation1Id);
    expect(dock1).toBeTruthy();
    expect(dock1.occupancyStatus).toBe('reserved');
    expect(dock1.currentPass?.id).toBe(pass.id);

    // 5. Try to assign same dock to another pass -> should fail with 409 CONFLICT
    const secondPassRes = await app.inject({
      method: 'POST',
      url: '/api/v1/gate/passes',
      headers: {
        'x-actor-id': adminUserId,
        'x-actor-role': 'warehouse_admin',
      },
      payload: {
        warehouseId,
        direction: 'inbound',
        vehicleNumber: `TRUCK-2-${suffix}`,
        driverName: 'Jane Smith',
        autoCheckIn: true,
      },
    });
    const secondPass = JSON.parse(secondPassRes.payload).data;

    const conflictAssignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/gate/passes/${secondPass.id}/assign-dock`,
      headers: {
        'x-actor-id': operatorUserId,
        'x-actor-role': 'receiving_operator',
      },
      payload: {
        dockLocationId: dockLocation1Id,
      },
    });
    expect(conflictAssignRes.statusCode).toBe(409);

    // 6. Mark dock arrived
    const arrivedRes = await app.inject({
      method: 'POST',
      url: `/api/v1/gate/passes/${pass.id}/dock-arrived`,
      headers: {
        'x-actor-id': operatorUserId,
        'x-actor-role': 'receiving_operator',
      },
      payload: {
        notes: 'Spotted at dock',
      },
    });
    expect(arrivedRes.statusCode).toBe(200);
    expect(JSON.parse(arrivedRes.payload).data.status).toBe('at_dock');

    // 7. Complete loading/unloading work
    const completeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/gate/passes/${pass.id}/complete-work`,
      headers: {
        'x-actor-id': operatorUserId,
        'x-actor-role': 'receiving_operator',
      },
      payload: {
        notes: 'Unloaded 100 units successfully',
      },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(JSON.parse(completeRes.payload).data.status).toBe('work_completed');

    // 8. Check out at gate
    const checkOutRes = await app.inject({
      method: 'POST',
      url: `/api/v1/gate/passes/${pass.id}/check-out`,
      headers: {
        'x-actor-id': operatorUserId,
        'x-actor-role': 'receiving_operator',
      },
      payload: {
        securitySealOut: 'SEAL-OUT-1122',
        odometerOut: 45205,
        notes: 'Vehicle departed gate',
      },
    });
    expect(checkOutRes.statusCode).toBe(200);
    const checkedOutPass = JSON.parse(checkOutRes.payload).data;
    expect(checkedOutPass.status).toBe('checked_out');
    expect(checkedOutPass.checkedOutAt).toBeTruthy();
    expect(checkedOutPass.securitySealOut).toBe('SEAL-OUT-1122');
    expect(checkedOutPass.dwellTimeMinutes).toBeGreaterThanOrEqual(0);

    // 9. Fetch pass detail and verify movement history
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/gate/passes/${pass.id}`,
      headers: {
        'x-actor-id': viewerUserId,
        'x-actor-role': 'viewer',
      },
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = JSON.parse(detailRes.payload).data;
    expect(detail.movements).toBeDefined();
    expect(detail.movements.length).toBe(6); // registered, checked_in, dock_assigned, dock_arrived, work_completed, checked_out

    // Clean up second pass
    await app.inject({
      method: 'POST',
      url: `/api/v1/gate/passes/${secondPass.id}/cancel`,
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: { cancelReason: 'Test cleanup' },
    });
  });

  it('2. Enforces warehouse-scope isolation and RBAC role restrictions', async () => {
    // Viewer cannot mutate gate passes
    const viewerCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/gate/passes',
      headers: {
        'x-actor-id': viewerUserId,
        'x-actor-role': 'viewer',
      },
      payload: {
        warehouseId,
        direction: 'inbound',
        vehicleNumber: `FORBIDDEN-${suffix}`,
        driverName: 'Illegal Driver',
      },
    });
    expect(viewerCreate.statusCode).toBe(403);

    // Out-of-scope warehouse rejection
    const outOfScopeCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/gate/passes',
      headers: {
        'x-actor-id': managerUserId,
        'x-actor-role': 'warehouse_manager',
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': warehouseId, // manager only has warehouseId
      },
      payload: {
        warehouseId: otherWarehouseId, // trying to create in otherWarehouseId
        direction: 'inbound',
        vehicleNumber: `SCOPED-${suffix}`,
        driverName: 'Scoped Driver',
      },
    });
    expect(outOfScopeCreate.statusCode).toBe(403);

    // Summary endpoint returns aggregate stats
    const summaryRes = await app.inject({
      method: 'GET',
      url: `/api/v1/gate/summary?warehouseId=${warehouseId}`,
      headers: {
        'x-actor-id': viewerUserId,
        'x-actor-role': 'viewer',
      },
    });
    expect(summaryRes.statusCode).toBe(200);
    const summary = JSON.parse(summaryRes.payload).data;
    expect(summary.totalActiveInYard).toBeDefined();
    expect(summary.waitingCheckIn).toBeDefined();
    expect(summary.atDock).toBeDefined();
    expect(summary.checkedOutToday).toBeDefined();
  });
});
