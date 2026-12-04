import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { PortalAddRmaEvidenceSchema } from '@ops/contracts';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { createPool, type DbPool } from '../src/db/connection.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('P5 portal multi-tenant isolation remediation tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const adminId = randomUUID();
  const mgrW1Id = randomUUID();
  const viewerId = randomUUID();
  const memberId = randomUUID();
  const wh1 = randomUUID();
  const wh2 = randomUUID();
  const clientA = randomUUID();
  const clientB = randomUUID();
  const prodA = randomUUID();

  const H = (userId: string, role: string, global = false, warehouseIds: string[] = [wh1]) => ({
    'x-actor-id': userId,
    'x-actor-role': role,
    'x-actor-global': String(global),
    'x-actor-whs': warehouseIds.join(','),
  });

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! } as AppConfig)!;
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: process.env.DATABASE_URL! } as AppConfig,
      pool,
      testPrincipalResolver: async (req) => {
        const userId = (req.headers['x-actor-id'] as string) ?? adminId;
        const role = (req.headers['x-actor-role'] as string) ?? 'warehouse_admin';
        const global = req.headers['x-actor-global'] === 'true' || role === 'warehouse_admin';
        const whs = ((req.headers['x-actor-whs'] as string) ?? wh1).split(',').filter(Boolean);
        req.principal = {
          userId,
          roles: [role as 'warehouse_admin' | 'warehouse_manager' | 'client_user'],
          hasGlobalWarehouseAccess: global,
          warehouseIds: whs,
        };
      },
    });
    await app.ready();

    const sfx = `P5R${randomUUID().slice(0, 6)}`;
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $5, 'x', 'P5 Admin'), ($2, $6, 'x', 'P5 Mgr'), ($3, $7, 'x', 'P5 Viewer'), ($4, $8, 'x', 'P5 Member')`,
      [adminId, mgrW1Id, viewerId, memberId, `${sfx}-a@qa.local`, `${sfx}-m@qa.local`, `${sfx}-v@qa.local`, `${sfx}-u@qa.local`],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code) VALUES
       ($1, $3, 'P5 WH 1', 'fulfillment', 'active', '["mon"]'::jsonb, 'QA', 'Harda', 'MP', '000000'),
       ($2, $4, 'P5 WH 2', 'fulfillment', 'active', '["mon"]'::jsonb, 'QA', 'Harda', 'MP', '000000')`,
      [wh1, wh2, `${sfx}1`, `${sfx}2`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency) VALUES
       ($1, $3, 'P5 Client A', 'P5 Client A', 'active', 'a@qa.local', 'QA', 'INR'),
       ($2, $4, 'P5 Client B', 'P5 Client B', 'active', 'b@qa.local', 'QA', 'INR')`,
      [clientA, clientB, `${sfx}A`, `${sfx}B`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES
       ($1, $3, $5, true), ($2, $4, $6, true)`,
      [randomUUID(), randomUUID(), clientA, clientB, wh1, wh2],
    );
    await pool.query(
      `INSERT INTO user_client_scopes (id, user_id, client_id, client_role, is_active) VALUES
       ($1, $3, $5, 'viewer', true), ($2, $4, $5, 'member', true)`,
      [randomUUID(), randomUUID(), viewerId, memberId, clientA],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status) VALUES
       ($1, $2, $3, 'P5 Item', 'unit', 'active')`,
      [prodA, clientA, `P5-${sfx}`],
    );
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('P5-01 & P5-04: viewer cannot create orders (403) and W1 manager cannot read W2-only client portal inventory (403)', async () => {
    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/orders',
      headers: H(viewerId, 'client_user', false, []),
      payload: {
        warehouseId: wh1,
        orderReference: `REF-${randomUUID().slice(0, 8)}`,
        lines: [{ productId: prodA, orderedQty: 1 }],
      },
    });
    expect(orderRes.statusCode).toBe(403);

    const mgrRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/inventory?clientId=${clientB}`,
      headers: H(mgrW1Id, 'warehouse_manager', false, [wh1]),
    });
    expect(mgrRes.statusCode).toBe(403);
  });

  it('P5-02 & P5-03: member replays dead_letter outbox event (200) and viewer is blocked (403)', async () => {
    const connRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/integrations',
      headers: H(memberId, 'client_user', false, []),
      payload: {
        warehouseId: wh1,
        name: 'P5 Hook',
        connectorType: 'outbound_webhook',
        endpointUrl: 'https://example.com/hook',
      },
    });
    expect(connRes.statusCode, connRes.body).toBe(201);
    const connId = connRes.json().data.connector.id as string;
    await pool.query(`UPDATE integration_connectors SET status = 'active' WHERE id = $1`, [connId]);
    const outboxId = randomUUID();
    await pool.query(
      `INSERT INTO integration_outbound_outbox (id, warehouse_id, client_id, connector_id, event_type, event_version, aggregate_type, aggregate_id, correlation_id, payload, status, idempotency_key, purge_after_at)
       VALUES ($1, $2, $3, $4, 'order.dispatched', 1, 'outbound_order', $5, $7, '{}'::jsonb, 'dead_letter', $6, NOW() + INTERVAL '30 days')`,
      [outboxId, wh1, clientA, connId, randomUUID(), `p5-ob-${randomUUID()}`, randomUUID()],
    );

    const viewerReplay = await app.inject({
      method: 'POST',
      url: `/api/v1/portal/integrations/outbox/${outboxId}/replay`,
      headers: H(viewerId, 'client_user', false, []),
    });
    expect(viewerReplay.statusCode).toBe(403);

    const memberReplay = await app.inject({
      method: 'POST',
      url: `/api/v1/portal/integrations/outbox/${outboxId}/replay`,
      headers: H(memberId, 'client_user', false, []),
    });
    expect(memberReplay.statusCode, memberReplay.body).toBe(200);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/integrations?page=1&pageSize=10',
      headers: H(memberId, 'client_user', false, []),
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json().data.items as Array<{ id: string }>).map((c) => c.id)).toContain(connId);
  });

  it('P5-06: PortalAddRmaEvidenceSchema rejects javascript: and data: URLs while allowing https and /api/ paths', () => {
    const base = {
      evidenceType: 'photo',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 1024,
    };
    expect(PortalAddRmaEvidenceSchema.safeParse({ ...base, fileUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(PortalAddRmaEvidenceSchema.safeParse({ ...base, fileUrl: 'data:text/html,<script>' }).success).toBe(false);
    expect(PortalAddRmaEvidenceSchema.safeParse({ ...base, fileUrl: 'https://cdn.example.com/e.jpg' }).success).toBe(true);
    expect(PortalAddRmaEvidenceSchema.safeParse({ ...base, fileUrl: '/api/v1/files/123/content' }).success).toBe(true);
  });
});
