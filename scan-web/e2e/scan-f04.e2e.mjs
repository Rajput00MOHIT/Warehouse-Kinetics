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

async function getCsrf(cookieVal) {
  const me = await fetch(`${BASE_URL}/api/v1/auth/me`, {
    headers: { Cookie: `ops_session=${cookieVal}` },
  });
  return (await me.json()).data.csrfToken;
}

async function createTempBarcode(cookieVal, csrf, productId, uomCode, value) {
  const res = await fetch(`${BASE_URL}/api/v1/products/${productId}/barcodes`, {
    method: 'POST',
    headers: {
      Cookie: `ops_session=${cookieVal}`,
      'x-csrf-token': csrf,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      uomCode: uomCode || 'unit',
      barcodeValue: value,
      barcodeType: 'CODE128',
      isPrimary: false,
    }),
  });
  assert.equal(res.status, 201, `Failed creating temp barcode: ${res.status}`);
  return (await res.json()).data.id;
}

async function deleteTempBarcode(cookieVal, csrf, productId, barcodeId) {
  if (!barcodeId) return;
  await fetch(`${BASE_URL}/api/v1/products/${productId}/barcodes/${barcodeId}`, {
    method: 'DELETE',
    headers: {
      Cookie: `ops_session=${cookieVal}`,
      'x-csrf-token': csrf,
    },
  }).catch(() => {});
}

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const pageErrors = [];
  const serverErrors = [];
  const cleanupTasks = [];

  try {
    // Use admin@ops.local for global warehouse fixture access across WH-04/05/09
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.url().includes('/api/') && res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('#scan-email', 'admin@ops.local');
    await page.fill('#scan-password', 'OpsDev@2026!');
    await page.click('button[type="submit"]');
    await page.waitForSelector('text=Receiving Scan');

    const cookies = await ctx.cookies();
    const sessionCookie = cookies.find((c) => c.name === 'ops_session');
    assert.ok(sessionCookie, 'Expected ops_session cookie');
    const cookieVal = sessionCookie.value;
    const csrf = await getCsrf(cookieVal);

    // =========================================================================
    // 1. WH-04 Receiving Line Recording (live browser + POST /api/v1/receipts/:id/lines)
    // =========================================================================
    const rcvListRes = await fetch(`${BASE_URL}/api/v1/receipts?page=1&pageSize=25&status=in_progress`, {
      headers: { Cookie: `ops_session=${cookieVal}` },
    });
    const activeReceipt = (await rcvListRes.json()).data.items[0];
    assert.ok(activeReceipt, 'Expected at least one in_progress receipt');

    let rcvProductId;
    let rcvUom = 'unit';
    if (activeReceipt.inboundOrderId) {
      const ioRes = await fetch(`${BASE_URL}/api/v1/inbound/${activeReceipt.inboundOrderId}`, {
        headers: { Cookie: `ops_session=${cookieVal}` },
      });
      const ioLine = (await ioRes.json()).data.lines[0];
      assert.ok(ioLine, 'Expected at least one line on inbound order');
      rcvProductId = ioLine.productId;
      rcvUom = ioLine.expectedUomCode || 'unit';
    } else {
      const prodListRes = await fetch(
        `${BASE_URL}/api/v1/products?clientId=${activeReceipt.clientId}&page=1&pageSize=5`,
        { headers: { Cookie: `ops_session=${cookieVal}` } },
      );
      const p = (await prodListRes.json()).data.items[0];
      assert.ok(p, 'Expected a product for receipt client');
      rcvProductId = p.id;
      rcvUom = p.baseUom;
    }

    const rcvBarcode = `E2E-RCV-${Date.now()}`;
    const rcvBarcodeId = await createTempBarcode(
      cookieVal,
      csrf,
      rcvProductId,
      rcvUom,
      rcvBarcode,
    );
    cleanupTasks.push(() => deleteTempBarcode(cookieVal, csrf, rcvProductId, rcvBarcodeId));

    await page.goto(`${BASE_URL}/receiving`, { waitUntil: 'networkidle' });
    await page.waitForSelector(`text=${activeReceipt.grnNumber}`);
    const rcvCard = page.locator('.scan-task-card', { hasText: activeReceipt.grnNumber });
    await rcvCard.locator('button:has-text("Open Receiving Scan")').click();
    await page.waitForSelector('#rcv-barcode-scan');

    const rcvScanInput = page.locator('#rcv-barcode-scan');
    await rcvScanInput.fill(rcvBarcode);
    const [rcvLookupRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/products/lookup/barcode')),
      rcvScanInput.press('Enter'),
    ]);
    assert.equal(rcvLookupRes.status(), 200);
    await page.waitForSelector('#rcv-accepted-qty');

    // Invalid quantity (0) rejected client-side before mutation
    await page.fill('#rcv-accepted-qty', '0');
    await page.click('button:has-text("Confirm Line")');
    await page.waitForSelector('text=Enter accepted or damaged quantity > 0.');

    // Valid quantity (1) -> POST /api/v1/receipts/:id/lines
    await page.fill('#rcv-accepted-qty', '1');
    const [rcvPostRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes(`/api/v1/receipts/${activeReceipt.id}/lines`) &&
          r.request().method() === 'POST',
      ),
      page.click('button:has-text("Confirm Line")'),
    ]);
    assert.ok(rcvPostRes.status() === 200 || rcvPostRes.status() === 201, `WH-04 POST failed: ${rcvPostRes.status()}`);
    await page.waitForSelector('text=/Recorded 1 .* for /');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'scan-f04-receiving-390.png') });
    console.log(`WH-04 Receiving PASSED (${activeReceipt.grnNumber})`);

    // =========================================================================
    // 2. WH-05 Putaway LOC: QR Scan & Placement (POST /api/v1/putaway/tasks/:id/placements)
    // =========================================================================
    const putListRes = await fetch(
      `${BASE_URL}/api/v1/putaway/tasks?page=1&pageSize=25&status=in_progress`,
      { headers: { Cookie: `ops_session=${cookieVal}` } },
    );
    const putTasks = (await putListRes.json()).data.items.filter((t) => t.outstandingQtyBase > 0);
    assert.ok(putTasks.length > 0, 'Expected at least one active putaway task');
    const putTask = putTasks[0];

    const whRes = await fetch(`${BASE_URL}/api/v1/warehouses/${putTask.warehouseId}`, {
      headers: { Cookie: `ops_session=${cookieVal}` },
    });
    const whCode = (await whRes.json()).data.code;

    const locsRes = await fetch(
      `${BASE_URL}/api/v1/warehouses/${putTask.warehouseId}/locations?page=1&pageSize=50`,
      { headers: { Cookie: `ops_session=${cookieVal}` } },
    );
    const validPutLoc = (await locsRes.json()).data.items.find(
      (l) => l.status === 'active' && l.isPutawayEligible && l.isLeafStorable,
    );
    assert.ok(validPutLoc, 'Expected an active putaway-eligible leaf location');

    await page.goto(`${BASE_URL}/putaway`, { waitUntil: 'networkidle' });
    await page.waitForSelector(`text=${putTask.taskNumber}`);
    const putCard = page.locator('.scan-task-card', { hasText: putTask.taskNumber });
    await putCard.locator('button:has-text("Open Task")').click();
    await page.waitForSelector('text=Source');

    const putStartBtn = page.locator('button:has-text("Claim & Start"), button:has-text("Start Task")');
    if (await putStartBtn.isVisible()) {
      await putStartBtn.click();
    }
    await page.waitForSelector('#put-loc-scan');

    // Invalid location QR rejected
    const putScanInput = page.locator('#put-loc-scan');
    await putScanInput.fill('LOC:WRONGWH:BADBIN-999');
    await putScanInput.press('Enter');
    await page.waitForSelector('text=/does not match active task warehouse|not found/i');

    // Valid LOC:{warehouseCode}:{locationCode} QR validated via WH-01 API
    await putScanInput.fill(`LOC:${whCode}:${validPutLoc.locationCode}`);
    const [wh01LocRes] = await Promise.all([
      page.waitForResponse((r) =>
        r.url().includes(`/api/v1/warehouses/${putTask.warehouseId}/locations`),
      ),
      putScanInput.press('Enter'),
    ]);
    assert.equal(wh01LocRes.status(), 200);
    await page.waitForSelector(`text=Destination verified: ${validPutLoc.locationCode}`);
    await page.fill('#put-qty', '1');

    const [putPostRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes(`/api/v1/putaway/tasks/${putTask.id}/placements`) &&
          r.request().method() === 'POST',
      ),
      page.click('button:has-text("Confirm Placement")'),
    ]);
    assert.ok(putPostRes.status() === 200 || putPostRes.status() === 201, `WH-05 POST failed: ${putPostRes.status()}`);
    await page.waitForSelector(`text=/Placed 1 .* into ${validPutLoc.locationCode}/`);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'scan-f04-putaway-390.png') });
    console.log(`WH-05 Putaway PASSED (${putTask.taskNumber} -> LOC:${whCode}:${validPutLoc.locationCode})`);

    // =========================================================================
    // 3. WH-09 Picking Confirmation (POST /api/v1/picking/tasks/:id/confirm-pick)
    // =========================================================================
    const pickListRes = await fetch(
      `${BASE_URL}/api/v1/picking/tasks?page=1&pageSize=25&status=in_progress`,
      { headers: { Cookie: `ops_session=${cookieVal}` } },
    );
    const pickCandidates = (await pickListRes.json()).data.items;
    let pickTask = null;
    let pickLine = null;
    for (const cand of pickCandidates) {
      const dRes = await fetch(`${BASE_URL}/api/v1/picking/tasks/${cand.id}`, {
        headers: { Cookie: `ops_session=${cookieVal}` },
      });
      const detail = (await dRes.json()).data;
      const openLine = (detail.lines || []).find(
        (l) => l.status !== 'picked' && l.targetBaseQty - l.pickedBaseQty > 0 && !l.serialNumber,
      );
      if (openLine) {
        pickTask = detail;
        pickLine = openLine;
        break;
      }
    }
    assert.ok(pickTask && pickLine, 'Expected an active pick task with remaining non-serial line qty');

    const pickWhRes = await fetch(`${BASE_URL}/api/v1/warehouses/${pickTask.warehouseId}`, {
      headers: { Cookie: `ops_session=${cookieVal}` },
    });
    const pickWhCode = (await pickWhRes.json()).data.code;
    const pickLocCode = pickLine.locationCode;
    assert.ok(pickLocCode, 'Expected locationCode on pick line');

    const pickBarcode = `E2E-PICK-${Date.now()}`;
    const pickBarcodeId = await createTempBarcode(
      cookieVal,
      csrf,
      pickLine.productId,
      pickLine.baseUom,
      pickBarcode,
    );
    cleanupTasks.push(() => deleteTempBarcode(cookieVal, csrf, pickLine.productId, pickBarcodeId));

    await page.goto(`${BASE_URL}/picking`, { waitUntil: 'networkidle' });
    await page.waitForSelector(`text=${pickTask.taskNumber}`);
    const pickCard = page.locator('.scan-task-card', { hasText: pickTask.taskNumber });
    await pickCard.locator('button:has-text("Open Pick Task")').click();
    await page.waitForSelector('text=Source Bin');

    const pickStartBtn = page.locator('button:has-text("Claim & Start"), button:has-text("Start Pick")');
    if (await pickStartBtn.isVisible()) {
      await pickStartBtn.click();
    }
    await page.waitForSelector('#pick-step-scan');

    const pickScanInput = page.locator('#pick-step-scan');
    // Step 1: Scan valid source location QR
    await pickScanInput.fill(`LOC:${pickWhCode}:${pickLocCode}`);
    await pickScanInput.press('Enter');
    await page.waitForSelector(`text=Source bin ${pickLocCode} verified`);

    // Step 2a: Wrong barcode rejected
    await pickScanInput.fill('WRONG-PICK-BARCODE-999');
    await pickScanInput.press('Enter');
    await page.waitForSelector('text=/does not match expected SKU/i');

    // Step 2b: Valid barcode resolved via WH-03 -> Confirm Pick
    await pickScanInput.fill(pickBarcode);
    const [pickLookupRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/products/lookup/barcode')),
      pickScanInput.press('Enter'),
    ]);
    assert.equal(pickLookupRes.status(), 200);
    await page.waitForSelector('#pick-qty');
    await page.fill('#pick-qty', '1');

    const [pickPostRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes(`/api/v1/picking/tasks/${pickTask.id}/confirm-pick`) &&
          r.request().method() === 'POST',
      ),
      page.click('button:has-text("Confirm Pick")'),
    ]);
    assert.ok(pickPostRes.status() === 200 || pickPostRes.status() === 201, `WH-09 POST failed: ${pickPostRes.status()}`);
    await page.waitForSelector('text=/Picked 1 /');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'scan-f04-picking-390.png') });
    console.log(`WH-09 Picking PASSED (${pickTask.taskNumber})`);

    assert.deepEqual(pageErrors, [], `Unexpected pageErrors: ${pageErrors.join('; ')}`);
    assert.deepEqual(serverErrors, [], `Unexpected 5xx responses: ${serverErrors.join('; ')}`);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      true,
      'Horizontal overflow detected at 390px',
    );
    console.log('SCAN-F04 Live Browser E2E PASSED (WH-04, WH-05, WH-09; 0 pageErrors; 0 5xx)');
  } finally {
    for (const fn of cleanupTasks) {
      await fn();
    }
    await browser.close();
  }
}

run().catch((err) => {
  console.error('SCAN-F04 Live Browser E2E FAILED:', err);
  process.exit(1);
});
