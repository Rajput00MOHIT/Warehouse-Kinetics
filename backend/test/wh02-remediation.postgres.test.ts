import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const hasLiveDb = Boolean(process.env.DATABASE_URL);

const wh02PrincipalResolver: TestPrincipalResolver = async (request) => {
  const actorId = typeof request.headers['x-actor-id'] === 'string' ? request.headers['x-actor-id'] : 'test-admin';
  const roleHeader = typeof request.headers['x-actor-role'] === 'string' ? request.headers['x-actor-role'] : 'warehouse_admin';
  const hasGlobalWarehouseAccess = request.headers['x-global-warehouse-access'] !== 'false';
  const warehouseIds =
    typeof request.headers['x-warehouse-ids'] === 'string'
      ? request.headers['x-warehouse-ids'].split(',').map((s) => s.trim()).filter(Boolean)
      : [];
  request.principal = {
    userId: actorId,
    roles: roleHeader.split(',').map((s) => s.trim()) as never,
    hasGlobalWarehouseAccess,
    warehouseIds,
  };
};

describe.skipIf(!hasLiveDb)('WH-02 Master Remediation — Allocations, Readiness, Amendments & Isolation', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const suffix = Date.now().toString(36).toUpperCase();
  let activeWhId: string;
  let inactiveWhId: string;
  let clientId: string;
  let v1ContractId: string;
  let v2ContractId: string;

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: wh02PrincipalResolver,
    });

    const whA = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `WH2A-${suffix}`,
        name: 'WH02 Active Warehouse',
        addressLine1: 'Plot 10',
        city: 'Indore',
        state: 'MP',
        postalCode: '452001',
        activateImmediately: true,
      },
    });
    expect(whA.statusCode).toBe(201);
    activeWhId = whA.json().data.id;

    const whI = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `WH2I-${suffix}`,
        name: 'WH02 Inactive Warehouse',
        addressLine1: 'Plot 20',
        city: 'Indore',
        state: 'MP',
        postalCode: '452001',
        activateImmediately: false,
      },
    });
    expect(whI.statusCode).toBe(201);
    inactiveWhId = whI.json().data.id;
    await pool.query(`UPDATE warehouses SET status = 'inactive' WHERE id = $1`, [inactiveWhId]);

    const cRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: `CL2-${suffix}`,
        legalName: `WH02 Test Client ${suffix} Pvt Ltd`,
        displayName: `Test Client ${suffix}`,
        billingEmail: `wh02-${suffix.toLowerCase()}@client.in`,
        billingAddress: 'Indore MP',
        registeredAddress: 'Registered HQ Indore',
        paymentTermsDays: 30,
      },
    });
    expect(cRes.statusCode).toBe(201);
    clientId = cRes.json().data.id;
    expect(cRes.json().data.registeredAddress).toBe('Registered HQ Indore');
    expect(cRes.json().data.paymentTermsDays).toBe(30);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('rejects allocation to inactive warehouse and surfaces onboarding readiness blockers', async () => {
    const r0 = await app.inject({
      method: 'GET',
      url: `/api/v1/clients/${clientId}/readiness`,
    });
    expect(r0.statusCode).toBe(200);
    expect(r0.json().data.canActivate).toBe(false);
    expect(r0.json().data.categories.allocations).toBe(false);

    const badAlloc = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/allocations`,
      payload: { warehouseId: inactiveWhId, ownershipRule: 'shared_allowed' },
    });
    expect(badAlloc.statusCode).toBe(409);

    const okAlloc = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/allocations`,
      payload: {
        warehouseId: activeWhId,
        ownershipRule: 'shared_allowed',
        effectiveFrom: '2026-01-01',
        notes: 'Primary hub allocation',
      },
    });
    expect(okAlloc.statusCode).toBe(201);
    expect(okAlloc.json().data.effectiveFrom).toBe('2026-01-01');
  });

  it('enforces warehouse-scoped client isolation across direct client/readiness reads', async () => {
    const otherWhId = randomUUID();
    const denied = await app.inject({
      method: 'GET',
      url: `/api/v1/clients/${clientId}`,
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': otherWhId,
      },
    });
    expect(denied.statusCode).toBe(403);

    const allowed = await app.inject({
      method: 'GET',
      url: `/api/v1/clients/${clientId}/readiness`,
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': activeWhId,
      },
    });
    expect(allowed.statusCode).toBe(200);
  });

  it('supports contract approval separation of duties, amendment versioning, supersession, and WH-13 rate resolution', async () => {
    const c1 = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts`,
      headers: { 'x-actor-id': 'creator-user-1', 'x-actor-role': 'warehouse_manager' },
      payload: {
        warehouseId: activeWhId,
        contractNumber: `CNT-REM-${suffix}`,
        effectiveDate: '2026-01-01',
        billingFrequency: 'monthly',
        rules: [
          {
            chargeCategory: 'storage',
            activityType: 'pallet_storage',
            billingUnit: 'pallet_day',
            rateAmount: 45,
          },
        ],
      },
    });
    expect(c1.statusCode).toBe(201);
    v1ContractId = c1.json().data.id;

    const sub1 = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${v1ContractId}/submit`,
      headers: { 'x-actor-id': 'creator-user-1', 'x-actor-role': 'warehouse_manager' },
    });
    expect(sub1.statusCode).toBe(200);

    // Creator self-approval -> 403
    const selfApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${v1ContractId}/approve`,
      headers: { 'x-actor-id': 'creator-user-1', 'x-actor-role': 'finance_manager' },
    });
    expect(selfApprove.statusCode).toBe(403);

    // Finance manager (different actor) approves v1
    const app1 = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${v1ContractId}/approve`,
      headers: { 'x-actor-id': 'finance-approver-1', 'x-actor-role': 'finance_manager' },
    });
    expect(app1.statusCode).toBe(200);
    expect(app1.json().data.status).toBe('active');

    // Amend v1 -> creates v2 draft with copied rate rules
    const amend = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${v1ContractId}/amend`,
      headers: { 'x-actor-id': 'creator-user-1', 'x-actor-role': 'warehouse_manager' },
      payload: {
        effectiveDate: '2026-02-01',
        minimumBillingAmount: 7500,
        reason: 'Annual rate revision',
      },
    });
    expect(amend.statusCode).toBe(201);
    v2ContractId = amend.json().data.id;
    expect(amend.json().data.version).toBe(2);
    expect(amend.json().data.rules).toHaveLength(1);
    expect(amend.json().data.rules[0].rateAmount).toBe(45);

    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${v2ContractId}/submit`,
      headers: { 'x-actor-id': 'creator-user-1', 'x-actor-role': 'warehouse_manager' },
    });

    const app2 = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${v2ContractId}/approve`,
      headers: { 'x-actor-id': 'finance-approver-1', 'x-actor-role': 'finance_manager' },
    });
    expect(app2.statusCode).toBe(200);
    expect(app2.json().data.status).toBe('active');

    // v1 is now superseded
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/clients/${clientId}/contracts`,
    });
    const list = listRes.json().data.items as Array<{ id: string; status: string }>;
    expect(list.find((c) => c.id === v1ContractId)?.status).toBe('superseded');
    expect(list.find((c) => c.id === v2ContractId)?.status).toBe('active');

    // Allocation deactivation blocked while active contract exists
    const deactAlloc = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/allocations/${activeWhId}/deactivate`,
      payload: { reason: 'Attempt deactivation with active contract' },
    });
    expect(deactAlloc.statusCode).toBe(409);
  });
});
