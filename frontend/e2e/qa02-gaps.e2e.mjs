/* global Buffer, console, process */
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const BASE = 'http://localhost:5173';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function main() {
  const ts = Date.now().toString(36).toUpperCase();
  const whCode = `QA02G-WH-${ts}`;
  const clCode = `QA02G-CL-${ts}`;
  const cntNum = `CNT-QA02G-${ts}`;
  const csvSku1 = `QA02-CSV1-${ts}`;
  const csvSku2 = `QA02-CSV2-${ts}`;

  let createdWhId = null;
  let createdClientId = null;

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const pageErrors = [];
  const serverErrors = [];

  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.url().includes('/api/') && res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[type="email"]', 'admin@ops.local');
    await page.fill('input[type="password"]', 'OpsDev@2026!');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.endsWith('/login'));

    // =========================================================================
    // 1. WH-01: Create Warehouse/Zone/Location + Block Location + Reload Check
    // =========================================================================
    await page.goto(`${BASE}/warehouses`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Create Warehouse")');
    await page.fill('#wh-code', whCode);
    await page.fill('#wh-name', `QA02 Gap Warehouse ${ts}`);
    await page.fill('#wh-addr', 'Plot 101');
    await page.fill('#wh-city', 'Bengaluru');
    await page.fill('#wh-state', 'Karnataka');
    await page.fill('#wh-pin', '560058');
    const [whRes] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/warehouses') && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Warehouse")').click(),
    ]);
    assert.equal(whRes.status(), 201);
    createdWhId = (await whRes.json()).data.id;

    await page.goto(`${BASE}/warehouses/${createdWhId}`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Add Zone")');
    await page.fill('#z-code', 'Z01');
    await page.fill('#z-name', 'QA02 Gap Zone');
    const [zRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/warehouses/${createdWhId}/zones`) && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Zone")').click(),
    ]);
    assert.equal(zRes.status(), 201);

    await page.click('button:has-text("Add Location")');
    await page.selectOption('#l-level', 'floor_bay');
    await page.fill('#l-code', 'Z01-BAY-01');
    const [lRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/warehouses/${createdWhId}/locations`) && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Location")').click(),
    ]);
    assert.equal(lRes.status(), 201);

    // Block Location via row DropdownMenu & verify persistence across reload
    await page.click('button[aria-label="Actions for Z01-BAY-01"]');
    await page.click('button[role="menuitem"]:has-text("Block Location")');
    const [blockRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/status') && r.request().method() === 'POST'),
      page.locator('button:has-text("Confirm")').click(),
    ]);
    assert.equal(blockRes.status(), 200);

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('text=blocked');
    console.log(`WH-01 Gap PASSED (${whCode} / Z01-BAY-01 -> blocked persisted)`);

    // =========================================================================
    // 2. WH-02: Create Client/Contract + Add Rate Rule + Submit + Reload Check
    // =========================================================================
    await page.goto(`${BASE}/clients`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Create Client")');
    await page.fill('#c-code', clCode);
    await page.fill('#c-display', `QA02 Gap Client ${ts}`);
    await page.fill('#c-legal', `QA02 Gap Client ${ts} Pvt Ltd`);
    await page.fill('#c-email', `qa02g-${ts.toLowerCase()}@client.in`);
    await page.fill('#c-addr', 'Bengaluru');
    const [clRes] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/clients') && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Client")').click(),
    ]);
    assert.equal(clRes.status(), 201);
    createdClientId = (await clRes.json()).data.id;

    await page.goto(`${BASE}/clients/${createdClientId}`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Allocate Warehouse")');
    await page.selectOption('#al-wh', createdWhId);
    const [alRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/clients/${createdClientId}/allocations`) && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Save Allocation")').click(),
    ]);
    assert.equal(alRes.status(), 201);

    await page.click('button:has-text("New Contract")');
    await page.selectOption('#cnt-wh', createdWhId);
    await page.fill('#cnt-num', cntNum);
    await page.fill('#cnt-eff', '2026-11-27');
    await page.fill('#cnt-act', 'pallet_storage');
    await page.fill('#cnt-rate', '25');
    const [cntRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/clients/${createdClientId}/contracts`) && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Draft")').click(),
    ]);
    assert.equal(cntRes.status(), 201);

    // Add Rate Rule via row DropdownMenu
    await page.click(`button[aria-label="Actions for ${cntNum}"]`);
    await page.click('button[role="menuitem"]:has-text("Add Rate Rule")');
    await page.fill('#rr-act', 'inbound_unloading');
    await page.fill('#rr-amt', '15');
    const [rrRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/rules') && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]').click(),
    ]);
    assert.equal(rrRes.status(), 201);

    // Submit for Approval & verify persistence across reload
    await page.click(`button[aria-label="Actions for ${cntNum}"]`);
    await page.click('button[role="menuitem"]:has-text("Submit for Approval")');
    await page.waitForSelector('text=pending_approval');

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('text=pending_approval');
    console.log(`WH-02 Gap PASSED (${cntNum} -> rate rule added + pending_approval persisted)`);

    // =========================================================================
    // 3. WH-03: ProductImportDrawer CSV Bulk Import (Invalid + Valid + Reload)
    // =========================================================================
    await page.goto(`${BASE}/products`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Import CSV")');
    await page.selectOption('#import-client', createdClientId);

    // 3a. Invalid CSV (missing name) -> Validation Errors + Commit disabled
    const badCsv = `skuCode,name,baseUom\n${csvSku1},,unit\n`;
    await page.setInputFiles('#import-csv-file', {
      name: 'bad.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(badCsv, 'utf8'),
    });
    await page.click('button:has-text("Preview Import")');
    await page.waitForSelector('text=/Validation Errors/');
    assert.equal(await page.locator('button:has-text("Commit Import")').isDisabled(), true);

    // 3b. Valid CSV -> Preview -> Commit Import -> Persist after reload
    const goodCsv =
      `skuCode,name,baseUom,barcodeValue,barcodeType\n` +
      `${csvSku1},QA02 CSV Product 1,unit,890111${Date.now().toString().slice(-6)},CODE128\n` +
      `${csvSku2},QA02 CSV Product 2,kg,890222${Date.now().toString().slice(-6)},CODE128\n`;
    await page.setInputFiles('#import-csv-file', {
      name: 'good.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(goodCsv, 'utf8'),
    });
    await page.waitForSelector('text=good.csv');
    const [previewRes] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/products/import/preview') && r.request().method() === 'POST'),
      page.click('button:has-text("Preview Import")'),
    ]);
    const previewJson = await previewRes.json();
    assert.equal(
      previewJson.data.eligibleForCommit,
      true,
      `Preview not eligibleForCommit: ${JSON.stringify(previewJson.data.errors)}`,
    );
    await page.waitForSelector('text=Valid: 2');
    const [commitRes] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/products/import/commit') && r.request().method() === 'POST'),
      page.click('button:has-text("Commit Import")'),
    ]);
    assert.ok(commitRes.status() === 200 || commitRes.status() === 201);
    await page.waitForSelector('text=Import Committed');

    await page.reload({ waitUntil: 'networkidle' });
    await page.fill('input[placeholder*="Search"]', csvSku1);
    await page.waitForSelector(`text=${csvSku1}`);
    console.log(`WH-03 CSV Import PASSED (${csvSku1}, ${csvSku2})`);

    await ctx.close();
    assert.deepEqual(pageErrors, [], `Unexpected pageErrors: ${pageErrors.join('; ')}`);
    assert.deepEqual(serverErrors, [], `Unexpected 5xx responses: ${serverErrors.join('; ')}`);
    console.log('WMS-QA02 Targeted Gaps E2E PASSED (0 pageErrors; 0 5xx)');
  } finally {
    if (createdClientId || createdWhId) {
      const { default: pg } = await import('pg');
      const dbUrl = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/wms_dev';
      const c = new pg.Client({ connectionString: dbUrl });
      await c.connect().catch(() => {});
      if (createdClientId) {
        await c.query('DELETE FROM product_barcodes WHERE product_id IN (SELECT id FROM products WHERE client_id = $1)', [createdClientId]).catch(() => {});
        await c.query('DELETE FROM product_uoms WHERE product_id IN (SELECT id FROM products WHERE client_id = $1)', [createdClientId]).catch(() => {});
        await c.query('DELETE FROM products WHERE client_id = $1', [createdClientId]).catch(() => {});
        await c.query('DELETE FROM rate_card_rules WHERE contract_id IN (SELECT id FROM client_contracts WHERE client_id = $1)', [createdClientId]).catch(() => {});
        await c.query('DELETE FROM client_contracts WHERE client_id = $1', [createdClientId]).catch(() => {});
        await c.query('DELETE FROM client_warehouse_allocations WHERE client_id = $1', [createdClientId]).catch(() => {});
        await c.query('DELETE FROM clients WHERE id = $1', [createdClientId]).catch(() => {});
      }
      if (createdWhId) {
        await c.query('DELETE FROM locations WHERE warehouse_id = $1', [createdWhId]).catch(() => {});
        await c.query('DELETE FROM zones WHERE warehouse_id = $1', [createdWhId]).catch(() => {});
        await c.query('DELETE FROM warehouses WHERE id = $1', [createdWhId]).catch(() => {});
      }
      await c.end().catch(() => {});
    }
    await browser.close();
  }
}

main().catch((err) => {
  console.error('WMS-QA02 Gaps E2E FAILED:', err);
  process.exit(1);
});
