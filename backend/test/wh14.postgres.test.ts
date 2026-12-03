import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { escapeCsvCell, Wh14Service } from '../src/modules/wh14/wh14.service.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describe('WH-14 CSV Safety Unit Tests', () => {
  it('escapes quotes/commas/newlines and neutralizes spreadsheet formula injection', () => {
    expect(escapeCsvCell('=CMD|calc')).toBe("'=CMD|calc");
    expect(escapeCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('@evil')).toBe("'@evil");
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('rejects CSV export exceeding 10,000 rows with 422', async () => {
    const fakeRows = Array.from({ length: 10_001 }, (_, i) => [i, 'row']);
    const fakePool = {
      query: async () => ({ rows: [], rowCount: 0 }),
    } as unknown as DbPool;
    const service = new Wh14Service(fakePool);
    (service as unknown as { repo: { fetchCsvExportRows: () => Promise<unknown> } }).repo = {
      fetchCsvExportRows: async () => ({
        headers: ['id', 'label'],
        rows: fakeRows,
      }),
    };

    await expect(
      service.exportCsvStream(
        {
          userId: randomUUID(),
          roles: ['warehouse_admin'],
          hasGlobalWarehouseAccess: true,
          warehouseIds: [],
        },
        {
          reportType: 'operational_daily',
          dateFrom: '2026-11-01',
          dateTo: '2026-11-10',
        },
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: 'VALIDATION_ERROR' });
  });
});

