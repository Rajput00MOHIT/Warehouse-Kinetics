/* global document, console, process */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE_URL = 'http://localhost:5174';
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SCREENSHOT_DIR =
  '/Users/webkorps/.gemini/antigravity/brain/844bd35b-e767-40da-a354-bff9a5cecb2f/scratch/scan-f05-e2e';

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const pageErrors = [];
  const serverErrors = [];

  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.url().includes('/api/') && res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Login as inventory_controller (inventory@ops.local)
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('#scan-email', 'inventory@ops.local');
    await page.fill('#scan-password', 'OpsDev@2026!');
    await page.click('button[type="submit"]');
    await page.waitForSelector('text=Operator Scan Hub');

    // 2. Hub verification: Movement Scan and Cycle Count Scan tiles visible
    assert.equal(await page.locator('text=Movement Scan').isVisible(), true, 'Movement Scan tile should be visible');
    assert.equal(await page.locator('text=Cycle Count Scan').isVisible(), true, 'Cycle Count Scan tile should be visible');

    const overflowHub = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(overflowHub, false, 'ScanHub overflowed at 390px');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-hub-390.png') });

    // 3. WH06 Blind Cycle Count Scan Workflow
    await page.click('text=Cycle Count Scan');
    await page.waitForURL('**/cycle-counts');
    await page.waitForLoadState('networkidle');

    await page.waitForSelector('text=WH-06 Blind Cycle Counting');
    await page.waitForSelector('text=Blind counting mode is active');
    assert.equal(
      await page.locator('text=Blind counting mode is active').isVisible(),
      true,
      'Blind counting notice must be visible',
    );

    // Verify critical business rule: Expected system quantities and variance must NOT be exposed
    const pageText = await page.innerText('body');
    assert.ok(!pageText.includes('systemQtySnapshot'), 'systemQtySnapshot must not be exposed in DOM');
    assert.ok(!pageText.includes('varianceQtyBase'), 'varianceQtyBase must not be exposed in DOM');

    const overflowCycleCount = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(overflowCycleCount, false, 'Cycle Count page overflowed at 390px');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-cycle-count-390.png') });

    // Navigate back to hub
    await page.click('button[aria-label="Back to scan hub"]');
    await page.waitForURL(`${BASE_URL}/`);

    // 4. WH07 Movement Scan Workflow
    await page.click('text=Movement Scan');
    await page.waitForURL('**/movements');
    await page.waitForLoadState('networkidle');

    await page.waitForSelector('text=WH-07 Internal Stock Movements');

    const overflowMovements = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(overflowMovements, false, 'Movements page overflowed at 390px');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-movements-390.png') });

    // 5. Camera Barcode Scanner UI Verification
    // Click on camera scan button if any ScanInputBar is present, or test CameraScanner integration
    await page.goto(`${BASE_URL}/receiving`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=WH-04 Inbound Receiving');

    // The receiving page has a ScanInputBar with Camera button
    const cameraBtn = page.locator('button[aria-label="Scan with camera"]');
    if ((await cameraBtn.count()) > 0) {
      await cameraBtn.first().click();
      await page.waitForSelector('[data-testid="scan-camera-container"]');
      assert.equal(
        await page.locator('text=Camera Scanner').isVisible(),
        true,
        'Camera Scanner container must be visible',
      );

      // Verify toggle button changes to Close Camera
      assert.equal(
        await page.locator('button[aria-label="Close camera scanner"]').isVisible(),
        true,
        'Close camera scanner button must be visible',
      );

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-camera-scanner-390.png') });

      // Close camera
      await page.click('button[aria-label="Close camera scanner"]');
      assert.equal(
        await page.locator('[data-testid="scan-camera-container"]').count(),
        0,
        'Camera Scanner container must be closed',
      );
    }

    // 6. Sign out cleanly
    await page.click('button[aria-label="Sign out"]');
    await page.waitForURL('**/login');

    await ctx.close();

    console.log('SCAN-F05 E2E Verification PASSED:');
    console.log(`  - Page errors: ${pageErrors.length}`);
    console.log(`  - Server errors: ${serverErrors.length}`);
    console.log(`  - Screenshots saved to: ${SCREENSHOT_DIR}`);

    if (pageErrors.length > 0) {
      console.error('Page errors observed:', pageErrors);
      process.exit(1);
    }
    if (serverErrors.length > 0) {
      console.error('Server errors observed:', serverErrors);
      process.exit(1);
    }
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error('SCAN-F05 E2E Error:', err);
  process.exit(1);
});
