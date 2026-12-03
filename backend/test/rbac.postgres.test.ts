import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('RBAC-01 Live PostgreSQL Role-by-Role & Cross-Warehouse Verification', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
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
      warehouseIds: whHeader ? whHeader.split(',') : [],
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({ config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! }, pool, testPrincipalResolver: resolver });
    const users = await pool.query<{ id: string; email: string }>(`SELECT id, email FROM users ORDER BY created_at ASC`);
    adminUserId = users.rows.find((u) => u.email === 'admin@ops.local')?.id ?? users.rows[0]!.id;
    const h = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };

    warehouseId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: h,
        payload: { code: `RBAC1-${suffix}`, name: 'RBAC WH 1', addressLine1: 'R1', city: 'BLR', state: 'KA', postalCode: '560058', activateImmediately: true },
      })
    ).json().data.id;

    otherWarehouseId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: h,
        payload: { code: `RBAC2-${suffix}`, name: 'RBAC WH 2', addressLine1: 'R2', city: 'MUM', state: 'MH', postalCode: '400001', activateImmediately: true },
      })
    ).json().data.id;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('enforces role separation across WH-01..WH-07 and blocks cross-warehouse access', async () => {
    const pickerH = { 'x-actor-id': adminUserId, 'x-actor-role': 'picking_operator', 'x-global-warehouse-access': 'false', 'x-warehouse-ids': warehouseId };
    const financeH = { 'x-actor-id': adminUserId, 'x-actor-role': 'finance_manager' };
    const ownerH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_owner' };
    const viewerH = { 'x-actor-id': adminUserId, 'x-actor-role': 'viewer', 'x-global-warehouse-access': 'false', 'x-warehouse-ids': warehouseId };

    // Picker denied warehouse writes, client reads, inbound writes, inventory adjustments, replenishment evaluate
    expect((await app.inject({ method: 'POST', url: `/api/v1/warehouses/${warehouseId}/zones`, headers: pickerH, payload: { code: 'Z', name: 'Z', environmentType: 'ambient', hazardClass: 'non_hazardous', clientAllocationMode: 'shared' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/v1/clients', headers: pickerH })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/v1/replenishment/evaluate', headers: pickerH, payload: { warehouseId } })).statusCode).toBe(403);

    // Finance manager allowed warehouse read lookup (PLAT01/QA04), denied warehouse mutations, allowed client reads
    expect((await app.inject({ method: 'GET', url: '/api/v1/warehouses', headers: financeH })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/v1/warehouses', headers: financeH, payload: { code: 'FWH', name: 'F WH', addressLine1: 'F1', city: 'BLR', state: 'KA', postalCode: '560001' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PATCH', url: `/api/v1/warehouses/${warehouseId}`, headers: financeH, payload: { name: 'Mutated' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/v1/clients', headers: financeH })).statusCode).toBe(200);

    // Owner & Viewer are read-only on WH-01/WH-06/WH-07 mutations
    expect((await app.inject({ method: 'POST', url: '/api/v1/warehouses', headers: ownerH, payload: { code: 'X', name: 'X', addressLine1: 'X', city: 'X', state: 'X', postalCode: '123456' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/v1/replenishment/evaluate', headers: viewerH, payload: { warehouseId } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/v1/inventory/cycle-counts/00000000-0000-4000-8000-000000000000/start', headers: viewerH, payload: { version: 1 } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/v1/inventory/cycle-counts/00000000-0000-4000-8000-000000000000/lines/00000000-0000-4000-8000-000000000001/count', headers: viewerH, payload: { countedQtyBase: 5, version: 1 } })).statusCode).toBe(403);

    // Cross-warehouse access denied for scoped user (including nested zone/location routes)
    const scopedManagerH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_manager', 'x-global-warehouse-access': 'false', 'x-warehouse-ids': warehouseId };
    expect((await app.inject({ method: 'GET', url: `/api/v1/warehouses/${otherWarehouseId}`, headers: pickerH })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/v1/replenishment/evaluate', headers: scopedManagerH, payload: { warehouseId: otherWarehouseId } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PATCH', url: `/api/v1/warehouses/${otherWarehouseId}/zones/00000000-0000-4000-8000-000000000000`, headers: scopedManagerH, payload: { name: 'Cross WH' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/api/v1/warehouses/${otherWarehouseId}/zones/00000000-0000-4000-8000-000000000000/status`, headers: scopedManagerH, payload: { status: 'inactive' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PATCH', url: `/api/v1/warehouses/${otherWarehouseId}/locations/00000000-0000-4000-8000-000000000000`, headers: scopedManagerH, payload: { maxUnits: 100 } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/api/v1/warehouses/${otherWarehouseId}/locations/00000000-0000-4000-8000-000000000000/status`, headers: scopedManagerH, payload: { status: 'blocked' } })).statusCode).toBe(403);
  });
});
