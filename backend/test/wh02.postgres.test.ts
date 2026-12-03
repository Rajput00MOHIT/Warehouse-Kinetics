import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-02 Client & Contract Setup Live PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let currentUserId = randomUUID();
  const approverUserId = randomUUID();
  const whId = randomUUID();
  let currentRoles: string[] = ['warehouse_admin', 'warehouse_manager', 'finance_manager'];

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId: currentUserId,
      email: 'wh02pg@ops.local',
      fullName: 'WH02 PG Tester',
      roles: currentRoles,
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
      sessionId: 'wh02-pg-session',
      csrfToken: 'wh02-pg-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Creator', true, true),
              ($3, $4, 'hash', 'Approver', true, true)`,
      [
        currentUserId,
        `wh02-c-${currentUserId.slice(0, 6)}@ops.local`,
        approverUserId,
        `wh02-a-${approverUserId.slice(0, 6)}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'WH02 PG WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active')`,
      [whId, `W2-${whId.slice(0, 6)}`],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('creates client, allocates warehouse, creates contract, and enforces non-self contract approval', async () => {
    const clRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: `CL-${randomUUID().slice(0, 6).toUpperCase()}`,
        legalName: 'PG Client Legal Pvt Ltd',
        displayName: 'PG Client',
        billingEmail: 'billing@pgclient.local',
        billingAddress: '100 Commerce Ave',
        currency: 'INR',
      },
    });
    expect(clRes.statusCode).toBe(201);
    const clientId = clRes.json().data.id;

    const allocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/allocations`,
      payload: { warehouseId: whId, ownershipRule: 'shared_allowed' },
    });
    expect(allocRes.statusCode).toBe(201);

    const actRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/status`,
      payload: { status: 'active', reason: 'Onboarding complete' },
    });
    expect(actRes.statusCode).toBe(200);

    const cntRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts`,
      payload: {
        warehouseId: whId,
        contractNumber: `CNT-${randomUUID().slice(0, 8).toUpperCase()}`,
        effectiveDate: '2026-01-01',
        billingFrequency: 'monthly',
        freeStorageDays: 14,
        minimumBillingAmount: 5000,
        rules: [{ chargeCategory: 'storage', activityType: 'pallet_storage', billingUnit: 'pallet_day', rateAmount: 45 }],
      },
    });
    expect(cntRes.statusCode).toBe(201);
    const contractId = cntRes.json().data.id;

    // Submit for approval
    const subRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contractId}/submit`,
      payload: {},
    });
    expect(subRes.statusCode).toBe(200);

    // Self-approval blocked -> 403
    const selfApp = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contractId}/approve`,
      payload: {},
    });
    expect(selfApp.statusCode).toBe(403);

    // Distinct approver succeeds -> 200
    const orig = currentUserId;
    currentUserId = approverUserId;
    const appRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contractId}/approve`,
      payload: {},
    });
    expect(appRes.statusCode).toBe(200);
    expect(appRes.json().data.status).toBe('active');
    currentUserId = orig;

    // Viewer cannot create client -> 403
    const origRoles = currentRoles;
    currentRoles = ['viewer'];
    const rbacRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: 'VIEWER-BLK',
        legalName: 'Blocked',
        displayName: 'Blocked',
        billingEmail: 'b@b.local',
        billingAddress: '1',
      },
    });
    expect(rbacRes.statusCode).toBe(403);
    currentRoles = origRoles;
  });
});
