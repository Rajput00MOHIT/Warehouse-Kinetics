import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WMS-WORK01: Unified Warehouse Work Orchestration & Labor Dispatch', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const supervisorId = randomUUID();
  const eligibleWorkerId = randomUUID();
  const absentWorkerId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const productId = randomUUID();
  const zoneId = randomUUID();
  const pickLocId = randomUUID();
  const resLocId = randomUUID();
  const shiftId = randomUUID();

  let currentUserId = supervisorId;
  let currentWarehouseAccess: string[] = [];
  let hasGlobalAccess = true;

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId: currentUserId,
      email: 'work-supervisor@ops.local',
      fullName: 'Work Supervisor',
      roles: ['warehouse_admin', 'warehouse_manager', 'supervisor', 'operator'],
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'work-test-session',
      csrfToken: 'work-test-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $4, 'hash', 'Work Supervisor', true, true),
              ($2, $5, 'hash', 'Eligible Operator', true, false),
              ($3, $6, 'hash', 'Absent Operator', true, false)`,
      [
        supervisorId,
        eligibleWorkerId,
        absentWorkerId,
        `sup-${supervisorId.slice(0, 6)}@ops.local`,
        `op-ok-${eligibleWorkerId.slice(0, 6)}@ops.local`,
        `op-abs-${absentWorkerId.slice(0, 6)}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'Work WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `WRK-${whId.slice(0, 6)}`, whOtherId, `OTH-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $3), ($2, $3)`,
      [eligibleWorkerId, absentWorkerId, whId],
    );

    await pool.query(
      `INSERT INTO workforce_profiles (user_id, primary_role, skills, status)
       VALUES ($1, 'picking', '["picking","replenishment","movement"]'::jsonb, 'active'),
              ($2, 'picking', '["picking","replenishment"]'::jsonb, 'active')`,
      [eligibleWorkerId, absentWorkerId],
    );

    await pool.query(
      `INSERT INTO shift_schedules (id, warehouse_id, shift_name, schedule_date, start_time, end_time, status, created_by)
       VALUES ($1, $2, 'Morning Shift', CURRENT_DATE, '08:00', '16:00', 'in_progress', $3)`,
      [shiftId, whId, supervisorId],
    );

    await pool.query(
      `INSERT INTO shift_assignments (id, shift_schedule_id, warehouse_id, user_id, assigned_role, attendance_status)
       VALUES ($1, $3, $4, $5, 'operator', 'checked_in'),
              ($2, $3, $4, $6, 'operator', 'absent')`,
      [randomUUID(), randomUUID(), shiftId, whId, eligibleWorkerId, absentWorkerId],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'Work Client LLC', 'Work Client', 'bill@wrk.local', '100 Way', 'active')`,
      [clientId, `WC-${clientId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'AMB', 'Ambient', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, whId],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_picking_eligible, is_replenishment_eligible, status)
       VALUES ($1, $3, $4, 'FP-W1', 'BC-W1', 'QR-W1', 'bin', 'pick', true, true, true, 'active'),
              ($2, $3, $4, 'RES-W1', 'BC-W2', 'QR-W2', 'bin', 'reserve', true, false, true, 'active')`,
      [pickLocId, resLocId, whId, zoneId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, environment_type, hazard_class, picking_rule, status)
       VALUES ($1, $2, $3, 'Work Widget', 'unit', 'ambient', 'non_hazardous', 'FIFO', 'active')`,
      [productId, clientId, `SKU-W-${productId.slice(0, 6)}`],
    );

    // Seed authoritative tasks: 1 replenishment recommendation + 1 pick_wave (with wave_id dependency)
    const rplId = randomUUID();
    const waveId = randomUUID();
    await pool.query(
      `INSERT INTO pick_waves (id, wave_number, warehouse_id, wave_type, status, priority, created_by)
       VALUES ($1, $2, $3, 'cluster', 'draft', 'urgent', $4)`,
      [waveId, `WAV-W-${waveId.slice(0, 6)}`, whId, supervisorId],
    );
    await pool.query(
      `INSERT INTO replenishment_recommendations (
         id, recommendation_number, warehouse_id, client_id, product_id, wave_id,
         destination_location_id, suggested_source_location_id, recommended_qty_base, remaining_qty_base,
         priority, status, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 20, 20, 'urgent', 'planned', $9)`,
      [rplId, `RPL-W-${rplId.slice(0, 6)}`, whId, clientId, productId, waveId, pickLocId, resLocId, supervisorId],
    );
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('synchronizes authoritative tasks without duplicates and links replenishment -> wave dependencies', async () => {
    const sync1 = await app.inject({
      method: 'POST',
      url: '/api/v1/work/sync',
      payload: { warehouseId: whId },
    });
    expect(sync1.statusCode).toBe(200);
    expect(sync1.json().data.createdCount).toBe(2);
    expect(sync1.json().data.dependencyLinksCreated).toBe(1);

    // Second sync must not duplicate work items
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
    const items = listRes.json().data as Array<{
      id: string;
      workCategory: string;
      status: string;
      hasBlockingDependencies: boolean;
    }>;
    const waveWork = items.find((i) => i.workCategory === 'wave_picking')!;
    const rplWork = items.find((i) => i.workCategory === 'replenishment')!;
    expect(waveWork.status).toBe('blocked');
    expect(waveWork.hasBlockingDependencies).toBe(true);
    expect(rplWork.status).toBe('queued');
  });

  it('enforces shift attendance & eligibility, prevents blocked dispatch, and handles concurrent assignment', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/work/items?warehouseId=${whId}`,
    });
    const items = listRes.json().data as Array<{
      id: string;
      workCategory: string;
      version: number;
    }>;
    const waveWork = items.find((i) => i.workCategory === 'wave_picking')!;
    const rplWork = items.find((i) => i.workCategory === 'replenishment')!;

    // Blocked wave work cannot be assigned (409)
    const blockedAssign = await app.inject({
      method: 'POST',
      url: `/api/v1/work/items/${waveWork.id}/assign`,
      payload: { assignedTo: eligibleWorkerId },
    });
    expect(blockedAssign.statusCode).toBe(409);

    // Absent worker cannot be assigned (409)
    const absentAssign = await app.inject({
      method: 'POST',
      url: `/api/v1/work/items/${rplWork.id}/assign`,
      payload: { assignedTo: absentWorkerId },
    });
    expect(absentAssign.statusCode).toBe(409);

    // Eligible checked-in worker assignment succeeds
    const okAssign = await app.inject({
      method: 'POST',
      url: `/api/v1/work/items/${rplWork.id}/assign`,
      payload: { assignedTo: eligibleWorkerId, expectedVersion: rplWork.version },
    });
    expect(okAssign.statusCode).toBe(200);
    expect(okAssign.json().data.assignedTo).toBe(eligibleWorkerId);

    // Stale expectedVersion -> 409 CONFLICT
    const staleAssign = await app.inject({
      method: 'POST',
      url: `/api/v1/work/items/${rplWork.id}/assign`,
      payload: { assignedTo: eligibleWorkerId, expectedVersion: rplWork.version },
    });
    expect(staleAssign.statusCode).toBe(409);
  });

  it('supports employee accept/start/block, supervisor priority override, and prevents circular dependencies', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/work/items?warehouseId=${whId}`,
    });
    const items = listRes.json().data as Array<{ id: string; workCategory: string }>;
    const rplWork = items.find((i) => i.workCategory === 'replenishment')!;
    const waveWork = items.find((i) => i.workCategory === 'wave_picking')!;

    // Circular dependency: rplWork -> waveWork (when waveWork already depends on rplWork) -> 409
    const circRes = await app.inject({
      method: 'POST',
      url: `/api/v1/work/items/${rplWork.id}/dependencies`,
      payload: { dependsOnWorkItemId: waveWork.id },
    });
    expect(circRes.statusCode).toBe(409);

    // Employee accepts and starts work
    currentUserId = eligibleWorkerId;
    const myQueue = await app.inject({
      method: 'GET',
      url: `/api/v1/work/my-queue?warehouseId=${whId}`,
    });
    expect(myQueue.statusCode).toBe(200);
    expect(myQueue.json().data.length).toBe(1);

    expect(
      (await app.inject({ method: 'POST', url: `/api/v1/work/items/${rplWork.id}/accept`, payload: {} })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'POST', url: `/api/v1/work/items/${rplWork.id}/start`, payload: {} })).statusCode,
    ).toBe(200);

    // Supervisor overrides priority
    currentUserId = supervisorId;
    const priRes = await app.inject({
      method: 'POST',
      url: `/api/v1/work/items/${rplWork.id}/priority`,
      payload: { priority: 'emergency', reason: 'VIP order cutoff' },
    });
    expect(priRes.statusCode).toBe(200);
    expect(priRes.json().data.priority).toBe('emergency');
  });

  it('enforces warehouse scope isolation', async () => {
    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];

    const forbidden = await app.inject({
      method: 'GET',
      url: `/api/v1/work/summary?warehouseId=${whOtherId}`,
    });
    expect(forbidden.statusCode).toBe(403);

    hasGlobalAccess = true;
    currentWarehouseAccess = [];
  });
});
