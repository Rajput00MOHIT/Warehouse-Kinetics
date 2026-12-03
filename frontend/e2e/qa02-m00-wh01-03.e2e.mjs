/* global console, process */
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const BASE = 'http://localhost:5173';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function main() {
  const ts = Date.now().toString(36).toUpperCase();
  const whCode = `QA02-WH-${ts}`;
  const clCode = `QA02-CL-${ts}`;
  const cntNum = `CNT-QA02-${ts}`;
  const skuCode = `QA02-SKU-${ts}`;
  const barcodeVal = `890${Date.now().toString().slice(-10)}`;

  let createdWhId = null;
  let createdClientId = null;
  let createdProductId = null;

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const pageErrors = [];
  const serverErrors = [];

  try {
    // =========================================================================
    // 1. Module 00 — Authentication, Session Persistence, Logout & Role Scope
    // =========================================================================
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.url().includes('/api/') && res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    // Unauthenticated redirect
    await page.goto(`${BASE}/warehouses`, { waitUntil: 'networkidle' });
    assert.ok(page.url().endsWith('/login'), `Expected /login redirect, got ${page.url()}`);

    // Invalid credentials
    await page.fill('input[type="email"]', 'admin@ops.local');
    await page.fill('input[type="password"]', 'WrongPassword!');
    await page.click('button[type="submit"]');
    await page.waitForSelector('text=/invalid|credentials|incorrect|failed/i');

    // Valid login as admin@ops.local
    await page.fill('input[type="email"]', 'admin@ops.local');
    await page.fill('input[type="password"]', 'OpsDev@2026!');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.endsWith('/login'));
    await page.waitForLoadState('networkidle');

    // Session persistence across reload
    await page.reload({ waitUntil: 'networkidle' });
    assert.ok(!page.url().endsWith('/login'), 'Session should persist after page reload');

    // No raw token in URL
    assert.ok(!page.url().includes('token='), 'URL must not expose session tokens');

    // =========================================================================
    // 2. WH-01 — Warehouse & Location Setup (Create, Duplicate 409, Zone, Loc, Reload)
    // =========================================================================
    await page.goto(`${BASE}/warehouses`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Create Warehouse")');
    await page.fill('#wh-code', whCode);
    await page.fill('#wh-name', `QA02 Test Warehouse ${ts}`);
    await page.fill('#wh-addr', 'Plot 100, QA Industrial Park');
    await page.fill('#wh-city', 'Bengaluru');
    await page.fill('#wh-state', 'Karnataka');
    await page.fill('#wh-pin', '560058');

    const [whCreateRes] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/warehouses') && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Warehouse")').click(),
    ]);
    assert.equal(whCreateRes.status(), 201, `Expected 201 creating warehouse, got ${whCreateRes.status()}`);
    createdWhId = (await whCreateRes.json()).data.id;

    // Search & open warehouse detail
    await page.fill('input[placeholder*="Search"]', whCode);
    await page.waitForSelector(`text=${whCode}`);
    await page.click(`text=${whCode}`);
    await page.waitForURL(`**/warehouses/${createdWhId}`);
    await page.waitForLoadState('networkidle');

    // Reload persistence check
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector(`text=${whCode}`);

    // Create Zone Z01
    await page.click('button:has-text("Add Zone")');
    await page.fill('#z-code', 'Z01');
    await page.fill('#z-name', 'QA02 Ambient Zone');
    const [zoneRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/warehouses/${createdWhId}/zones`) && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Zone")').click(),
    ]);
    assert.equal(zoneRes.status(), 201);

    // Create Location Z01-BAY-01 (floor_bay root location)
    await page.click('button:has-text("Add Location")');
    await page.selectOption('#l-level', 'floor_bay');
    await page.fill('#l-code', 'Z01-BAY-01');
    const [locRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/warehouses/${createdWhId}/locations`) && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Location")').click(),
    ]);
    assert.equal(locRes.status(), 201);

    // Duplicate location rejected with 409
    await page.click('button:has-text("Add Location")');
    await page.selectOption('#l-level', 'floor_bay');
    await page.fill('#l-code', 'Z01-BAY-01');
    const [dupLocRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/warehouses/${createdWhId}/locations`) && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Location")').click(),
    ]);
    assert.equal(dupLocRes.status(), 409);
    await page.keyboard.press('Escape');

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('text=Z01-BAY-01');
    console.log(`WH-01 PASSED (${whCode} / Z01 / Z01-BAY-01)`);

    // =========================================================================
    // 3. WH-02 — Client & Contract Setup (Client, Allocation, Draft Contract, Reload)
    // =========================================================================
    await page.goto(`${BASE}/clients`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Create Client")');
    await page.fill('#c-code', clCode);
    await page.fill('#c-display', `QA02 Client ${ts}`);
    await page.fill('#c-legal', `QA02 Client ${ts} Pvt Ltd`);
    await page.fill('#c-email', `qa02-${ts.toLowerCase()}@client.in`);
    await page.fill('#c-addr', 'Bengaluru, Karnataka');

    const [clCreateRes] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/clients') && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Client")').click(),
    ]);
    assert.equal(clCreateRes.status(), 201);
    createdClientId = (await clCreateRes.json()).data.id;

    await page.fill('input[placeholder*="Search"]', clCode);
    await page.waitForSelector(`text=${clCode}`);
    await page.click(`text=${clCode}`);
    await page.waitForURL(`**/clients/${createdClientId}`);
    await page.waitForLoadState('networkidle');

    // Allocate created warehouse to client
    await page.click('button:has-text("Allocate Warehouse")');
    await page.selectOption('#al-wh', createdWhId);
    const [allocRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/clients/${createdClientId}/allocations`) && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Save Allocation")').click(),
    ]);
    assert.equal(allocRes.status(), 201);

    // Create Draft Contract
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

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector(`text=${cntNum}`);
    console.log(`WH-02 PASSED (${clCode} / ${cntNum})`);

    // =========================================================================
    // 4. WH-03 — Product & SKU Master (Create, Barcode, Search, Detail, Reload)
    // =========================================================================
    await page.goto(`${BASE}/products`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Create Product")');
    await page.selectOption('#p-client', createdClientId);
    await page.fill('#p-sku', skuCode);
    await page.fill('#p-name', `QA02 Test SKU ${ts}`);
    await page.fill('#p-bc-val', barcodeVal);
    const [prodRes] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/products') && r.request().method() === 'POST'),
      page.locator('form button[type="submit"]:has-text("Create Product")').click(),
    ]);
    assert.equal(prodRes.status(), 201);
    createdProductId = (await prodRes.json()).data.id;

    // Search by barcode
    await page.fill('input[placeholder*="Search"]', barcodeVal);
    await page.waitForSelector(`text=${skuCode}`);
    await page.click(`text=${skuCode}`);
    await page.waitForURL(`**/products/${createdProductId}`);
    await page.waitForLoadState('networkidle');

    await page.reload({ waitUntil: 'networkidle' });
    await page.click('button[role="tab"]:has-text("Barcodes")');
    await page.waitForSelector(`text=${barcodeVal}`);
    console.log(`WH-03 PASSED (${skuCode} / ${barcodeVal})`);

    // =========================================================================
    // 5. Logout & Scoped Role Denial Check
    // =========================================================================
    await page.click('button[aria-label="Sign out"]');
    await page.waitForURL('**/login');
    await page.goto(`${BASE}/warehouses`, { waitUntil: 'networkidle' });
    assert.ok(page.url().endsWith('/login'), 'Protected route must redirect to /login after logout');

    // receiving_operator cannot access /clients
    await page.fill('input[type="email"]', 'receiver@ops.local');
    await page.fill('input[type="password"]', 'OpsDev@2026!');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.endsWith('/login'));
    await page.goto(`${BASE}/clients`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=/access denied|not authorized|restricted/i');

    // receiving_operator cannot access unauthorized warehouse
    await page.goto(`${BASE}/warehouses/${createdWhId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=/access denied|not authorized|restricted/i');
    await ctx.close();

    assert.deepEqual(pageErrors, [], `Unexpected pageErrors: ${pageErrors.join('; ')}`);
    assert.deepEqual(serverErrors, [], `Unexpected 5xx responses: ${serverErrors.join('; ')}`);
    console.log('WMS-QA02 Live Browser E2E PASSED (Module 00 + WH01-WH03; 0 pageErrors; 0 5xx)');
  } finally {
    // Cleanup temporary QA02-* records directly via pg if created
    if (createdProductId || createdClientId || createdWhId) {
      const { default: pg } = await import('pg');
      const dbUrl = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/wms_dev';
      const c = new pg.Client({ connectionString: dbUrl });
      await c.connect().catch(() => {});
      if (createdProductId) {
        await c.query('DELETE FROM product_barcodes WHERE product_id = $1', [createdProductId]).catch(() => {});
        await c.query('DELETE FROM product_uoms WHERE product_id = $1', [createdProductId]).catch(() => {});
        await c.query('DELETE FROM products WHERE id = $1', [createdProductId]).catch(() => {});
      }
      if (createdClientId) {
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
  console.error('WMS-QA02 E2E FAILED:', err);
  process.exit(1);
});
