import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { hashPassword } from '../src/modules/auth/password.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-14 Live Integration & Workflow Acceptance (WH14-F01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const suffix = String(Date.now()).slice(-6);
  const testPassword = 'OpsTestPassword@2026!';
  const adminEmail = `f14-adm-${suffix}@example.com`;
  const ownerEmail = `f14-own-${suffix}@example.com`;
  const financeEmail = `f14-fin-${suffix}@example.com`;
  const managerEmail = `f14-mgr-${suffix}@example.com`;
  const viewerEmail = `f14-viw-${suffix}@example.com`;
  const pickerEmail = `f14-pkr-${suffix}@example.com`;

  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let contractId: string;
  let binLocId: string;
  let productId: string;

  async function loginCookie(email: string): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: testPassword },
    });
    expect(res.statusCode).toBe(200);
    const setCookie = res.headers['set-cookie'];
    const rawCookie = Array.isArray(setCookie) ? setCookie[0]! : setCookie!;
    return rawCookie.split(';')[0]!;
  }

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
    });
    await app.ready();

    const adminId = randomUUID();
    const ownerId = randomUUID();
    const financeId = randomUUID();
    const managerId = randomUUID();
    const viewerId = randomUUID();
    const pickerId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    contractId = randomUUID();
    binLocId = randomUUID();
    productId = randomUUID();

    const pwHash = await hashPassword(testPassword);
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, has_global_warehouse_access) VALUES
       ($1, $2, $3, 'F14 Admin', true),
       ($4, $5, $3, 'F14 Owner', true),
       ($6, $7, $3, 'F14 Finance', true),
       ($8, $9, $3, 'F14 Manager', false),
       ($10, $11, $3, 'F14 Viewer', false),
       ($12, $13, $3, 'F14 Picker', false)`,
      [
        adminId,
        adminEmail,
        pwHash,
        ownerId,
        ownerEmail,
        financeId,
        financeEmail,
        managerId,
        managerEmail,
        viewerId,
        viewerEmail,
        pickerId,
        pickerEmail,
      ],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES
       ($1, 'warehouse_admin'),
       ($2, 'warehouse_owner'),
       ($3, 'finance_manager'),
       ($4, 'warehouse_manager'),
       ($5, 'viewer'),
       ($6, 'picking_operator')`,
      [adminId, ownerId, financeId, managerId, viewerId, pickerId],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code) VALUES
       ($1, $2, 'F14 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
       ($3, $4, 'F14 Secondary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `F14A-${suffix}`, otherWarehouseId, `F14B-${suffix}`],
    );

    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES
       ($1, $4), ($2, $4), ($3, $4)`,
      [managerId, viewerId, pickerId, warehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, $3, 'Storage Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId, `ZF14-${suffix}`],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'bin', true, true, true, 'active')`,
      [binLocId, warehouseId, zoneId, `BF14-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'F14 Client', 'F14 Client', 'active', 'f14@example.com', '100 Main', 'INR')`,
      [clientId, `CF14-${suffix}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO client_contracts (id, client_id, warehouse_id, contract_number, version, status, effective_date, billing_frequency, free_storage_days, minimum_billing_amount, created_by, approved_by, approved_at)
       VALUES ($1, $2, $3, $4, 1, 'active', '2026-01-01', 'monthly', 0, 0, $5, $6, NOW())`,
      [contractId, clientId, warehouseId, `CTF14-${suffix}`, managerId, ownerId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, '=InjectedFormula', 'unit', 'active')`,
      [productId, clientId, `SKUF14-${suffix}`],
    );

    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at)
       VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 40, 10, '2026-11-18T08:00:00Z')`,
      [randomUUID(), warehouseId, clientId, productId, binLocId],
    );

    await pool.query(
      `INSERT INTO billing_storage_snapshots (id, warehouse_id, client_id, snapshot_date_utc, location_id, product_id, stock_state, is_billable_state, on_hand_qty_base, first_received_at, free_storage_days_applied, billable_units, billable_bin_days)
       VALUES ($1, $2, $3, '2026-11-24', $4, $5, 'available', true, 40, '2026-11-18T08:00:00Z', 0, 40, 1)`,
      [randomUUID(), warehouseId, clientId, binLocId, productId],
    );

    const runId = randomUUID();
    await pool.query(
      `INSERT INTO billing_runs (id, run_number, warehouse_id, client_id, period_start_utc, period_end_utc, status, prepared_by, approved_by, approved_at, finalized_at, idempotency_key, request_fingerprint)
       VALUES ($1, $2, $3, $4, '2026-11-01T00:00:00Z', '2026-11-26T23:59:59Z', 'finalized', $5, $6, NOW(), NOW(), $7, 'fp')`,
      [runId, `BRF14-${suffix}`, warehouseId, clientId, financeId, ownerId, `idem-${runId}`],
    );

    await pool.query(
      `INSERT INTO billing_statements (id, statement_number, billing_run_id, warehouse_id, client_id, contract_id, contract_version, currency, period_start_utc, period_end_utc, charges_subtotal, minimum_billing_topup, pre_tax_total, tax_amount, statement_total, status, finalized_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 'INR', '2026-11-01T00:00:00Z', '2026-11-26T23:59:59Z', 1000, 0, 1000, 180, 1180, 'finalized', NOW())`,
      [randomUUID(), `STF14-${suffix}`, runId, warehouseId, clientId, contractId],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('rejects unauthenticated requests with 401 across operational, financial, and CSV endpoints', async () => {
    for (const url of [
      `/api/v1/reports/operational/summary?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
      `/api/v1/reports/financial/summary?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
      `/api/v1/reports/export.csv?reportType=operational_daily&warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
    ]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(401);
    }
  });

  it('verifies real cookie login, role-by-role access control, warehouse isolation, and read-only behavior', async () => {
    const [admCookie, ownCookie, finCookie, mgrCookie, viwCookie, pkrCookie] = await Promise.all([
      loginCookie(adminEmail),
      loginCookie(ownerEmail),
      loginCookie(financeEmail),
      loginCookie(managerEmail),
      loginCookie(viewerEmail),
      loginCookie(pickerEmail),
    ]);

    // Operational access: manager & viewer allowed; picker denied (403)
    for (const cookie of [admCookie, ownCookie, mgrCookie, viwCookie]) {
      const opRes = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/operational/summary?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
        headers: { cookie },
      });
      expect(opRes.statusCode).toBe(200);
      expect(opRes.json().data.limitations.trueSlaOnTimeAvailable).toBe(false);
    }

    const pickerOp = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/operational/summary?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
      headers: { cookie: pkrCookie },
    });
    expect(pickerOp.statusCode).toBe(403);

    // Financial access: admin, owner, finance_manager -> 200; manager & viewer -> 403
    for (const cookie of [admCookie, ownCookie, finCookie]) {
      const finRes = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/financial/summary?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
        headers: { cookie },
      });
      expect(finRes.statusCode).toBe(200);
      expect(finRes.json().data.statements.finalizedTotalAmount).toBe(1180);
    }

    for (const cookie of [mgrCookie, viwCookie]) {
      const finDeny = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/financial/summary?warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
        headers: { cookie },
      });
      expect(finDeny.statusCode).toBe(403);

      const csvFinDeny = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/export.csv?reportType=financial_statements&warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
        headers: { cookie },
      });
      expect(csvFinDeny.statusCode).toBe(403);
    }

    // Warehouse isolation: manager scoped to warehouseId cannot access otherWarehouseId
    const isoDeny = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/inventory/health?warehouseId=${otherWarehouseId}`,
      headers: { cookie: mgrCookie },
    });
    expect(isoDeny.statusCode).toBe(403);

    // CSV export: formula neutralization + empty-result CSV + 90d/365d/reversed date boundaries
    const csvOk = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/export.csv?reportType=inventory_balances&warehouseId=${warehouseId}&dateFrom=2026-11-01&dateTo=2026-11-30`,
      headers: { cookie: mgrCookie },
    });
    expect(csvOk.statusCode).toBe(200);
    expect(csvOk.headers['content-disposition']).toContain('wh14_inventory_balances_2026-11-01_to_2026-11-30.csv');
    expect(csvOk.body).toContain("'=InjectedFormula");

    const emptyCsv = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/export.csv?reportType=operational_daily&warehouseId=${otherWarehouseId}&dateFrom=2026-11-01&dateTo=2026-11-10`,
      headers: { cookie: admCookie },
    });
    expect(emptyCsv.statusCode).toBe(200);
    expect(emptyCsv.body.trim()).toBe(
      'date_utc,received_qty_base,putaway_qty_base,picked_qty_base,packed_packages,dispatched_shipments,return_receipts',
    );

    const reversedRange = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/operational/summary?warehouseId=${warehouseId}&dateFrom=2026-11-20&dateTo=2026-11-01`,
      headers: { cookie: mgrCookie },
    });
    expect(reversedRange.statusCode).toBe(400);

    const over365 = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/operational/summary?warehouseId=${warehouseId}&dateFrom=2025-01-01&dateTo=2026-01-05`,
      headers: { cookie: mgrCookie },
    });
    expect(over365.statusCode).toBe(400);

    const over90Csv = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/export.csv?reportType=operational_daily&warehouseId=${warehouseId}&dateFrom=2026-01-01&dateTo=2026-04-05`,
      headers: { cookie: mgrCookie },
    });
    expect(over90Csv.statusCode).toBe(400);
  });
});
