import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { computeHmacSignature } from '../src/modules/wh15/wh15.crypto.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-15 Live Integration & Workflow Acceptance (WH15-F01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let appNoKey: FastifyInstance;
  const masterKeyHex = randomBytes(32).toString('hex');

  const suffix = String(Date.now()).slice(-6);
  const testPassword = 'OpsTestPassword@2026!';
  const adminEmail = `f15-adm-${suffix}@example.com`;
  const ownerEmail = `f15-own-${suffix}@example.com`;
  const managerEmail = `f15-mgr-${suffix}@example.com`;
  const pickerEmail = `f15-pkr-${suffix}@example.com`;

  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let productId: string;

  async function loginCookieAndCsrf(
    targetApp: FastifyInstance,
    email: string,
  ): Promise<{ cookie: string; csrf: string }> {
    const res = await targetApp.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: testPassword },
    });
    expect(res.statusCode).toBe(200);
    const setCookie = res.headers['set-cookie'];
    const rawCookie = Array.isArray(setCookie) ? setCookie[0]! : setCookie!;
    return {
      cookie: rawCookie.split(';')[0]!,
      csrf: res.json().data.csrfToken as string,
    };
  }

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);

    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL!, INTEGRATION_SECRET_KEY: masterKeyHex },
      pool,
    });
    appNoKey = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
    });
    await Promise.all([app.ready(), appNoKey.ready()]);

    const adminId = randomUUID();
    const ownerId = randomUUID();
    const managerId = randomUUID();
    const pickerId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();

    const pwHash = await hashPassword(testPassword);
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, has_global_warehouse_access) VALUES
       ($1, $2, $3, 'F15 Admin', true),
       ($4, $5, $3, 'F15 Owner', true),
       ($6, $7, $3, 'F15 Manager', false),
       ($8, $9, $3, 'F15 Picker', false)`,
      [adminId, adminEmail, pwHash, ownerId, ownerEmail, managerId, managerEmail, pickerId, pickerEmail],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES
       ($1, 'warehouse_admin'),
       ($2, 'warehouse_owner'),
       ($3, 'warehouse_manager'),
       ($4, 'picking_operator')`,
      [adminId, ownerId, managerId, pickerId],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code) VALUES
       ($1, $2, 'F15 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
       ($3, $4, 'F15 Secondary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `F15A-${suffix}`, otherWarehouseId, `F15B-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $3), ($2, $3)`,
      [managerId, pickerId, warehouseId],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'F15 Client', 'F15 Client', 'active', 'f15@example.com', '100 Main', 'INR')`,
      [clientId, `CF15-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'F15 Product', 'unit', 'active')`,
      [productId, clientId, `SKUF15-${suffix}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [randomUUID(), productId],
    );
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await Promise.all([app?.close(), appNoKey?.close()]);
    if (pool) await pool.end();
  });

  it('executes live cookie+CSRF connector lifecycle, credential rotation, 503 fail-closed, inbound webhook, outbox DLQ replay, and 90-day purge', async () => {
    const [adm, own, mgr, pkr] = await Promise.all([
      loginCookieAndCsrf(app, adminEmail),
      loginCookieAndCsrf(app, ownerEmail),
      loginCookieAndCsrf(app, managerEmail),
      loginCookieAndCsrf(app, pickerEmail),
    ]);

    // 503 fail-closed when INTEGRATION_SECRET_KEY is absent
    const admNoKey = await loginCookieAndCsrf(appNoKey, adminEmail);
    const noKeyRes = await appNoKey.inject({
      method: 'POST',
      url: '/api/v1/integrations/connectors',
      headers: { cookie: admNoKey.cookie, 'x-csrf-token': admNoKey.csrf },
      payload: {
        warehouseId,
        clientId,
        connectorCode: `NOKEY-${suffix}`,
        name: 'NoKey',
        connectorType: 'inbound_webhook',
        authMode: 'hmac_sha256',
        signingSecret: 'secret_no_key_1234567890',
      },
    });
    expect(noKeyRes.statusCode).toBe(503);

    // Picker denied (403)
    const pickerList = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/connectors?warehouseId=${warehouseId}`,
      headers: { cookie: pkr.cookie },
    });
    expect(pickerList.statusCode).toBe(403);

    // Warehouse isolation: manager denied on otherWarehouseId
    const mgrIso = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/connectors?warehouseId=${otherWarehouseId}`,
      headers: { cookie: mgr.cookie },
    });
    expect(mgrIso.statusCode).toBe(403);

    // Create connector + activate + pause + activate
    const signingSecret = 'f15_signing_secret_12345678';
    const apiKey = 'f15_api_key_token_12345678';
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/connectors',
      headers: { cookie: adm.cookie, 'x-csrf-token': adm.csrf },
      payload: {
        warehouseId,
        clientId,
        connectorCode: `F15-${suffix}`,
        name: 'F15 Acceptance Connector',
        connectorType: 'bidirectional',
        authMode: 'hmac_and_api_key',
        endpointUrl: 'https://sandbox.example.com/wh15',
        subscribedEvents: ['order.dispatched'],
        signingSecret,
        apiKey,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const conn = createRes.json().data;
    expect(createRes.body).not.toContain(signingSecret);
    expect(createRes.body).not.toContain(apiKey);

    const actRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/integrations/connectors/${conn.id}`,
      headers: { cookie: adm.cookie, 'x-csrf-token': adm.csrf },
      payload: { version: 1, status: 'active' },
    });
    expect(actRes.statusCode).toBe(200);
    expect(actRes.json().data.status).toBe('active');

    // Owner can read connectors
    const ownList = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/connectors?warehouseId=${warehouseId}`,
      headers: { cookie: own.cookie },
    });
    expect(ownList.statusCode).toBe(200);

    // Rotate signing secret
    const newSecret = 'f15_rotated_secret_987654321';
    const rotRes = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/connectors/${conn.id}/rotate-credential`,
      headers: { cookie: adm.cookie, 'x-csrf-token': adm.csrf },
      payload: { credentialKind: 'signing_secret', newSecret, keepGraceWindow: false },
    });
    expect(rotRes.statusCode).toBe(200);

    // Inbound webhook with rotated secret -> 202 processed into WH-08
    const webhookBody = {
      externalEventId: `F15-EVT-${suffix}`,
      eventType: 'outbound_order',
      clientId,
      payload: {
        orderReference: `SOF15-${suffix}`,
        priority: 'high',
        lines: [{ productId, orderedUomCode: 'unit', orderedQty: 2 }],
      },
    };
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = computeHmacSignature(newSecret, ts, JSON.stringify(webhookBody));
    const hookRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/webhooks/inbound',
      headers: {
        'x-wms-connector-id': conn.id,
        'x-wms-timestamp': ts,
        'x-wms-signature': sig,
        'x-api-key': apiKey,
      },
      payload: webhookBody,
    });
    expect(hookRes.statusCode).toBe(202);
    expect(hookRes.json().data.event.targetModule).toBe('wh08');

    // Outbox enqueue -> permanent 400 -> dead_letter -> manager replay denied (403) -> admin replay (200) -> delivered
    const enqRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/enqueue',
      headers: { cookie: adm.cookie, 'x-csrf-token': adm.csrf },
      payload: {
        warehouseId,
        clientId,
        connectorId: conn.id,
        eventType: 'order.dispatched',
        aggregateType: 'shipment',
        aggregateId: randomUUID(),
        idempotencyKey: `f15-out-${suffix}`,
        payload: { shipmentNumber: 'SHP-F15' },
      },
    });
    expect(enqRes.statusCode).toBe(201);
    const outboxId = enqRes.json().data.id;

    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 400 })));
    await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/process',
      headers: { cookie: adm.cookie, 'x-csrf-token': adm.csrf },
    });

    const mgrReplayDeny = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/outbox/${outboxId}/replay`,
      headers: { cookie: mgr.cookie, 'x-csrf-token': mgr.csrf },
    });
    expect(mgrReplayDeny.statusCode).toBe(403);

    const admReplay = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/outbox/${outboxId}/replay`,
      headers: { cookie: adm.cookie, 'x-csrf-token': adm.csrf },
    });
    expect(admReplay.statusCode).toBe(200);
    expect(admReplay.json().data.status).toBe('pending');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok', { status: 200 })));
    await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/process',
      headers: { cookie: adm.cookie, 'x-csrf-token': adm.csrf },
    });

    const attRes = await pool.query(
      `SELECT outcome, http_status FROM integration_delivery_attempts WHERE event_ref_id = $1 ORDER BY attempt_number ASC`,
      [outboxId],
    );
    expect(attRes.rows.map((r) => r.outcome)).toEqual(['permanent_failure', 'success']);

    const auditRes = await pool.query(
      `SELECT action FROM audit_logs WHERE entity_id = $1 AND action = 'wh15_dlq_replayed'`,
      [outboxId],
    );
    expect(auditRes.rowCount).toBe(1);

    // 90-day payload purge simulation
    await pool.query(
      `UPDATE integration_outbound_outbox SET purge_after_at = NOW() - INTERVAL '1 day' WHERE id = $1`,
      [outboxId],
    );
    const purgeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/purge-expired',
      headers: { cookie: adm.cookie, 'x-csrf-token': adm.csrf },
    });
    expect(purgeRes.statusCode).toBe(200);
    expect(purgeRes.json().data.outboxPurged).toBeGreaterThanOrEqual(1);
  });
});
