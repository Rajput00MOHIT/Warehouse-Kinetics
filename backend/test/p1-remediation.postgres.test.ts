import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { OidcVerificationService } from '../src/modules/auth/oidc.service.js';

const hasDb = Boolean(process.env.DATABASE_URL);

function buildMultipart(
  filename: string,
  content: string,
  fields: Record<string, string>,
): { headers: Record<string, string>; payload: Buffer } {
  const boundary = `----p1reg-${randomBytes(4).toString('hex')}`;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
  }
  parts.push(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n--${boundary}--\r\n`,
  );
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.from(parts.join('')),
  };
}

describe.skipIf(!hasDb)('P1 remediation regression tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let whA: string;
  let whB: string;
  const createdUserIds: string[] = [];
  const createdFileIds: string[] = [];
  const createdWhIds: string[] = [];

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! } as AppConfig)!;
    app = await buildApp({ config: { NODE_ENV: 'test' } as AppConfig, pool });

    const existing = await pool.query<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`);
    if (existing.rows[0]) {
      whA = existing.rows[0].id;
    } else {
      whA = randomUUID();
      createdWhIds.push(whA);
      await pool.query(
        `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, country, timezone, status, address_line1, city, state, postal_code)
         VALUES ($1, $2, 'P1 Reg WH A', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, 'IN', 'Asia/Kolkata', 'active', 'QA', 'Harda', 'MP', '000000')`,
        [whA, `WH-P1A-${randomBytes(2).toString('hex')}`],
      );
    }

    whB = randomUUID();
    createdWhIds.push(whB);
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, country, timezone, status, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'P1 Reg WH B', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, 'IN', 'Asia/Kolkata', 'active', 'QA', 'Harda', 'MP', '000000')`,
      [whB, `WH-P1B-${randomBytes(2).toString('hex')}`],
    );
  });

  afterAll(async () => {
    if (createdFileIds.length > 0) {
      await pool.query(`DELETE FROM stored_files WHERE id = ANY($1::uuid[])`, [createdFileIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM user_warehouse_scopes WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM user_roles WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdWhIds.length > 0) {
      await pool.query(`DELETE FROM warehouses WHERE id = ANY($1::uuid[])`, [createdWhIds]);
    }
    await app.close();
    await pool.end();
  });

  async function createActiveUser(opts: {
    role: string;
    warehouseIds: string[];
    global?: boolean;
  }): Promise<{ id: string; bearer: string }> {
    const id = randomUUID();
    const email = `p1-reg-${randomBytes(4).toString('hex')}@qa.local`;
    const pw = `Reg-${randomBytes(6).toString('hex')}!9`;
    createdUserIds.push(id);
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access, must_change_password)
       VALUES ($1, $2, $3, 'P1 Reg User', true, $4, false)`,
      [id, email, await hashPassword(pw), opts.global ?? false],
    );
    await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, $2)`, [id, opts.role]);
    for (const wid of opts.warehouseIds) {
      await pool.query(`INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2)`, [id, wid]);
    }
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password: pw } });
    expect(res.statusCode).toBe(200);
    return { id, bearer: res.json().data.bearerToken as string };
  }

  it('P1-04: GET /api/v1/files excludes files from warehouses outside non-global caller scope', async () => {
    const admin = await createActiveUser({ role: 'warehouse_admin', warehouseIds: [], global: true });
    const mp = buildMultipart('whb-secret.txt', 'secret whb', {
      warehouseId: whB,
      entityType: 'operational_attachment',
    });
    const up = await app.inject({
      method: 'POST',
      url: '/api/v1/files/upload',
      headers: { authorization: `Bearer ${admin.bearer}`, ...mp.headers },
      payload: mp.payload,
    });
    expect(up.statusCode).toBe(201);
    const fid = up.json().data.id as string;
    createdFileIds.push(fid);

    const viewer = await createActiveUser({ role: 'viewer', warehouseIds: [whA] });
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/files?warehouseId=${whB}`,
      headers: { authorization: `Bearer ${viewer.bearer}` },
    });
    expect(list.statusCode).toBe(200);
    const ids = (list.json().data.items as Array<{ id: string }>).map((i) => i.id);
    expect(ids).not.toContain(fid);
  });

  it('P1-05: viewer role receives 403 when attempting DELETE /api/v1/files/:fileId', async () => {
    const admin = await createActiveUser({ role: 'warehouse_admin', warehouseIds: [], global: true });
    const mp = buildMultipart('evidence.txt', 'damage evidence', {
      warehouseId: whA,
      entityType: 'damage_evidence',
    });
    const up = await app.inject({
      method: 'POST',
      url: '/api/v1/files/upload',
      headers: { authorization: `Bearer ${admin.bearer}`, ...mp.headers },
      payload: mp.payload,
    });
    expect(up.statusCode).toBe(201);
    const fid = up.json().data.id as string;
    createdFileIds.push(fid);

    const viewer = await createActiveUser({ role: 'viewer', warehouseIds: [whA] });
    const del = await app.inject({
      method: 'DELETE',
      url: `/api/v1/files/${fid}`,
      headers: { authorization: `Bearer ${viewer.bearer}` },
    });
    expect(del.statusCode).toBe(403);
  });

  it('P1-10: verifyIdToken rejects email_verified=false and future nbf/iat claims', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = publicKey.export({ format: 'jwk' }) as JsonWebKey & { kid?: string };
    jwk.kid = 'p1-k1';

    const mint = (claims: Record<string, unknown>) => {
      const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'p1-k1' })).toString('base64url');
      const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
      const s = sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url');
      return `${h}.${p}.${s}`;
    };

    const now = Math.floor(Date.now() / 1000);
    const cfg = { issuer: 'https://idp.example', clientId: 'wms' };
    const oidc = new OidcVerificationService();

    const unverified = mint({
      iss: 'https://idp.example',
      aud: 'wms',
      sub: 's1',
      email: 'admin@harda-qa.local',
      email_verified: false,
      exp: now + 600,
    });
    await expect(oidc.verifyIdToken(unverified, cfg, { staticJwks: [jwk] })).rejects.toThrow(/verified/i);

    const future = now + 3600;
    const notYetValid = mint({
      iss: 'https://idp.example',
      aud: 'wms',
      sub: 's1',
      email: 'admin@harda-qa.local',
      email_verified: true,
      nbf: future,
      iat: future,
      exp: future + 600,
    });
    await expect(oidc.verifyIdToken(notYetValid, cfg, { staticJwks: [jwk] })).rejects.toThrow(/not yet valid/i);
  });

  it('P1-11: malformed OIDC idToken on /api/v1/auth/sso/exchange returns 401, not 500', async () => {
    process.env.OIDC_ISSUER = 'https://idp.example';
    process.env.OIDC_CLIENT_ID = 'wms';
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/sso/exchange',
        payload: { idToken: 'not.a.jwt' },
      });
      expect(res.statusCode).toBe(401);
    } finally {
      delete process.env.OIDC_ISSUER;
      delete process.env.OIDC_CLIENT_ID;
    }
  });
});
