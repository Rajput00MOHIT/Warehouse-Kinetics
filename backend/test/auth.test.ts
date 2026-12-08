import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newDb } from 'pg-mem';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import {
  buildOtpAuthUri,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from '../src/modules/auth/mfa.js';
import { hashPassword, verifyPassword } from '../src/modules/auth/password.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

function createInMemoryPgPool(): DbPool {
  const mem = newDb({ noAstCoverageCheck: true });
  const pgAdapter = mem.adapters.createPg();
  const PoolCtor = pgAdapter.Pool as unknown as new () => DbPool;
  return new PoolCtor();
}

describe('Module 00 Auth, Sessions, CSRF & Warehouse Scope', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const wh1Id = randomUUID();
  const wh2Id = randomUUID();
  const adminId = randomUUID();
  const receiverId = randomUUID();
  const zeroScopeId = randomUUID();

  beforeAll(async () => {
    pool = createInMemoryPgPool();
    await runMigrations(pool, {
      maxMigration: '0020_wh03_product_media.sql',
      excludeFiles: [
        '0002_wh01_audit_immutability_trigger.sql',
        '0004_wh02_wh01_client_fk_conversion.sql',
      '0007_wh04_inbound_receiving.sql',
      '0008_wh04_inbound_closed_short_status.sql',
        '0009_wh05_putaway_storage.sql',
        '0010_wh06_inventory_control.sql',
        '0011_wh07_replenishment_internal_movement.sql',
        '0012_wh08_order_fulfillment.sql',
        '0013_wh09_picking_execution.sql',
        '0014_wh10_packing_execution.sql',
        '0015_wh11_dispatch_shipping.sql',
        '0016_wh12_returns_rma.sql',
        '0017_wh13_billing_reconciliation.sql',
        '0018_wh14_reporting_indexes.sql',
        '0019_wh15_integrations_automation.sql',
      ],
    });
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_client_scopes (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL,
        client_id uuid NOT NULL,
        is_active boolean NOT NULL DEFAULT true
      );
    `);
    app = await buildApp({ config: { NODE_ENV: 'test' }, pool });

    const pwHash = await hashPassword('SecretPass123!');
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, shifts, address_line1, city, state, postal_code, country, dock_count)
       VALUES ($1,'WH-01','Hub 1','3pl_multi_client','active','Asia/Kolkata','["mon"]'::jsonb,'[]'::jsonb,'Addr','City','ST','12345','IN',2),
              ($2,'WH-02','Hub 2','3pl_multi_client','active','Asia/Kolkata','["mon"]'::jsonb,'[]'::jsonb,'Addr','City','ST','12345','IN',2)`,
      [wh1Id, wh2Id],
    );

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1,'admin@test.local',$4,'Global Admin',true,true),
              ($2,'receiver@test.local',$4,'Scoped Receiver',true,false),
              ($3,'noscope@test.local',$4,'Unassigned User',true,false)`,
      [adminId, receiverId, zeroScopeId, pwHash],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES ($1,'warehouse_admin'), ($2,'receiving_operator'), ($3,'receiving_operator')`,
      [adminId, receiverId, zeroScopeId],
    );

    await pool.query(`INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2)`, [
      receiverId,
      wh1Id,
    ]);
  }, 30000);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('rejects unauthenticated requests and ignores spoofed x-actor-id headers', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/warehouses',
      headers: {
        'x-actor-id': 'spoofed-id',
        'x-actor-role': 'warehouse_admin',
      },
    });
    expect(res.statusCode).toBe(401);
  });

  it('logs in with HttpOnly cookie, enforces CSRF on mutations, and invalidates on logout', async () => {
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@test.local', password: 'wrong' },
    });
    expect(badLogin.statusCode).toBe(401);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'ADMIN@test.local', password: 'SecretPass123!' },
    });
    expect(loginRes.statusCode).toBe(200);
    const loginBody = loginRes.json();
    expect(loginBody.data.user.roles).toEqual(['warehouse_admin']);
    const csrfToken = loginBody.data.csrfToken as string;
    const setCookie = loginRes.headers['set-cookie'] as string;
    expect(setCookie).toContain('ops_session=');
    expect(setCookie).toContain('HttpOnly');

    const cookiePair = setCookie.split(';')[0]!;
    const rawToken = cookiePair.split('=')[1]!;

    // Verify DB stores SHA-256 hash, never raw token
    const sessionRows = await pool.query<{ token_hash: string }>(
      `SELECT token_hash FROM sessions WHERE user_id = $1`,
      [adminId],
    );
    expect(sessionRows.rows[0]?.token_hash).not.toBe(rawToken);
    expect(sessionRows.rows[0]?.token_hash).toHaveLength(64);

    // /me works with cookie
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: cookiePair },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.user.id).toBe(adminId);

    // Cookie mutation WITHOUT x-csrf-token is rejected (403)
    const noCsrf = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      headers: { cookie: cookiePair },
      payload: {},
    });
    expect(noCsrf.statusCode).toBe(403);

    // Logout with valid CSRF invalidates session
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: cookiePair, 'x-csrf-token': csrfToken },
    });
    expect(logoutRes.statusCode).toBe(200);

    // Subsequent /me must fail (401)
    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: cookiePair },
    });
    expect(afterLogout.statusCode).toBe(401);
  }, 15000);

  it('enforces warehouse scope and default-deny for unassigned users', async () => {
    const recLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'receiver@test.local', password: 'SecretPass123!' },
    });
    const recBearer = recLogin.json().data.bearerToken as string;

    // Only sees assigned WH-01
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/warehouses',
      headers: { authorization: `Bearer ${recBearer}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().data.items).toHaveLength(1);
    expect(listRes.json().data.items[0].id).toBe(wh1Id);

    // Allowed on WH-01, denied on WH-02
    const allowedWh = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${wh1Id}`,
      headers: { authorization: `Bearer ${recBearer}` },
    });
    expect(allowedWh.statusCode).toBe(200);

    const deniedWh = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${wh2Id}`,
      headers: { authorization: `Bearer ${recBearer}` },
    });
    expect(deniedWh.statusCode).toBe(403);

    // Zero assigned warehouses -> empty list and 403 on direct access
    const zeroLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'noscope@test.local', password: 'SecretPass123!' },
    });
    const zeroBearer = zeroLogin.json().data.bearerToken as string;

    const zeroList = await app.inject({
      method: 'GET',
      url: '/api/v1/warehouses',
      headers: { authorization: `Bearer ${zeroBearer}` },
    });
    expect(zeroList.statusCode).toBe(200);
    expect(zeroList.json().data.items).toHaveLength(0);

    const zeroDirect = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${wh1Id}`,
      headers: { authorization: `Bearer ${zeroBearer}` },
    });
    expect(zeroDirect.statusCode).toBe(403);
  });

  it('verifies scrypt password hashing, rejects inactive users, rejects expired sessions, and blocks prod dev headers', async () => {
    const hash = await hashPassword('MyStrongPass!9');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('MyStrongPass!9', hash)).toBe(true);
    expect(await verifyPassword('WrongPass', hash)).toBe(false);

    // Inactive user cannot log in
    const inactiveId = randomUUID();
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, 'disabled@test.local', $2, 'Disabled User', false, true)`,
      [inactiveId, hash],
    );
    const inactiveLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'disabled@test.local', password: 'MyStrongPass!9' },
    });
    expect(inactiveLogin.statusCode).toBe(401);

    // Expired session is rejected
    const activeLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@test.local', password: 'SecretPass123!' },
    });
    const bearer = activeLogin.json().data.bearerToken as string;
    await pool.query(
      `UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE user_id = $1`,
      [adminId],
    );
    const expiredMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${bearer}` },
    });
    expect(expiredMe.statusCode).toBe(401);

    // Production mode ignores testPrincipalResolver & x-actor-id headers
    const prodApp = await buildApp({
      config: { NODE_ENV: 'production' },
      pool,
      testPrincipalResolver: headerTestPrincipalResolver,
    });
    const prodRes = await prodApp.inject({
      method: 'GET',
      url: '/api/v1/warehouses',
      headers: { 'x-actor-id': 'spoofed', 'x-actor-role': 'warehouse_admin' },
    });
    expect(prodRes.statusCode).toBe(401);
    await prodApp.close();
  });

  it('enrolls, verifies, enforces, and disables RFC 6238 TOTP MFA on login', async () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, '000000', now)).toBe(false);
    expect(buildOtpAuthUri({ issuer: 'WarehouseKinetics', accountEmail: 'admin@test.local', secret })).toContain(
      `secret=${secret}`,
    );

    await pool.query(
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT false`,
    );
    await pool.query(
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_totp_secret TEXT`,
    );

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@test.local', password: 'SecretPass123!' },
    });
    expect(loginRes.statusCode).toBe(200);
    const { bearerToken, csrfToken } = loginRes.json().data;

    const enrollRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enroll',
      headers: { authorization: `Bearer ${bearerToken}`, 'x-csrf-token': csrfToken },
    });
    expect(enrollRes.statusCode).toBe(200);
    const enrolledSecret = enrollRes.json().data.secret as string;

    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify-enroll',
      headers: { authorization: `Bearer ${bearerToken}`, 'x-csrf-token': csrfToken },
      payload: { totpCode: generateTotpCode(enrolledSecret) },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().data.mfaEnabled).toBe(true);

    // Login without totpCode is rejected
    const blockedLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@test.local', password: 'SecretPass123!' },
    });
    expect(blockedLogin.statusCode).toBe(401);

    // Login with valid totpCode succeeds
    const okLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@test.local', password: 'SecretPass123!', totpCode: generateTotpCode(enrolledSecret) },
    });
    expect(okLogin.statusCode).toBe(200);

    // Disable MFA
    const disableRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/disable',
      headers: { authorization: `Bearer ${okLogin.json().data.bearerToken}`, 'x-csrf-token': okLogin.json().data.csrfToken },
      payload: { totpCode: generateTotpCode(enrolledSecret) },
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().data.mfaEnabled).toBe(false);
  });
});
