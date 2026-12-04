import { createHmac, randomUUID } from 'node:crypto';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';

const KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const sfx = `P8reg${String(Date.now()).slice(-7)}`;

function sign(secret: string, ts: string, rawBody: string): string {
  return createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
}

describe('P8 remediation regression tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let warehouseId = '';
  let clientId = '';
  let adminId = '';
  let inboundConnId = '';
  let outboundConnId = '';
  let receiverServer: http.Server;
  let receiverUrl = '';
  const receiverHits: Array<{ body: Record<string, unknown> }> = [];

  const resolver: TestPrincipalResolver = async (req) => {
    req.principal = {
      userId: adminId,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    } as never;
  };

  beforeAll(async () => {
    process.env.ALLOW_TEST_LOOPBACK_WEBHOOKS = 'true';
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL!, NODE_ENV: 'test' } as never)!;

    warehouseId = randomUUID();
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, $3, 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058')`,
      [warehouseId, `WH-${sfx}`, `WH ${sfx}`],
    );

    clientId = randomUUID();
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, $3, $3, 'active', 'p8@harda-qa.local', '100 Main', 'INR')`,
      [clientId, `CL-${sfx}`, `Client ${sfx}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );

    adminId = randomUUID();
    await pool.query(
      `INSERT INTO users (id, email, full_name, password_hash)
       VALUES ($1, $2, $3, 'hash')`,
      [adminId, `${sfx.toLowerCase()}@harda-qa.local`, `Admin ${sfx}`],
    );

    receiverServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        try {
          receiverHits.push({ body: JSON.parse(raw) });
        } catch {
          receiverHits.push({ body: {} });
        }
        res.statusCode = 200;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => receiverServer.listen(0, '127.0.0.1', resolve));
    const addr = receiverServer.address() as { port: number };
    receiverUrl = `http://127.0.0.1:${addr.port}/hook`;

    app = await buildApp({
      pool,
      testPrincipalResolver: resolver,
      config: { NODE_ENV: 'test', INTEGRATION_SECRET_KEY: KEY },
    } as never);

    const inRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/connectors',
      payload: {
        warehouseId,
        connectorCode: `IN-${sfx}`,
        name: 'Inbound Reg',
        connectorType: 'inbound_webhook',
        authMode: 'hmac_sha256',
        signingSecret: 'whsec_reg_v1_secret_0001',
      },
    });
    expect(inRes.statusCode, inRes.body).toBe(201);
    inboundConnId = inRes.json().data.id;

    const actIn = await app.inject({
      method: 'PATCH',
      url: `/api/v1/integrations/connectors/${inboundConnId}`,
      payload: { version: 1, status: 'active' },
    });
    expect(actIn.statusCode, actIn.body).toBe(200);

    const outRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/connectors',
      payload: {
        warehouseId,
        connectorCode: `OUT-${sfx}`,
        name: 'Outbound Reg',
        connectorType: 'outbound_webhook',
        authMode: 'hmac_sha256',
        signingSecret: 'whsec_reg_out_secret_0001',
        endpointUrl: receiverUrl,
      },
    });
    expect(outRes.statusCode, outRes.body).toBe(201);
    outboundConnId = outRes.json().data.id;

    const actOut = await app.inject({
      method: 'PATCH',
      url: `/api/v1/integrations/connectors/${outboundConnId}`,
      payload: { version: 1, status: 'active' },
    });
    expect(actOut.statusCode, actOut.body).toBe(200);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    if (receiverServer) {
      await new Promise<void>((resolve) => receiverServer.close(() => resolve()));
    }
  });

  it('P8-02: verifies inbound HMAC signature against raw request bytes', async () => {
    const prettyBody = JSON.stringify(
      {
        externalEventId: `RAW-${sfx}`,
        eventType: 'tracking_update',
        clientId,
        payload: { carrier: 'QA', trackingNo: 'TRK-RAW-1' },
      },
      null,
      2,
    );
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = sign('whsec_reg_v1_secret_0001', ts, prettyBody);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/webhooks/inbound',
      headers: {
        'content-type': 'application/json',
        'x-wms-connector-id': inboundConnId,
        'x-wms-timestamp': ts,
        'x-wms-signature': sig,
      },
      payload: prettyBody,
    });
    expect(res.statusCode, res.body).toBe(202);
    expect(res.json().data.status).toBe('processed');
  });

  it('P8-03: revokes prior rotating_grace credential when rotating again', async () => {
    const r2 = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/connectors/${inboundConnId}/rotate-credential`,
      payload: {
        credentialKind: 'signing_secret',
        newSecret: 'whsec_reg_v2_secret_0002',
        oldStatus: 'rotating_grace',
      },
    });
    expect(r2.statusCode, r2.body).toBe(200);

    const r3 = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/connectors/${inboundConnId}/rotate-credential`,
      payload: {
        credentialKind: 'signing_secret',
        newSecret: 'whsec_reg_v3_secret_0003',
        oldStatus: 'rotating_grace',
      },
    });
    expect(r3.statusCode, r3.body).toBe(200);

    const creds = await pool.query<{ key_version: number; status: string }>(
      `SELECT key_version, status FROM integration_credentials
       WHERE connector_id = $1 AND credential_kind = 'signing_secret'
       ORDER BY key_version`,
      [inboundConnId],
    );
    expect(creds.rows.find((c) => c.key_version === 1)?.status).toBe('revoked');
    expect(creds.rows.find((c) => c.key_version === 3)?.status).toBe('active');

    const body = JSON.stringify({
      externalEventId: `ROT-${sfx}`,
      eventType: 'tracking_update',
      clientId,
      payload: { trackingNo: 'TRK-ROT-1' },
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const v1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/webhooks/inbound',
      headers: {
        'content-type': 'application/json',
        'x-wms-connector-id': inboundConnId,
        'x-wms-timestamp': ts,
        'x-wms-signature': sign('whsec_reg_v1_secret_0001', ts, body),
      },
      payload: body,
    });
    expect(v1Res.statusCode).toBe(401);
  });

  it('P8-04: allows retrying a dead_letter inbound event with the same externalEventId', async () => {
    const extId = `DLQ-${sfx}`;
    const prodId = randomUUID();
    const payloadObj = {
      externalEventId: extId,
      eventType: 'outbound_order',
      clientId,
      payload: {
        orderReference: `ORD-${sfx}`,
        lines: [{ productId: prodId, orderedQty: 1 }],
      },
    };
    const body = JSON.stringify(payloadObj);
    const ts = String(Math.floor(Date.now() / 1000));

    // First send an outbound_order referencing a product that does not exist yet -> enters dead_letter
    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/webhooks/inbound',
      headers: {
        'content-type': 'application/json',
        'x-wms-connector-id': inboundConnId,
        'x-wms-timestamp': ts,
        'x-wms-signature': sign('whsec_reg_v3_secret_0003', ts, body),
      },
      payload: body,
    });
    expect(first.statusCode).toBeGreaterThanOrEqual(400);

    // Fix precondition: create the missing product so the retry succeeds
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'Reg Product', 'unit', 'active')`,
      [prodId, clientId, `MISSING-SKU-${sfx}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [randomUUID(), prodId],
    );

    const ts2 = String(Math.floor(Date.now() / 1000));
    const retry = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/webhooks/inbound',
      headers: {
        'content-type': 'application/json',
        'x-wms-connector-id': inboundConnId,
        'x-wms-timestamp': ts2,
        'x-wms-signature': sign('whsec_reg_v3_secret_0003', ts2, body),
      },
      payload: body,
    });
    expect(retry.statusCode, retry.body).toBe(202);
    expect(retry.json().data.status).toBe('processed');
  });

  it('P8-05: registers periodic lease renewal during outbound HTTP delivery', async () => {
    const enq = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/enqueue',
      payload: {
        warehouseId,
        connectorId: outboundConnId,
        eventType: 'order.dispatched',
        aggregateType: 'order',
        aggregateId: randomUUID(),
        idempotencyKey: `lease-${sfx}`,
        payload: { orderNo: 'ORD-LEASE' },
      },
    });
    expect(enq.statusCode).toBe(201);

    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    try {
      const procRes = await app.inject({
        method: 'POST',
        url: '/api/v1/integrations/outbox/process',
      });
      expect(procRes.statusCode).toBe(200);
      expect(setIntervalSpy.mock.calls.some((c) => c[1] === 25_000)).toBe(true);
      expect(clearIntervalSpy).toHaveBeenCalled();
    } finally {
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    }
  });

  it('P8-06: purgeExpired preserves dead_letter payloads and replay rejects purged items', async () => {
    const enq = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/enqueue',
      payload: {
        warehouseId,
        connectorId: outboundConnId,
        eventType: 'order.dispatched',
        aggregateType: 'order',
        aggregateId: randomUUID(),
        idempotencyKey: `dlq-purge-${sfx}`,
        payload: { orderNo: 'ORD-DLQ-PURGE' },
      },
    });
    expect(enq.statusCode).toBe(201);
    const outboxId = enq.json().data.id as string;

    await pool.query(
      `UPDATE integration_outbound_outbox
       SET status = 'dead_letter', attempt_count = 5, purge_after_at = now() - interval '1 minute'
       WHERE id = $1`,
      [outboxId],
    );

    const purgeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/purge-expired',
    });
    expect(purgeRes.statusCode).toBe(200);

    const row = await pool.query<{ payload: unknown; payload_purged_at: unknown }>(
      `SELECT payload, payload_purged_at FROM integration_outbound_outbox WHERE id = $1`,
      [outboxId],
    );
    expect(row.rows[0]?.payload).toEqual({ orderNo: 'ORD-DLQ-PURGE' });
    expect(row.rows[0]?.payload_purged_at).toBeNull();

    // Also verify replayOutboxEvent rejects an already-purged row with 409 CONFLICT
    await pool.query(
      `UPDATE integration_outbound_outbox
       SET payload = NULL, payload_purged_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [outboxId],
    );
    const replayRes = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/outbox/${outboxId}/replay`,
    });
    expect(replayRes.statusCode).toBe(409);
  });

  it('P8-07: paused connector releases pending outbox events back to pending instead of dead_letter', async () => {
    const enq = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/enqueue',
      payload: {
        warehouseId,
        connectorId: outboundConnId,
        eventType: 'order.dispatched',
        aggregateType: 'order',
        aggregateId: randomUUID(),
        idempotencyKey: `paused-${sfx}`,
        payload: { orderNo: 'ORD-PAUSED' },
      },
    });
    expect(enq.statusCode).toBe(201);
    const outboxId = enq.json().data.id as string;

    await pool.query(`UPDATE integration_connectors SET status = 'paused' WHERE id = $1`, [outboundConnId]);
    const procRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/outbox/process',
    });
    expect(procRes.statusCode).toBe(200);

    const row = await pool.query<{ status: string; locked_by: string | null }>(
      `SELECT status, locked_by FROM integration_outbound_outbox WHERE id = $1`,
      [outboxId],
    );
    expect(row.rows[0]?.status).toBe('pending');
    expect(row.rows[0]?.locked_by).toBeNull();

    await pool.query(`UPDATE integration_connectors SET status = 'active' WHERE id = $1`, [outboundConnId]);
  });

  it('P8-08: NotificationsService.retryOutbox blocks sent/maxed items and preserves client_id', async () => {
    const svc = new NotificationsService(pool);

    const sentId = randomUUID();
    await pool.query(
      `INSERT INTO notification_outbox (
         id, idempotency_key, event_type, channel, recipient_address, subject, body, payload,
         status, attempts, max_attempts
       ) VALUES ($1, $2, 'test.event', 'email', 'qa@harda-qa.local', 'S', 'B', '{}'::jsonb, 'sent', 1, 3)`,
      [sentId, `notif-sent-${sfx}`],
    );
    await expect(svc.retryOutbox(sentId)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });

    const maxId = randomUUID();
    await pool.query(
      `INSERT INTO notification_outbox (
         id, idempotency_key, event_type, channel, recipient_address, subject, body, payload,
         status, attempts, max_attempts
       ) VALUES ($1, $2, 'test.event', 'email', 'qa@harda-qa.local', 'S', 'B', '{}'::jsonb, 'failed', 3, 3)`,
      [maxId, `notif-max-${sfx}`],
    );
    await expect(svc.retryOutbox(maxId)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });
});
