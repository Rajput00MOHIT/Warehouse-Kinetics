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

describePg('WMS-LABOUR01: Labour & Shift Management Live PostgreSQL Integration Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let supervisorUserId: string;
  let worker1UserId: string;
  let worker2UserId: string;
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
    worker1UserId = randomUUID();
    worker2UserId = randomUUID();
    viewerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    zoneId = randomUUID();

    // Insert test warehouses
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES 
         ($1, $2, $3, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '101 Ops St', 'City', 'State', '123456', 'IN', 4),
         ($4, $5, $6, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '202 Ops St', 'City', 'State', '123456', 'IN', 4)
       ON CONFLICT (id) DO NOTHING`,
      [warehouseId, `W-LAB-${suffix}`, `Warehouse Labour ${suffix}`, otherWarehouseId, `W-OTH-${suffix}`, `Warehouse Other ${suffix}`],
    );

    // Insert test users
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
         ($1, $2, 'hash', 'Labour Admin', true, true),
         ($3, $4, 'hash', 'Labour Supervisor', true, false),
         ($5, $6, 'hash', 'Labour Worker One', true, false),
         ($7, $8, 'hash', 'Labour Worker Two', true, false),
         ($9, $10, 'hash', 'Labour Viewer', true, false)
       ON CONFLICT (id) DO NOTHING`,
      [
        adminUserId, `admin-${suffix}@test.com`,
        supervisorUserId, `sup-${suffix}@test.com`,
        worker1UserId, `worker1-${suffix}@test.com`,
        worker2UserId, `worker2-${suffix}@test.com`,
        viewerUserId, `viewer-${suffix}@test.com`,
      ],
    );

    // Assign user warehouse scopes
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id)
       VALUES ($1, $2), ($3, $4), ($5, $6), ($7, $8)
       ON CONFLICT DO NOTHING`,
      [supervisorUserId, warehouseId, worker1UserId, warehouseId, worker2UserId, warehouseId, viewerUserId, warehouseId],
    );

    // Insert zone for assignment testing
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, $4, 'ambient', 'general', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [zoneId, warehouseId, `ZN-${suffix}`, `Zone Labour ${suffix}`],
    );

    app = await buildApp({ pool, testPrincipalResolver: resolver });
    await app.ready();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  describe('Workforce Profile Management', () => {
    it('allows warehouse_admin or supervisor to upsert a workforce profile', async () => {
      const payload = {
        badgeNumber: `BADGE-${suffix}-1`,
        phoneNumber: '+15551234567',
        primaryRole: 'picking_operator',
        skills: ['forklift_certified', 'hazmat', 'rf_scanning'],
        employmentType: 'full_time',
        status: 'active',
        hourlyRate: 24.50,
        emergencyContactName: 'Jane Doe',
        emergencyContactPhone: '+15559876543',
      };

      const res = await app.inject({
        method: 'PUT',
        url: `/api/v1/labour/workforce/${worker1UserId}`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-warehouse-ids': warehouseId,
        },
        payload,
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.userId).toBe(worker1UserId);
      expect(body.data.badgeNumber).toBe(payload.badgeNumber);
      expect(body.data.skills).toEqual(payload.skills);
      expect(body.data.hourlyRate).toBe(24.50);
    });

    it('retrieves workforce profiles filtered by warehouse', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/labour/workforce?warehouseId=${warehouseId}&search=Labour+Worker+One`,
        headers: {
          'x-actor-id': adminUserId,
          'x-actor-role': 'warehouse_admin',
        },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(Array.isArray(body.data.items)).toBe(true);
      const found = body.data.items.find((w: { userId: string }) => w.userId === worker1UserId);
      expect(found).toBeDefined();
      expect(found.badgeNumber).toBe(`BADGE-${suffix}-1`);
      expect(found.primaryRole).toBe('picking_operator');
    });

    it('rejects profile update by unauthorized operator', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: `/api/v1/labour/workforce/${worker2UserId}`,
        headers: {
          'x-actor-id': worker1UserId,
          'x-actor-role': 'picking_operator',
          'x-global-warehouse-access': 'false',
        },
        payload: {
          badgeNumber: 'BADGE-HACK',
          primaryRole: 'warehouse_admin',
        },
      });

      expect(res.statusCode).toBe(403);
    });
  });

  describe('Shift Scheduling & Workflow Lifecycle', () => {
    let shiftScheduleId: string;

    it('creates a scheduled shift for a warehouse', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labour/schedules',
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          warehouseId,
          shiftName: `Morning Shift ${suffix}`,
          scheduleDate: new Date().toLocaleDateString('en-CA'),
          startTime: '06:00',
          endTime: '14:30',
          supervisorId: supervisorUserId,
          targetHeadcount: 10,
          notes: 'Standard morning replenishment & outbound wave',
        },
      });

      expect(res.statusCode).toBe(201);
      const body = JSON.parse(res.body);
      const schedule = body.data;
      expect(schedule.id).toBeDefined();
      expect(schedule.warehouseId).toBe(warehouseId);
      expect(schedule.status).toBe('scheduled');
      expect(schedule.targetHeadcount).toBe(10);
      expect(schedule.actualHeadcount).toBe(0);
      shiftScheduleId = schedule.id;
    });

    it('assigns workers to the shift schedule', async () => {
      const res1 = await app.inject({
        method: 'POST',
        url: `/api/v1/labour/schedules/${shiftScheduleId}/assign`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          userId: worker1UserId,
          assignedRole: 'picking_operator',
          assignedZoneId: zoneId,
        },
      });

      expect(res1.statusCode).toBe(201);
      const assignment1 = JSON.parse(res1.body).data;
      expect(assignment1.shiftScheduleId).toBe(shiftScheduleId);
      expect(assignment1.userId).toBe(worker1UserId);
      expect(assignment1.assignedRole).toBe('picking_operator');
      expect(assignment1.assignedZoneId).toBe(zoneId);
      expect(assignment1.attendanceStatus).toBe('scheduled');

      // Assign worker 2 as well
      const res2 = await app.inject({
        method: 'POST',
        url: `/api/v1/labour/schedules/${shiftScheduleId}/assign`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          userId: worker2UserId,
          assignedRole: 'receiving_operator',
        },
      });
      expect(res2.statusCode).toBe(201);

      // Verify headcount updated
      const scheduleRes = await app.inject({
        method: 'GET',
        url: `/api/v1/labour/schedules/${shiftScheduleId}`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-warehouse-ids': warehouseId,
        },
      });
      const updatedSchedule = JSON.parse(scheduleRes.body).data;
      expect(updatedSchedule.actualHeadcount).toBe(2);
      expect(updatedSchedule.assignments.length).toBe(2);
    });

    it('rejects duplicate assignment of the same worker to the shift', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/labour/schedules/${shiftScheduleId}/assign`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          userId: worker1UserId,
          assignedRole: 'picking_operator',
        },
      });

      expect(res.statusCode).toBe(409);
    });

    it('starts the shift schedule (moves to in_progress)', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/labour/schedules/${shiftScheduleId}/start`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-warehouse-ids': warehouseId,
        },
      });

      expect(res.statusCode).toBe(200);
      const schedule = JSON.parse(res.body).data;
      expect(schedule.status).toBe('in_progress');
    });

    describe('Clock Actions & Attendance Transitions', () => {
      let assignmentId: string;

      beforeAll(async () => {
        const scheduleRes = await app.inject({
          method: 'GET',
          url: `/api/v1/labour/schedules/${shiftScheduleId}`,
          headers: {
            'x-actor-id': supervisorUserId,
            'x-actor-role': 'operations_supervisor',
            'x-warehouse-ids': warehouseId,
          },
        });
        const schedule = JSON.parse(scheduleRes.body).data;
        const a1 = schedule.assignments.find((a: { userId: string }) => a.userId === worker1UserId);
        assignmentId = a1.id;
      });

      it('allows worker or supervisor to clock in', async () => {
        const res = await app.inject({
          method: 'POST',
          url: `/api/v1/labour/assignments/${assignmentId}/clock`,
          headers: {
            'x-actor-id': worker1UserId,
            'x-actor-role': 'picking_operator',
            'x-warehouse-ids': warehouseId,
          },
          payload: {
            action: 'clock_in',
            notes: 'Starting morning pick run',
          },
        });

        expect(res.statusCode).toBe(200);
        const assignment = JSON.parse(res.body).data;
        expect(assignment.attendanceStatus).toBe('checked_in');
        expect(assignment.clockInAt).toBeDefined();
      });

      it('records break start and break end', async () => {
        // Start break
        const res1 = await app.inject({
          method: 'POST',
          url: `/api/v1/labour/assignments/${assignmentId}/clock`,
          headers: {
            'x-actor-id': worker1UserId,
            'x-actor-role': 'picking_operator',
            'x-warehouse-ids': warehouseId,
          },
          payload: {
            action: 'start_break',
          },
        });
        expect(res1.statusCode).toBe(200);
        expect(JSON.parse(res1.body).data.attendanceStatus).toBe('on_break');

        // End break
        const res2 = await app.inject({
          method: 'POST',
          url: `/api/v1/labour/assignments/${assignmentId}/clock`,
          headers: {
            'x-actor-id': worker1UserId,
            'x-actor-role': 'picking_operator',
            'x-warehouse-ids': warehouseId,
          },
          payload: {
            action: 'end_break',
          },
        });
        expect(res2.statusCode).toBe(200);
        expect(JSON.parse(res2.body).data.attendanceStatus).toBe('checked_in');
      });

      it('clocks out with handover notes', async () => {
        const res = await app.inject({
          method: 'POST',
          url: `/api/v1/labour/assignments/${assignmentId}/clock`,
          headers: {
            'x-actor-id': worker1UserId,
            'x-actor-role': 'picking_operator',
            'x-warehouse-ids': warehouseId,
          },
          payload: {
            action: 'clock_out',
            handoverNotes: 'Completed Zone A replenishment. Zone B has 2 open pallets.',
          },
        });

        expect(res.statusCode).toBe(200);
        const assignment = JSON.parse(res.body).data;
        expect(assignment.attendanceStatus).toBe('checked_out');
        expect(assignment.clockOutAt).toBeDefined();
        expect(assignment.handoverNotes).toContain('Completed Zone A replenishment');
        expect(assignment.workedMinutes).toBeGreaterThanOrEqual(0);
      });

      it('allows supervisor to override attendance to absent or excused', async () => {
        // Look up worker 2 assignment
        const scheduleRes = await app.inject({
          method: 'GET',
          url: `/api/v1/labour/schedules/${shiftScheduleId}`,
          headers: {
            'x-actor-id': supervisorUserId,
            'x-actor-role': 'operations_supervisor',
            'x-warehouse-ids': warehouseId,
          },
        });
        const schedule = JSON.parse(scheduleRes.body).data;
        const a2 = schedule.assignments.find((a: { userId: string }) => a.userId === worker2UserId);

        const res = await app.inject({
          method: 'PATCH',
          url: `/api/v1/labour/assignments/${a2.id}/attendance`,
          headers: {
            'x-actor-id': supervisorUserId,
            'x-actor-role': 'operations_supervisor',
            'x-warehouse-ids': warehouseId,
          },
          payload: {
            attendanceStatus: 'excused',
            handoverNotes: 'Approved emergency family leave',
          },
        });

        expect(res.statusCode).toBe(200);
        const updated = JSON.parse(res.body).data;
        expect(updated.attendanceStatus).toBe('excused');
        expect(updated.handoverNotes).toBe('Approved emergency family leave');
      });
    });

    describe('Labour Activities & Operational Tracking', () => {
      const refEntityId = randomUUID();

      it('logs a labour activity event', async () => {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/labour/activities',
          headers: {
            'x-actor-id': worker1UserId,
            'x-actor-role': 'picking_operator',
            'x-warehouse-ids': warehouseId,
          },
          payload: {
            warehouseId,
            userId: worker1UserId,
            activityType: 'picking',
            referenceEntityType: 'pick_list',
            referenceEntityId: refEntityId,
            unitsProcessed: 48,
            durationMinutes: 45,
            notes: 'High-density tote picking completed',
          },
        });

        expect(res.statusCode).toBe(201);
        const act = JSON.parse(res.body).data;
        expect(act.id).toBeDefined();
        expect(act.activityType).toBe('picking');
        expect(act.unitsProcessed).toBe(48);
        expect(act.durationMinutes).toBe(45);
      });

      it('queries labour summary KPIs', async () => {
        const res = await app.inject({
          method: 'GET',
          url: `/api/v1/labour/summary?warehouseId=${warehouseId}`,
          headers: {
            'x-actor-id': supervisorUserId,
            'x-actor-role': 'operations_supervisor',
            'x-warehouse-ids': warehouseId,
          },
        });

        expect(res.statusCode).toBe(200);
        const summary = JSON.parse(res.body).data;
        expect(summary.totalScheduledWorkers).toBeGreaterThanOrEqual(1);
        expect(summary.completedShiftsToday).toBeGreaterThanOrEqual(0);
        expect(summary.totalHoursLoggedToday).toBeGreaterThanOrEqual(0);
      });
    });

    it('completes the shift schedule', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/labour/schedules/${shiftScheduleId}/complete`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-warehouse-ids': warehouseId,
        },
      });

      expect(res.statusCode).toBe(200);
      const schedule = JSON.parse(res.body).data;
      expect(schedule.status).toBe('completed');
    });
  });

  describe('Warehouse Scope & RBAC Restrictions', () => {
    it('blocks access to shift schedule in another unauthorized warehouse', async () => {
      // Create schedule in other warehouse using admin
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/labour/schedules',
        headers: {
          'x-actor-id': adminUserId,
          'x-actor-role': 'warehouse_admin',
        },
        payload: {
          warehouseId: otherWarehouseId,
          shiftName: `Other Warehouse Shift ${suffix}`,
          scheduleDate: new Date().toLocaleDateString('en-CA'),
          startTime: '08:00',
          endTime: '16:00',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const otherScheduleId = JSON.parse(createRes.body).data.id;

      // Now supervisor has access only to warehouseId, not otherWarehouseId
      const getRes = await app.inject({
        method: 'GET',
        url: `/api/v1/labour/schedules/${otherScheduleId}`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
      });

      expect(getRes.statusCode).toBe(403);
    });

    it('enforces view-only for viewer role on mutations', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labour/schedules',
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          warehouseId,
          shiftName: `Forbidden Shift ${suffix}`,
          scheduleDate: new Date().toLocaleDateString('en-CA'),
          startTime: '08:00',
          endTime: '16:00',
        },
      });

      expect(res.statusCode).toBe(403);
    });
  });
});
