import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { validateOutboundEndpointUrl, verifyHmacSignature } from '../src/modules/wh15/wh15.crypto.js';
import { Wh15Service } from '../src/modules/wh15/wh15.service.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describe('WMS-PLAT02 Secret Configuration Validation', () => {
  it('fails closed in production when INTEGRATION_SECRET_KEY is missing', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
      }),
    ).toThrow(/INTEGRATION_SECRET_KEY/i);
  });

  it('fails closed in any environment when INTEGRATION_SECRET_KEY is malformed', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'development',
        INTEGRATION_SECRET_KEY: 'too-short',
      }),
    ).toThrow(/32 bytes/i);
  });

  it('accepts valid 64-char hex and 32-byte base64 INTEGRATION_SECRET_KEY', () => {
    const hexKey = randomBytes(32).toString('hex');
    const b64Key = randomBytes(32).toString('base64');
    expect(loadConfig({ NODE_ENV: 'production', INTEGRATION_SECRET_KEY: hexKey }).INTEGRATION_SECRET_KEY).toBe(hexKey);
    expect(loadConfig({ NODE_ENV: 'production', INTEGRATION_SECRET_KEY: b64Key }).INTEGRATION_SECRET_KEY).toBe(b64Key);
  });

  it('S4 (P5-05): blocks SSRF private, loopback, link-local, metadata, IPv6, and non-HTTP URLs across environments', () => {
    const blockedUrls = [
      'http://127.0.0.1/hook',
      'http://localhost/hook',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://10.0.0.1/hook',
      'http://172.16.0.1/hook',
      'http://192.168.1.10/hook',
      'http://100.64.0.1/hook',
      'http://0.0.0.0/hook',
      'http://[::1]/hook',
      'http://[::ffff:127.0.0.1]/hook',
      'http://[::ffff:169.254.169.254]/hook',
      'http://[fc00::1]/hook',
      'http://[fe80::1]/hook',
      'http://user:pass@example.com/hook',
      'file:///etc/passwd',
      'ftp://example.com/hook',
    ];
    for (const env of ['development', 'test', 'production']) {
      for (const url of blockedUrls) {
        expect(() => validateOutboundEndpointUrl(url, env)).toThrow();
      }
    }
    expect(() => validateOutboundEndpointUrl('http://erp.example.com/hook', 'production')).toThrow();
    expect(() => validateOutboundEndpointUrl('https://erp.example.com/hook', 'production')).not.toThrow();
    expect(() => validateOutboundEndpointUrl('https://erp.example.com/hook', 'development')).not.toThrow();
  });
});

