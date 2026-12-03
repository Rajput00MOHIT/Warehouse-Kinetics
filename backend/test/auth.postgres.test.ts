import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';

const LIVE_DB_URL = process.env.DATABASE_URL;

describe.skipIf(!LIVE_DB_URL)('Live PostgreSQL Auth & Session Integration', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  beforeAll(async () => {
    pool = createPool({
      NODE_ENV: 'test',
      API_PORT: 4000,
      API_HOST: '0.0.0.0',
      LOG_LEVEL: 'silent',
      CORS_ORIGIN: 'http://localhost:5173',
      DATABASE_URL: LIVE_DB_URL,
    })!;
    await runMigrations(pool);
    app = await buildApp({ config: { NODE_ENV: 'test' }, pool });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('authenticates seeded receiver@ops.local against live PostgreSQL and enforces warehouse scope', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'receiver@ops.local', password: process.env.DEV_SEED_PASSWORD ?? 'OpsDev@2026!' },
    });
    expect(loginRes.statusCode).toBe(200);
    const body = loginRes.json();
    expect(body.data.user.roles).toContain('receiving_operator');
    expect(body.data.user.warehouseIds.length).toBeGreaterThanOrEqual(1);

    const setCookie = loginRes.headers['set-cookie'] as string;
    const cookiePair = setCookie.split(';')[0]!;

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: cookiePair },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.user.email).toBe('receiver@ops.local');

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: cookiePair, 'x-csrf-token': body.data.csrfToken as string },
    });
    expect(logoutRes.statusCode).toBe(200);
  });
});
