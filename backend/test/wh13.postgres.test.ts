import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { hashPassword } from '../src/modules/auth/password.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-13 Live PostgreSQL HTTP & RBAC Integration (WH13-D01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let managerUserId: string;
  let financeUserId: string;
  let ownerUserId: string;
  let pickerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let contractId: string;
  let binLocId: string;
  let quarantineLocId: string;
  let productId: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? managerUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_manager';
    const global = req.headers['x-global-warehouse-access'] === 'true';
    const whHeader = (req.headers['x-warehouse-ids'] as string | undefined) ?? warehouseId;
    req.principal = {
      userId: actorId,
      roles: [actorRole as 'warehouse_manager'],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader.split(',').filter(Boolean),
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);

    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
      testPrincipalResolver: resolver,
    });
    await app.ready();

    managerUserId = randomUUID();
    financeUserId = randomUUID();
    ownerUserId = randomUUID();
    pickerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    contractId = randomUUID();
    productId = randomUUID();

    const pwHash = await hashPassword('OpsTestPassword@2026!');
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $2, $3, 'WH13 Manager'),
       ($4, $5, $3, 'WH13 Finance'),
       ($6, $7, $3, 'WH13 Owner'),
       ($8, $9, $3, 'WH13 Picker')`,
      [
        managerUserId,
        `wh13-mgr-${suffix}@example.com`,
        pwHash,
        financeUserId,
        `wh13-fin-${suffix}@example.com`,
        ownerUserId,
        `wh13-own-${suffix}@example.com`,
        pickerUserId,
        `wh13-pkr-${suffix}@example.com`,
      ],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES
       ($1, 'warehouse_manager'),
       ($2, 'finance_manager'),
       ($3, 'warehouse_owner'),
       ($4, 'picking_operator')`,
      [managerUserId, financeUserId, ownerUserId, pickerUserId],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'WH13 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
              ($3, $4, 'WH13 Other', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `W13A-${suffix}`, otherWarehouseId, `W13B-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES
       ($1, $5), ($2, $5), ($3, $5), ($4, $5)`,
      [managerUserId, financeUserId, ownerUserId, pickerUserId, warehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'Z13', 'Billing Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );

    binLocId = randomUUID();
    quarantineLocId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status)
       VALUES
       ($1, $3, $4, $5, $5, $5, 'bin', true, true, true, 'active'),
       ($2, $3, $4, $6, $6, $6, 'bin', true, true, false, 'active')`,
      [binLocId, quarantineLocId, warehouseId, zoneId, `B13-${suffix}`, `Q13-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'WH13 Client', 'WH13 Client', 'active', 'b13@example.com', '100 Main', 'INR')`,
      [clientId, `C13-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'WH13 Item', 'unit', 'active')`,
      [productId, clientId, `S13-${suffix}`],
    );

    // Active contract: free_storage_days = 2, minimum_billing_amount = 100.00
    await pool.query(
      `INSERT INTO client_contracts (
        id, client_id, warehouse_id, contract_number, version, status,
        effective_date, billing_frequency, free_storage_days, minimum_billing_amount,
        created_by, approved_by, approved_at
      ) VALUES ($1, $2, $3, $4, 1, 'active', '2026-01-01', 'monthly', 2, 100.00, $5, $6, NOW())`,
      [contractId, clientId, warehouseId, `CTR13-${suffix}`, managerUserId, ownerUserId],
    );
    await pool.query(
      `INSERT INTO rate_card_rules (
        id, contract_id, charge_category, activity_type, billing_unit, rate_amount, scope_key
      ) VALUES
      ($1, $4, 'handling', 'picking', 'unit', 12.3450, 'handling:picking:unit:__ALL__'),
      ($2, $4, 'storage', 'storage_daily_unit', 'unit', 1.5000, 'storage:storage_daily_unit:unit:__ALL__'),
      ($3, $4, 'handling', 'return_intake', 'unit', 5.0000, 'handling:return_intake:unit:__ALL__')`,
      [randomUUID(), randomUUID(), randomUUID(), contractId],
    );

    // Seed WH-06 balances: 10 available (received 10 days ago -> past free_storage_days) & 5 quarantined (excluded)
    await pool.query(
      `INSERT INTO inventory_balances (
        id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state,
        on_hand_qty_base, reserved_qty_base, first_received_at
      ) VALUES
      ($1, $3, $4, $5, $6, 'unit', 'available', 10, 0, '2026-11-10T00:00:00Z'),
      ($2, $3, $4, $5, $7, 'unit', 'quarantined', 5, 0, '2026-11-10T00:00:00Z')`,
      [randomUUID(), randomUUID(), warehouseId, clientId, productId, binLocId, quarantineLocId],
    );
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('executes storage capture, idempotent event ingestion, missing-rate hold + re-rate, billing run with minimum top-up & half-up rounding, non-self approval, and immutability', async () => {
    const finH = { 'x-actor-id': financeUserId, 'x-actor-role': 'finance_manager' };
    const ownH = { 'x-actor-id': ownerUserId, 'x-actor-role': 'warehouse_owner' };
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    // RBAC: picking_operator blocked
    const pkrCat = await app.inject({
      method: 'GET',
      url: '/api/v1/billing/activity-catalog',
      headers: pkrH,
    });
    expect(pkrCat.statusCode).toBe(403);

    // 1. Capture daily EOD storage snapshot (10 available billable, 5 quarantined excluded)
    const snapRes = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/storage-snapshots/capture',
      headers: finH,
      payload: { warehouseId, clientId, snapshotDateUtc: '2026-11-25' },
    });
    expect(snapRes.statusCode).toBe(201);
    const snaps = snapRes.json().data;
    expect(snaps).toHaveLength(2);
    const availSnap = snaps.find((s: { stockState: string }) => s.stockState === 'available');
    const quarSnap = snaps.find((s: { stockState: string }) => s.stockState === 'quarantined');
    expect(availSnap.billableUnits).toBe(10);
    expect(quarSnap.isBillableState).toBe(false);
    expect(quarSnap.billableUnits).toBe(0);

    // Replay snapshot capture is idempotent (0 new rows inserted)
    const snapReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/storage-snapshots/capture',
      headers: finH,
      payload: { warehouseId, clientId, snapshotDateUtc: '2026-11-25' },
    });
    expect(snapReplay.statusCode).toBe(201);
    expect(snapReplay.json().data).toHaveLength(0);

    // 2. Ingest picking event: 3 * 12.3450 = 37.0350 (rounds half-up to 37.04)
    const pickEntityId = randomUUID();
    const evtIdem = `evt-${randomUUID()}`;
    const evtRes = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: mgrH,
      payload: {
        warehouseId,
        clientId,
        sourceModule: 'wh09',
        sourceEntityType: 'pick_execution',
        sourceEntityId: pickEntityId,
        activityType: 'picking',
        quantity: 3,
        eventTimestamp: '2026-11-25T10:00:00.000Z',
        idempotencyKey: evtIdem,
      },
    });
    expect(evtRes.statusCode).toBe(201);
    const pickEvt = evtRes.json().data;
    expect(pickEvt.status).toBe('rated');
    expect(pickEvt.calculatedAmount).toBe(37.035);

    // Replay with same idempotencyKey returns same event; changed payload returns 409
    const evtReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: mgrH,
      payload: {
        warehouseId,
        clientId,
        sourceModule: 'wh09',
        sourceEntityType: 'pick_execution',
        sourceEntityId: pickEntityId,
        activityType: 'picking',
        quantity: 3,
        eventTimestamp: '2026-11-25T10:00:00.000Z',
        idempotencyKey: evtIdem,
      },
    });
    expect(evtReplay.statusCode).toBe(201);
    expect(evtReplay.json().data.id).toBe(pickEvt.id);

    const evtConflict = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: mgrH,
      payload: {
        warehouseId,
        clientId,
        sourceModule: 'wh09',
        sourceEntityType: 'pick_execution',
        sourceEntityId: pickEntityId,
        activityType: 'picking',
        quantity: 4,
        eventTimestamp: '2026-11-25T10:00:00.000Z',
        idempotencyKey: evtIdem,
      },
    });
    expect(evtConflict.statusCode).toBe(409);

    // 3. Ingest event with missing rate -> held_missing_rate -> add rate -> re-rate
    const packEntityId = randomUUID();
    const missingEvt = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/billing/events/ingest',
        headers: mgrH,
        payload: {
          warehouseId,
          clientId,
          sourceModule: 'wh10',
          sourceEntityType: 'pack_package',
          sourceEntityId: packEntityId,
          activityType: 'packing_carton',
          quantity: 1,
          eventTimestamp: '2026-11-25T12:00:00.000Z',
          idempotencyKey: `pack-${randomUUID()}`,
        },
      })
    ).json().data;
    expect(missingEvt.status).toBe('held_missing_rate');

    await pool.query(
      `INSERT INTO rate_card_rules (id, contract_id, charge_category, activity_type, billing_unit, rate_amount, scope_key)
       VALUES ($1, $2, 'packaging', 'packing_carton', 'carton', 2.0000, 'packaging:packing_carton:carton:__ALL__')`,
      [randomUUID(), contractId],
    );
    const rerateRes = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/events/${missingEvt.id}/re-rate`,
      headers: finH,
    });
    expect(rerateRes.statusCode).toBe(200);
    expect(rerateRes.json().data.status).toBe('rated');
    expect(rerateRes.json().data.calculatedAmount).toBe(2);

    // 4. Create billing run (37.04 + 2.00 + 15.00 storage = 54.04; min 100.00 -> top-up 45.96; 18% tax -> 18.00; total 118.00)
    const runRes = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/runs',
      headers: finH,
      payload: {
        warehouseId,
        clientId,
        periodStartUtc: '2026-11-01T00:00:00.000Z',
        periodEndUtc: '2026-11-30T23:59:59.999Z',
        taxRatePercent: 18,
        idempotencyKey: `run-${randomUUID()}`,
      },
    });
    expect(runRes.statusCode).toBe(201);
    let run = runRes.json().data;
    expect(run.status).toBe('pending_review');
    expect(run.statement.chargesSubtotal).toBe(54.04);
    expect(run.statement.minimumBillingTopup).toBe(45.96);
    expect(run.statement.preTaxTotal).toBe(100);
    expect(run.statement.taxAmount).toBe(18);
    expect(run.statement.statementTotal).toBe(118);

    // Non-self approval: financeUserId (prepared_by) cannot approve (403); manager cannot approve (403); owner approves (200)
    const selfApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/runs/${run.id}/approve`,
      headers: finH,
      payload: { version: run.version },
    });
    expect(selfApprove.statusCode).toBe(403);

    const mgrApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/runs/${run.id}/approve`,
      headers: mgrH,
      payload: { version: run.version },
    });
    expect(mgrApprove.statusCode).toBe(403);

    const ownApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/runs/${run.id}/approve`,
      headers: ownH,
      payload: { version: run.version },
    });
    expect(ownApprove.statusCode).toBe(200);
    run = ownApprove.json().data;
    expect(run.status).toBe('approved');

    const finalizeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/runs/${run.id}/finalize`,
      headers: ownH,
      payload: { version: run.version },
    });
    expect(finalizeRes.statusCode).toBe(200);
    run = finalizeRes.json().data;
    expect(run.status).toBe('finalized');
    expect(run.statement.status).toBe('finalized');

    // Finalized statement & statement-line immutability triggers
    await expect(
      pool.query(`UPDATE billing_statements SET pre_tax_total = 0 WHERE id = $1`, [run.statement.id]),
    ).rejects.toThrow();
    await expect(
      pool.query(`DELETE FROM billing_statement_lines WHERE statement_id = $1`, [run.statement.id]),
    ).rejects.toThrow();

    // 5. Post-finalization adjustment with non-self approval & terminal immutability
    const adjRes = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/adjustments',
      headers: finH,
      payload: {
        statementId: run.statement.id,
        adjustmentType: 'credit',
        amount: 10.5,
        reason: 'Customer SLA credit',
        idempotencyKey: `adj-${randomUUID()}`,
      },
    });
    expect(adjRes.statusCode).toBe(201);
    const adj = adjRes.json().data;

    const selfAdj = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/adjustments/${adj.id}/approve`,
      headers: finH,
      payload: { version: adj.version },
    });
    expect(selfAdj.statusCode).toBe(403);

    const ownAdj = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/adjustments/${adj.id}/approve`,
      headers: ownH,
      payload: { version: adj.version },
    });
    expect(ownAdj.statusCode).toBe(200);
    expect(ownAdj.json().data.status).toBe('approved');

    await expect(
      pool.query(`UPDATE billing_adjustments SET amount = 999 WHERE id = $1`, [adj.id]),
    ).rejects.toThrow();

    // 6. Warehouse scope isolation
    const otherWhRun = await app.inject({
      method: 'GET',
      url: `/api/v1/billing/runs?warehouseId=${otherWarehouseId}`,
      headers: finH,
    });
    expect(otherWhRun.statusCode).toBe(403);
  });

  it('P2-01, P2-02, P2-03, P2-07: enforces half-open [start, end) storage billing, overlap check, UTC date conversion, timezone-aware period validation, and environment_filter on re-rate', async () => {
    const finH = { 'x-actor-id': financeUserId, 'x-actor-role': 'finance_manager' };
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const ownH = { 'x-actor-id': ownerUserId, 'x-actor-role': 'warehouse_admin' };

    // P2-03: Reversed period across timezone offsets (11:00+05:30 = 05:30Z < 10:00Z) must fail 400
    const revPeriodRes = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/runs',
      headers: finH,
      payload: {
        warehouseId,
        clientId,
        periodStartUtc: '2026-12-01T10:00:00Z',
        periodEndUtc: '2026-12-01T11:00:00+05:30',
        idempotencyKey: `p203-${randomUUID()}`,
      },
    });
    expect(revPeriodRes.statusCode).toBe(400);

    // P2-01: Half-open [start, end) storage snapshots & overlap rejection
    await app.inject({
      method: 'POST',
      url: '/api/v1/billing/storage-snapshots/capture',
      headers: finH,
      payload: { warehouseId, clientId, snapshotDateUtc: '2026-12-02' },
    });

    // Period [2026-12-01, 2026-12-02) must NOT include 2026-12-02 snapshot
    const runDec1 = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/runs',
      headers: finH,
      payload: {
        warehouseId,
        clientId,
        periodStartUtc: '2026-12-01T00:00:00.000Z',
        periodEndUtc: '2026-12-02T00:00:00.000Z',
        idempotencyKey: `p201-dec1-${randomUUID()}`,
      },
    });
    expect(runDec1.statusCode).toBe(201);
    const dec1StorageLines = runDec1.json().data.statement.lines.filter(
      (l: { lineType: string }) => l.lineType === 'storage_accrual',
    );
    expect(dec1StorageLines).toHaveLength(0);

    // Period [2026-12-02, 2026-12-03) includes 2026-12-02 snapshot (10 units)
    const runDec2 = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/runs',
      headers: finH,
      payload: {
        warehouseId,
        clientId,
        periodStartUtc: '2026-12-02T00:00:00.000Z',
        periodEndUtc: '2026-12-03T00:00:00.000Z',
        idempotencyKey: `p201-dec2-${randomUUID()}`,
      },
    });
    expect(runDec2.statusCode).toBe(201);
    const dec2StorageLines = runDec2.json().data.statement.lines.filter(
      (l: { lineType: string }) => l.lineType === 'storage_accrual',
    );
    expect(dec2StorageLines).toHaveLength(1);
    expect(dec2StorageLines[0].quantity).toBe(10);

    const appDec2 = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/runs/${runDec2.json().data.id}/approve`,
      headers: ownH,
      payload: { version: runDec2.json().data.version },
    });
    expect(appDec2.statusCode).toBe(200);

    // Overlapping period [2026-12-02T12:00Z, 2026-12-04T00:00Z) must be rejected with 409
    const overlapRun = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/runs',
      headers: finH,
      payload: {
        warehouseId,
        clientId,
        periodStartUtc: '2026-12-02T12:00:00.000Z',
        periodEndUtc: '2026-12-04T00:00:00.000Z',
        idempotencyKey: `p201-ovl-${randomUUID()}`,
      },
    });
    expect(overlapRun.statusCode).toBe(409);

    // P2-02: IST timestamp '2026-01-01T01:00:00+05:30' is '2025-12-31' UTC (before contract effective_date '2026-01-01') -> held_missing_rate
    const istEvt = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: mgrH,
      payload: {
        warehouseId,
        clientId,
        sourceModule: 'wh09',
        sourceEntityType: 'pick_execution',
        sourceEntityId: randomUUID(),
        activityType: 'picking',
        quantity: 1,
        eventTimestamp: '2026-01-01T01:00:00+05:30',
        idempotencyKey: `p202-${randomUUID()}`,
      },
    });
    expect(istEvt.statusCode).toBe(201);
    expect(istEvt.json().data.status).toBe('held_missing_rate');

    // P2-07: environmentFilter persisted on held event and applied during re-rate (chilled 7.00 vs generic 2.00)
    const chilledEvt = await app.inject({
      method: 'POST',
      url: '/api/v1/billing/events/ingest',
      headers: mgrH,
      payload: {
        warehouseId,
        clientId,
        sourceModule: 'wh13',
        sourceEntityType: 'vas_task',
        sourceEntityId: randomUUID(),
        activityType: 'vas_manual',
        billingUnit: 'hour',
        environmentFilter: 'chilled',
        quantity: 1,
        eventTimestamp: '2026-12-02T10:00:00.000Z',
        idempotencyKey: `p207-${randomUUID()}`,
      },
    });
    expect(chilledEvt.statusCode).toBe(201);
    expect(chilledEvt.json().data.status).toBe('held_missing_rate');

    await pool.query(
      `INSERT INTO rate_card_rules (
         id, contract_id, charge_category, activity_type, billing_unit, environment_filter, rate_amount, scope_key
       ) VALUES
         ($1, $3, 'special', 'vas_manual', 'hour', NULL, 2.0000, 'special:vas_manual:hour:__ALL__'),
         ($2, $3, 'special', 'vas_manual', 'hour', 'chilled', 7.0000, 'special:vas_manual:hour:chilled')`,
      [randomUUID(), randomUUID(), contractId],
    );

    const rerateRes = await app.inject({
      method: 'POST',
      url: `/api/v1/billing/events/${chilledEvt.json().data.id}/re-rate`,
      headers: mgrH,
    });
    expect(rerateRes.statusCode).toBe(200);
    expect(rerateRes.json().data.status).toBe('rated');
    expect(rerateRes.json().data.rateAmount).toBe(7);
  });
});
