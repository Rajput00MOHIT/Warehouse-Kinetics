import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import {
  calculateAttendanceMetrics,
  computeShiftWindowUtc,
  formatUtcInTimeZone,
  zonedDateTimeToUtc,
} from '../src/modules/labour/shift-time.utils.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describe('Shift Timezone & Attendance Calculation Unit Tests', () => {
  it('converts normal and overnight shifts accurately to UTC for Asia/Kolkata (+05:30)', () => {
    const normal = computeShiftWindowUtc('2026-12-07', '09:00', '18:00', 'Asia/Kolkata');
    expect(normal.isOvernight).toBe(false);
    expect(normal.durationMinutes).toBe(540);
    expect(normal.scheduleDay).toBe('mon');
    expect(normal.plannedStartAt.toISOString()).toBe('2026-12-07T03:30:00.000Z');
    expect(normal.plannedEndAt.toISOString()).toBe('2026-12-07T12:30:00.000Z');

    const overnight = computeShiftWindowUtc('2026-12-07', '22:00', '06:00', 'Asia/Kolkata');
    expect(overnight.isOvernight).toBe(true);
    expect(overnight.durationMinutes).toBe(480);
    expect(overnight.scheduleDay).toBe('mon');
    // 22:00 IST on Dec 7 = 16:30 UTC on Dec 7
    expect(overnight.plannedStartAt.toISOString()).toBe('2026-12-07T16:30:00.000Z');
    // 06:00 IST on Dec 8 = 00:30 UTC on Dec 8
    expect(overnight.plannedEndAt.toISOString()).toBe('2026-12-08T00:30:00.000Z');
  });

  it('derives attendance date, day, and 24h time from UTC timestamp in warehouse timezone', () => {
    // 2026-12-07T20:00:00.000Z is 2026-12-08 01:30 (tue) in Asia/Kolkata (+05:30)
    const utcInstant = new Date('2026-12-07T20:00:00.000Z');
    const ist = formatUtcInTimeZone(utcInstant, 'Asia/Kolkata');
    expect(ist).toEqual({ date: '2026-12-08', day: 'tue', time: '01:30' });

    // Same UTC instant is 2026-12-07 15:00 (mon) in America/New_York (-05:00)
    const ny = formatUtcInTimeZone(utcInstant, 'America/New_York');
    expect(ny).toEqual({ date: '2026-12-07', day: 'mon', time: '15:00' });

    // Round-trip zonedDateTimeToUtc
    const roundTrip = zonedDateTimeToUtc('2026-12-08', '01:30', 'Asia/Kolkata');
    expect(roundTrip.toISOString()).toBe('2026-12-07T20:00:00.000Z');
  });

  it('calculates late arrival, early departure, and worked minutes accurately', () => {
    const plannedStartAt = new Date('2026-12-07T03:30:00.000Z'); // 09:00 IST
    const plannedEndAt = new Date('2026-12-07T12:30:00.000Z'); // 18:00 IST
    const clockInAt = new Date('2026-12-07T03:45:00.000Z'); // 15m late
    const clockOutAt = new Date('2026-12-07T12:10:00.000Z'); // 20m early

    const metrics = calculateAttendanceMetrics({
      clockInAt,
      clockOutAt,
      plannedStartAt,
      plannedEndAt,
      breakMinutes: 30,
    });
    expect(metrics.lateArrivalMinutes).toBe(15);
    expect(metrics.earlyDepartureMinutes).toBe(20);
    expect(metrics.workedMinutes).toBe(475);
  });
});