describePg('WMS-PLAT02 Controlled Local HTTP Receiver Outbound Delivery', () => {
  const pool = DATABASE_URL ? new Pool({ connectionString: DATABASE_URL }) : null;
  const masterKey = randomBytes(32).toString('hex');
  const signingSecret = `plat02-secret-${randomBytes(8).toString('hex')}`;
  let whId = '';
  let connId = '';

  afterAll(async () => {
    if (!pool) return;
    if (connId) {
      await pool.query(`DELETE FROM integration_delivery_attempts WHERE direction = 'outbound' AND event_ref_id IN (SELECT id FROM integration_outbound_outbox WHERE connector_id = $1)`, [connId]).catch(() => {});
      await pool.query(`DELETE FROM integration_outbound_outbox WHERE connector_id = $1`, [connId]).catch(() => {});
      await pool.query(`DELETE FROM integration_credentials WHERE connector_id = $1`, [connId]).catch(() => {});
      await pool.query(`DELETE FROM integration_connectors WHERE id = $1`, [connId]).catch(() => {});
    }
    if (whId) {
      await pool.query(`DELETE FROM warehouses WHERE id = $1`, [whId]).catch(() => {});
    }
    await pool.end();
  });

  it('delivers signed webhook to controlled local receiver, blocks 302 redirects, and classifies timeouts', async () => {
    const ts = Date.now().toString(36).toUpperCase();
    whId = randomUUID();
    await pool!.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, status, timezone)
       VALUES ($1, $2, $3, 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '100 PLAT02 Rd', 'Bengaluru', 'KA', '560001', 'active', 'Asia/Kolkata')`,
      [whId, `PLAT02-WH-${ts}`, `PLAT02 Test WH ${ts}`],
    );

    const received: Array<{ headers: Record<string, string | string[] | undefined>; body: string }> = [];
    let mode: 'ok' | 'redirect' | 'slow' = 'ok';

    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        received.push({ headers: req.headers, body });
        if (mode === 'redirect') {
          res.statusCode = 302;
          res.setHeader('Location', 'http://169.254.169.254/latest/meta-data/');
          res.end();
          return;
        }
        if (mode === 'slow') {
          setTimeout(() => {
            res.statusCode = 200;
            res.end('late');
          }, 1200);
          return;
        }
        res.statusCode = 200;
        res.end('ok');
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const receiverUrl = `http://127.0.0.1:${addr.port}/webhook`;

    process.env.ALLOW_TEST_LOOPBACK_WEBHOOKS = 'true';
    try {
      const adminRes = await pool!.query(`SELECT id FROM users WHERE email = 'admin@ops.local' LIMIT 1`);
      const adminId = adminRes.rows[0].id as string;

      const service = new Wh15Service(pool!, {
        NODE_ENV: 'test',
        INTEGRATION_SECRET_KEY: masterKey,
        OUTBOUND_DELIVERY_TIMEOUT_MS: 500,
      });

      const adminPrincipal = {
        userId: adminId,
        email: 'admin@ops.local',
        roles: ['warehouse_admin' as const],
        hasGlobalWarehouseAccess: true,
        warehouseIds: [],
        authMethod: 'session' as const,
      };

      const created = await service.createConnector(
        adminPrincipal,
        {
          warehouseId: whId,
          connectorCode: `PLAT02-CONN-${ts}`,
          name: 'PLAT02 Receiver',
          connectorType: 'outbound_webhook',
          authMode: 'hmac_sha256',
          endpointUrl: receiverUrl,
          signingSecret,
          subscribedEvents: ['order.dispatched'],
          configMetadata: {},
        },
        { actorId: adminId, actorRole: 'warehouse_admin', requestId: 'plat02-test', sourceSystem: 'wh15' },
      );
      connId = created.id;
      await pool!.query("UPDATE integration_connectors SET status = 'active' WHERE id = $1", [connId]);

      // 1. Successful signed delivery + idempotent enqueue
      const idemOk = `idem-ok-${randomUUID()}`;
      const okEvt = await service.enqueueOutboxEvent(adminPrincipal, {
        connectorId: connId,
        warehouseId: whId,
        eventType: 'order.dispatched',
        aggregateType: 'outbound_order',
        aggregateId: randomUUID(),
        payload: { orderId: 'ord-1' },
        idempotencyKey: idemOk,
      });
      // Re-enqueuing with same idempotencyKey returns existing row without creating duplicate
      const okEvtDup = await service.enqueueOutboxEvent(adminPrincipal, {
        connectorId: connId,
        warehouseId: whId,
        eventType: 'order.dispatched',
        aggregateType: 'outbound_order',
        aggregateId: okEvt.aggregateId,
        payload: { orderId: 'ord-1' },
        idempotencyKey: idemOk,
      });
      expect(okEvtDup.id).toBe(okEvt.id);

      const batch1 = await service.processOutboxBatch('plat02-worker', 500);
      expect(batch1.processed).toBeGreaterThanOrEqual(1);
      const okRow = await pool!.query(`SELECT status FROM integration_outbound_outbox WHERE id = $1`, [okEvt.id]);
      const okAtt = await pool!.query(`SELECT outcome, http_status, error_code, error_message FROM integration_delivery_attempts WHERE direction = 'outbound' AND event_ref_id = $1`, [okEvt.id]);
      if (okRow.rows[0].status !== 'delivered') {
        throw new Error(`Expected delivered, got ${okRow.rows[0].status}: ${JSON.stringify(okAtt.rows)}`);
      }
      expect(received).toHaveLength(1);
      expect(received[0]!.headers['idempotency-key']).toBe(okEvt.id);
      expect(received[0]!.headers['x-wms-event-id']).toBe(okEvt.id);
      expect(
        verifyHmacSignature(
          signingSecret,
          String(received[0]!.headers['x-wms-timestamp']),
          received[0]!.body,
          String(received[0]!.headers['x-wms-signature']),
        ),
      ).toBe(true);

      // 2. 302 redirect is blocked -> permanent failure -> dead_letter
      mode = 'redirect';
      const redirEvt = await service.enqueueOutboxEvent(adminPrincipal, {
        connectorId: connId,
        warehouseId: whId,
        eventType: 'order.dispatched',
        aggregateType: 'outbound_order',
        aggregateId: randomUUID(),
        payload: { orderId: 'ord-2' },
        idempotencyKey: `idem-redir-${randomUUID()}`,
      });
      await service.processOutboxBatch('plat02-worker', 500);
      const redirRow = await pool!.query(`SELECT status FROM integration_outbound_outbox WHERE id = $1`, [redirEvt.id]);
      expect(redirRow.rows[0].status).toBe('dead_letter');
      const redirAtt = await pool!.query(`SELECT error_code FROM integration_delivery_attempts WHERE direction = 'outbound' AND event_ref_id = $1`, [redirEvt.id]);
      expect(redirAtt.rows[0].error_code).toBe('HTTP_REDIRECT_BLOCKED');

      // 3. Timeout -> transient_failure -> failed_retryable (DELIVERY_TIMEOUT)
      mode = 'slow';
      const slowEvt = await service.enqueueOutboxEvent(adminPrincipal, {
        connectorId: connId,
        warehouseId: whId,
        eventType: 'order.dispatched',
        aggregateType: 'outbound_order',
        aggregateId: randomUUID(),
        payload: { orderId: 'ord-3' },
        idempotencyKey: `idem-slow-${randomUUID()}`,
      });
      await service.processOutboxBatch('plat02-worker', 500);
      const slowRow = await pool!.query(`SELECT status FROM integration_outbound_outbox WHERE id = $1`, [slowEvt.id]);
      expect(slowRow.rows[0].status).toBe('failed_retryable');
      const slowAtt = await pool!.query(`SELECT error_code, error_message FROM integration_delivery_attempts WHERE direction = 'outbound' AND event_ref_id = $1`, [slowEvt.id]);
      expect(slowAtt.rows[0].error_code).toBe('DELIVERY_TIMEOUT');
      expect(slowAtt.rows[0].error_message).not.toContain(signingSecret);
    } finally {
      delete process.env.ALLOW_TEST_LOOPBACK_WEBHOOKS;
      server.close();
    }
  });
});
