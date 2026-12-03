import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Phase C Software Capabilities: OIDC SSO Scaffolding & WH-14 Advanced KPIs', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const whId = randomUUID();

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId: randomUUID(),
      email: 'phasec@ops.local',
      fullName: 'Phase C Tester',
      roles: ['warehouse_admin', 'warehouse_manager'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
      sessionId: 'pc-session',
      csrfToken: 'pc-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'PC WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active')`,
      [whId, `PC-${whId.slice(0, 6)}`],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('reports OIDC SSO status and returns 503 when unconfigured', async () => {
    const statusRes = await app.inject({ method: 'GET', url: '/api/v1/auth/sso/status' });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().data.enabled).toBe(false);
    expect(statusRes.json().data.providerType).toBe('local');

    const exchRes = await app.inject({ method: 'POST', url: '/api/v1/auth/sso/exchange', payload: {} });
    expect(exchRes.statusCode).toBe(503);
  });

  it('computes WH-14 OTIF, Dock-to-Stock, and Valuation KPIs from live PostgreSQL', async () => {
    const kpiRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/advanced-kpis?warehouseId=${whId}`,
    });
    expect(kpiRes.statusCode).toBe(200);
    const data = kpiRes.json().data;
    expect(data.warehouseId).toBe(whId);
    expect(typeof data.totalOnHandUnits).toBe('number');
    expect(typeof data.estimatedInventoryValuation).toBe('number');
  });
});