describePg('Shift Management Upgrade PostgreSQL Integration Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminId = '';
  let warehouseId = '';
  const sfx = `sh${String(Date.now()).slice(-6)}`;

  const resolver: TestPrincipalResolver = async (req) => {
    req.principal = {
      userId: adminId,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    } as never;
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL!, NODE_ENV: 'test' } as never)!;
    await runMigrations(pool);

    adminId = randomUUID();
    warehouseId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, full_name, employee_id, password_hash, has_global_warehouse_access)
       VALUES ($1, $2, 'Shift Upgrade Admin', $3, 'hash', true)`,
      [adminId, `shift-adm-${sfx}@test.local`, `EMP-${sfx}`],
    );
    await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_admin')`, [adminId]);

    app = await buildApp({ pool, testPrincipalResolver: resolver });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('creates a warehouse with multiple custom-named shifts including overnight shift', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `WH-${sfx.toUpperCase()}`,
        name: `Shift Test WH ${sfx}`,
        warehouseType: 'fulfilment_centre',
        timezone: 'Asia/Kolkata',
        workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
        shifts: [
          { name: 'Morning', startTime: '06:00', endTime: '14:00' },
          { name: 'Evening', startTime: '14:00', endTime: '22:00' },
          { name: 'Night', startTime: '22:00', endTime: '06:00' },
        ],
        addressLine1: '100 Shift Ave',
        city: 'Harda',
        state: 'MP',
        postalCode: '461331',
        country: 'IN',
        dockCount: 2,
        activateImmediately: true,
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    const wh = res.json().data;
    warehouseId = wh.id;
    expect(wh.shifts).toHaveLength(3);
    expect(wh.shifts[0]).toMatchObject({ name: 'Morning', startTime: '06:00', endTime: '14:00', isOvernight: false, durationMinutes: 480 });
    expect(wh.shifts[2]).toMatchObject({ name: 'Night', startTime: '22:00', endTime: '06:00', isOvernight: true, durationMinutes: 480 });
  });

  it('creates normal and overnight shift schedules with UTC planned timestamps and rejects identical start/end times', async () => {
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/v1/labour/schedules',
      payload: {
        warehouseId,
        shiftName: 'Invalid Shift',
        scheduleDate: '2026-12-07',
        startTime: '09:00',
        endTime: '09:00',
        targetHeadcount: 2,
      },
    });
    expect(badRes.statusCode).toBe(400);

    const nightRes = await app.inject({
      method: 'POST',
      url: '/api/v1/labour/schedules',
      payload: {
        warehouseId,
        shiftName: 'Night',
        scheduleDate: '2026-12-07',
        startTime: '22:00',
        endTime: '06:00',
        targetHeadcount: 4,
      },
    });
    expect(nightRes.statusCode, nightRes.body).toBe(201);
    const schedule = nightRes.json().data;
    expect(schedule.shiftName).toBe('Night');
    expect(schedule.timezone).toBe('Asia/Kolkata');
    expect(schedule.scheduleDay).toBe('mon');
    expect(schedule.isOvernight).toBe(true);
    expect(schedule.durationMinutes).toBe(480);
    expect(schedule.plannedStartAt).toBe('2026-12-07T16:30:00.000Z');
    expect(schedule.plannedEndAt).toBe('2026-12-08T00:30:00.000Z');
  });

  it('has attendance_records table ready for future Clock-In / Clock-Out integration', async () => {
    const colRes = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'attendance_records'`,
    );
    const cols = colRes.rows.map((r) => r.column_name);
    expect(cols).toEqual(
      expect.arrayContaining([
        'employee_id',
        'shift_schedule_id',
        'clock_in_at',
        'clock_out_at',
        'attendance_date',
        'attendance_day',
        'timezone',
        'late_arrival_minutes',
        'early_departure_minutes',
      ]),
    );
  });

  it('transitions warehouse to maintenance with maintenanceUntil and clears it on activate', async () => {
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const badRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/status`,
      payload: {
        status: 'maintenance',
        reason: 'Electrical inspection',
        maintenanceUntil: pastIso,
      },
    });
    expect(badRes.statusCode).toBe(400);

    const futureIso = new Date(Date.now() + 2 * 3600_000).toISOString();
    const maintRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/status`,
      payload: {
        status: 'maintenance',
        reason: 'Electrical inspection',
        maintenanceUntil: futureIso,
      },
    });
    expect(maintRes.statusCode, maintRes.body).toBe(200);
    expect(maintRes.json().data.status).toBe('maintenance');
    expect(maintRes.json().data.maintenanceUntil).toBe(futureIso);
    expect(maintRes.json().data.maintenanceReason).toBe('Electrical inspection');

    const activeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/status`,
      payload: {
        status: 'active',
        reason: 'Maintenance completed',
      },
    });
    expect(activeRes.statusCode, activeRes.body).toBe(200);
    expect(activeRes.json().data.status).toBe('active');
    expect(activeRes.json().data.maintenanceUntil).toBeNull();
    expect(activeRes.json().data.maintenanceReason).toBeNull();
  });
});
