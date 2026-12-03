/* global console, process, fetch, document */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const { Client } = require('pg');

const BASE = 'http://localhost:5173';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function getDatabaseUrl() {
  const envPath = path.resolve(process.cwd(), '../backend/.env');
  const raw = fs.readFileSync(envPath, 'utf8');
  const m = raw.match(/^DATABASE_URL=(.+)$/m);
  if (!m) throw new Error('DATABASE_URL not found in backend/.env');
  return m[1].trim().replace(/^['"]|['"]$/g, '');
}

async function loginAs(page, email, password = 'OpsDev@2026!') {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.endsWith('/login'));
  await page.waitForLoadState('networkidle');
}

async function main() {
  const ts = Date.now().toString(36).toUpperCase();
  const db = new Client({ connectionString: getDatabaseUrl() });
  await db.connect();

  // Backdated created_at ensures these records sit well beyond the first 100 rows (ORDER BY created_at DESC)
  const deepWhCode = `ZZ-PLAT01-WH-${ts}`;
  const deepClCode = `ZZ-PLAT01-CL-${ts}`;
  const skuCode = `ZZ-PLAT01-SKU-${ts}`;
  let deepWhId = null;
  let zoneId = null;
  let locId = null;
  let deepClId = null;
  let contractId = null;
  let productId = null;

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const pageErrors = [];
  const serverErrors = [];

  function attachListeners(page) {
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });
  }

  try {
    const whCountRes = await db.query(`SELECT count(*)::int AS cnt FROM warehouses`);
    const clCountRes = await db.query(`SELECT count(*)::int AS cnt FROM clients`);
    assert.ok(whCountRes.rows[0].cnt > 100, `Expected >100 warehouses in dev DB, got ${whCountRes.rows[0].cnt}`);
    assert.ok(clCountRes.rows[0].cnt > 100, `Expected >100 clients in dev DB, got ${clCountRes.rows[0].cnt}`);

    const adminRow = await db.query(`SELECT id FROM users WHERE email = 'admin@ops.local'`);
    const mgrRow = await db.query(`SELECT id FROM users WHERE email = 'manager@ops.local'`);
    const adminId = adminRow.rows[0].id;
    const mgrId = mgrRow.rows[0].id;

    deepWhId = crypto.randomUUID();
    await db.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, status, timezone, created_at)
       VALUES ($1, $2, $3, 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '99 Deep Rd', 'Bengaluru', 'KA', '560001', 'active', 'Asia/Kolkata', '2020-01-01T00:00:00Z')`,
      [deepWhId, deepWhCode, `Deep Beyond-100 WH ${ts}`],
    );

    zoneId = crypto.randomUUID();
    await db.query(
      `INSERT INTO zones (id, warehouse_id, code, name, status) VALUES ($1, $2, 'Z01', 'Deep Zone', 'active')`,
      [zoneId, deepWhId],
    );
    locId = crypto.randomUUID();
    await db.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, 'BIN-01', 'BIN-01', $4, 'bin', 'storage', true, 'active')`,
      [locId, deepWhId, zoneId, `LOC:${deepWhCode}:BIN-01`],
    );

    deepClId = crypto.randomUUID();
    await db.query(
      `INSERT INTO clients (id, code, display_name, legal_name, billing_email, billing_address, status, created_at)
       VALUES ($1, $2, $3, $3, $4, 'Deep Billing Address', 'active', '2020-01-01T00:00:00Z')`,
      [deepClId, deepClCode, `Deep Beyond-100 Client ${ts}`, `plat01-${ts.toLowerCase()}@ops.local`],
    );
    await db.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id) VALUES ($1, $2, $3)`,
      [crypto.randomUUID(), deepClId, deepWhId],
    );
    contractId = crypto.randomUUID();
    await db.query(
      `INSERT INTO client_contracts (id, client_id, warehouse_id, contract_number, version, status, effective_date, created_by, approved_by, approved_at)
       VALUES ($1, $2, $3, $4, 1, 'active', '2020-01-01', $5, $6, NOW())`,
      [contractId, deepClId, deepWhId, `CNT-PLAT01-${ts}`, adminId, mgrId],
    );

    productId = crypto.randomUUID();
    await db.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, $4, 'unit', 'active')`,
      [productId, deepClId, skuCode, `Deep Product ${ts}`],
    );
    await db.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at)
       VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 7.0000, 0.0000, NOW() - interval '3 days')`,
      [crypto.randomUUID(), deepWhId, deepClId, productId, locId],
    );

    // =========================================================================
    // 1. WH-13 Billing: finance@ops.local finds >100th warehouse & client via search
    // =========================================================================
    const ctxFin = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const finPage = await ctxFin.newPage();
    attachListeners(finPage);
    await loginAs(finPage, 'finance@ops.local');
    await finPage.goto(`${BASE}/billing`, { waitUntil: 'networkidle' });

    await finPage.click('button:has-text("Capture Storage Snapshot")');
    // Confirm deepWhId is NOT in initial page 1 (25 items)
    assert.equal(
      await finPage.locator(`#snap-wh option[value="${deepWhId}"]`).count(),
      0,
      'Deep warehouse must not be on page 1 before searching',
    );

    // Search for deepWhCode & deepClCode
    await finPage.fill('#snap-wh-search', deepWhCode);
    await finPage.waitForSelector(`#snap-wh option[value="${deepWhId}"]`, { state: 'attached' });
    await finPage.selectOption('#snap-wh', deepWhId);

    await finPage.fill('#snap-cl-search', deepClCode);
    await finPage.waitForSelector(`#snap-cl option[value="${deepClId}"]`, { state: 'attached' });
    await finPage.selectOption('#snap-cl', deepClId);

    const todayUtc = new Date().toISOString().slice(0, 10);
    await finPage.fill('#snap-date', todayUtc);
    const [snapRes] = await Promise.all([
      finPage.waitForResponse((r) => r.url().includes('/api/v1/billing/storage-snapshots') && r.request().method() === 'POST'),
      finPage.click('form button[type="submit"]:has-text("Capture Snapshot")'),
    ]);
    assert.ok(snapRes.ok(), `Capture snapshot failed (${snapRes.status()})`);

    const snapRow = await db.query(
      `SELECT on_hand_qty_base FROM billing_storage_snapshots WHERE warehouse_id=$1 AND client_id=$2`,
      [deepWhId, deepClId],
    );
    assert.equal(Number(snapRow.rows[0].on_hand_qty_base), 7, 'Expected persisted storage snapshot = 7');

    // Also verify Load more on #bill-wh-filter appends page 2
    const countBefore = await finPage.locator('#bill-wh-filter option').count();
    await finPage.locator('button:has-text("Load more")').first().click();
    await finPage.waitForFunction(
      (prev) => document.querySelectorAll('#bill-wh-filter option').length > prev,
      countBefore,
    );
    await ctxFin.close();

    // =========================================================================
    // 2. WH-14 Reports: admin@ops.local searches deepWhCode & loads report
    // =========================================================================
    const ctxAdmin = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminPage = await ctxAdmin.newPage();
    attachListeners(adminPage);
    await loginAs(adminPage, 'admin@ops.local');
    await adminPage.goto(`${BASE}/reports`, { waitUntil: 'networkidle' });

    await adminPage.fill('#wh14-warehouse-search', deepWhCode);
    await adminPage.waitForSelector(`#wh14-warehouse option[value="${deepWhId}"]`, { state: 'attached' });
    const [repRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes(`/api/v1/reports/operational/summary`) && r.url().includes(deepWhId)),
      adminPage.selectOption('#wh14-warehouse', deepWhId),
    ]);
    assert.ok(repRes.ok(), `Report query for deep warehouse failed (${repRes.status()})`);
    await ctxAdmin.close();

    // =========================================================================
    // 3. Scope & Authorization Enforcement
    // =========================================================================
    // manager@ops.local (scoped only to WH-BLR-01) searches deepWhCode -> 0 matches
    const ctxMgr = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mgrPage = await ctxMgr.newPage();
    attachListeners(mgrPage);
    await loginAs(mgrPage, 'manager@ops.local');
    await mgrPage.goto(`${BASE}/reports`, { waitUntil: 'networkidle' });
    await mgrPage.fill('#wh14-warehouse-search', deepWhCode);
    await mgrPage.waitForTimeout(450);
    assert.equal(
      await mgrPage.locator(`#wh14-warehouse option[value="${deepWhId}"]`).count(),
      0,
      'Out-of-scope warehouse must not be returned to scoped manager',
    );
    await ctxMgr.close();

    // picker@ops.local cannot query /api/v1/clients (403)
    const ctxPick = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pickPage = await ctxPick.newPage();
    attachListeners(pickPage);
    await loginAs(pickPage, 'picker@ops.local');
    const clDeny = await pickPage.evaluate(async (q) => {
      const r = await fetch(`/api/v1/clients?search=${encodeURIComponent(q)}`, { credentials: 'include' });
      return r.status;
    }, deepClCode);
    assert.equal(clDeny, 403, `Expected 403 for picker on /api/v1/clients, got ${clDeny}`);
    await ctxPick.close();

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join(' | ')}`);
    assert.equal(serverErrors.length, 0, `5xx errors: ${serverErrors.join(' | ')}`);

    console.log('PLAT01 Scalable Warehouse & Client Lookup E2E PASSED:', {
      totalWarehousesInDb: whCountRes.rows[0].cnt,
      totalClientsInDb: clCountRes.rows[0].cnt,
      deepWhCode,
      deepClCode,
      pageErrors: 0,
      serverErrors: 0,
    });
  } finally {
    await browser.close();
    try {
      if (deepClId) {
        await db.query(`DELETE FROM billing_storage_snapshots WHERE client_id = $1`, [deepClId]).catch(() => {});
        await db.query(`DELETE FROM inventory_balances WHERE client_id = $1`, [deepClId]).catch(() => {});
        await db.query(`DELETE FROM products WHERE client_id = $1`, [deepClId]).catch(() => {});
        await db.query(`DELETE FROM client_contracts WHERE client_id = $1`, [deepClId]).catch(() => {});
        await db.query(`DELETE FROM client_warehouse_allocations WHERE client_id = $1`, [deepClId]).catch(() => {});
        await db.query(`DELETE FROM clients WHERE id = $1`, [deepClId]).catch(() => {});
      }
      if (deepWhId) {
        await db.query(`DELETE FROM locations WHERE warehouse_id = $1`, [deepWhId]).catch(() => {});
        await db.query(`DELETE FROM zones WHERE warehouse_id = $1`, [deepWhId]).catch(() => {});
        await db.query(`DELETE FROM warehouses WHERE id = $1`, [deepWhId]).catch(() => {});
      }
    } finally {
      await db.end();
    }
  }
}

main().catch((err) => {
  console.error('PLAT01 E2E FAILED:', err);
  process.exit(1);
});
