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

  const wh1Code = `00-QA05-WH-${ts}`;
  const clientCode = `00-QA05-CL-${ts}`;
  const skuCode = `00-QA05-SKU-${ts}`;
  let wh1Id = null;
  let zoneId = null;
  let rcvLocId = null;
  let srcLocId = null;
  let qrnLocId = null;
  let clientId = null;
  let contractId = null;
  let productId = null;
  let inboundId = null;
  let receiptId = null;
  let putawayTaskId = null;
  let orderId = null;
  let pickTaskId = null;
  let packTaskId = null;
  let shipmentId = null;
  let rmaId = null;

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
    // 0. Seed isolated 00-QA05 warehouse, bins, client, contract, SKU
    // =========================================================================
    const usersRes = await db.query(
      `SELECT id, email FROM users WHERE email IN ('admin@ops.local','manager@ops.local','receiver@ops.local','picker@ops.local')`,
    );
    const adminUserId = usersRes.rows.find((u) => u.email === 'admin@ops.local').id;
    const managerUserId = usersRes.rows.find((u) => u.email === 'manager@ops.local').id;
    const receiverUserId = usersRes.rows.find((u) => u.email === 'receiver@ops.local').id;
    const pickerUserId = usersRes.rows.find((u) => u.email === 'picker@ops.local').id;

    wh1Id = crypto.randomUUID();
    await db.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, status, timezone)
       VALUES ($1, $2, $3, 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '100 QA05 Rd', 'Bengaluru', 'KA', '560001', 'active', 'Asia/Kolkata')`,
      [wh1Id, wh1Code, `00 QA05 Lifecycle WH ${ts}`],
    );
    for (const uid of [managerUserId, receiverUserId, pickerUserId]) {
      await db.query(
        `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [uid, wh1Id],
      );
    }

    zoneId = crypto.randomUUID();
    await db.query(
      `INSERT INTO zones (id, warehouse_id, code, name, status) VALUES ($1, $2, 'Z01', 'QA05 Zone', 'active')`,
      [zoneId, wh1Id],
    );

    rcvLocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_receiving_eligible, is_putaway_eligible, status)
       VALUES ($1, $2, $3, '00-RCV', '00-RCV', $4, 'bin', 'receiving', true, true, false, 'active')`,
      [rcvLocId, wh1Id, zoneId, `LOC:${wh1Code}:00-RCV`],
    );
    srcLocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_putaway_eligible, status)
       VALUES ($1, $2, $3, '00-SRC', '00-SRC', $4, 'bin', 'storage', true, true, 'active')`,
      [srcLocId, wh1Id, zoneId, `LOC:${wh1Code}:00-SRC`],
    );
    qrnLocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, '00-QRN', '00-QRN', $4, 'bin', 'quarantine', true, 'active')`,
      [qrnLocId, wh1Id, zoneId, `LOC:${wh1Code}:00-QRN`],
    );

    clientId = crypto.randomUUID();
    await db.query(
      `INSERT INTO clients (id, code, display_name, legal_name, billing_email, billing_address, status)
       VALUES ($1, $2, $3, $3, $4, 'QA05 Billing Address', 'active')`,
      [clientId, clientCode, `00 QA05 Client ${ts}`, `qa05-${ts.toLowerCase()}@ops.local`],
    );
    await db.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id) VALUES ($1, $2, $3)`,
      [crypto.randomUUID(), clientId, wh1Id],
    );

    contractId = crypto.randomUUID();
    await db.query(
      `INSERT INTO client_contracts (id, client_id, warehouse_id, contract_number, version, status, effective_date, created_by, approved_by, approved_at)
       VALUES ($1, $2, $3, $4, 1, 'active', CURRENT_DATE - 30, $5, $6, NOW())`,
      [contractId, clientId, wh1Id, `CNT-QA05-${ts}`, adminUserId, managerUserId],
    );

    productId = crypto.randomUUID();
    await db.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, $4, 'unit', 'active')`,
      [productId, clientId, skuCode, `00 QA05 Product ${ts}`],
    );
    await db.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [crypto.randomUUID(), productId],
    );

    // =========================================================================
    // Stage 1: WH-04 Inbound Receipt (10 EA received into 00-RCV, approved)
    // =========================================================================
    const ctxAdmin = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminPage = await ctxAdmin.newPage();
    attachListeners(adminPage);
    await loginAs(adminPage, 'admin@ops.local');

    await adminPage.goto(`${BASE}/inbound`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Create Inbound Order")');
    await adminPage.selectOption('#create-inbound-form select >> nth=0', wh1Id);
    await adminPage.selectOption('#create-inbound-form select >> nth=1', clientId);
    await adminPage.fill('#create-inbound-form input[placeholder*="PO-2026"]', `PO-QA05-${ts}`);
    const [inbRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/inbound') && r.request().method() === 'POST'),
      adminPage.click('button[form="create-inbound-form"]'),
    ]);
    assert.ok(inbRes.ok(), `Create inbound failed (${inbRes.status()})`);
    const inbJson = await inbRes.json();
    inboundId = inbJson.data?.id ?? inbJson.id;
    await adminPage.waitForURL(`**/inbound/${inboundId}`);

    // Add expected line (10 EA)
    await adminPage.click('button:has-text("Add Line")');
    await adminPage.selectOption('#add-line-form select >> nth=0', productId);
    await adminPage.fill('#add-line-form input[type="number"]', '10');
    await adminPage.click('button[form="add-line-form"]');
    await adminPage.waitForSelector(`text=${skuCode}`);

    // Release to dock -> Release -> Check In Delivery -> Start Receiving Session
    await adminPage.click('button:has-text("Release to Dock")');
    await adminPage.click('button:has-text("Release"):not(:has-text("Release to Dock"))');
    await adminPage.waitForSelector('button:has-text("Check In Delivery")');
    await adminPage.click('button:has-text("Check In Delivery")');
    await adminPage.fill('#checkin-form input >> nth=0', 'BlueDart');
    await adminPage.click('button[form="checkin-form"]');
    await adminPage.waitForSelector('button:has-text("Start Receiving Session")');

    await adminPage.click('button:has-text("Start Receiving Session")');
    await adminPage.selectOption('#start-rec-form select >> nth=0', rcvLocId);
    const [recStartRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().endsWith('/api/v1/receipts') && r.request().method() === 'POST'),
      adminPage.click('button[form="start-rec-form"]'),
    ]);
    assert.ok(recStartRes.ok(), `Start receiving failed (${recStartRes.status()})`);
    const recStartJson = await recStartRes.json();
    receiptId = recStartJson.data?.receipt?.id ?? recStartJson.receipt?.id ?? recStartJson.data?.id;
    assert.ok(receiptId, 'Expected receiptId');

    // Receiver records 10 accepted units & submits GRN; Admin completes GRN (non-self approval)
    const ctxRec = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const recPage = await ctxRec.newPage();
    attachListeners(recPage);
    await loginAs(recPage, 'receiver@ops.local');
    await recPage.goto(`${BASE}/inbound/receipts/${receiptId}`, { waitUntil: 'networkidle' });

    await recPage.click('button:has-text("Record Count")');
    await recPage.fill('#record-line-form input[type="number"] >> nth=0', '10');
    await recPage.fill('#record-line-form input[type="number"] >> nth=1', '10');
    const [recLineRes] = await Promise.all([
      recPage.waitForResponse((r) => r.url().includes('/lines') && r.request().method() === 'POST'),
      recPage.click('button[form="record-line-form"]'),
    ]);
    assert.ok(recLineRes.ok(), `Record receipt line failed (${recLineRes.status()})`);
    await recPage.waitForSelector('button:has-text("Complete GRN")');
    await recPage.click('button:has-text("Complete GRN")');
    await recPage.click('#complete-grn-form button[type="submit"]');
    await recPage.waitForSelector('text=/completed/i');
    await ctxRec.close();

    const rlRow = await db.query(`SELECT id, accepted_base_qty, putaway_handoff_status FROM receipt_lines WHERE receipt_id = $1`, [receiptId]);
    assert.equal(Number(rlRow.rows[0].accepted_base_qty), 10);
    assert.equal(rlRow.rows[0].putaway_handoff_status, 'awaiting_putaway');

    // =========================================================================
    // Stage 2: WH-05 Putaway -> WH-06 Inventory Balance (10 EA into 00-SRC)
    // =========================================================================
    await adminPage.goto(`${BASE}/putaway`, { waitUntil: 'networkidle' });
    await adminPage.click('button[role="tab"]:has-text("Awaiting Putaway")');
    await adminPage.selectOption('#wh05-filter-warehouse', wh1Id);
    await adminPage.waitForSelector(`tr:has-text("${skuCode}") button:has-text("Materialize")`);
    await adminPage.click(`tr:has-text("${skuCode}") button:has-text("Materialize")`);

    const [matPutRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().endsWith('/api/v1/putaway/tasks') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]:has-text("Create Putaway Task")'),
    ]);
    assert.ok(matPutRes.ok(), `Materialize putaway failed (${matPutRes.status()})`);
    const matPutJson = await matPutRes.json();
    putawayTaskId = matPutJson.data?.id ?? matPutJson.id;
    await adminPage.waitForURL(`**/putaway/tasks/${putawayTaskId}`);

    await adminPage.click('button:has-text("Claim")');
    await adminPage.waitForSelector('button:has-text("Start")');
    await adminPage.click('button:has-text("Start")');
    await adminPage.waitForSelector('button:has-text("Record Placement")');
    await adminPage.click('button:has-text("Record Placement")');
    await adminPage.selectOption('#place-location', srcLocId);
    await adminPage.fill('#place-qty', '10');
    const [placeRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/placements') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]:has-text("Submit Placement")'),
    ]);
    assert.ok(placeRes.ok(), `Submit placement failed (${placeRes.status()})`);
    await adminPage.waitForSelector('text=/completed/i');

    const balAfterPut = await db.query(
      `SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3 AND location_id=$4`,
      [wh1Id, clientId, productId, srcLocId],
    );
    assert.equal(Number(balAfterPut.rows[0].on_hand_qty_base), 10, 'Expected 10 EA on hand at 00-SRC after putaway');

    // =========================================================================
    // Stage 3: WH-08 Order Management (6 EA ordered, allocated, released)
    // =========================================================================
    await adminPage.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Create Order")');
    await adminPage.fill('#wh08-create-wh', wh1Id);
    await adminPage.fill('#wh08-create-client', clientId);
    await adminPage.fill('#wh08-create-ref', `QA05-ORD-${ts}`);
    await adminPage.fill('input[placeholder="Product UUID"]', productId);
    await adminPage.fill('input[placeholder="Qty"]', '6');
    const [ordRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/orders') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]:has-text("Create Order")'),
    ]);
    assert.ok(ordRes.ok(), `Create order failed (${ordRes.status()})`);
    const ordJson = await ordRes.json();
    orderId = ordJson.data?.order?.id ?? ordJson.order?.id;

    await adminPage.waitForSelector(`tr:has-text("QA05-ORD-${ts}") a.ops-link`);
    await adminPage.click(`tr:has-text("QA05-ORD-${ts}") a.ops-link`);
    await adminPage.waitForURL(`**/orders/${orderId}`);

    await adminPage.click('button:has-text("Confirm Order")');
    await adminPage.waitForSelector('button:has-text("Allocate Stock")');
    await adminPage.click('button:has-text("Allocate Stock")');
    await adminPage.waitForSelector('button:has-text("Release to Picking")');

    const balAfterAlloc = await db.query(
      `SELECT reserved_qty_base FROM inventory_balances WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3 AND location_id=$4`,
      [wh1Id, clientId, productId, srcLocId],
    );
    assert.equal(Number(balAfterAlloc.rows[0].reserved_qty_base), 6, 'Expected 6 EA reserved after allocation');

    await adminPage.click('button:has-text("Release to Picking")');
    await adminPage.waitForSelector('text=/released|picking/i');

    // Failure check: cannot materialize Pack Task before Picking is terminal
    const earlyPackStatus = await adminPage.evaluate(async (oid) => {
      const me = await (await fetch('/api/v1/auth/me', { credentials: 'include' })).json();
      const r = await fetch('/api/v1/packing/tasks/materialize', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrfToken ?? '' },
        body: JSON.stringify({ orderId: oid }),
      });
      return r.status;
    }, orderId);
    assert.ok(earlyPackStatus >= 400 && earlyPackStatus < 500, `Expected 4xx for packing before picking, got ${earlyPackStatus}`);

    // =========================================================================
    // Stage 4: WH-09 Picking (admin materializes; picker@ops.local picks 6 EA -> on_hand = 4)
    // =========================================================================
    await adminPage.goto(`${BASE}/picking`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Materialize Pick Task")');
    await adminPage.fill('form input[placeholder*="00000000"]', orderId);
    const [matPickRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/picking/tasks/materialize') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]'),
    ]);
    assert.ok(matPickRes.ok(), `Materialize pick task failed (${matPickRes.status()})`);
    const matPickJson = await matPickRes.json();
    pickTaskId = matPickJson.data?.id ?? matPickJson.id;

    const ctxPick = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pickPage = await ctxPick.newPage();
    attachListeners(pickPage);
    await loginAs(pickPage, 'picker@ops.local');
    await pickPage.goto(`${BASE}/picking/tasks/${pickTaskId}`, { waitUntil: 'networkidle' });

    await pickPage.click('button:has-text("Claim")');
    await pickPage.waitForSelector('button:has-text("Start")');
    await pickPage.click('button:has-text("Start")');
    await pickPage.waitForSelector('button:has-text("Confirm Pick")');
    await pickPage.click('button:has-text("Confirm Pick")');
    const [confPickRes] = await Promise.all([
      pickPage.waitForResponse((r) => r.url().includes('/confirm-pick') && r.request().method() === 'POST'),
      pickPage.click('form button[type="submit"]'),
    ]);
    if (!confPickRes.ok()) {
      throw new Error(`Confirm pick failed (${confPickRes.status()}): ${await confPickRes.text()}`);
    }
    await pickPage.waitForSelector('text=/completed/i');
    await ctxPick.close();

    const balAfterPick = await db.query(
      `SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3 AND location_id=$4`,
      [wh1Id, clientId, productId, srcLocId],
    );
    assert.equal(Number(balAfterPick.rows[0].on_hand_qty_base), 4, 'Expected 4 EA on hand after picking 6 EA');
    assert.equal(Number(balAfterPick.rows[0].reserved_qty_base), 0, 'Expected 0 EA reserved after picking');

    // =========================================================================
    // Stage 5 & 6: WH-10 Packing -> WH-11 Dispatch (no double deduction)
    // =========================================================================
    await adminPage.goto(`${BASE}/packing`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Materialize Pack Task")');
    await adminPage.fill('input[placeholder*="4444"]', orderId);
    const [matPackRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/packing/tasks/materialize') && r.request().method() === 'POST'),
      adminPage.click('button:has-text("Materialize Task")'),
    ]);
    assert.ok(matPackRes.ok());
    packTaskId = (await matPackRes.json()).data?.id;
    await adminPage.waitForURL(`**/packing/tasks/${packTaskId}`);

    await adminPage.click('button:has-text("Claim")');
    await adminPage.waitForSelector('button:has-text("Start Packing")');
    await adminPage.click('button:has-text("Start Packing")');
    await adminPage.waitForSelector('button:has-text("Create Package")');
    await adminPage.click('button:has-text("Create Package")');
    await adminPage.click('form button[type="submit"]:has-text("Create Package")');
    await adminPage.waitForSelector('button:has-text("Pack Item")');
    await adminPage.click('button:has-text("Pack Item")');
    await adminPage.fill('input[placeholder*="SKU"]', skuCode);
    await adminPage.fill('form input[type="number"]', '6');
    await adminPage.click('form button[type="submit"]:has-text("Confirm Pack")');
    await adminPage.waitForSelector('button:has-text("Seal Package")');
    await adminPage.click('button:has-text("Seal Package")');
    await adminPage.click('form button[type="submit"]:has-text("Seal")');
    await adminPage.waitForSelector('button:has-text("Complete Packing")');
    await adminPage.click('button:has-text("Complete Packing")');
    await adminPage.waitForSelector('text=/packed/i');

    const pkgRow = await db.query(`SELECT id, lpn_code FROM pack_packages WHERE task_id = $1`, [packTaskId]);
    const lpnCode = pkgRow.rows[0].lpn_code;

    await adminPage.goto(`${BASE}/dispatch`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Create Shipment")');
    await adminPage.fill('form input[placeholder="Order UUID..."]', orderId);
    const [shipRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/dispatch/shipments') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]:has-text("Create Shipment")'),
    ]);
    assert.ok(shipRes.ok());
    shipmentId = (await shipRes.json()).data?.id;
    await adminPage.waitForURL(`**/dispatch/shipments/${shipmentId}`);

    await adminPage.click('button:has-text("Start Loading")');
    await adminPage.waitForSelector('button:has-text("Verify LPN")');
    await adminPage.click('button:has-text("Verify LPN")');
    await adminPage.fill('form input', lpnCode);
    await adminPage.click('form button[type="submit"]:has-text("Confirm LPN Verification")');
    await adminPage.waitForSelector('text=/verified/i');
    await adminPage.click('button:has-text("Confirm Dispatch")');
    await adminPage.click('form button[type="submit"]:has-text("Submit Dispatch Confirmation")');
    await adminPage.waitForSelector('text=/dispatched/i');

    const balAfterDispatch = await db.query(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3 AND location_id=$4`,
      [wh1Id, clientId, productId, srcLocId],
    );
    assert.equal(Number(balAfterDispatch.rows[0].on_hand_qty_base), 4, 'Dispatch must not double-deduct inventory');

    // =========================================================================
    // Stage 7: WH-12 Returns & RMA (2 EA returned & restocked -> on_hand = 6)
    // =========================================================================
    await adminPage.goto(`${BASE}/returns`, { waitUntil: 'networkidle' });
    await adminPage.click('button:has-text("Create RMA")');
    await adminPage.selectOption('#create-rma-wh', wh1Id);
    await adminPage.selectOption('#create-rma-client', clientId);
    await adminPage.fill('#create-rma-order', orderId);
    await adminPage.fill('#create-rma-ship', shipmentId);
    await adminPage.selectOption('select[aria-label="Product"]', productId);
    await adminPage.fill('form input[type="number"]', '2');
    const [rmaRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/returns/rmas') && r.request().method() === 'POST'),
      adminPage.click('form button[type="submit"]:has-text("Create RMA")'),
    ]);
    assert.ok(rmaRes.ok());
    rmaId = (await rmaRes.json()).data?.id;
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

    // Manager approves high-risk restock_available (separation of duties)
    const ctxMgr = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mgrPage = await ctxMgr.newPage();
    attachListeners(mgrPage);
    await loginAs(mgrPage, 'manager@ops.local');
    await mgrPage.goto(`${BASE}/returns/rmas/${rmaId}`, { waitUntil: 'networkidle' });
    await mgrPage.click('button:has-text("Disposition")');
    await mgrPage.selectOption('#disp-action', 'restock_available');
    await mgrPage.selectOption('#disp-target-loc', srcLocId);
    const [dispRes] = await Promise.all([
      mgrPage.waitForResponse((r) => r.url().includes('/disposition') && r.request().method() === 'POST'),
      mgrPage.click('form button[type="submit"]:has-text("Confirm Disposition")'),
    ]);
    assert.ok(dispRes.ok(), `Restock disposition failed (${dispRes.status()})`);
    await ctxMgr.close();

    const balAfterRma = await db.query(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE warehouse_id=$1 AND client_id=$2 AND product_id=$3 AND location_id=$4`,
      [wh1Id, clientId, productId, srcLocId],
    );
    assert.equal(Number(balAfterRma.rows[0].on_hand_qty_base), 6, 'Expected 6 EA on hand after restock (+2)');

    // =========================================================================
    // Stage 8: WH-13 Storage Snapshot + WH-14 Reports Consistency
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
    const [snapRes] = await Promise.all([
      finPage.waitForResponse((r) => r.url().includes('/api/v1/billing/storage-snapshots') && r.request().method() === 'POST'),
      finPage.click('form button[type="submit"]:has-text("Capture Snapshot")'),
    ]);
    assert.ok(snapRes.ok(), `Storage snapshot failed (${snapRes.status()})`);
    await ctxFin.close();

    const snapRow = await db.query(
      `SELECT on_hand_qty_base FROM billing_storage_snapshots WHERE warehouse_id=$1 AND client_id=$2 ORDER BY created_at DESC LIMIT 1`,
      [wh1Id, clientId],
    );
    assert.equal(Number(snapRow.rows[0].on_hand_qty_base), 6, 'Expected storage snapshot on_hand_qty_base = 6');

    await adminPage.goto(`${BASE}/reports`, { waitUntil: 'networkidle' });
    await adminPage.selectOption('#wh14-warehouse', wh1Id);
    await adminPage.click('button:has-text("Inventory Health & Occupancy")');

    assert.equal(pageErrors.length, 0, `Page errors detected: ${pageErrors.join(' | ')}`);
    assert.equal(serverErrors.length, 0, `5xx responses detected: ${serverErrors.join(' | ')}`);
    assert.equal(notFoundErrors.length, 0, `404 responses detected: ${notFoundErrors.join(' | ')}`);

    console.log('QA05 Cross-Module Lifecycle E2E PASSED:', {
      wh1Code,
      clientCode,
      inboundId,
      receiptId,
      putawayTaskId,
      orderId,
      pickTaskId,
      packTaskId,
      shipmentId,
      rmaId,
      finalOnHandQty: 6,
      pageErrors: 0,
      serverErrors: 0,
      notFoundErrors: 0,
    });
  } finally {
    await browser.close();
    try {
      if (clientId) {
        await db.query(`DELETE FROM billing_storage_snapshots WHERE client_id = $1`, [clientId]).catch(() => {});
      }
      if (rmaId) {
        await db.query(`DELETE FROM return_dispositions WHERE rma_id = $1`, [rmaId]).catch(() => {});
        await db.query(`DELETE FROM return_inspections WHERE rma_id = $1`, [rmaId]).catch(() => {});
        await db.query(`DELETE FROM return_receipts WHERE rma_id = $1`, [rmaId]).catch(() => {});
        await db.query(`DELETE FROM return_rma_lines WHERE rma_id = $1`, [rmaId]).catch(() => {});
        await db.query(`DELETE FROM return_rmas WHERE id = $1`, [rmaId]).catch(() => {});
      }
      if (shipmentId) {
        await db.query(`DELETE FROM dispatch_packages WHERE shipment_id = $1`, [shipmentId]).catch(() => {});
        await db.query(`DELETE FROM shipments WHERE id = $1`, [shipmentId]).catch(() => {});
      }
      if (packTaskId) {
        await db.query(`DELETE FROM pack_package_items WHERE task_id = $1`, [packTaskId]).catch(() => {});
        await db.query(`DELETE FROM pack_packages WHERE task_id = $1`, [packTaskId]).catch(() => {});
        await db.query(`DELETE FROM pack_task_lines WHERE task_id = $1`, [packTaskId]).catch(() => {});
        await db.query(`DELETE FROM pack_tasks WHERE id = $1`, [packTaskId]).catch(() => {});
      }
      if (pickTaskId) {
        await db.query(`DELETE FROM pick_executions WHERE task_id = $1`, [pickTaskId]).catch(() => {});
        await db.query(`DELETE FROM pick_task_lines WHERE task_id = $1`, [pickTaskId]).catch(() => {});
        await db.query(`DELETE FROM pick_tasks WHERE id = $1`, [pickTaskId]).catch(() => {});
      }
      if (orderId) {
        await db.query(`DELETE FROM order_allocations WHERE order_id = $1`, [orderId]).catch(() => {});
        await db.query(`DELETE FROM outbound_order_lines WHERE order_id = $1`, [orderId]).catch(() => {});
        await db.query(`DELETE FROM outbound_orders WHERE id = $1`, [orderId]).catch(() => {});
      }
      if (putawayTaskId) {
        await db.query(`DELETE FROM putaway_placements WHERE task_id = $1`, [putawayTaskId]).catch(() => {});
        await db.query(`DELETE FROM putaway_tasks WHERE id = $1`, [putawayTaskId]).catch(() => {});
      }
      if (receiptId) {
        await db.query(`DELETE FROM receipt_lines WHERE receipt_id = $1`, [receiptId]).catch(() => {});
        await db.query(`DELETE FROM receipts WHERE id = $1`, [receiptId]).catch(() => {});
      }
      if (inboundId) {
        await db.query(`DELETE FROM inbound_order_lines WHERE inbound_order_id = $1`, [inboundId]).catch(() => {});
        await db.query(`DELETE FROM inbound_orders WHERE id = $1`, [inboundId]).catch(() => {});
      }
      if (clientId) {
        await db.query(`DELETE FROM inventory_ledger_entries WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM inventory_balances WHERE client_id = $1`, [clientId]).catch(() => {});
        await db.query(`DELETE FROM product_uoms WHERE product_id = $1`, [productId]).catch(() => {});
        await db.query(`DELETE FROM products WHERE client_id = $1`, [clientId]).catch(() => {});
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
    } finally {
      await db.end();
    }
  }
}

main().catch((err) => {
  console.error('QA05 E2E FAILED:', err);
  process.exit(1);
});
