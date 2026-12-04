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

describePg('WMS-EQUIP01: Equipment & Asset Management Live PostgreSQL Integration Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let supervisorUserId: string;
  let operatorUserId: string;
  let viewerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let zoneId: string;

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
    pool = createPool({
      DATABASE_URL: DATABASE_URL!,
      NODE_ENV: 'test',
    });
    await runMigrations(pool);

    adminUserId = randomUUID();
    supervisorUserId = randomUUID();
    operatorUserId = randomUUID();
    viewerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    zoneId = randomUUID();

    // Insert test warehouses
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES 
         ($1, $2, $3, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '101 Equipment Blvd', 'City', 'State', '123456', 'IN', 4),
         ($4, $5, $6, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '202 Isolation Way', 'City', 'State', '123456', 'IN', 4)
       ON CONFLICT (id) DO NOTHING`,
      [
        warehouseId, `WH-EQ1-${suffix}`, `Warehouse Equip 1 ${suffix}`,
        otherWarehouseId, `WH-EQ2-${suffix}`, `Warehouse Equip 2 ${suffix}`,
      ],
    );

    // Insert test users
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES 
         ($1, $2, 'hash', 'Equip Admin', true, true),
         ($3, $4, 'hash', 'Equip Supervisor', true, false),
         ($5, $6, 'hash', 'Equip Operator', true, false),
         ($7, $8, 'hash', 'Equip Viewer', true, false)
       ON CONFLICT (id) DO NOTHING`,
      [
        adminUserId, `eq-admin-${suffix}@test.com`,
        supervisorUserId, `eq-sup-${suffix}@test.com`,
        operatorUserId, `eq-op-${suffix}@test.com`,
        viewerUserId, `eq-view-${suffix}@test.com`,
      ],
    );

    // Insert user roles
    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES 
         ($1, 'warehouse_admin'),
         ($2, 'operations_supervisor'),
         ($3, 'picking_operator'),
         ($4, 'viewer')
       ON CONFLICT DO NOTHING`,
      [adminUserId, supervisorUserId, operatorUserId, viewerUserId],
    );

    // User warehouse scopes
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id)
       VALUES ($1, $2), ($3, $4), ($5, $6), ($7, $8)
       ON CONFLICT DO NOTHING`,
      [supervisorUserId, warehouseId, operatorUserId, warehouseId, viewerUserId, warehouseId, adminUserId, warehouseId],
    );

    // Insert test zone
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, $4, 'ambient', 'general', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [zoneId, warehouseId, `ZN-EQ-${suffix}`, `Zone Equip ${suffix}`],
    );

    app = await buildApp({ pool, testPrincipalResolver: resolver });
    await app.ready();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  describe('Equipment Registry & Lifecycle', () => {
    let createdEquipmentId: string;
    const assetTag1 = `FL-${suffix}-01`;

    it('creates a new equipment asset successfully', async () => {
      const payload = {
        warehouseId,
        assetTag: assetTag1,
        name: `Toyota Electric Forklift ${suffix}`,
        category: 'forklift',
        status: 'available',
        condition: 'good',
        serialNumber: `SN-TY-${suffix}`,
        modelNumber: '8FBCU25',
        manufacturer: 'Toyota Material Handling',
        assignedZoneId: zoneId,
        operatingHours: 120.5,
        batteryChargePercent: 95,
        notes: 'Equipped with sideshifter',
      };

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/equipment',
        headers: {
          'x-actor-id': adminUserId,
          'x-actor-role': 'warehouse_admin',
        },
        payload,
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.data.assetTag).toBe(assetTag1);
      expect(json.data.status).toBe('available');
      expect(json.data.condition).toBe('good');
      expect(json.data.operatingHours).toBe(120.5);
      createdEquipmentId = json.data.id;
    });

    it('rejects duplicate asset tag within the same warehouse with 409 Conflict', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/equipment',
        headers: {
          'x-actor-id': adminUserId,
          'x-actor-role': 'warehouse_admin',
        },
        payload: {
          warehouseId,
          assetTag: assetTag1,
          name: 'Duplicate Tag Forklift',
          category: 'forklift',
        },
      });

      expect(res.statusCode).toBe(409);
    });

    it('lists equipment filtered by warehouse and category', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment?warehouseId=${warehouseId}&category=forklift`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.length).toBeGreaterThanOrEqual(1);
      expect(json.data.some((item: { id: string }) => item.id === createdEquipmentId)).toBe(true);
      expect(json.meta.pagination.totalItems).toBeGreaterThanOrEqual(1);
    });

    it('updates equipment attributes and updates version', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: `/api/v1/equipment/${createdEquipmentId}`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
        payload: {
          batteryChargePercent: 88,
          notes: 'Updated pre-shift notes',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.batteryChargePercent).toBe(88);
      expect(json.data.notes).toBe('Updated pre-shift notes');
    });
  });

  describe('Equipment Operator Checkout & Return', () => {
    let equipmentId: string;
    const tag = `RT-${suffix}-02`;

    beforeAll(async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/equipment',
        headers: {
          'x-actor-id': adminUserId,
          'x-actor-role': 'warehouse_admin',
        },
        payload: {
          warehouseId,
          assetTag: tag,
          name: `Crown Reach Truck ${suffix}`,
          category: 'reach_truck',
          status: 'available',
          condition: 'excellent',
          operatingHours: 250.0,
        },
      });
      equipmentId = res.json().data.id;
    });

    it('allows operator checkout (assignment)', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/equipment/${equipmentId}/assign`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {
          userId: operatorUserId,
          operatingHours: 250.0,
          condition: 'excellent',
          notes: 'Morning shift pick run',
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.data.status).toBe('active');
      expect(json.data.userId).toBe(operatorUserId);

      // Verify equipment status changed to assigned
      const eqRes = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment/${equipmentId}`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
      });
      expect(eqRes.json().data.status).toBe('assigned');
      expect(eqRes.json().data.assignedUserId).toBe(operatorUserId);
    });

    it('rejects double-checkout when equipment is already assigned', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/equipment/${equipmentId}/assign`,
        headers: {
          'x-actor-id': adminUserId,
          'x-actor-role': 'warehouse_admin',
        },
        payload: {
          userId: supervisorUserId,
        },
      });

      expect(res.statusCode).toBe(400);
    });

    it('returns equipment with updated operating hours and condition', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/equipment/${equipmentId}/return`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {
          operatingHours: 257.5,
          condition: 'good',
          notes: 'Shift complete, parked at bay 3',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.status).toBe('returned');
      expect(json.data.checkinOperatingHours).toBe(257.5);

      // Verify equipment is available again and hours updated
      const eqRes = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment/${equipmentId}`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
      });
      expect(eqRes.json().data.status).toBe('available');
      expect(eqRes.json().data.assignedUserId).toBeNull();
      expect(eqRes.json().data.operatingHours).toBe(257.5);
    });

    it('retrieves assignment history for equipment', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment/${equipmentId}/assignments`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.length).toBeGreaterThanOrEqual(1);
      expect(json.data[0].status).toBe('returned');
    });
  });

  describe('Pre-Shift Safety Inspections & Auto-Damaged State', () => {
    let inspectEquipmentId: string;
    const tag = `PJ-${suffix}-03`;

    beforeAll(async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/equipment',
        headers: {
          'x-actor-id': adminUserId,
          'x-actor-role': 'warehouse_admin',
        },
        payload: {
          warehouseId,
          assetTag: tag,
          name: `Electric Pallet Jack ${suffix}`,
          category: 'pallet_jack',
          status: 'available',
          condition: 'good',
        },
      });
      inspectEquipmentId = res.json().data.id;
    });

    it('records a passing pre-shift inspection', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/equipment/${inspectEquipmentId}/inspections`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {
          inspectionType: 'pre_shift',
          result: 'pass',
          checklist: {
            brakes: 'pass',
            hydraulics: 'pass',
            horn: 'pass',
            emergencyStop: 'pass',
          },
          odometerHours: 45.0,
          notes: 'All safety checks verified',
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.data.result).toBe('pass');
      expect(json.data.inspectionType).toBe('pre_shift');

      // Verify equipment status remains available
      const eqRes = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment/${inspectEquipmentId}`,
        headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      });
      expect(eqRes.json().data.status).toBe('available');
    });

    it('records a failed safety inspection and transitions equipment status to damaged', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/equipment/${inspectEquipmentId}/inspections`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {
          inspectionType: 'post_shift',
          result: 'fail',
          checklist: {
            brakes: 'fail',
            hydraulics: 'pass',
            horn: 'pass',
          },
          defectsReported: 'Brakes spongy, fluid leaking from left cylinder',
        },
      });

      expect(res.statusCode).toBe(201);
      expect(res.json().data.result).toBe('fail');

      // Verify equipment automatically updated to damaged
      const eqRes = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment/${inspectEquipmentId}`,
        headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      });
      expect(eqRes.json().data.status).toBe('damaged');
      expect(eqRes.json().data.condition).toBe('critical');
    });

    it('prevents assignment of damaged equipment', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/equipment/${inspectEquipmentId}/assign`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {
          userId: operatorUserId,
        },
      });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('Maintenance & Repair Management', () => {
    let maintEquipmentId: string;
    let logId: string;
    const tag = `OP-${suffix}-04`;

    beforeAll(async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/equipment',
        headers: {
          'x-actor-id': adminUserId,
          'x-actor-role': 'warehouse_admin',
        },
        payload: {
          warehouseId,
          assetTag: tag,
          name: `Raymond Order Picker ${suffix}`,
          category: 'order_picker',
          status: 'available',
          condition: 'good',
        },
      });
      maintEquipmentId = res.json().data.id;
    });

    it('logs breakdown maintenance and automatically transitions status to under_maintenance', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/equipment/maintenance',
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
        payload: {
          equipmentId: maintEquipmentId,
          type: 'breakdown',
          priority: 'high',
          title: 'Mast hydraulic hose burst',
          description: 'Hydraulic leak during rack lift operation in aisle 4',
          vendorName: 'Raymond Service Direct',
          scheduledDate: '2026-12-01',
          cost: 450.0,
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.data.type).toBe('breakdown');
      expect(json.data.priority).toBe('high');
      logId = json.data.id;

      // Verify equipment is now under_maintenance
      const eqRes = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment/${maintEquipmentId}`,
        headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      });
      expect(eqRes.json().data.status).toBe('under_maintenance');
    });

    it('lists maintenance logs for warehouse', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment/maintenance?warehouseId=${warehouseId}&status=scheduled`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.length).toBeGreaterThanOrEqual(1);
      expect(json.data.some((m: { id: string }) => m.id === logId)).toBe(true);
    });

    it('completes maintenance log and restores equipment status to available', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/v1/equipment/maintenance/${logId}`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
        payload: {
          status: 'completed',
          technicianName: 'Bob Builder',
          partsReplaced: 'High-pressure hydraulic hose 24ft, O-rings, fluid refill',
          downtimeMinutes: 180,
          cost: 520.0,
          notes: 'Tested under full 1500kg load test; no leaks detected.',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.status).toBe('completed');
      expect(json.data.downtimeMinutes).toBe(180);

      // Verify equipment status restored to available
      const eqRes = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment/${maintEquipmentId}`,
        headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      });
      expect(eqRes.json().data.status).toBe('available');
      expect(eqRes.json().data.condition).toBe('good');
    });
  });

  describe('KPI Summary & RBAC Scope Enforcement', () => {
    it('returns equipment summary KPIs for the warehouse', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/equipment/summary?warehouseId=${warehouseId}`,
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.totalAssets).toBeGreaterThanOrEqual(3);
      expect(json.data.availableCount).toBeGreaterThanOrEqual(1);
    });

    it('denies viewer mutation (POST /equipment) with 403 Forbidden', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/equipment',
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
        },
        payload: {
          warehouseId,
          assetTag: `VW-${suffix}`,
          name: 'Unauthorized Forklift',
          category: 'forklift',
        },
      });

      expect(res.statusCode).toBe(403);
    });

    it('denies cross-warehouse equipment creation when not scoped', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/equipment',
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId, // supervisor only has warehouseId, NOT otherWarehouseId
        },
        payload: {
          warehouseId: otherWarehouseId,
          assetTag: `OTHER-${suffix}`,
          name: 'Forbidden Cross-Warehouse Asset',
          category: 'forklift',
        },
      });

      expect(res.statusCode).toBe(403);
    });
  });
});
