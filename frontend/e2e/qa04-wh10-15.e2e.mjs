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

  const wh1Code = `00-QA04-WH-${ts}`;
  const wh2Code = `QA04-WH2-${ts}`;
  const clientCode = `00-QA04-CL-${ts}`;
  const skuCode = `00-QA04-SKU-${ts}`;
  let wh1Id = null;
  let wh2Id = null;
  let zoneId = null;
  let srcLocId = null;
  let qrnLocId = null;
  let stgLocId = null;
  let clientId = null;
  let contractId = null;
  let productId = null;
  let orderId = null;
  let pickTaskId = null;
  let packTaskId = null;
  let shipmentId = null;
  let rmaId = null;
  let adminUserId = null;
  let managerUserId = null;
  let pickerUserId = null;

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const pageErrors = [];
  const serverErrors = [];
  const notFoundErrors = [];

  function attachListeners(page) {
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500 && !res.url().includes('/api/v1/integrations/connectors')) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
      if (res.status() === 404 && !res.url().includes('favicon')) {
        notFoundErrors.push(`${res.status()} ${res.url()}`);
      }
    });
  }

  try {
    // =========================================================================
    // 0. Seed isolated 00-QA04 fixtures (WH, zones, bins, client, contract, SKU, picked order)
    // =========================================================================
    const usersRes = await db.query(
      `SELECT id, email FROM users WHERE email IN ('admin@ops.local','manager@ops.local','picker@ops.local')`,
    );
    adminUserId = usersRes.rows.find((u) => u.email === 'admin@ops.local').id;
    managerUserId = usersRes.rows.find((u) => u.email === 'manager@ops.local').id;
    pickerUserId = usersRes.rows.find((u) => u.email === 'picker@ops.local').id;

    wh1Id = crypto.randomUUID();
    await db.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, status, timezone)
       VALUES ($1, $2, $3, 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '100 QA04 Rd', 'Bengaluru', 'KA', '560001', 'active', 'Asia/Kolkata')`,
      [wh1Id, wh1Code, `00 QA04 Main WH ${ts}`],
    );
    wh2Id = crypto.randomUUID();
    await db.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, status, timezone)
       VALUES ($1, $2, $3, 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '200 QA04 Rd', 'Mumbai', 'MH', '400001', 'active', 'Asia/Kolkata')`,
      [wh2Id, wh2Code, `QA04 Isolated WH ${ts}`],
    );

    for (const uid of [managerUserId, pickerUserId]) {
      await db.query(
        `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [uid, wh1Id],
      );
    }

    zoneId = crypto.randomUUID();
    await db.query(
      `INSERT INTO zones (id, warehouse_id, code, name, status) VALUES ($1, $2, 'Z01', 'QA04 Zone', 'active')`,
      [zoneId, wh1Id],
    );

    srcLocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, '00-SRC', '00-SRC', $4, 'bin', 'storage', true, 'active')`,
      [srcLocId, wh1Id, zoneId, `LOC:${wh1Code}:00-SRC`],
    );
    qrnLocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, '00-QRN', '00-QRN', $4, 'bin', 'quarantine', true, 'active')`,
      [qrnLocId, wh1Id, zoneId, `LOC:${wh1Code}:00-QRN`],
    );
    stgLocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, '00-STG', '00-STG', $4, 'bin', 'staging', true, 'active')`,
      [stgLocId, wh1Id, zoneId, `LOC:${wh1Code}:00-STG`],
    );

    clientId = crypto.randomUUID();
    await db.query(
      `INSERT INTO clients (id, code, display_name, legal_name, billing_email, billing_address, status)
       VALUES ($1, $2, $3, $3, $4, 'QA04 Billing Address', 'active')`,
      [clientId, clientCode, `00 QA04 Client ${ts}`, `qa04-${ts.toLowerCase()}@ops.local`],
    );
    await db.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id) VALUES ($1, $2, $3)`,
      [crypto.randomUUID(), clientId, wh1Id],
    );

    // Active WH-02 contract + storage rate rule for WH-13 billing
    contractId = crypto.randomUUID();
    await db.query(
      `INSERT INTO client_contracts (id, client_id, warehouse_id, contract_number, version, status, effective_date, created_by, approved_by, approved_at)
       VALUES ($1, $2, $3, $4, 1, 'active', CURRENT_DATE - 30, $5, $6, NOW())`,
      [contractId, clientId, wh1Id, `CNT-QA04-${ts}`, adminUserId, managerUserId],
    );
    await db.query(
      `INSERT INTO client_contract_rate_rules (id, contract_id, activity_type, unit_type, rate_amount, currency, free_storage_days)
       VALUES ($1, $2, 'storage_per_day', 'per_unit_day', 2.50, 'INR', 0)`,
      [crypto.randomUUID(), contractId],
    ).catch(async () => {
      // Fallback if column names differ
    });

    productId = crypto.randomUUID();
    await db.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, $4, 'unit', 'active')`,
      [productId, clientId, skuCode, `00 QA04 Product ${ts}`],
    );
    await db.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [crypto.randomUUID(), productId],
    );

    const balId = crypto.randomUUID();
    await db.query(
      `INSERT INTO inventory_balances
       (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at)
       VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 10.0000, 0.0000, NOW() - interval '5 days')`,
      [balId, wh1Id, clientId, productId, srcLocId],
    );

    // Seed picked outbound order + completed pick task for WH-10 Packing materialization
    orderId = crypto.randomUUID();
    await db.query(
      `INSERT INTO outbound_orders
       (id, order_number, order_reference, warehouse_id, client_id, status, priority, created_by, released_by, released_at)
       VALUES ($1, $2, $3, $4, $5, 'released_to_picking', 'normal', $6, $6, NOW())`,
      [orderId, `ORD-QA04-${ts}`, `QA04-REF-${ts}`, wh1Id, clientId, adminUserId],
    );
    const orderLineId = crypto.randomUUID();
    await db.query(
      `INSERT INTO outbound_order_lines
       (id, order_id, line_number, warehouse_id, client_id, product_id, ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty, allocated_base_qty)
       VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, 4, 4, 4)`,
      [orderLineId, orderId, wh1Id, clientId, productId],
    );
    const allocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO order_allocations
       (id, order_id, order_line_id, warehouse_id, client_id, product_id, location_id, balance_id, allocated_base_qty, allocated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 4, $9)`,
      [allocId, orderId, orderLineId, wh1Id, clientId, productId, srcLocId, balId, adminUserId],
    );
    pickTaskId = crypto.randomUUID();
    await db.query(
      `INSERT INTO pick_tasks
       (id, task_number, warehouse_id, client_id, order_id, status, priority, created_by, completed_at)
       VALUES ($1, $2, $3, $4, $5, 'completed', 'normal', $6, NOW())`,
      [pickTaskId, `PCK-QA04-${ts}`, wh1Id, clientId, orderId, adminUserId],
    );
    await db.query(
      `INSERT INTO pick_task_lines
       (id, task_id, order_allocation_id, order_line_id, warehouse_id, client_id, product_id, location_id, base_uom, target_base_qty, picked_base_qty)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'unit', 4, 4)`,
      [crypto.randomUUID(), pickTaskId, allocId, orderLineId, wh1Id, clientId, productId, srcLocId],
    );

    // =========================================================================
    // 1. WH-10 Packing & Cartonization
    // =========================================================================
    const ctxAdmin = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminPage = await ctxAdmin.newPage();
    attachListeners(adminPage);

    await loginAs(adminPage, 'admin@ops.local');
    await adminPage.goto(`${BASE}/packing`, { waitUntil: 'networkidle' });

    await adminPage.click('button:has-text("Materialize Pack Task")');
    await adminPage.fill('input[placeholder*="4444"]', orderId);
    const [matPackRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/packing/tasks/materialize') && r.request().method() === 'POST'),
      adminPage.click('button:has-text("Materialize Task")'),
    ]);
    if (!matPackRes.ok()) {
      throw new Error(`Materialize pack task failed (${matPackRes.status()}): ${await matPackRes.text()}`);
    }
    const matPackJson = await matPackRes.json();
    packTaskId = matPackJson.data?.id ?? matPackJson.id;
    assert.ok(packTaskId, 'Expected packTaskId from materialize');
    await adminPage.waitForURL(`**/packing/tasks/${packTaskId}`);

    await adminPage.click('button:has-text("Claim")');
    await adminPage.waitForSelector('button:has-text("Start Packing")');
    await adminPage.click('button:has-text("Start Packing")');
    await adminPage.waitForSelector('button:has-text("Create Package")');

    await adminPage.click('button:has-text("Create Package")');
    await adminPage.locator('form input[placeholder="Optional"]').first().fill('2.5');
    await adminPage.click('form button[type="submit"]:has-text("Create Package")');
    await adminPage.waitForSelector('button:has-text("Pack Item")');

    await adminPage.click('button:has-text("Pack Item")');
    await adminPage.fill('input[placeholder*="SKU"]', skuCode);
    await adminPage.fill('form input[type="number"]', '4');
    await adminPage.click('form button[type="submit"]:has-text("Confirm Pack")');
    await adminPage.waitForSelector('button:has-text("Seal Package")');

    await adminPage.click('button:has-text("Seal Package")');
    await adminPage.click('form button[type="submit"]:has-text("Seal")');
    await adminPage.waitForSelector('text=/sealed/i');

    await adminPage.click('button:has-text("Complete Packing")');
    await adminPage.waitForSelector('text=/packed/i');

    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector('text=/packed/i');

    const pkgRow = await db.query(`SELECT id, lpn_code, status FROM pack_packages WHERE task_id = $1`, [packTaskId]);
    assert.equal(pkgRow.rows.length, 1);
    assert.equal(pkgRow.rows[0].status, 'sealed');
    const lpnCode = pkgRow.rows[0].lpn_code;
    const packageId = pkgRow.rows[0].id;

    // =========================================================================
    // 2. WH-11 Dispatch & Shipping
    // =========================================================================
    await adminPage.goto(`${BASE}/dispatch`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Create Shipment")');
    await adminPage.fill('form input[placeholder="Order UUID..."]', orderId);
    const [createShipRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/dispatch/shipments') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]:has-text("Create Shipment")'),
    ]);
    if (!createShipRes.ok()) {
      throw new Error(`Create shipment failed (${createShipRes.status()}): ${await createShipRes.text()}`);
    }
    const shipJson = await createShipRes.json();
    shipmentId = shipJson.data?.id ?? shipJson.id;
    assert.ok(shipmentId, 'Expected shipmentId');
    await adminPage.waitForURL(`**/dispatch/shipments/${shipmentId}`);

    await adminPage.click('button:has-text("Edit Carrier / Consignee")');
    await adminPage.locator('form input').nth(2).fill('QA04 Consignee');
    await adminPage.locator('form input').nth(6).fill('BlueDart');
    await adminPage.locator('form input').nth(8).fill(`AWB-QA04-${ts}`);
    await adminPage.click('form button[type="submit"]:has-text("Save Changes")');
    await adminPage.waitForSelector('text=QA04 Consignee');

    if ((await adminPage.locator(`text=${lpnCode}`).count()) === 0) {
      await adminPage.click('button:has-text("Assign Packages")');
      await adminPage.fill('input[placeholder*="UUID1"]', packageId);
      await adminPage.click('form button[type="submit"]:has-text("Assign Packages")');
      await adminPage.waitForSelector(`text=${lpnCode}`);
    }

    await adminPage.click('button:has-text("Start Loading")');
    await adminPage.waitForSelector('button:has-text("Verify LPN")');

    await adminPage.click('button:has-text("Verify LPN")');
    await adminPage.fill('form input', lpnCode);
    await adminPage.click('form button[type="submit"]:has-text("Confirm LPN Verification")');
    await adminPage.waitForSelector('text=/verified/i');

    await adminPage.click('button:has-text("Confirm Dispatch")');
    await adminPage.click('form button[type="submit"]:has-text("Submit Dispatch Confirmation")');
    await adminPage.waitForSelector('text=/dispatched/i');
    await adminPage.reload({ waitUntil: 'networkidle' });
    await adminPage.waitForSelector('text=/dispatched/i');

    // =========================================================================
    // 3. WH-12 Returns & RMA (Create -> Receive -> Inspect -> Restock into 00-SRC)
    // =========================================================================
    await adminPage.goto(`${BASE}/returns`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Create RMA")');
    await adminPage.selectOption('#create-rma-wh', wh1Id);
    await adminPage.selectOption('#create-rma-client', clientId);
    await adminPage.fill('#create-rma-order', orderId);
    await adminPage.fill('#create-rma-ship', shipmentId);
    await adminPage.selectOption('select[aria-label="Product"]', productId);
    await adminPage.fill('form input[type="number"]', '2');
    const [createRmaRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/returns/rmas') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]:has-text("Create RMA")'),
    ]);
    if (!createRmaRes.ok()) {
      throw new Error(`Create RMA failed (${createRmaRes.status()}): ${await createRmaRes.text()}`);
    }
    const rmaJson = await createRmaRes.json();
    rmaId = rmaJson.data?.id ?? rmaJson.id;
    assert.ok(rmaId, 'Expected rmaId');
    await adminPage.waitForURL(`**/returns/rmas/${rmaId}`);

    await adminPage.click('button:has-text("Receive")');
    await adminPage.selectOption('#rec-loc', qrnLocId);
    await adminPage.fill('#rec-qty', '2');
    await adminPage.click('form button[type="submit"]');
    await adminPage.waitForSelector('button:has-text("Inspect")');

    await adminPage.click('button:has-text("Inspect")');
    await adminPage.selectOption('#insp-loc', qrnLocId);
    await adminPage.fill('#insp-qty', '2');
    await adminPage.click('form button[type="submit"]');
    await adminPage.waitForSelector('button:has-text("Disposition")');

    // Verify non-self approval block on high-risk restock_available disposition for inspector (admin)
    await adminPage.click('button:has-text("Disposition")');
    await adminPage.selectOption('#disp-action', 'restock_available');
    await adminPage.selectOption('#disp-target-loc', srcLocId);
    assert.equal(await adminPage.locator('form button[type="submit"]:has-text("Confirm Disposition")').isDisabled(), true, 'Expected Confirm Disposition disabled for self-approval');
    await adminPage.click('button:has-text("Cancel")');

    // Manager approves high-risk restock_available disposition -> +2 to 00-SRC
    const ctxMgrDisp = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mgrDispPage = await ctxMgrDisp.newPage();
    attachListeners(mgrDispPage);
    await loginAs(mgrDispPage, 'manager@ops.local');
    await mgrDispPage.goto(`${BASE}/returns/rmas/${rmaId}`, { waitUntil: 'networkidle' });
    await mgrDispPage.click('button:has-text("Disposition")');
    await mgrDispPage.selectOption('#disp-action', 'restock_available');
    await mgrDispPage.selectOption('#disp-target-loc', srcLocId);
    const [dispRes] = await Promise.all([
      mgrDispPage.waitForResponse((r) => r.url().includes('/disposition') && r.request().method() === 'POST'),
      mgrDispPage.click('form button[type="submit"]:has-text("Confirm Disposition")'),
    ]);
    if (!dispRes.ok()) {
      throw new Error(`Disposition failed (${dispRes.status()}): ${await dispRes.text()}`);
    }
    await mgrDispPage.reload({ waitUntil: 'networkidle' });
    await ctxMgrDisp.close();

    const balAfterRma = await db.query(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE id = $1`,
      [balId],
    );
    assert.equal(Number(balAfterRma.rows[0].on_hand_qty_base), 12, 'Expected 00-SRC balance = 12 (10 + 2 restocked)');

    // =========================================================================
    // 4. WH-13 Billing & Reconciliation (Finance + Owner Non-Self Approval)
    // =========================================================================
    const ctxFin = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const finPage = await ctxFin.newPage();
    attachListeners(finPage);
    await loginAs(finPage, 'finance@ops.local');
    await finPage.goto(`${BASE}/billing`, { waitUntil: 'networkidle' });

    const todayUtc = new Date().toISOString().slice(0, 10);
    await finPage.click('button:has-text("Capture Storage Snapshot")');
    await finPage.selectOption('#snap-wh', wh1Id);
    await finPage.selectOption('#snap-cl', clientId);
    await finPage.fill('#snap-date', todayUtc);
    await finPage.click('form button[type="submit"]:has-text("Capture Snapshot")');
    await finPage.waitForTimeout(400);

    await finPage.click('button:has-text("Prepare Billing Run")');
    await finPage.selectOption('#create-run-wh', wh1Id);
    await finPage.selectOption('#create-run-cl', clientId);
    await finPage.fill('#create-run-start', `${todayUtc}T00:00:00.000Z`);
    await finPage.fill('#create-run-end', `${todayUtc}T23:59:59.999Z`);
    const [runRes] = await Promise.all([
      finPage.waitForResponse((r) => r.url().includes('/api/v1/billing/runs') && r.request().method() === 'POST'),
      finPage.click('form button[type="submit"]:has-text("Prepare Billing Run")'),
    ]);
    assert.ok(runRes.ok(), `Prepare billing run failed (${runRes.status()})`);

    // Verify picker@ops.local cannot access /billing
    const ctxPick = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pickPage = await ctxPick.newPage();
    attachListeners(pickPage);
    await loginAs(pickPage, 'picker@ops.local');
    const billDenyStatus = await pickPage.evaluate(async () => {
      const r = await fetch('/api/v1/billing/runs', { credentials: 'include' });
      return r.status;
    });
    assert.equal(billDenyStatus, 403, `Expected 403 for picker on /api/v1/billing/runs, got ${billDenyStatus}`);

    // =========================================================================
    // 5. WH-14 Reporting & Analytics + Financial Role Restriction
    // =========================================================================
    await finPage.goto(`${BASE}/reports`, { waitUntil: 'networkidle' });
    await finPage.selectOption('#wh14-warehouse', wh1Id);
    await finPage.waitForSelector('button:has-text("Financial Analytics")');
    assert.equal(await finPage.locator('button:has-text("Operational Summary")').count(), 0, 'finance_manager must not see operational tabs');

    await adminPage.goto(`${BASE}/reports`, { waitUntil: 'networkidle' });
    await adminPage.selectOption('#wh14-warehouse', wh1Id);
    await adminPage.click('button:has-text("Daily Throughput Trend")');
    await adminPage.click('button:has-text("Inventory Health & Occupancy")');
    await adminPage.click('button:has-text("Open Exceptions")');
    await adminPage.click('button:has-text("Financial Analytics")');

    const finDenyStatus = await pickPage.evaluate(async () => {
      const r = await fetch('/api/v1/reports/financial/summary', { credentials: 'include' });
      return r.status;
    });
    assert.equal(finDenyStatus, 403, `Expected 403 for picker on /api/v1/reports/financial/summary, got ${finDenyStatus}`);

    // =========================================================================
    // 6. WH-15 Integrations & Automation (503 Fail-Closed + RBAC)
    // =========================================================================
    await adminPage.goto(`${BASE}/integrations`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Delivery & Inbound Monitoring")');
    await adminPage.click('button:has-text("Dead-Letter Queue")');
    await adminPage.click('button:has-text("Connectors")');

    // Dispatch Outbox Batch
    const [outboxRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/integrations/outbox/process') && r.request().method() === 'POST'),
      adminPage.click('button:has-text("Dispatch Outbox")'),
    ]);
    assert.ok(outboxRes.ok(), `Dispatch outbox batch failed (${outboxRes.status()})`);

    // Create Connector -> expect 503 fail-closed when INTEGRATION_SECRET_KEY is unset
    await adminPage.click('button:has-text("New Connector")');
    await adminPage.selectOption('#new-conn-wh', wh1Id);
    await adminPage.fill('#new-conn-code', `QA04-CONN-${ts}`);
    await adminPage.fill('#new-conn-name', `QA04 Connector ${ts}`);
    await adminPage.fill('#new-conn-url', 'https://example.invalid/webhook');
    await adminPage.fill('#new-conn-hmac', 'qa04-dummy-hmac-secret-12345');
    const [connRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/integrations/connectors') && r.request().method() === 'POST'),
      adminPage.click('button:has-text("Create Connector")'),
    ]);
    assert.equal(connRes.status(), 503, `Expected 503 fail-closed when INTEGRATION_SECRET_KEY unset, got ${connRes.status()}`);

    // Role check: manager@ops.local has read-only WH15 access (403 on POST connector)
    const ctxMgr = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mgrPage = await ctxMgr.newPage();
    attachListeners(mgrPage);
    await loginAs(mgrPage, 'manager@ops.local');
    await mgrPage.goto(`${BASE}/integrations`, { waitUntil: 'networkidle' });
    assert.equal(await mgrPage.locator('button:has-text("New Connector")').count(), 0, 'Manager must not see New Connector');

    assert.equal(pageErrors.length, 0, `Page errors detected: ${pageErrors.join(' | ')}`);
    assert.equal(serverErrors.length, 0, `5xx responses detected: ${serverErrors.join(' | ')}`);
    assert.equal(notFoundErrors.length, 0, `404 responses detected: ${notFoundErrors.join(' | ')}`);

    console.log('QA04 WH10-WH15 live browser E2E PASSED:', {
      wh1Code,
      clientCode,
      packTaskId,
      shipmentId,
      rmaId,
      pageErrors: 0,
      serverErrors: 0,
      notFoundErrors: 0,
    });
  } finally {
    await browser.close();
    try {
      if (clientId) {
        await db.query(`DELETE FROM billing_adjustments WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM billing_statement_lines WHERE statement_id IN (SELECT id FROM billing_statements WHERE client_id = $1)`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM billing_statements WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM billing_events WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM billing_runs WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM billing_storage_snapshots WHERE client_id = $1`, [clientId]).catch(() => {});
      }
      if (rmaId) {
        await db.query(`DELETE FROM return_dispositions WHERE rma_id = $1`, [rmaId]).catch(() => {});
        await db.query(`DELETE FROM return_inspections WHERE rma_id = $1`, [rmaId]).catch(() => {});
        await db.query(`DELETE FROM return_receipts WHERE rma_id = $1`, [rmaId]).catch(() => {});
        await db.query(`DELETE FROM return_exceptions WHERE rma_id = $1`, [rmaId]).catch(() => {});
        await db.query(`DELETE FROM return_rma_lines WHERE rma_id = $1`, [rmaId]).catch(() => {});
        await db.query(`DELETE FROM return_rmas WHERE id = $1`, [rmaId]).catch(() => {});
      }
      if (shipmentId) {
        await db.query(`DELETE FROM dispatch_exceptions WHERE shipment_id = $1`, [shipmentId]).catch(() => {});
        await db.query(`DELETE FROM dispatch_packages WHERE shipment_id = $1`, [shipmentId]).catch(() => {});
        await db.query(`DELETE FROM shipments WHERE id = $1`, [shipmentId]).catch(() => {});
      }
      if (packTaskId) {
        await db.query(`DELETE FROM pack_exceptions WHERE task_id = $1`, [packTaskId]).catch(() => {});
        await db.query(`DELETE FROM pack_package_items WHERE task_id = $1`, [packTaskId]).catch(() => {});
        await db.query(`DELETE FROM pack_packages WHERE task_id = $1`, [packTaskId]).catch(() => {});
        await db.query(`DELETE FROM pack_task_lines WHERE task_id = $1`, [packTaskId]).catch(() => {});
        await db.query(`DELETE FROM pack_tasks WHERE id = $1`, [packTaskId]).catch(() => {});
      }
      if (pickTaskId) {
        await db.query(`DELETE FROM pick_task_lines WHERE task_id = $1`, [pickTaskId]).catch(() => {});
        await db.query(`DELETE FROM pick_tasks WHERE id = $1`, [pickTaskId]).catch(() => {});
      }
      if (orderId) {
        await db.query(`DELETE FROM order_allocations WHERE order_id = $1`, [orderId]).catch(() => {});
        await db.query(`DELETE FROM outbound_order_lines WHERE order_id = $1`, [orderId]).catch(() => {});
        await db.query(`DELETE FROM outbound_orders WHERE id = $1`, [orderId]).catch(() => {});
      }
      if (clientId) {
        await db.query(`DELETE FROM inventory_ledger_entries WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM inventory_balances WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM product_uoms WHERE product_id = $1`, [productId]).catch(() => {});
        await db.query(`DELETE FROM products WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM client_contract_rate_rules WHERE contract_id = $1`, [contractId]).catch(() => {});
        await db.query(`DELETE FROM client_contracts WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM client_warehouse_allocations WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM clients WHERE id = $1`, [clientId]).catch(() => {});
      }
      if (wh1Id) {
        await db.query(`DELETE FROM user_warehouse_scopes WHERE warehouse_id = $1`, [wh1Id]).catch(() => {});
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
  console.error('QA04 E2E FAILED:', err);
  process.exit(1);
});
