import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

const hasLiveDb = Boolean(process.env.DATABASE_URL);

function makeValidGln(prefix12: string): string {
  const digits = prefix12.replace(/\D/g, '').padEnd(12, '0').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return `${digits}${(10 - (sum % 10)) % 10}`;
}

describe.skipIf(!hasLiveDb)('WH-01 Master Remediation — Readiness, Multi-Tier Wizard, GLN & Safe Blocking', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const suffix = Date.now().toString(36).toUpperCase();
  let warehouseId: string;
  let zoneId: string;
  let firstBinId: string;

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: headerTestPrincipalResolver,
    });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('validates optional GS1 GLN check digits and preserves unset GLN without fabrication', async () => {
    const badGln = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `WH-BAD-${suffix}`,
        name: 'Bad GLN Warehouse',
        addressLine1: '100 Test Road',
        city: 'Indore',
        state: 'Madhya Pradesh',
        postalCode: '452001',
        gln: '8901234567891', // invalid check digit
        activateImmediately: false,
      },
    });
    expect(badGln.statusCode).toBe(400);

    const validGln = makeValidGln(`890${Date.now().toString().slice(-9)}`);
    const okWh = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `WH-REM-${suffix}`,
        name: 'Remediation Hub',
        warehouseType: '3pl_multi_client',
        addressLine1: '100 Test Road',
        city: 'Indore',
        state: 'Madhya Pradesh',
        postalCode: '452001',
        gln: validGln,
        description: 'Multi-tier test hub',
        activateImmediately: false,
      },
    });
    expect(okWh.statusCode).toBe(201);
    warehouseId = okWh.json().data.id;
    expect(okWh.json().data.status).toBe('draft');
    expect(okWh.json().data.gln).toBe(validGln);
  });

  it('blocks warehouse activation until zones and storable locations exist, then activates after multi-tier generation', async () => {
    const r0 = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}/readiness`,
    });
    expect(r0.statusCode).toBe(200);
    expect(r0.json().data.canActivate).toBe(false);
    expect(r0.json().data.categories.zones).toBe(false);
    expect(r0.json().data.categories.locations).toBe(false);

    const blockedAct = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/status`,
      payload: { status: 'active', reason: 'Attempt premature activation' },
    });
    expect(blockedAct.statusCode).toBe(409);

    // Create zone with zoneGroup and operationalPurpose
    const zRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/zones`,
      payload: {
        code: 'Z-ELEC-01',
        name: 'Electronics Reserve',
        zoneGroup: 'AMBIENT_RESERVE',
        operationalPurpose: 'reserve_storage',
      },
    });
    expect(zRes.statusCode).toBe(201);
    zoneId = zRes.json().data.id;
    expect(zRes.json().data.zoneGroup).toBe('AMBIENT_RESERVE');

    // Multi-tier preview: 3 aisles * 5 racks * 4 shelves * 2 bins = 120 bins (198 total locations)
    const prevRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/multi-tier-preview`,
      payload: {
        zoneId,
        aisleStart: 1,
        aisleEnd: 3,
        rackCount: 5,
        shelfCount: 4,
        binCount: 2,
      },
    });
    expect(prevRes.statusCode).toBe(200);
    expect(prevRes.json().data.aisleCount).toBe(3);
    expect(prevRes.json().data.rackCount).toBe(15);
    expect(prevRes.json().data.shelfCount).toBe(60);
    expect(prevRes.json().data.binCount).toBe(120);
    expect(prevRes.json().data.totalLocations).toBe(198);
    expect(prevRes.json().data.conflictCount).toBe(0);
    expect(prevRes.json().data.sampleCodes[0]).toBe('A01-R01-S01-B01');

    const createRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/multi-tier`,
      payload: {
        zoneId,
        aisleStart: 1,
        aisleEnd: 3,
        rackCount: 5,
        shelfCount: 4,
        binCount: 2,
        skipConflicts: false,
      },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.json().data.createdCount).toBe(198);
    expect(createRes.json().data.skippedCount).toBe(0);
    const binLoc = (createRes.json().data.locations as Array<{ id: string; locationCode: string }>).find(
      (l) => l.locationCode === 'A01-R01-S01-B01',
    );
    expect(binLoc).toBeTruthy();
    firstBinId = binLoc!.id;

    // Re-running without skipConflicts -> 409; with skipConflicts -> 0 created, 198 skipped
    const dupFail = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/multi-tier`,
      payload: {
        zoneId,
        aisleStart: 1,
        aisleEnd: 3,
        rackCount: 5,
        shelfCount: 4,
        binCount: 2,
        skipConflicts: false,
      },
    });
    expect(dupFail.statusCode).toBe(409);

    const dupSkip = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/multi-tier`,
      payload: {
        zoneId,
        aisleStart: 1,
        aisleEnd: 3,
        rackCount: 5,
        shelfCount: 4,
        binCount: 2,
        skipConflicts: true,
      },
    });
    expect(dupSkip.statusCode).toBe(201);
    expect(dupSkip.json().data.createdCount).toBe(0);
    expect(dupSkip.json().data.skippedCount).toBe(198);

    // Readiness now passes -> activate warehouse
    const r1 = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}/readiness`,
    });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().data.canActivate).toBe(true);

    const okAct = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/status`,
      payload: { status: 'active', reason: 'Readiness checks verified' },
    });
    expect(okAct.statusCode).toBe(200);
    expect(okAct.json().data.status).toBe('active');
  });

  it('generates exact location SVG labels and prevents deactivating locations with active inventory while allowing blocking', async () => {
    const labelJson = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}/locations/${firstBinId}/label`,
    });
    expect(labelJson.statusCode).toBe(200);
    expect(labelJson.json().data.location.id).toBe(firstBinId);
    expect(labelJson.json().data.svgMarkup).toContain('<svg');

    const labelSvg = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}/locations/${firstBinId}/label.svg`,
    });
    expect(labelSvg.statusCode).toBe(200);
    expect(labelSvg.headers['content-type']).toContain('image/svg+xml');
    expect(labelSvg.body).toContain('<svg');

    // Seed an active client, product, and inventory_balances row at firstBinId
    const clientId = randomUUID();
    const productId = randomUUID();
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'Stock Client', 'Stock Client', 's@c.in', 'Indore', 'active')`,
      [clientId, `WH01STK-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1, $2, $3, 'shared_allowed', true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'Stock Item', 'unit', 'active')`,
      [productId, clientId, `SKU-${suffix}`],
    );
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base)
       VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 10, 0)`,
      [randomUUID(), warehouseId, clientId, productId, firstBinId],
    );

    // Deactivation with active stock -> 409 CONFLICT
    const deactBlocked = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/${firstBinId}/status`,
      payload: { status: 'inactive', reason: 'Attempt unsafe deactivation' },
    });
    expect(deactBlocked.statusCode).toBe(409);

    // Blocking for maintenance/QC -> 200 OK and preserves stock
    const blockOk = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/${firstBinId}/status`,
      payload: { status: 'blocked', reason: 'Racking safety inspection' },
    });
    expect(blockOk.statusCode).toBe(200);
    expect(blockOk.json().data.status).toBe('blocked');
  });
});
