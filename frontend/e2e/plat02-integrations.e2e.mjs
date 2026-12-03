/* global console, process, fetch */
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const BASE = 'http://localhost:5173';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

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
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const pageErrors = [];
  const serverErrors = [];

  function attachListeners(page) {
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500 && !res.url().includes('/api/v1/integrations/connectors')) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });
  }

  try {
    const ctxAdmin = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminPage = await ctxAdmin.newPage();
    attachListeners(adminPage);
    await loginAs(adminPage, 'admin@ops.local');
    await adminPage.goto(`${BASE}/integrations`, { waitUntil: 'networkidle' });

    // Tabs: Connectors, Delivery & Inbound Monitoring, Dead-Letter Queue
    await adminPage.click('button:has-text("Delivery & Inbound Monitoring")');
    await adminPage.click('button:has-text("Dead-Letter Queue")');
    await adminPage.click('button:has-text("Connectors")');

    // Outbox dispatch
    const [outboxRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/integrations/outbox/process') && r.request().method() === 'POST'),
      adminPage.click('button:has-text("Dispatch Outbox")'),
    ]);
    assert.ok(outboxRes.ok(), `Outbox dispatch failed (${outboxRes.status()})`);

    // Create Connector fails closed with 503 when INTEGRATION_SECRET_KEY is unset
    await adminPage.click('button:has-text("New Connector")');
    await adminPage.waitForSelector('#new-conn-wh option:not([value=""])', { state: 'attached' });
    const firstWhVal = await adminPage.locator('#new-conn-wh option:not([value=""])').first().getAttribute('value');
    await adminPage.selectOption('#new-conn-wh', firstWhVal);
    await adminPage.fill('#new-conn-code', `PLAT02-CONN-${ts}`);
    await adminPage.fill('#new-conn-name', `PLAT02 Connector ${ts}`);
    await adminPage.fill('#new-conn-url', 'https://example.invalid/webhook');
    await adminPage.fill('#new-conn-hmac', 'plat02-dummy-hmac-secret-12345');
    const [connRes] = await Promise.all([
      adminPage.waitForResponse((r) => r.url().includes('/api/v1/integrations/connectors') && r.request().method() === 'POST'),
      adminPage.click('button:has-text("Create Connector")'),
    ]);
    assert.equal(connRes.status(), 503, `Expected 503 fail-closed when INTEGRATION_SECRET_KEY unset, got ${connRes.status()}`);
    await ctxAdmin.close();

    // Manager role: read-only access (no New Connector / Dispatch Outbox, 403 on POST)
    const ctxMgr = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mgrPage = await ctxMgr.newPage();
    attachListeners(mgrPage);
    await loginAs(mgrPage, 'manager@ops.local');
    await mgrPage.goto(`${BASE}/integrations`, { waitUntil: 'networkidle' });
    assert.equal(await mgrPage.locator('button:has-text("New Connector")').count(), 0);
    assert.equal(await mgrPage.locator('button:has-text("Dispatch Outbox")').count(), 0);
    const mgrPostStatus = await mgrPage.evaluate(async () => {
      const me = await (await fetch('/api/v1/auth/me', { credentials: 'include' })).json();
      const r = await fetch('/api/v1/integrations/connectors', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrfToken ?? '' },
        body: JSON.stringify({}),
      });
      return r.status;
    });
    assert.equal(mgrPostStatus, 403);
    await ctxMgr.close();

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join(' | ')}`);
    assert.equal(serverErrors.length, 0, `Unexpected 5xx errors: ${serverErrors.join(' | ')}`);

    console.log('PLAT02 WH15 Integrations E2E PASSED:', { pageErrors: 0, serverErrors: 0 });
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('PLAT02 E2E FAILED:', err);
  process.exit(1);
});
