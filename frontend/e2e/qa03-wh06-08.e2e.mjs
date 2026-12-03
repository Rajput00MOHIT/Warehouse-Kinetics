/* global console, process, fetch */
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

  const clientCode = `00-QA03-CL-${ts}`;
  const skuCode = `00-QA03-SKU-${ts}`;
  const wh1Code = `00-QA03-WH-${ts}`;
  const wh2Code = `QA03-WH2-${ts}`;
  let clientId = null;
  let productId = null;
  let wh1Id = null;
  let wh2Id = null;
  let zoneId = null;
  let srcLocId = null;
  let dstLocId = null;
  let invUserId = null;
  let createdOrderIds = [];
  let createdTaskIds = [];
  let createdSessionIds = [];

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const pageErrors = [];
  const serverErrors = [];
  const notFoundErrors = [];

  function attachListeners(page) {
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
      if (res.status() === 404 && !res.url().includes('favicon')) {
        notFoundErrors.push(`${res.status()} ${res.url()}`);
      }
    });
  }

  try {
    // =========================================================================
    // 0. Seed isolated 00-QA03 warehouse, zone, bins, client, product, balance
    // =========================================================================
    wh1Id = crypto.randomUUID();
    await db.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, status, timezone)
       VALUES ($1, $2, $3, 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '100 QA03 Rd', 'Bengaluru', 'KA', '560001', 'active', 'Asia/Kolkata')`,
      [wh1Id, wh1Code, `00 QA03 Main WH ${ts}`],
    );

    zoneId = crypto.randomUUID();
    await db.query(
      `INSERT INTO zones (id, warehouse_id, code, name, status)
       VALUES ($1, $2, 'Z01', 'QA03 Storage Zone', 'active')`,
      [zoneId, wh1Id],
    );

    srcLocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, '00-SRC', '00-SRC', $4, 'bin', 'storage', true, 'active')`,
      [srcLocId, wh1Id, zoneId, `LOC:${wh1Code}:00-SRC`],
    );

    dstLocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, '00-DST', '00-DST', $4, 'bin', 'storage', true, 'active')`,
      [dstLocId, wh1Id, zoneId, `LOC:${wh1Code}:00-DST`],
    );

    const invUserRes = await db.query(`SELECT id FROM users WHERE email = 'inventory@ops.local'`);
    invUserId = invUserRes.rows[0].id;
    await db.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [invUserId, wh1Id],
    );

    clientId = crypto.randomUUID();
    await db.query(
      `INSERT INTO clients (id, code, display_name, legal_name, billing_email, billing_address, status)
       VALUES ($1, $2, $3, $3, $4, 'QA03 Test Address, Bengaluru', 'active')`,
      [clientId, clientCode, `00 QA03 Test Client ${ts}`, `qa03-${ts.toLowerCase()}@ops.local`],
    );

    await db.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [crypto.randomUUID(), clientId, wh1Id],
    );

    productId = crypto.randomUUID();
    await db.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, $4, 'unit', 'active')`,
      [productId, clientId, skuCode, `00 QA03 Test Product ${ts}`],
    );

    await db.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [crypto.randomUUID(), productId],
    );

    await db.query(
      `INSERT INTO inventory_balances
       (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base)
       VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 20.0000, 0.0000)`,
      [crypto.randomUUID(), wh1Id, clientId, productId, srcLocId],
    );

    wh2Id = crypto.randomUUID();
    await db.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, status, timezone)
       VALUES ($1, $2, $3, 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '100 QA03 Rd', 'Mumbai', 'MH', '400001', 'active', 'Asia/Kolkata')`,
      [wh2Id, wh2Code, `QA03 Isolated WH ${ts}`],
    );

    // =========================================================================
    // 1. WH-06: Inventory Control & Blind Cycle Count (Admin + Inventory Ctrl)
    // =========================================================================
    const ctxAdmin = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminPage = await ctxAdmin.newPage();
    attachListeners(adminPage);

    await loginAs(adminPage, 'admin@ops.local');
    await adminPage.goto(`${BASE}/inventory`, { waitUntil: 'networkidle' });

    // Verify Balances, Ledger, Adjustments, Cycle Counts tabs render cleanly
    await adminPage.selectOption('#wh06-filter-warehouse', wh1Id);
    await adminPage.selectOption('#wh06-filter-client', clientId);
    await adminPage.waitForSelector(`text=${skuCode}`);
    await adminPage.waitForSelector('text=00-SRC');

    await adminPage.click('button[role="tab"]:has-text("Ledger")');
    await adminPage.waitForLoadState('networkidle');
    await adminPage.click('button[role="tab"]:has-text("Adjustments")');
    await adminPage.waitForLoadState('networkidle');
    await adminPage.click('button[role="tab"]:has-text("Cycle Counts")');
    await adminPage.waitForLoadState('networkidle');

    // Create blind cycle count session (unassigned; counted by inventory@ops.local)
    await adminPage.click('button:has-text("New Cycle Count")');
    await adminPage.selectOption('#cc-wh', wh1Id);
    await adminPage.selectOption('#cc-client', clientId);
    await adminPage.selectOption('#cc-scope', 'location');
    await adminPage.click('button:has-text("Create Session")');

    // App navigates directly to /inventory/cycle-counts/:sessionId
    await adminPage.waitForURL(/\/inventory\/cycle-counts\/.+/);
    const sessionId = adminPage.url().split('/').pop();
    createdSessionIds.push(sessionId);

    // Start Session
    await adminPage.click('button:has-text("Start Session")');
    await adminPage.waitForSelector('text=/in progress/i');
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector('text=/in progress/i');

    // Inventory Controller (assigned counter) submits blind count = 19 (variance -1)
    const ctxInv = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const invPage = await ctxInv.newPage();
    attachListeners(invPage);
    await loginAs(invPage, 'inventory@ops.local');
    await invPage.goto(`${BASE}/inventory/cycle-counts/${sessionId}`, { waitUntil: 'networkidle' });

    // Confirm blind count hides system quantity
    const bodyTextInv = await invPage.textContent('body');
    assert.ok(bodyTextInv.includes('Blind (system quantities hidden)'), 'Expected blind mode indicator');

    // Submit count = 19
    await invPage.click('button:has-text("Submit Count")');
    await invPage.fill('#cc-counted-qty', '19');
    await invPage.click('button:has-text("Save Count")');
    await invPage.waitForSelector('text=/counted/i');
    await invPage.reload({ waitUntil: 'networkidle' });
    await invPage.waitForSelector('text=/counted/i');

    // Warehouse-scope check: inventory@ops.local has wh1Id scope only, not wh2Id
    const wh2ReadCheck = await invPage.evaluate(async (wid) => {
      const r = await fetch(`/api/v1/inventory/balances?warehouseId=${wid}`, { credentials: 'include' });
      const body = await r.json();
      const rows = body.data?.items ?? body.items ?? (Array.isArray(body.data) ? body.data : []);
      return { status: r.status, count: rows.length, totalItems: body.totalItems ?? rows.length };
    }, wh2Id);
    assert.equal(wh2ReadCheck.status, 200);
    assert.equal(wh2ReadCheck.count, 0, 'Out-of-scope warehouse balances query must return 0 items');

    const wh2WriteStatus = await invPage.evaluate(async (wid) => {
      const meRes = await fetch('/api/v1/auth/me', { credentials: 'include' });
      const me = await meRes.json();
      const csrf = me.csrfToken ?? '';
      const r = await fetch('/api/v1/inventory/cycle-counts', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ warehouseId: wid, scopeType: 'location', isBlind: true }),
      });
      return r.status;
    }, wh2Id);
    assert.equal(wh2WriteStatus, 403, `Expected 403 for out-of-scope warehouse mutation, got ${wh2WriteStatus}`);

    // Admin approves variance (non-self approval!) -> balance becomes 19
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Approve Variance")');
    await adminPage.click('button:has-text("Approve & Post")');
    await adminPage.waitForSelector('text=/approved|completed/i');

    const balAfterCc = await db.query(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3 AND location_id=$4`,
      [wh1Id, clientId, productId, srcLocId],
    );
    assert.equal(Number(balAfterCc.rows[0].on_hand_qty_base), 19, 'Expected balance = 19 after cycle count variance approval');

    // =========================================================================
    // 2. WH-07: Inventory Movement (Ad-Hoc Transfer + Task Lifecycle + Validation)
    // =========================================================================
    await adminPage.goto(`${BASE}/movements`, { waitUntil: 'networkidle' });

    // Negative test: Ad-Hoc Transfer exceeding on-hand (9999 > 19)
    await adminPage.click('button:has-text("Ad-Hoc Transfer")');
    await adminPage.fill('#ah-wh', wh1Id);
    await adminPage.fill('#ah-cl', clientId);
    await adminPage.fill('#ah-prod', productId);
    await adminPage.fill('#ah-from', srcLocId);
    await adminPage.fill('#ah-to', dstLocId);
    await adminPage.fill('#ah-qty', '9999');
    await adminPage.fill('#ah-reason', 'QA03_OVER_TEST');
    const [failTransferRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/ad-hoc') && r.request().method() === 'POST'),
      adminPage.click('button:has-text("Confirm Transfer")'),
    ]);
    assert.ok(failTransferRes.status() >= 400 && failTransferRes.status() < 500, `Expected 4xx for over-qty transfer, got ${failTransferRes.status()}`);
    await adminPage.waitForSelector('text=Transfer failed');

    // Valid Ad-Hoc Transfer: 4 EA from 00-SRC -> 00-DST
    await adminPage.fill('#ah-qty', '4');
    await adminPage.fill('#ah-reason', 'QA03_REBALANCE');
    const [okTransferRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/ad-hoc') && r.request().method() === 'POST'),
      adminPage.click('button:has-text("Confirm Transfer")'),
    ]);
    if (!okTransferRes.ok()) {
      throw new Error(`Ad-hoc transfer failed (${okTransferRes.status()}): ${await okTransferRes.text()}`);
    }
    await adminPage.waitForTimeout(300);

    // Verify DB balance delta: SRC = 15, DST = 4
    const balAfterAdHoc = await db.query(
      `SELECT location_id, on_hand_qty_base FROM inventory_balances WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3`,
      [wh1Id, clientId, productId],
    );
    const srcBal1 = balAfterAdHoc.rows.find((r) => r.location_id === srcLocId);
    const dstBal1 = balAfterAdHoc.rows.find((r) => r.location_id === dstLocId);
    assert.equal(Number(srcBal1.on_hand_qty_base), 15, 'Expected SRC balance = 15 after ad-hoc transfer');
    assert.equal(Number(dstBal1.on_hand_qty_base), 4, 'Expected DST balance = 4 after ad-hoc transfer');

    // Create Movement Task: 2 EA from 00-SRC -> 00-DST
    await adminPage.click('button:has-text("+ Create Movement Task")');
    await adminPage.fill('#task-wh', wh1Id);
    await adminPage.fill('#task-cl', clientId);
    await adminPage.fill('#task-prod', productId);
    await adminPage.fill('#task-src', srcLocId);
    await adminPage.fill('#task-dst', dstLocId);
    await adminPage.fill('#task-qty', '2');
    await adminPage.click('button:has-text("Create Task")');
    await adminPage.waitForSelector('text=/created/i');

    // Open created movement task from table
    const movTaskRow = await db.query(
      `SELECT id FROM internal_movement_tasks WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3 ORDER BY created_at DESC LIMIT 1`,
      [wh1Id, clientId, productId],
    );
    const taskId = movTaskRow.rows[0].id;
    createdTaskIds.push(taskId);

    await adminPage.goto(`${BASE}/movements/tasks/${taskId}`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Claim")');
    await adminPage.waitForSelector('text=assigned');
    await adminPage.click('button:has-text("Start")');
    await adminPage.waitForSelector('text=in_progress');
    await adminPage.fill('#exec-from', srcLocId);
    await adminPage.fill('#exec-to', dstLocId);
    await adminPage.fill('#exec-qty', '2');
    await adminPage.click('button:has-text("Confirm Execution")');
    await adminPage.waitForSelector('text=completed');
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector('text=completed');

    // Verify DB balance delta: SRC = 13, DST = 6
    const balAfterTask = await db.query(
      `SELECT location_id, on_hand_qty_base FROM inventory_balances WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3`,
      [wh1Id, clientId, productId],
    );
    assert.equal(Number(balAfterTask.rows.find((r) => r.location_id === srcLocId).on_hand_qty_base), 13);
    assert.equal(Number(balAfterTask.rows.find((r) => r.location_id === dstLocId).on_hand_qty_base), 6);

    // =========================================================================
    // 3. WH-08: Order Management + Cross-Module Allocation Integration
    // =========================================================================
    await adminPage.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Create Order")');
    await adminPage.fill('#wh08-create-wh', wh1Id);
    await adminPage.fill('#wh08-create-client', clientId);
    await adminPage.fill('#wh08-create-ref', `QA03-PO-${ts}`);
    await adminPage.selectOption('#wh08-create-priority', 'high');
    await adminPage.fill('input[placeholder="Product UUID"]', productId);
    await adminPage.fill('input[placeholder="Qty"]', '5');
    const [createOrdRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/orders') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]:has-text("Create Order")'),
    ]);
    if (!createOrdRes.ok()) {
      throw new Error(`Create order failed (${createOrdRes.status()}): ${await createOrdRes.text()}`);
    }
    const createOrdJson = await createOrdRes.json();
    const orderId = createOrdJson.data?.order?.id ?? createOrdJson.order?.id;
    assert.ok(orderId, 'Expected created order ID from API');
    createdOrderIds.push(orderId);

    // Click the created order link in the table
    await adminPage.waitForSelector(`tr:has-text("QA03-PO-${ts}") a.ops-link`);
    await adminPage.click(`tr:has-text("QA03-PO-${ts}") a.ops-link`);
    await adminPage.waitForURL(`**/orders/${orderId}`);

    // Reload persistence in draft
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector(`text=QA03-PO-${ts}`);

    // Edit Order while draft
    await adminPage.click('button:has-text("Edit Order")');
    await adminPage.selectOption('#wh08-edit-priority', 'urgent');
    await adminPage.fill('#wh08-edit-notes', 'QA03 urgent shipping note');
    await adminPage.click('button:has-text("Save Changes")');
    await adminPage.waitForSelector('text=QA03 urgent shipping note');

    // Confirm -> Allocate -> Verify reserved_qty_base = 5 -> Release to Picking
    await adminPage.click('button:has-text("Confirm Order")');
    await adminPage.waitForSelector('button:has-text("Allocate Stock")');
    await adminPage.click('button:has-text("Allocate Stock")');
    await adminPage.waitForSelector('button:has-text("Release to Picking")');

    const resAfterAlloc = await db.query(
      `SELECT SUM(reserved_qty_base) AS total_reserved FROM inventory_balances WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3`,
      [wh1Id, clientId, productId],
    );
    assert.equal(Number(resAfterAlloc.rows[0].total_reserved), 5, 'Expected 5 EA reserved after order allocation');

    await adminPage.click('button:has-text("Release to Picking")');
    await adminPage.waitForSelector('text=/released|picking/i');
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector('text=/released|picking/i');

    // Cancel flow on a second draft order
    await adminPage.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Create Order")');
    await adminPage.fill('#wh08-create-wh', wh1Id);
    await adminPage.fill('#wh08-create-client', clientId);
    await adminPage.fill('#wh08-create-ref', `QA03-CANCEL-${ts}`);
    await adminPage.fill('input[placeholder="Product UUID"]', productId);
    await adminPage.fill('input[placeholder="Qty"]', '1');
    const [cancelOrdRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/orders') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]:has-text("Create Order")'),
    ]);
    const cancelOrdJson = await cancelOrdRes.json();
    const cancelOrderId = cancelOrdJson.data?.order?.id ?? cancelOrdJson.order?.id;
    assert.ok(cancelOrderId, 'Expected second order ID');
    createdOrderIds.push(cancelOrderId);

    await adminPage.waitForSelector(`tr:has-text("QA03-CANCEL-${ts}") a.ops-link`);
    await adminPage.click(`tr:has-text("QA03-CANCEL-${ts}") a.ops-link`);
    await adminPage.waitForURL(`**/orders/${cancelOrderId}`);

    await adminPage.click('button:has-text("Cancel Order")');
    await adminPage.fill('#wh08-cancel-reason', 'QA03 automated cancel check');
    await adminPage.click('form button[type="submit"]:has-text("Confirm Cancellation")');
    await adminPage.waitForSelector('text=/cancelled/i');
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector('text=/cancelled/i');

    // Role denial check: receiver@ops.local cannot access /orders create or /inventory cycle count manage
    const ctxRec = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const recPage = await ctxRec.newPage();
    attachListeners(recPage);
    await loginAs(recPage, 'receiver@ops.local');
    await recPage.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
    assert.equal(await recPage.locator('button:has-text("Create Order")').count(), 0, 'Receiver must not see Create Order');

    assert.equal(pageErrors.length, 0, `Page errors detected: ${pageErrors.join(' | ')}`);
    assert.equal(serverErrors.length, 0, `5xx responses detected: ${serverErrors.join(' | ')}`);
    assert.equal(notFoundErrors.length, 0, `404 responses detected: ${notFoundErrors.join(' | ')}`);

    console.log('QA03 WH06-WH08 live browser E2E PASSED:', {
      clientCode,
      skuCode,
      sessionId,
      taskId,
      orderIds: createdOrderIds,
      pageErrors: 0,
      serverErrors: 0,
      notFoundErrors: 0,
    });
  } finally {
    await browser.close();
    // Clean up isolated QA03 test data in reverse FK order
    try {
      if (createdOrderIds.length > 0) {
        await db.query(`DELETE FROM pick_tasks WHERE outbound_order_id = ANY($1::uuid[])`, [createdOrderIds]).catch(() => {});
        await db.query(`DELETE FROM order_reservation_events WHERE outbound_order_id = ANY($1::uuid[])`, [createdOrderIds]).catch(() => {});
        await db.query(`DELETE FROM outbound_order_lines WHERE outbound_order_id = ANY($1::uuid[])`, [createdOrderIds]).catch(() => {});
        await db.query(`DELETE FROM outbound_orders WHERE id = ANY($1::uuid[])`, [createdOrderIds]).catch(() => {});
      }
      if (createdTaskIds.length > 0) {
        await db.query(`DELETE FROM movement_task_events WHERE movement_task_id = ANY($1::uuid[])`, [createdTaskIds]).catch(() => {});
        await db.query(`DELETE FROM internal_movement_tasks WHERE id = ANY($1::uuid[])`, [createdTaskIds]).catch(() => {});
      }
      if (createdSessionIds.length > 0) {
        await db.query(`DELETE FROM cycle_count_lines WHERE session_id = ANY($1::uuid[])`, [createdSessionIds]).catch(() => {});
        await db.query(`DELETE FROM cycle_count_sessions WHERE id = ANY($1::uuid[])`, [createdSessionIds]).catch(() => {});
      }
      if (productId) {
        await db.query(`DELETE FROM product_uoms WHERE product_id = $1`, [productId]).catch(() => {});
      }
      if (clientId) {
        await db.query(`DELETE FROM inventory_ledger_entries WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM inventory_balances WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM products WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM client_warehouse_allocations WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM clients WHERE id = $1`, [clientId]).catch(() => {});
      }
      if (wh1Id && invUserId) {
        await db.query(`DELETE FROM user_warehouse_scopes WHERE user_id = $1 AND warehouse_id = $2`, [invUserId, wh1Id]).catch(() => {});
      }
      if (wh1Id) {
        await db.query(`DELETE FROM locations WHERE warehouse_id = $1`, [wh1Id]).catch(() => {});
        await db.query(`DELETE FROM zones WHERE warehouse_id = $1`, [wh1Id]).catch(() => {});
        await db.query(`DELETE FROM warehouses WHERE id = $1`, [wh1Id]).catch(() => {});
      }
      if (wh2Id) {
        await db.query(`DELETE FROM warehouses WHERE id = $1`, [wh2Id]).catch(() => {});
      }
    } finally {
      await db.end();
    }
  }
}

main().catch((err) => {
  console.error('QA03 E2E FAILED:', err);
  process.exit(1);
});
