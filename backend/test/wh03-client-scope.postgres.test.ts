import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';

const config = loadConfig();
const describePg = config.DATABASE_URL ? describe : describe.skip;

describePg('WH-03 Warehouse-Scoped Client Catalog Access', () => {
  let pool: DbPool;
  let adminToken: string;
  let wh1Id: string;
  let wh2Id: string;
  let mappedClientId: string;
  let unallocatedClientId: string;
  let crossWhClientId: string;
  let scopedUserToken: string;
  let noWhUserToken: string;

  beforeAll(async () => {
    pool = createPool(config)!;
    await runMigrations(pool);
    const app = await buildApp({ config, pool });

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@ops.local', password: process.env.DEV_SEED_PASSWORD ?? 'OpsDev@2026!' },
    });
    expect(adminLogin.statusCode).toBe(200);
    adminToken = adminLogin.json().data.bearerToken;

    // Create 2 isolated test warehouses
    const createWh = async (code: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          code,
          name: `Test ${code}`,
          addressLine1: '1 Test St',
          city: 'Bengaluru',
          state: 'KA',
          postalCode: '560001',
        },
      });
      expect(res.statusCode).toBe(201);
      return res.json().data.id as string;
    };

    const suffix = Date.now().toString().slice(-6);
    wh1Id = await createWh(`WH1-${suffix}`);
    wh2Id = await createWh(`WH2-${suffix}`);

    const createClient = async (code: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/clients',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          code,
          displayName: `Client ${code}`,
          legalName: `Client ${code} Pvt Ltd`,
          billingEmail: `${code.toLowerCase()}@test.local`,
          billingAddress: '1 Test Ave',
        },
      });
      expect(res.statusCode).toBe(201);
      return res.json().data.id as string;
    };

    mappedClientId = await createClient(`CLM-${suffix}`);
    unallocatedClientId = await createClient(`CLU-${suffix}`);
    crossWhClientId = await createClient(`CLX-${suffix}`);

    // Allocate mappedClient to wh1, crossWhClient to wh2, leave unallocatedClient unallocated
    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${mappedClientId}/allocations`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { warehouseId: wh1Id, ownershipRule: 'shared_allowed' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${crossWhClientId}/allocations`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { warehouseId: wh2Id, ownershipRule: 'shared_allowed' },
    });

    // Create scoped inventory_controller assigned to wh1
    const scopedEmail = `inv-scoped-${suffix}@ops.local`;
    const scopedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        email: scopedEmail,
        fullName: 'Scoped Inventory User',
        roles: ['inventory_controller'],
        hasGlobalWarehouseAccess: false,
        warehouseIds: [wh1Id],
        onboardingMode: 'temporary_password',
        temporaryPassword: 'TestUser@123',
      },
    });
    expect(scopedRes.statusCode).toBe(201);
    const scopedLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: scopedEmail, password: 'TestUser@123' },
    });
    const pwdChangeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { authorization: `Bearer ${scopedLogin.json().data.bearerToken}` },
      payload: { currentPassword: 'TestUser@123', newPassword: 'TestUser@1234' },
    });
    expect(pwdChangeRes.statusCode).toBe(200);
    const scopedReLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: scopedEmail, password: 'TestUser@1234' },
    });
    scopedUserToken = scopedReLogin.json().data.bearerToken;

    // Create inventory_controller with ZERO warehouse assignments directly in DB
    const noWhId = randomUUID();
    const noWhEmail = `inv-nowh-${suffix}@ops.local`;
    const adminRow = await pool.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE email = 'admin@ops.local' LIMIT 1`,
    );
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, $3, 'No WH User', true, false)`,
      [noWhId, noWhEmail, adminRow.rows[0]!.password_hash],
    );
    await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'inventory_controller')`, [noWhId]);
    const noWhLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: noWhEmail, password: process.env.DEV_SEED_PASSWORD ?? 'OpsDev@2026!' },
    });
    noWhUserToken = noWhLogin.json().data.bearerToken;

    await app.close();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('1. Authorized user + correctly mapped client + assigned warehouse = access allowed', async () => {
    const app = await buildApp({ config, pool });
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products?clientId=${mappedClientId}`,
      headers: { authorization: `Bearer ${scopedUserToken}` },
    });
    expect(listRes.statusCode).toBe(200);

    const clientsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/clients?page=1&pageSize=100&allocatedToMyWarehouses=true',
      headers: { authorization: `Bearer ${scopedUserToken}` },
    });
    expect(clientsRes.statusCode).toBe(200);
    const ids = (clientsRes.json().data.items as Array<{ id: string }>).map((c) => c.id);
    expect(ids).toContain(mappedClientId);
    expect(ids).not.toContain(unallocatedClientId);
    expect(ids).not.toContain(crossWhClientId);
    await app.close();
  });

  it('2. Authorized user + unallocated client = access denied with actionable message', async () => {
    const app = await buildApp({ config, pool });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/products?clientId=${unallocatedClientId}`,
      headers: { authorization: `Bearer ${scopedUserToken}` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toContain('not allocated to any active warehouse');
    await app.close();
  });

  it('3. User without warehouse assignment = access denied with actionable message', async () => {
    const app = await buildApp({ config, pool });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/products?clientId=${mappedClientId}`,
      headers: { authorization: `Bearer ${noWhUserToken}` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toContain('do not have any warehouse assignments');
    await app.close();
  });

  it('4. User attempting cross-warehouse client access = access denied', async () => {
    const app = await buildApp({ config, pool });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/products?clientId=${crossWhClientId}`,
      headers: { authorization: `Bearer ${scopedUserToken}` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toContain('not allocated to your assigned warehouse');
    await app.close();
  });

  it('5. Admin mapping client to authorized warehouse grants access immediately', async () => {
    const app = await buildApp({ config, pool });
    const allocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${crossWhClientId}/allocations`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { warehouseId: wh1Id, ownershipRule: 'shared_allowed' },
    });
    expect(allocRes.statusCode).toBe(201);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products?clientId=${crossWhClientId}`,
      headers: { authorization: `Bearer ${scopedUserToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    await app.close();
  });
});
