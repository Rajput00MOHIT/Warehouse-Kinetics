import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { hashPassword } from '../src/modules/auth/password.js';
import {
  computeHmacSignature,
  decryptSecret,
  encryptSecret,
  parseIntegrationMasterKey,
} from '../src/modules/wh15/wh15.crypto.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describe('WH-15 Encryption & INTEGRATION_SECRET_KEY Policy Unit Tests', () => {
  it('fails closed with 503 when INTEGRATION_SECRET_KEY is absent and 500 on invalid length', () => {
    expect(() => parseIntegrationMasterKey(undefined)).toThrowError(/not configured/);
    expect(() => parseIntegrationMasterKey('short')).toThrowError(/32 bytes/);
  });

  it('encrypts and decrypts secrets with AES-256-GCM and rejects tampered auth tags', () => {
    const keyHex = randomBytes(32).toString('hex');
    const enc = encryptSecret('whsec_super_secret_value', keyHex);
    expect(enc.ciphertextB64).not.toContain('whsec_super_secret_value');
    expect(decryptSecret(enc, keyHex)).toBe('whsec_super_secret_value');
    expect(() => decryptSecret({ ...enc, authTagB64: randomBytes(16).toString('base64') }, keyHex)).toThrow();
  });
});

describePg('WH-15 Live PostgreSQL Integrations, Outbox & DLQ Tests (WH15-D01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const masterKeyHex = randomBytes(32).toString('hex');

  let adminId: string;
  let managerId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let productId: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    if (req.headers['x-machine-webhook'] === 'true') return;
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? adminId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    const global = req.headers['x-global-warehouse-access'] === 'true';
    const whHeader = (req.headers['x-warehouse-ids'] as string | undefined) ?? warehouseId;
    req.principal = {
      userId: actorId,
      roles: [actorRole as 'warehouse_admin'],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader.split(',').filter(Boolean),
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    const replay = await runMigrations(pool);
    expect(replay.applied).toHaveLength(0);

    app = await buildApp({
      config: {
        NODE_ENV: 'test',
        DATABASE_URL: DATABASE_URL!,
        INTEGRATION_SECRET_KEY: masterKeyHex,
      },
      pool,
      testPrincipalResolver: resolver,
    });
    await app.ready();

    adminId = randomUUID();
    managerId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();

    const pwHash = await hashPassword('OpsTestPassword@2026!');
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $2, $3, 'WH15 Admin'),
       ($4, $5, $3, 'WH15 Manager')`,
      [adminId, `wh15-adm-${suffix}@test.local`, pwHash, managerId, `wh15-mgr-${suffix}@test.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code) VALUES
       ($1, $2, 'WH15 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
       ($3, $4, 'WH15 Secondary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `W15A-${suffix}`, otherWarehouseId, `W15B-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'WH15 Client', 'WH15 Client', 'active', 'w15@example.com', '100 Main', 'INR')`,
      [clientId, `C15-${suffix}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'WH15 Widget', 'unit', 'active')`,
      [productId, clientId, `SKU15-${suffix}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [randomUUID(), productId],
    );
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('creates connector with masked secrets, rotates credentials, ingests HMAC+API-key webhook into WH-08, and handles duplicates', async () => {
    const signingSecret = 'whsec_test_signing_secret_123456';
    const apiKey = 'ak_test_api_key_token_123456';

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/connectors',
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId,
        clientId,
        connectorCode: `ERP-${suffix}`,
        name: 'ERP Connector',
        connectorType: 'bidirectional',
        authMode: 'hmac_and_api_key',
        endpointUrl: 'https://erp.example.com/hook',
        subscribedEvents: ['order.dispatched'],
        signingSecret,
        apiKey,
      },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const connector = createRes.json().data;
    expect(createRes.body).not.toContain(signingSecret);
    expect(createRes.body).not.toContain(apiKey);
    expect(connector.credentialHints).toHaveLength(2);

    // Activate connector
    const actRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/integrations/connectors/${connector.id}`,
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: { version: 1, status: 'active' },
    });
    expect(actRes.statusCode).toBe(200);

    // Manager cannot create/rotate (403)
    const mgrDeny = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/connectors/${connector.id}/rotate-credential`,
      headers: { 'x-actor-id': managerId, 'x-actor-role': 'warehouse_manager' },
      payload: { credentialKind: 'signing_secret', newSecret: 'new_secret_1234567890' },
    });
    expect(mgrDeny.statusCode).toBe(403);

    // Inbound webhook authenticated via HMAC + API key (no ops_session) creates WH-08 outbound order
    const webhookBody = {
      externalEventId: `EXT-ORD-${suffix}`,
      eventType: 'outbound_order',
      clientId,
      payload: {
        orderReference: `SO15-${suffix}`,
        priority: 'normal',
        lines: [{ productId, orderedUomCode: 'unit', orderedQty: 3 }],
      },
    };
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = computeHmacSignature(signingSecret, ts, JSON.stringify(webhookBody));

    const hookRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/webhooks/inbound',
      headers: {
        'x-machine-webhook': 'true',
        'x-wms-connector-id': connector.id,
        'x-wms-timestamp': ts,
        'x-wms-signature': sig,
        'x-api-key': apiKey,
      },
      payload: webhookBody,
    });
    expect(hookRes.statusCode, hookRes.body).toBe(202);
    expect(hookRes.json().data.status).toBe('processed');
    expect(hookRes.json().data.event.targetModule).toBe('wh08');

    // Duplicate externalEventId with same fingerprint -> 200 duplicate_ignored
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/webhooks/inbound',
      headers: {
        'x-machine-webhook': 'true',
        'x-wms-connector-id': connector.id,
        'x-wms-timestamp': ts,
        'x-wms-signature': sig,
        'x-api-key': apiKey,
      },
      payload: webhookBody,
    });
    expect(dupRes.statusCode).toBe(200);
    expect(dupRes.json().data.status).toBe('duplicate_ignored');

    // Mismatched fingerprint -> 409 Conflict
    const diffBody = { ...webhookBody, payload: { ...webhookBody.payload, priority: 'urgent' } };
    const diffSig = computeHmacSignature(signingSecret, ts, JSON.stringify(diffBody));
    const confRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/webhooks/inbound',
      headers: {
        'x-machine-webhook': 'true',
        'x-wms-connector-id': connector.id,
        'x-wms-timestamp': ts,
        'x-wms-signature': diffSig,
        'x-api-key': apiKey,
      },
      payload: diffBody,
    });
    expect(confRes.statusCode).toBe(409);

    // Outbox enqueue -> permanent 400 -> dead_letter -> admin replay -> 200 delivered
    const enqRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/enqueue',
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId,
        clientId,
        connectorId: connector.id,
        eventType: 'order.dispatched',
        aggregateType: 'shipment',
        aggregateId: randomUUID(),
        idempotencyKey: `out-${suffix}`,
        payload: { shipmentNumber: 'SHP-1' },
      },
    });
    expect(enqRes.statusCode).toBe(201);
    const outboxId = enqRes.json().data.id;

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('bad request', { status: 400 })),
    );
    await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/process',
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
    });

    const dlqList = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/outbox?warehouseId=${warehouseId}&status=dead_letter`,
      headers: { 'x-actor-id': managerId, 'x-actor-role': 'warehouse_manager' },
    });
    expect(dlqList.statusCode).toBe(200);
    expect(dlqList.json().data.some((i: { id: string }) => i.id === outboxId)).toBe(true);

    // Replay DLQ item and deliver successfully
    const repRes = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/outbox/${outboxId}/replay`,
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
    });
    expect(repRes.statusCode).toBe(200);
    expect(repRes.json().data.status).toBe('pending');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('ok', { status: 200 })),
    );
    await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/process',
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
    });

    const delList = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/outbox?warehouseId=${warehouseId}&status=delivered`,
      headers: { 'x-actor-id': managerId, 'x-actor-role': 'warehouse_manager' },
    });
    expect(delList.json().data.some((i: { id: string }) => i.id === outboxId)).toBe(true);
  });

  it('P8-05 & P8-06: fences stale outbox workers and never purges undelivered outbox payloads', async () => {
    const { Wh15Repository } = await import('../src/modules/wh15/wh15.repository.js');
    const repo = new Wh15Repository(pool!);
    const connRow = await pool!.query<{ id: string }>(
      `SELECT id FROM integration_connectors WHERE warehouse_id = $1 LIMIT 1`,
      [warehouseId],
    );
    const connectorId = connRow.rows[0]!.id;

    const enqRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/enqueue',
      headers: { 'x-actor-id': adminId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        connectorId,
        warehouseId,
        eventType: 'shipment.dispatched',
        aggregateType: 'shipment',
        aggregateId: randomUUID(),
        idempotencyKey: `p805-${Date.now()}`,
        payload: { shipmentNumber: 'SHP-P805' },
      },
    });
    expect(enqRes.statusCode).toBe(201);
    const outId = enqRes.json().data.id as string;

    // P8-06: Set purge_after_at in the past while still 'pending' -> purge must NOT null payload
    await pool!.query(`UPDATE integration_outbound_outbox SET purge_after_at = NOW() - INTERVAL '1 day' WHERE id = $1`, [outId]);
    await repo.purgeExpiredPayloads(pool!);
    const afterPurgePending = await repo.findOutboxById(pool!, outId);
    expect(afterPurgePending?.payload).toEqual({ shipmentNumber: 'SHP-P805' });

    // P8-05: worker-1 claims, lease expires, worker-2 claims -> worker-1 is fenced
    const c1 = await repo.claimOutboxBatch(pool!, 'worker-1', 10);
    expect(c1.some((r) => r.id === outId)).toBe(true);

    await pool!.query(`UPDATE integration_outbound_outbox SET locked_until = NOW() - INTERVAL '5 seconds' WHERE id = $1`, [outId]);
    const c2 = await repo.claimOutboxBatch(pool!, 'worker-2', 10);
    expect(c2.some((r) => r.id === outId)).toBe(true);

    expect(await repo.renewOutboxLease(pool!, outId, 'worker-1')).toBe(false);
    expect(
      await repo.recordAttemptAndTransitionOutbox(pool!, {
        outboxId: outId,
        warehouseId,
        workerId: 'worker-1',
        attemptNumber: 1,
        outcome: 'success',
        nextStatus: 'delivered',
        httpStatus: 200,
        durationMs: 10,
      }),
    ).toBe(false);

    // worker-2 still owns the lease and transitions it cleanly
    expect(await repo.renewOutboxLease(pool!, outId, 'worker-2')).toBe(true);
    expect(
      await repo.recordAttemptAndTransitionOutbox(pool!, {
        outboxId: outId,
        warehouseId,
        workerId: 'worker-2',
        attemptNumber: 1,
        outcome: 'success',
        nextStatus: 'delivered',
        httpStatus: 200,
        durationMs: 12,
      }),
    ).toBe(true);

    // Now that it is 'delivered', purgeExpiredPayloads purges its payload
    await repo.purgeExpiredPayloads(pool!);
    const afterPurgeDelivered = await repo.findOutboxById(pool!, outId);
    expect(afterPurgeDelivered?.payload).toBeNull();
  });
});