describePg('WH-14 Live PostgreSQL Reporting & RBAC Integration (WH14-D01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let managerUserId: string;
  let financeUserId: string;
  let viewerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let contractId: string;
  let binLocId: string;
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
    // Verify idempotent re-run of migrations
    const replay = await runMigrations(pool);
    expect(replay.applied).toHaveLength(0);

    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
      testPrincipalResolver: resolver,
    });
    await app.ready();

    managerUserId = randomUUID();
    financeUserId = randomUUID();
    viewerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    contractId = randomUUID();
    binLocId = randomUUID();
    productId = randomUUID();

    const pwHash = await hashPassword('OpsTestPassword@2026!');

    for (const [id, email, name] of [
      [managerUserId, `wh14-mgr-${suffix}@test.local`, 'WH14 Manager'],
      [financeUserId, `wh14-fin-${suffix}@test.local`, 'WH14 Finance'],
      [viewerUserId, `wh14-view-${suffix}@test.local`, 'WH14 Viewer'],
    ] as const) {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name) VALUES ($1, $2, $3, $4)`,
        [id, email, pwHash, name],
      );
    }

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code) VALUES
       ($1, $2, 'WH14 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
       ($3, $4, 'WH14 Secondary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `W14A-${suffix}`, otherWarehouseId, `W14B-${suffix}`],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, $3, 'Storage Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId, `Z14-${suffix}`],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'bin', true, true, true, 'active')`,
      [binLocId, warehouseId, zoneId, `B14-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'WH14 Client', 'WH14 Client', 'active', 'b14@example.com', '100 Main', 'INR')`,
      [clientId, `C14-${suffix}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO client_contracts (id, client_id, warehouse_id, contract_number, version, status, effective_date, billing_frequency, free_storage_days, minimum_billing_amount, created_by, approved_by, approved_at)
       VALUES ($1, $2, $3, $4, 1, 'active', '2026-01-01', 'monthly', 0, 0, $5, $6, NOW())`,
      [contractId, clientId, warehouseId, `CT14-${suffix}`, managerUserId, financeUserId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, '=FormulaSku', 'unit', 'active')`,
      [productId, clientId, `SKU14-${suffix}`],
    );

    // Seed inventory balance (WH-06)
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at)
       VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 25, 5, '2026-11-20T10:00:00Z')`,
      [randomUUID(), warehouseId, clientId, productId, binLocId],
    );

    // Seed WH-13 storage snapshot
    await pool.query(
      `INSERT INTO billing_storage_snapshots (id, warehouse_id, client_id, snapshot_date_utc, location_id, product_id, stock_state, is_billable_state, on_hand_qty_base, first_received_at, free_storage_days_applied, billable_units, billable_bin_days)
       VALUES ($1, $2, $3, '2026-11-25', $4, $5, 'available', true, 25, '2026-11-20T10:00:00Z', 0, 25, 1)`,
      [randomUUID(), warehouseId, clientId, binLocId, productId],
    );

    // Seed WH-13 billing run & finalized statement
    const runId = randomUUID();
    await pool.query(
      `INSERT INTO billing_runs (id, run_number, warehouse_id, client_id, period_start_utc, period_end_utc, status, prepared_by, approved_by, approved_at, finalized_at, idempotency_key, request_fingerprint)
       VALUES ($1, $2, $3, $4, '2026-11-01T00:00:00Z', '2026-11-26T23:59:59Z', 'finalized', $5, $6, NOW(), NOW(), $7, 'fp')`,
      [runId, `BR14-${suffix}`, warehouseId, clientId, financeUserId, managerUserId, `idem-${runId}`],
    );

    await pool.query(
      `INSERT INTO billing_statements (id, statement_number, billing_run_id, warehouse_id, client_id, contract_id, contract_version, currency, period_start_utc, period_end_utc, charges_subtotal, minimum_billing_topup, pre_tax_total, tax_amount, statement_total, status, finalized_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 'INR', '2026-11-01T00:00:00Z', '2026-11-26T23:59:59Z', 500, 0, 500, 90, 590, 'finalized', NOW())`,
      [randomUUID(), `ST14-${suffix}`, runId, warehouseId, clientId, contractId],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('verifies all 9 approved idx_wh14_* indexes exist in pg_indexes', async () => {
    const res = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE 'idx_wh14_%' ORDER BY indexname`,
    );
    const names = res.rows.map((r) => r.indexname);
    expect(names).toEqual([
      'idx_wh14_bill_stmt_wh_period',
      'idx_wh14_int_move_tasks_wh_completed',
      'idx_wh14_outbound_orders_wh_created',
      'idx_wh14_pack_pkg_wh_sealed',
      'idx_wh14_putaway_placements_wh_placed',
      'idx_wh14_putaway_tasks_wh_completed',
      'idx_wh14_receipts_wh_completed',
      'idx_wh14_return_receipts_wh_received',
      'idx_wh14_shipments_wh_dispatched',
    ]);
  });

  it('returns operational summary, daily trend, inventory health, occupancy, and open exceptions', async () => {
    const sumRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/operational/summary?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
      headers: { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' },
    });
    expect(sumRes.statusCode, sumRes.body).toBe(200);
    const sumBody = sumRes.json();
    expect(sumBody.data.timezone).toBe('UTC');
    expect(sumBody.data.limitations.trueSlaOnTimeAvailable).toBe(false);
    expect(sumBody.data.limitations.inventoryValuationAvailable).toBe(false);

    const trendRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/operational/daily-trend?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
      headers: { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' },
    });
    expect(trendRes.statusCode, trendRes.body).toBe(200);
    expect(Array.isArray(trendRes.json().data)).toBe(true);

    const invRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/inventory/health?warehouseId=${warehouseId}`,
      headers: { 'x-actor-id': viewerUserId, 'x-actor-role': 'viewer' },
    });
    expect(invRes.statusCode).toBe(200);
    expect(invRes.json().data.totalOnHandQtyBase).toBe(25);
    expect(invRes.json().data.physicalUtilization.weightUtilizationPercent).toBeNull();

    const occRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/inventory/occupancy?warehouseId=${warehouseId}&dateFrom=2026-11-20&dateTo=2026-11-28`,
      headers: { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' },
    });
    expect(occRes.statusCode).toBe(200);
    expect(occRes.json().data.sourceNotice).toBe('WH13_SNAPSHOT_ACTIVATION_FORWARD_ONLY');
    expect(occRes.json().data.points).toEqual([
      { snapshotDateUtc: '2026-11-25', billableUnits: 25, billableBinDays: 1 },
    ]);

    const excRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/exceptions/open?warehouseId=${warehouseId}`,
      headers: { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' },
    });
    expect(excRes.statusCode).toBe(200);
    expect(Array.isArray(excRes.json().data)).toBe(true);
  });

  it('enforces OQ-WH14-07 financial RBAC and warehouse isolation', async () => {
    // warehouse_manager and viewer must receive 403 on financial summary & financial CSV
    for (const [uid, role] of [
      [managerUserId, 'warehouse_manager'],
      [viewerUserId, 'viewer'],
    ] as const) {
      const finDeny = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/financial/summary?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
        headers: { 'x-actor-id': uid, 'x-actor-role': role },
      });
      expect(finDeny.statusCode).toBe(403);

      const csvFinDeny = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/export.csv?reportType=financial_statements&warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
        headers: { 'x-actor-id': uid, 'x-actor-role': role },
      });
      expect(csvFinDeny.statusCode).toBe(403);
    }

    // finance_manager can access financial summary
    const finOk = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/financial/summary?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
      headers: {
        'x-actor-id': financeUserId,
        'x-actor-role': 'finance_manager',
        'x-global-warehouse-access': 'true',
      },
    });
    expect(finOk.statusCode, finOk.body).toBe(200);
    expect(finOk.json().data.statements.finalizedTotalAmount).toBe(590);

    // Warehouse isolation: manager scoped to warehouseId cannot query otherWarehouseId
    const isoDeny = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/operational/summary?warehouseId=${otherWarehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
      headers: {
        'x-actor-id': managerUserId,
        'x-actor-role': 'warehouse_manager',
        'x-warehouse-ids': warehouseId,
      },
    });
    expect(isoDeny.statusCode).toBe(403);
  });

  it('streams CSV with formula-injection neutralization and enforces date-range caps', async () => {
    const csvRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/export.csv?reportType=inventory_balances&warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
      headers: { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.body).toContain("'=FormulaSku");

    const screenOver365 = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/operational/summary?warehouseId=${warehouseId}&dateFrom=2025-01-01&dateTo=2026-01-05`,
      headers: { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' },
    });
    expect(screenOver365.statusCode).toBe(400);

    const csvOver90 = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/export.csv?reportType=operational_daily&warehouseId=${warehouseId}&dateFrom=2026-01-01&dateTo=2026-04-05`,
      headers: { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' },
    });
    expect(csvOver90.statusCode).toBe(400);
  });
});
