import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { hashPassword } from '../src/modules/auth/password.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-13 Live Integration & Workflow Acceptance (WH13-F01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let financeUserId: string;
  let ownerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let contractId: string;
  let binLocId: string;
  let productId: string;

  const suffix = String(Date.now()).slice(-6);
  const financeEmail = `f13-fin-${suffix}@example.com`;
  const ownerEmail = `f13-own-${suffix}@example.com`;
  const testPassword = 'OpsTestPassword@2026!';

  async function loginCookieAndCsrf(email: string): Promise<{ cookie: string; csrf: string }> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: testPassword },
    });
    expect(res.statusCode).toBe(200);
    const setCookie = res.headers['set-cookie'];
    const rawCookie = Array.isArray(setCookie) ? setCookie[0]! : setCookie!;
    const cookie = rawCookie.split(';')[0]!;
    const csrf = res.json().data.csrfToken as string;
    return { cookie, csrf };
  }

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
    });
    await app.ready();

    financeUserId = randomUUID();
    ownerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    contractId = randomUUID();
    productId = randomUUID();

    const pwHash = await hashPassword(testPassword);
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $2, $3, 'F13 Finance'),
       ($4, $5, $3, 'F13 Owner')`,
      [financeUserId, financeEmail, pwHash, ownerUserId, ownerEmail],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES
       ($1, 'finance_manager'),
       ($2, 'warehouse_owner')`,
      [financeUserId, ownerUserId],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'F13 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
              ($3, $4, 'F13 Other', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `F13A-${suffix}`, otherWarehouseId, `F13B-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES
       ($1, $3), ($2, $3)`,
      [financeUserId, ownerUserId, warehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'ZF13', 'Billing Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );

    binLocId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'bin', true, true, true, 'active')`,
      [binLocId, warehouseId, zoneId, `BF13-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'F13 Client', 'F13 Client', 'active', 'f13@example.com', '100 Main', 'INR')`,
      [clientId, `CF13-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'F13 Item', 'unit', 'active')`,
      [productId, clientId, `SF13-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_contracts (
        id, client_id, warehouse_id, contract_number, version, status,
        effective_date, billing_frequency, free_storage_days, minimum_billing_amount,
        created_by, approved_by, approved_at
      ) VALUES ($1, $2, $3, $4, 1, 'active', '2026-01-01', 'monthly', 0, 50.00, $5, $6, NOW())`,
      [contractId, clientId, warehouseId, `CTRF13-${suffix}`, financeUserId, ownerUserId],
    );
    await pool.query(
      `INSERT INTO rate_card_rules (
        id, contract_id, charge_category, activity_type, billing_unit, rate_amount, scope_key
      ) VALUES
      ($1, $3, 'handling', 'return_intake', 'unit', 5.0000, 'handling:return_intake:unit:__ALL__'),
      ($2, $3, 'special', 'return_disposition', 'unit', 8.0000, 'special:return_disposition:unit:__ALL__')`,
      [randomUUID(), randomUUID(), contractId],
    );
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('verifies real cookie+CSRF auth, multi-charge component ingestion, run cancel+re-prepare, late-arriving event, and non-self adjustment rejection', async () => {
    const fin = await loginCookieAndCsrf(financeEmail);
    const own = await loginCookieAndCsrf(ownerEmail);

    // CSRF rejection when x-csrf-token is omitted
    const rmaId = randomUUID();
    const noCsrf = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: { cookie: fin.cookie },
      payload: {
        warehouseId,
        clientId,
        sourceModule: 'wh12',
        sourceEntityType: 'rma_request',
        sourceEntityId: rmaId,
        activityType: 'return_intake',
        quantity: 2,
        eventTimestamp: '2026-10-20T10:00:00.000Z',
        idempotencyKey: `f13-1-${randomUUID()}`,
      },
    });
    expect(noCsrf.statusCode).toBe(403);

    // Multi-charge components on same sourceEntityId (return_intake + return_disposition)
    const finH = { cookie: fin.cookie, 'x-csrf-token': fin.csrf };
    const ownH = { cookie: own.cookie, 'x-csrf-token': own.csrf };

    const intakeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: finH,
      payload: {
        warehouseId,
        clientId,
        sourceModule: 'wh12',
        sourceEntityType: 'rma_request',
        sourceEntityId: rmaId,
        activityType: 'return_intake',
        quantity: 2,
        eventTimestamp: '2026-10-20T10:00:00.000Z',
        idempotencyKey: `f13-in-${randomUUID()}`,
      },
    });
    expect(intakeRes.statusCode).toBe(201);
    expect(intakeRes.json().data.calculatedAmount).toBe(10);

    const dispRes = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: finH,
      payload: {
        warehouseId,
        clientId,
        sourceModule: 'wh12',
        sourceEntityType: 'rma_request',
        sourceEntityId: rmaId,
        activityType: 'return_disposition',
        quantity: 2,
        eventTimestamp: '2026-10-20T11:00:00.000Z',
        idempotencyKey: `f13-dp-${randomUUID()}`,
      },
    });
    expect(dispRes.statusCode).toBe(201);
    expect(dispRes.json().data.calculatedAmount).toBe(16);

    // Prepare October run -> Cancel -> Re-prepare -> Approve -> Finalize
    const octRun1 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/billing/runs',
        headers: finH,
        payload: {
          warehouseId,
          clientId,
          periodStartUtc: '2026-10-01T00:00:00.000Z',
          periodEndUtc: '2026-10-31T23:59:59.999Z',
          idempotencyKey: `f13-r1-${randomUUID()}`,
        },
      })
    ).json().data;
    expect(octRun1.statement.chargesSubtotal).toBe(26);
    expect(octRun1.statement.minimumBillingTopup).toBe(24);

    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/runs/${octRun1.id}/cancel`,
      headers: finH,
      payload: { version: octRun1.version, reason: 'Re-running October close' },
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().data.status).toBe('cancelled');

    const octRun2 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/billing/runs',
        headers: finH,
        payload: {
          warehouseId,
          clientId,
          periodStartUtc: '2026-10-01T00:00:00.000Z',
          periodEndUtc: '2026-10-31T23:59:59.999Z',
          idempotencyKey: `f13-r2-${randomUUID()}`,
        },
      })
    ).json().data;
    expect(octRun2.statement.chargesSubtotal).toBe(26);

    const approved = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/billing/runs/${octRun2.id}/approve`,
        headers: ownH,
        payload: { version: octRun2.version },
      })
    ).json().data;
    const finalized = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/billing/runs/${octRun2.id}/finalize`,
        headers: ownH,
        payload: { version: approved.version },
      })
    ).json().data;
    expect(finalized.status).toBe('finalized');

    // Late-arriving October event after October finalized -> picked up in November run with original eventTimestamp
    const lateEvt = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/billing/events/ingest',
        headers: finH,
        payload: {
          warehouseId,
          clientId,
          sourceModule: 'wh12',
          sourceEntityType: 'rma_request',
          sourceEntityId: randomUUID(),
          activityType: 'return_intake',
          quantity: 3,
          eventTimestamp: '2026-10-29T23:50:00.000Z',
          idempotencyKey: `f13-late-${randomUUID()}`,
        },
      })
    ).json().data;
    expect(lateEvt.eventTimestamp).toBe('2026-10-29T23:50:00.000Z');

    const novRun = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/billing/runs',
        headers: finH,
        payload: {
          warehouseId,
          clientId,
          periodStartUtc: '2026-11-01T00:00:00.000Z',
          periodEndUtc: '2026-11-30T23:59:59.999Z',
          idempotencyKey: `f13-nov-${randomUUID()}`,
        },
      })
    ).json().data;
    expect(novRun.statement.chargesSubtotal).toBe(15);
    expect(novRun.statement.minimumBillingTopup).toBe(35);

    // Adjustment non-self rejection
    const adj = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/billing/adjustments',
        headers: finH,
        payload: {
          statementId: finalized.statement.id,
          adjustmentType: 'debit',
          amount: 12.25,
          reason: 'Disputed surcharge',
          idempotencyKey: `f13-adj-${randomUUID()}`,
        },
      })
    ).json().data;

    const rejRes = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/adjustments/${adj.id}/reject`,
      headers: ownH,
      payload: { reason: 'Insufficient evidence', version: adj.version },
    });
    expect(rejRes.statusCode).toBe(200);
    expect(rejRes.json().data.status).toBe('rejected');

    // Warehouse isolation check
    const otherWhRes = await app.inject({
      method: 'GET',
      url: `/api/v1/billing/runs?warehouseId=${otherWarehouseId}`,
      headers: finH,
    });
    expect(otherWhRes.statusCode).toBe(403);
  });
});
