import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { createPool, type DbPool } from '../src/db/connection.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('P2 billing remediation regression tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const finId = randomUUID();
  const ownId = randomUUID();
  const warehouseId = randomUUID();
  const zoneId = randomUUID();
  const locId = randomUUID();
  const clientId = randomUUID();
  const clientBId = randomUUID();
  const productId = randomUUID();
  const contractId = randomUUID();
  const contractBId = randomUUID();

  const finHeaders = { 'x-actor-id': finId, 'x-actor-role': 'finance_manager' };
  const ownHeaders = { 'x-actor-id': ownId, 'x-actor-role': 'warehouse_owner' };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! } as AppConfig)!;
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: process.env.DATABASE_URL! } as AppConfig,
      pool,
      testPrincipalResolver: async (req) => {
        const actorId = (req.headers['x-actor-id'] as string) ?? finId;
        const role = (req.headers['x-actor-role'] as string) ?? 'finance_manager';
        req.principal = {
          userId: actorId,
          roles: [role as 'finance_manager' | 'warehouse_owner'],
          hasGlobalWarehouseAccess: false,
          warehouseIds: [warehouseId],
        };
      },
    });
    await app.ready();

    const sfx = `P2R${randomUUID().slice(0, 6)}`;
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $3, 'x', 'P2 Reg Fin'), ($2, $4, 'x', 'P2 Reg Own')`,
      [finId, ownId, `${sfx}-f@qa.local`, `${sfx}-o@qa.local`],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'P2 Reg WH', 'fulfillment', 'active', '["mon"]'::jsonb, 'QA', 'Harda', 'MP', '000000')`,
      [warehouseId, sfx],
    );
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'ZP2R', 'Z', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'bin', true, true, true, 'active')`,
      [locId, warehouseId, zoneId, `L-${sfx}`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $3, 'P2 Client A', 'P2 Client A', 'active', 'a@qa.local', 'QA', 'INR'),
              ($2, $4, 'P2 Client B', 'P2 Client B', 'active', 'b@qa.local', 'QA', 'INR')`,
      [clientId, clientBId, `${sfx}-A`, `${sfx}-B`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active)
       VALUES ($1, $2, $4, true), ($3, $5, $4, true)`,
      [randomUUID(), clientId, randomUUID(), warehouseId, clientBId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'P2 Item', 'unit', 'active')`,
      [productId, clientId, `S-${sfx}`],
    );
    await pool.query(
      `INSERT INTO client_contracts (id, client_id, warehouse_id, contract_number, version, status, effective_date,
         billing_frequency, free_storage_days, minimum_billing_amount, created_by, approved_by, approved_at)
       VALUES ($1, $2, $3, $4, 1, 'active', '2026-01-01', 'monthly', 0, '0', $5, $6, NOW()),
              ($7, $8, $3, $9, 1, 'active', '2026-01-01', 'monthly', 0, '0', $5, $6, NOW())`,
      [contractId, clientId, warehouseId, `CTR-${sfx}-A`, finId, ownId, contractBId, clientBId, `CTR-${sfx}-B`],
    );
    await pool.query(
      `INSERT INTO rate_card_rules (id, contract_id, charge_category, activity_type, billing_unit, rate_amount, scope_key) VALUES
       ($1, $3, 'handling', 'picking', 'unit', 10.0000, 'handling:picking:unit:__ALL__'),
       ($2, $3, 'storage', 'storage_daily_unit', 'unit', 1.0000, 'storage:storage_daily_unit:unit:__ALL__')`,
      [randomUUID(), randomUUID(), contractId],
    );
    await pool.query(
      `INSERT INTO billing_activity_catalog (activity_type, source_module, charge_category, default_billing_unit, description)
       VALUES
         ('putaway', 'wh05', 'handling', 'unit', 'Posted putaway placement handling'),
         ('picking', 'wh09', 'handling', 'unit', 'Outbound pick execution handling'),
         ('storage_daily_unit', 'wh06', 'storage', 'unit', 'Daily EOD stored unit occupancy')
       ON CONFLICT (activity_type) DO NOTHING`,
    );
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state,
         on_hand_qty_base, reserved_qty_base, first_received_at)
       VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 10, 0, '2026-01-01T00:00:00Z')`,
      [randomUUID(), warehouseId, clientId, productId, locId],
    );
  });

  afterAll(async () => {
    try {
      await pool.query(`DELETE FROM billing_adjustments WHERE warehouse_id = $1`, [warehouseId]);
      await pool.query(`DELETE FROM billing_statement_lines WHERE statement_id IN (SELECT id FROM billing_statements WHERE warehouse_id = $1 AND status <> 'finalized')`, [warehouseId]);
      await pool.query(`DELETE FROM billing_statements WHERE warehouse_id = $1 AND status <> 'finalized'`, [warehouseId]);
      await pool.query(`DELETE FROM billable_events WHERE warehouse_id = $1 AND billing_run_id IS NULL`, [warehouseId]);
      await pool.query(`DELETE FROM billing_storage_snapshots WHERE warehouse_id = $1 AND billing_run_id IS NULL`, [warehouseId]);
      await pool.query(`DELETE FROM billing_runs WHERE warehouse_id = $1 AND status <> 'finalized'`, [warehouseId]);
    } catch {
      // Finalized statements/lines are immutable by DB trigger.
    }
    await app.close();
    await pool.end();
  });

  it('P2-01: storage snapshot on boundary day is billed at most once across adjacent finalized runs', async () => {
    const snap = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/storage-snapshots/capture',
      headers: finHeaders,
      payload: { warehouseId, clientId, snapshotDateUtc: '2026-12-01' },
    });
    expect(snap.statusCode).toBe(201);

    const run = async (start: string, end: string) => {
      const c = await app.inject({
        method: 'POST',
        url: '/api/v1/billing/runs',
        headers: finHeaders,
        payload: { warehouseId, clientId, periodStartUtc: start, periodEndUtc: end, idempotencyKey: `p2r-${randomUUID()}` },
      });
      expect(c.statusCode).toBe(201);
      const a = await app.inject({
        method: 'POST',
        url: `/api/v1/billing/runs/${c.json().data.id}/approve`,
        headers: ownHeaders,
        payload: { version: c.json().data.version },
      });
      expect(a.statusCode).toBe(200);
      const f = await app.inject({
        method: 'POST',
        url: `/api/v1/billing/runs/${c.json().data.id}/finalize`,
        headers: ownHeaders,
        payload: { version: a.json().data.version },
      });
      expect(f.statusCode).toBe(200);
      return f.json().data.statement as { lines: Array<{ lineType: string; quantity: number }> };
    };

    const nov = await run('2026-11-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
    const dec = await run('2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z');
    const sumStorage = (st: { lines: Array<{ lineType: string; quantity: number }> }) =>
      st.lines.filter((l) => l.lineType === 'storage_accrual').reduce((n, l) => n + l.quantity, 0);
    expect(sumStorage(nov) + sumStorage(dec)).toBe(10);
  });

  it('P2-02 & P2-03: offset-bearing timestamps resolve in UTC and reversed offset periods return 400', async () => {
    const ingest = (ts: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/billing/events/ingest',
        headers: finHeaders,
        payload: {
          warehouseId,
          clientId,
          sourceModule: 'wh09',
          sourceEntityType: 'pick_execution',
          sourceEntityId: randomUUID(),
          activityType: 'picking',
          quantity: 1,
          eventTimestamp: ts,
          idempotencyKey: `p2r-${randomUUID()}`,
        },
      });

    const zRes = await ingest('2025-12-31T20:30:00.000Z');
    const istRes = await ingest('2026-01-01T02:00:00.000+05:30');
    expect(zRes.statusCode).toBe(201);
    expect(istRes.statusCode).toBe(201);
    expect(zRes.json().data.status).toBe('held_missing_rate');
    expect(istRes.json().data.status).toBe('held_missing_rate');

    const badPeriod = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/runs',
      headers: finHeaders,
      payload: {
        warehouseId,
        clientId,
        periodStartUtc: '2026-03-01T20:00:00Z',
        periodEndUtc: '2026-03-02T00:00:00+05:30',
        idempotencyKey: `p2r-${randomUUID()}`,
      },
    });
    expect(badPeriod.statusCode).toBe(400);
  });

  it('P2-04 & P2-05: duplicate period approval returns 409 and concurrent idempotency key replay returns 201', async () => {
    const mkRun = (key: string, start: string, end: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/billing/runs',
        headers: finHeaders,
        payload: { warehouseId, clientId, periodStartUtc: start, periodEndUtc: end, idempotencyKey: key },
      });

    const r1 = await mkRun(`p2r-${randomUUID()}`, '2026-06-01T00:00:00Z', '2026-06-30T23:59:59Z');
    const r2 = await mkRun(`p2r-${randomUUID()}`, '2026-06-01T00:00:00Z', '2026-06-30T23:59:59Z');
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(201);

    const a1 = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/runs/${r1.json().data.id}/approve`,
      headers: ownHeaders,
      payload: { version: r1.json().data.version },
    });
    expect(a1.statusCode).toBe(200);

    const a2 = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/runs/${r2.json().data.id}/approve`,
      headers: ownHeaders,
      payload: { version: r2.json().data.version },
    });
    expect(a2.statusCode).toBe(409);

    const sharedKey = `p2r-idem-${randomUUID()}`;
    const results = await Promise.all([
      mkRun(sharedKey, '2026-07-01T00:00:00Z', '2026-07-31T23:59:59Z'),
      mkRun(sharedKey, '2026-07-01T00:00:00Z', '2026-07-31T23:59:59Z'),
      mkRun(sharedKey, '2026-07-01T00:00:00Z', '2026-07-31T23:59:59Z'),
      mkRun(sharedKey, '2026-07-01T00:00:00Z', '2026-07-31T23:59:59Z'),
    ]);
    expect(results.every((r) => r.statusCode === 201)).toBe(true);
    const uniqueRunIds = new Set(results.map((r) => r.json().data.id));
    expect(uniqueRunIds.size).toBe(1);
  });

  it('P2-06: adjustments reject cancelled-run statements and cross-client billable events', async () => {
    const run1 = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/runs',
      headers: finHeaders,
      payload: {
        warehouseId,
        clientId,
        periodStartUtc: '2026-08-01T00:00:00Z',
        periodEndUtc: '2026-08-31T23:59:59Z',
        idempotencyKey: `p2r-${randomUUID()}`,
      },
    });
    expect(run1.statusCode).toBe(201);
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/runs/${run1.json().data.id}/cancel`,
      headers: finHeaders,
      payload: { version: run1.json().data.version, reason: 'QA cancel test' },
    });
    expect(cancelRes.statusCode).toBe(200);

    const adjCancelled = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/adjustments',
      headers: finHeaders,
      payload: {
        statementId: run1.json().data.statement.id,
        adjustmentType: 'credit',
        amount: 50,
        reason: 'Should fail on cancelled run',
        idempotencyKey: `p2r-${randomUUID()}`,
      },
    });
    expect(adjCancelled.statusCode).toBe(409);

    const foreignEvt = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: finHeaders,
      payload: {
        warehouseId,
        clientId: clientBId,
        sourceModule: 'wh09',
        sourceEntityType: 'pick_execution',
        sourceEntityId: randomUUID(),
        activityType: 'picking',
        quantity: 1,
        eventTimestamp: '2026-09-10T10:00:00Z',
        idempotencyKey: `p2r-${randomUUID()}`,
      },
    });
    expect(foreignEvt.statusCode).toBe(201);

    const run2 = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/runs',
      headers: finHeaders,
      payload: {
        warehouseId,
        clientId,
        periodStartUtc: '2026-09-01T00:00:00Z',
        periodEndUtc: '2026-09-30T23:59:59Z',
        idempotencyKey: `p2r-${randomUUID()}`,
      },
    });
    expect(run2.statusCode).toBe(201);

    const adjCrossClient = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/adjustments',
      headers: finHeaders,
      payload: {
        statementId: run2.json().data.statement.id,
        billableEventId: foreignEvt.json().data.id,
        adjustmentType: 'debit',
        amount: 10,
        reason: 'Cross-client event should fail',
        idempotencyKey: `p2r-${randomUUID()}`,
      },
    });
    expect(adjCrossClient.statusCode).toBe(400);
  });

  it('P2-07: re-rate preserves environmentFilter when matching rate_card_rules', async () => {
    const held = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: finHeaders,
      payload: {
        warehouseId,
        clientId,
        sourceModule: 'wh05',
        sourceEntityType: 'putaway_task',
        sourceEntityId: randomUUID(),
        activityType: 'putaway',
        quantity: 1,
        eventTimestamp: '2026-04-01T10:00:00Z',
        environmentFilter: 'chilled',
        idempotencyKey: `p2r-${randomUUID()}`,
      },
    });
    expect(held.statusCode).toBe(201);
    expect(held.json().data.status).toBe('held_missing_rate');

    await pool.query(
      `INSERT INTO rate_card_rules (id, contract_id, charge_category, activity_type, billing_unit, environment_filter, rate_amount, scope_key) VALUES
       ($1, $3, 'handling', 'putaway', 'unit', NULL, 2.0000, 'handling:putaway:unit:__ALL__'),
       ($2, $3, 'handling', 'putaway', 'unit', 'chilled', 7.0000, 'handling:putaway:unit:chilled')`,
      [randomUUID(), randomUUID(), contractId],
    );

    const rerated = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/events/${held.json().data.id}/re-rate`,
      headers: finHeaders,
    });
    expect(rerated.statusCode).toBe(200);
    expect(Number(rerated.json().data.rateAmount)).toBe(7);
  });
});
