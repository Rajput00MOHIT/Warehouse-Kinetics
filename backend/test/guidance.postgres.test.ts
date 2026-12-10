import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { OperationalGuidanceResponse, Role } from '@ops/contracts';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const sfx = `Gdn${String(Date.now()).slice(-6)}`;

describe('Operational Guidance Engine (Phase 9 verification)', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminId = '';
  let financeId = '';
  let viewerId = '';
  let unassignedId = '';
  let whAId = '';
  let whBId = '';
  let clientBId = '';
  let contractBId = '';

  let activePrincipal = {
    userId: '',
    email: 'test@ops.local',
    fullName: 'Test User',
    roles: ['warehouse_admin'] as Role[],
    hasGlobalWarehouseAccess: true,
    warehouseIds: [] as string[],
  };

  const resolver: TestPrincipalResolver = async (req) => {
    req.principal = { ...activePrincipal } as never;
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    pool = createPool({
      DATABASE_URL: process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/warehouse_ops',
      NODE_ENV: 'test',
    } as never)!;

    adminId = randomUUID();
    financeId = randomUUID();
    viewerId = randomUUID();
    unassignedId = randomUUID();
    whAId = randomUUID();
    whBId = randomUUID();
    clientBId = randomUUID();
    contractBId = randomUUID();

    for (const [id, email, name] of [
      [adminId, `${sfx}-adm@ops.local`, `Admin ${sfx}`],
      [financeId, `${sfx}-fin@ops.local`, `Finance ${sfx}`],
      [viewerId, `${sfx}-vw@ops.local`, `Viewer ${sfx}`],
      [unassignedId, `${sfx}-un@ops.local`, `Unassigned ${sfx}`],
    ] as const) {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
         VALUES ($1, $2, 'hash', $3, true, true)`,
        [id, email, name],
      );
    }

    // Warehouse A: draft (needs setup)
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, $3, 'fulfillment', 'draft', '["mon","tue","wed","thu","fri"]'::jsonb, '100 A', 'BLR', 'KA', '560001')`,
      [whAId, `${sfx}A`, `Draft WH ${sfx}`],
    );

    // Warehouse B: active
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, $3, 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 B', 'MUM', 'MH', '400001')`,
      [whBId, `${sfx}B`, `Active WH ${sfx}`],
    );

    // Client B allocated to Warehouse B with a contract pending_approval created by adminId
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, $3, $3, 'active', 'fin@clientb.local', '100 Client St', 'INR')`,
      [clientBId, `${sfx}C`, `Client B ${sfx}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active)
       VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientBId, whBId],
    );
    await pool.query(
      `INSERT INTO client_contracts (
         id, contract_number, client_id, warehouse_id, version, status,
         effective_date, free_storage_days, minimum_billing_amount, created_by
       ) VALUES ($1, $2, $3, $4, 1, 'pending_approval', CURRENT_DATE, 0, 0, $5)`,
      [contractBId, `CNT-${sfx}`, clientBId, whBId, adminId],
    );

    app = await buildApp({
      pool,
      testPrincipalResolver: resolver,
      config: {
        NODE_ENV: 'test',
        DATABASE_URL: process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/warehouse_ops',
      },
    } as never);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM client_contracts WHERE id = $1`, [contractBId]).catch(() => undefined);
    await pool.query(`DELETE FROM client_warehouse_allocations WHERE client_id = $1`, [clientBId]).catch(() => undefined);
    await pool.query(`DELETE FROM clients WHERE id = $1`, [clientBId]).catch(() => undefined);
    await pool.query(`DELETE FROM warehouses WHERE id IN ($1, $2)`, [whAId, whBId]).catch(() => undefined);
    await pool.query(`DELETE FROM users WHERE id IN ($1, $2, $3, $4)`, [adminId, financeId, viewerId, unassignedId]).catch(() => undefined);
    await app?.close();
    await pool?.end();
  });

  it('returns SETUP_REQUIRED for employee with no assigned warehouses', async () => {
    activePrincipal = {
      userId: unassignedId,
      email: `${sfx}-un@ops.local`,
      fullName: `Unassigned ${sfx}`,
      roles: ['receiving_operator'],
      hasGlobalWarehouseAccess: false,
      warehouseIds: [],
    };
    const res = await app.inject({ method: 'GET', url: '/api/v1/guidance/current' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ success: boolean; data: OperationalGuidanceResponse }>();
    expect(body.data.context.hasWarehouseScope).toBe(false);
    expect(body.data.primaryAction?.category).toBe('SETUP_REQUIRED');
    expect(body.data.primaryAction?.isExecutableByCurrentUser).toBe(false);
  });

  it('rejects unauthorized warehouse scope with 403', async () => {
    activePrincipal = {
      userId: financeId,
      email: `${sfx}-fin@ops.local`,
      fullName: `Finance ${sfx}`,
      roles: ['finance_manager'],
      hasGlobalWarehouseAccess: false,
      warehouseIds: [whBId],
    };
    const res = await app.inject({ method: 'GET', url: `/api/v1/guidance/current?warehouseId=${whAId}` });
    expect(res.statusCode).toBe(403);
  });

  it('recalculates guidance when switching Warehouse A (draft) to Warehouse B + Client B (contract approval)', async () => {
    activePrincipal = {
      userId: adminId,
      email: `${sfx}-adm@ops.local`,
      fullName: `Admin ${sfx}`,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    };

    const resA = await app.inject({ method: 'GET', url: `/api/v1/guidance/current?warehouseId=${whAId}` });
    expect(resA.statusCode).toBe(200);
    const bodyA = resA.json<{ data: OperationalGuidanceResponse }>();
    expect(bodyA.data.primaryAction?.category).toBe('SETUP_REQUIRED');
    expect(bodyA.data.primaryAction?.sourceEntityId).toBe(whAId);

    // Switch to Warehouse B + Client B as Finance Manager (eligible approver, not creator)
    activePrincipal = {
      userId: financeId,
      email: `${sfx}-fin@ops.local`,
      fullName: `Finance ${sfx}`,
      roles: ['finance_manager'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    };
    const resB = await app.inject({
      method: 'GET',
      url: `/api/v1/guidance/current?warehouseId=${whBId}&clientId=${clientBId}`,
    });
    expect(resB.statusCode).toBe(200);
    const bodyB = resB.json<{ data: OperationalGuidanceResponse }>();
    expect(bodyB.data.primaryAction?.sourceModule).toBe('WH-02');
    expect(bodyB.data.primaryAction?.sourceEntityId).toBe(contractBId);
    expect(bodyB.data.primaryAction?.category).toBe('APPROVAL_REQUIRED');
    expect(bodyB.data.primaryAction?.isExecutableByCurrentUser).toBe(true);

    // Same record for Admin (not in WH02_APPROVE_ROLES) explains required approver role
    activePrincipal = {
      userId: adminId,
      email: `${sfx}-adm@ops.local`,
      fullName: `Admin ${sfx}`,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    };
    const resAdminB = await app.inject({
      method: 'GET',
      url: `/api/v1/guidance/current?warehouseId=${whBId}&clientId=${clientBId}`,
    });
    expect(resAdminB.statusCode).toBe(200);
    const bodyAdminB = resAdminB.json<{ data: OperationalGuidanceResponse }>();
    expect(bodyAdminB.data.primaryAction?.isExecutableByCurrentUser).toBe(false);
    expect(bodyAdminB.data.primaryAction?.canExecuteReason).toContain('finance_manager, warehouse_owner');

    // Viewer receives read-only guidance
    activePrincipal = {
      userId: viewerId,
      email: `${sfx}-vw@ops.local`,
      fullName: `Viewer ${sfx}`,
      roles: ['viewer'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    };
    const resViewer = await app.inject({
      method: 'GET',
      url: `/api/v1/guidance/current?warehouseId=${whBId}&clientId=${clientBId}`,
    });
    expect(resViewer.statusCode).toBe(200);
    const bodyViewer = resViewer.json<{ data: OperationalGuidanceResponse }>();
    expect(bodyViewer.data.primaryAction?.isExecutableByCurrentUser).toBe(false);
    expect(bodyViewer.data.primaryAction?.canExecuteReason).toContain('Read-only Viewer');
  });

  it('persists first-login orientation acknowledgement', async () => {
    activePrincipal = {
      userId: financeId,
      email: `${sfx}-fin@ops.local`,
      fullName: `Finance ${sfx}`,
      roles: ['finance_manager'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    };
    const before = await app.inject({ method: 'GET', url: `/api/v1/guidance/current?warehouseId=${whBId}` });
    expect(before.json<{ data: OperationalGuidanceResponse }>().data.context.isFirstLoginOrientationPending).toBe(true);

    const ack = await app.inject({ method: 'POST', url: '/api/v1/guidance/orientation/acknowledge' });
    expect(ack.statusCode).toBe(200);

    const after = await app.inject({ method: 'GET', url: `/api/v1/guidance/current?warehouseId=${whBId}` });
    expect(after.json<{ data: OperationalGuidanceResponse }>().data.context.isFirstLoginOrientationPending).toBe(false);
  });
});
