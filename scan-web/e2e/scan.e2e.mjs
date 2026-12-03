/* global document, console, process, fetch */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE_URL = 'http://localhost:5174';
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SCREENSHOT_DIR =
  '/Users/webkorps/.gemini/antigravity/brain/844bd35b-e767-40da-a354-bff9a5cecb2f/scratch/scan-e2e';

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const pageErrors = [];
  const serverErrors = [];

  try {
    // 1. Mobile 360px: unauthenticated redirect, invalid login, finance_manager denial
    const ctx1 = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const page1 = await ctx1.newPage();
    page1.on('pageerror', (err) => pageErrors.push(err.message));
    page1.on('response', (res) => {
      if (res.url().includes('/api/') && res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page1.goto(BASE_URL, { waitUntil: 'networkidle' });
    assert.ok(page1.url().endsWith('/login'), `Expected /login redirect, got ${page1.url()}`);

    const overflowLogin = await page1.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(overflowLogin, false, 'Login page overflowed at 360px');

    await page1.screenshot({ path: path.join(SCREENSHOT_DIR, 'scan-login-360.png') });

    // Invalid password
    await page1.fill('#scan-email', 'receiver@ops.local');
    await page1.fill('#scan-password', 'WrongPass!');
    await page1.click('button[type="submit"]');
    await page1.waitForSelector('text=/invalid|credentials|incorrect|failed/i');

    // finance_manager denied
    await page1.fill('#scan-email', 'finance@ops.local');
    await page1.fill('#scan-password', 'OpsDev@2026!');
    await page1.click('button[type="submit"]');
    await page1.waitForSelector('text=Operator Access Denied');
    await page1.click('button:has-text("Sign Out")');
    await page1.waitForURL('**/login');

    // 2. receiving_operator at 360px: Hub, /receiving, /putaway, /picking denied
    await page1.fill('#scan-email', 'receiver@ops.local');
    await page1.fill('#scan-password', 'OpsDev@2026!');
    await page1.click('button[type="submit"]');
    await page1.waitForSelector('text=Receiving Scan');
    assert.equal(await page1.locator('text=Putaway Scan').isVisible(), true);
    assert.equal(await page1.locator('text=Picking Scan').count(), 0);
    assert.equal(await page1.locator('text=Packing Scan').count(), 0);

    const overflowHub360 = await page1.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(overflowHub360, false, 'ScanHub overflowed at 360px');

    await page1.click('text=Receiving Scan');
    await page1.waitForURL('**/receiving');
    await page1.waitForLoadState('networkidle');
    await page1.click('button[aria-label="Back to scan hub"]');
    await page1.waitForURL(`${BASE_URL}/`);

    await page1.click('text=Putaway Scan');
    await page1.waitForURL('**/putaway');
    await page1.waitForLoadState('networkidle');

    // Direct navigation to /picking blocked for receiving_operator
    await page1.goto(`${BASE_URL}/picking`, { waitUntil: 'networkidle' });
    await page1.waitForSelector('text=Operator Access Denied');
    await ctx1.close();

    // 3. picking_operator at 430px: Hub, /picking, /packing
    const ctx2 = await browser.newContext({ viewport: { width: 430, height: 932 } });
    const page2 = await ctx2.newPage();
    page2.on('pageerror', (err) => pageErrors.push(err.message));
    page2.on('response', (res) => {
      if (res.url().includes('/api/') && res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page2.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page2.fill('#scan-email', 'picker@ops.local');
    await page2.fill('#scan-password', 'OpsDev@2026!');
    await page2.click('button[type="submit"]');
    await page2.waitForSelector('text=Picking Scan');
    assert.equal(await page2.locator('text=Putaway Scan').isVisible(), true);
    assert.equal(await page2.locator('text=Packing Scan').isVisible(), true);
    assert.equal(await page2.locator('text=Receiving Scan').count(), 0);

    const overflowHub430 = await page2.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(overflowHub430, false, 'ScanHub overflowed at 430px');

    await page2.screenshot({ path: path.join(SCREENSHOT_DIR, 'scan-hub-430.png') });

    await page2.click('text=Picking Scan');
    await page2.waitForURL('**/picking');
    await page2.waitForLoadState('networkidle');

    await page2.click('button[aria-label="Back to scan hub"]');
    await page2.waitForURL(`${BASE_URL}/`);
    await page2.click('text=Packing Scan');
    await page2.waitForURL('**/packing');
    await page2.waitForLoadState('networkidle');

    // Sign out clears session and redirects to /login
    await page2.click('button[aria-label="Sign out"]');
    await page2.waitForURL('**/login');
    await ctx2.close();

    // 4. warehouse_admin sees all 4 workflows + SCAN-F03 live Enter scan & WH-03 -> WH-10 pack-item
    const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page3 = await ctx3.newPage();
    page3.on('pageerror', (err) => pageErrors.push(err.message));
    page3.on('response', (res) => {
      if (res.url().includes('/api/') && res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page3.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page3.fill('#scan-email', 'admin@ops.local');
    await page3.fill('#scan-password', 'OpsDev@2026!');
    await page3.click('button[type="submit"]');
    await page3.waitForSelector('text=Receiving Scan');
    assert.equal(await page3.locator('text=Putaway Scan').isVisible(), true);
    assert.equal(await page3.locator('text=Picking Scan').isVisible(), true);
    assert.equal(await page3.locator('text=Packing Scan').isVisible(), true);

    // Prepare controlled temporary barcode fixture on the first active pack task visible on page 1
    const cookies = await ctx3.cookies();
    const sessionCookie = cookies.find((c) => c.name === 'ops_session');
    assert.ok(sessionCookie, 'Expected ops_session cookie after login');
    const meRes = await fetch(`${BASE_URL}/api/v1/auth/me`, {
      headers: { Cookie: `ops_session=${sessionCookie.value}` },
    });
    const csrfToken = (await meRes.json()).data.csrfToken;

    const listRes = await fetch(`${BASE_URL}/api/v1/packing/tasks?page=1&pageSize=25`, {
      headers: { Cookie: `ops_session=${sessionCookie.value}` },
    });
    const activeTasks = (await listRes.json()).data.items.filter(
      (t) => t.status === 'in_progress' || t.status === 'pending' || t.status === 'assigned',
    );
    assert.ok(activeTasks.length > 0, 'Expected at least one active pack task on page 1');

    let packTask = null;
    let packLine = null;
    for (const candidate of activeTasks) {
      const detailRes = await fetch(`${BASE_URL}/api/v1/packing/tasks/${candidate.id}`, {
        headers: { Cookie: `ops_session=${sessionCookie.value}` },
      });
      const detail = (await detailRes.json()).data;
      const openLine = (detail.lines || []).find((l) => l.pickedBaseQty - l.packedBaseQty > 0);
      if (openLine) {
        packTask = detail;
        packLine = openLine;
        break;
      }
    }
    assert.ok(packTask && packLine, 'Expected an active pack task with remaining line quantity');

    const packTaskId = packTask.id;
    const packProductId = packLine.productId;
    const tempBarcode = `E2E-F03-${Date.now()}`;
    let createdBarcodeId = null;

    const addBcRes = await fetch(`${BASE_URL}/api/v1/products/${packProductId}/barcodes`, {
      method: 'POST',
      headers: {
        Cookie: `ops_session=${sessionCookie.value}`,
        'x-csrf-token': csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        uomCode: packLine.baseUom || 'unit',
        barcodeValue: tempBarcode,
        barcodeType: 'CODE128',
        isPrimary: false,
      }),
    });
    assert.equal(addBcRes.status, 201, `Expected 201 adding temp barcode, got ${addBcRes.status}`);
    createdBarcodeId = (await addBcRes.json()).data.id;

    try {
      await page3.click('text=Packing Scan');
      await page3.waitForURL('**/packing');
      await page3.waitForSelector(`text=${packTask.taskNumber}`);

      // Open the specific pack task card
      const taskCard = page3.locator('.scan-task-card', { hasText: packTask.taskNumber });
      await taskCard.locator('button:has-text("Open Pack Task")').click();
      await page3.waitForSelector('text=Order');

      // Claim & Start / Start Pack if not yet in_progress
      const claimBtn = page3.locator('button:has-text("Claim & Start"), button:has-text("Start Pack")');
      if (await claimBtn.isVisible()) {
        await claimBtn.click();
        await page3.waitForTimeout(400);
      }

      // Create carton if none is open yet
      const createCartonBtn = page3.locator('button:has-text("Create Carton")');
      if (await createCartonBtn.isVisible()) {
        await createCartonBtn.click();
      }
      await page3.waitForSelector('#pack-barcode-scan');

      // 4a. Unknown barcode via keyboard Enter -> inline error + input cleared & reusable
      const scanInput = page3.locator('#pack-barcode-scan');
      await scanInput.fill('UNKNOWN-F03-999');
      const [unknownLookupRes] = await Promise.all([
        page3.waitForResponse((r) => r.url().includes('/api/v1/products/lookup/barcode')),
        scanInput.press('Enter'),
      ]);
      assert.equal(unknownLookupRes.status(), 200);
      await page3.waitForSelector('text=Barcode "UNKNOWN-F03-999" not found.');
      assert.equal(await scanInput.inputValue(), '', 'Scan input should clear after Enter submit');

      // 4b. Valid barcode via keyboard Enter -> WH-03 lookup -> Pack into LPN -> WH-10 pack-item
      await scanInput.fill(tempBarcode);
      const [validLookupRes] = await Promise.all([
        page3.waitForResponse((r) => r.url().includes('/api/v1/products/lookup/barcode')),
        scanInput.press('Enter'),
      ]);
      assert.equal(validLookupRes.status(), 200);
      const validLookupJson = await validLookupRes.json();
      assert.equal(validLookupJson.data.resolution, 'exact');
      await page3.waitForSelector('#pack-qty');
      await page3.fill('#pack-qty', '1');

      const packBtn = page3.locator('button:has-text("Pack into ")');
      const [packItemRes] = await Promise.all([
        page3.waitForResponse((r) => r.url().includes(`/api/v1/packing/tasks/${packTaskId}/pack-item`)),
        packBtn.click(),
      ]);
      assert.ok(
        packItemRes.status() === 200 || packItemRes.status() === 201,
        `Expected 200/201 from pack-item, got ${packItemRes.status()}`,
      );
      await page3.waitForSelector('text=/Packed 1 .* into LPN-/');
      await page3.screenshot({ path: path.join(SCREENSHOT_DIR, 'scan-packing-f03-390.png') });
    } finally {
      if (createdBarcodeId) {
        await fetch(`${BASE_URL}/api/v1/products/${packProductId}/barcodes/${createdBarcodeId}`, {
          method: 'DELETE',
          headers: {
            Cookie: `ops_session=${sessionCookie.value}`,
            'x-csrf-token': csrfToken,
          },
        }).catch(() => {});
      }
      await ctx3.close();
    }

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(serverErrors, [], `Unexpected 5xx responses: ${serverErrors.join('; ')}`);

    console.log('SCAN-F02 Browser E2E PASSED (360px, 390px, 430px viewports; 0 pageErrors; 0 5xx)');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error('SCAN-F02 Browser E2E FAILED:', err);
  process.exit(1);
});
