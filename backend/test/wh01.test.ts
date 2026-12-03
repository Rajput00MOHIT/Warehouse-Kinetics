import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newDb } from 'pg-mem';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

function createInMemoryPgPool(): DbPool {
  const mem = newDb({ noAstCoverageCheck: true });
  const pgAdapter = mem.adapters.createPg();
  const PoolCtor = pgAdapter.Pool as unknown as new () => DbPool;
  return new PoolCtor();
}

describe('WH-01 Warehouse & Location Setup API + DB Integration', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let warehouseId: string;
  let clientId: string;
  let otherClientId: string;
  let dedicatedZoneId: string;
  let aisleId: string;
  let rackId: string;
  let shelfId: string;

  beforeAll(async () => {
    pool = createInMemoryPgPool();
    const excludeFiles = [
      '0002_wh01_audit_immutability_trigger.sql',
      '0004_wh02_wh01_client_fk_conversion.sql',
      '0007_wh04_inbound_receiving.sql',
      '0008_wh04_inbound_closed_short_status.sql',
        '0009_wh05_putaway_storage.sql',
        '0010_wh06_inventory_control.sql',
        '0011_wh07_replenishment_internal_movement.sql',
        '0012_wh08_order_fulfillment.sql',
        '0013_wh09_picking_execution.sql',
        '0014_wh10_packing_execution.sql',
        '0015_wh11_dispatch_shipping.sql',
        '0016_wh12_returns_rma.sql',
        '0017_wh13_billing_reconciliation.sql',
        '0018_wh14_reporting_indexes.sql',
        '0019_wh15_integrations_automation.sql',
    ];
    const migrationResult = await runMigrations(pool, {
      excludeFiles,
      maxMigration: '0020_wh03_product_media.sql',
    });
    expect(migrationResult.applied).toContain('0001_wh01_warehouse_location_setup.sql');
    expect(migrationResult.applied).toContain('0003_wh02_client_contract_setup.sql');
    // Verify idempotency on second run
    const secondRun = await runMigrations(pool, {
      excludeFiles,
      maxMigration: '0020_wh03_product_media.sql',
    });
    expect(secondRun.applied).toHaveLength(0);
    expect(secondRun.skipped).toContain('0001_wh01_warehouse_location_setup.sql');

    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: headerTestPrincipalResolver,
    });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('enforces RBAC: viewer cannot create warehouse (403) and unauthenticated gets 401', async () => {
    const unauth = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      headers: { 'x-unauthenticated': 'true' },
      payload: {},
    });
    expect(unauth.statusCode).toBe(401);

    const forbidden = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      headers: { 'x-actor-id': 'user-1', 'x-actor-role': 'viewer' },
      payload: {
        code: 'WH-TEST',
        name: 'Test',
        addressLine1: 'Line 1',
        city: 'Pune',
        state: 'MH',
        postalCode: '411001',
      },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('creates and lists a warehouse with India 3PL operating calendar defaults', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: 'wh-blr-01',
        name: 'Bengaluru Peenya 3PL Hub',
        addressLine1: 'Plot 42, Peenya Industrial Area',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560058',
        dockCount: 6,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.data.code).toBe('WH-BLR-01');
    expect(body.data.status).toBe('active');
    expect(body.data.timezone).toBe('Asia/Kolkata');
    warehouseId = body.data.id;

    const listRes = await app.inject({ method: 'GET', url: '/api/v1/warehouses?search=BLR' });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().data.items).toHaveLength(1);
  });

  it('creates a dedicated zone and rejects conflicting client override on child location', async () => {
    const c1 = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: 'ACME-IN',
        legalName: 'ACME India Pvt Ltd',
        displayName: 'ACME India',
        billingEmail: 'billing@acme.in',
        billingAddress: 'Bengaluru, Karnataka',
      },
    });
    expect(c1.statusCode).toBe(201);
    clientId = c1.json().data.id;

    const c2 = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: 'BETA-IN',
        legalName: 'Beta Logistics Pvt Ltd',
        displayName: 'Beta',
        billingEmail: 'ap@beta.in',
        billingAddress: 'Mumbai, Maharashtra',
      },
    });
    expect(c2.statusCode).toBe(201);
    otherClientId = c2.json().data.id;

    const zoneRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/zones`,
      payload: {
        code: 'z-acme',
        name: 'ACME Dedicated Zone',
        environmentType: 'ambient',
        clientAllocationMode: 'dedicated',
        defaultClientId: clientId,
      },
    });
    expect(zoneRes.statusCode).toBe(201);
    expect(zoneRes.json().data.defaultClientCode).toBe('ACME-IN');
    dedicatedZoneId = zoneRes.json().data.id;

    const conflictLoc = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId: dedicatedZoneId,
        locationCode: 'FLR-01',
        levelType: 'floor_bay',
        clientAllocationOverride: 'dedicated',
        overrideClientId: otherClientId,
      },
    });
    expect(conflictLoc.statusCode).toBe(409);
  });

  it('builds valid Aisle -> Rack -> Shelf -> Bin hierarchy and rejects invalid parent level', async () => {
    const aisleRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId: dedicatedZoneId,
        locationCode: 'A01',
        levelType: 'aisle',
      },
    });
    expect(aisleRes.statusCode).toBe(201);
    expect(aisleRes.json().data.isLeafStorable).toBe(false);
    aisleId = aisleRes.json().data.id;

    // Bin directly under Aisle must fail
    const badBin = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId: dedicatedZoneId,
        parentLocationId: aisleId,
        locationCode: 'B01',
        levelType: 'bin',
      },
    });
    expect(badBin.statusCode).toBe(400);

    const rackRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId: dedicatedZoneId,
        parentLocationId: aisleId,
        locationCode: 'A01-R01',
        levelType: 'rack',
      },
    });
    expect(rackRes.statusCode).toBe(201);
    rackId = rackRes.json().data.id;

    const shelfRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId: dedicatedZoneId,
        parentLocationId: rackId,
        locationCode: 'A01-R01-S01',
        levelType: 'shelf',
      },
    });
    expect(shelfRes.statusCode).toBe(201);
    shelfId = shelfRes.json().data.id;
  });

  it('previews and atomically bulk-generates bins under shelf, and logs immutable audit records', async () => {
    const previewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/bulk-preview`,
      payload: {
        zoneId: dedicatedZoneId,
        parentLocationId: shelfId,
        prefix: 'A01-R01-S01-B',
        levelType: 'bin',
        locationType: 'picking',
        rangeStart: 1,
        rangeEnd: 5,
        padWidth: 2,
        capacity: {
          capacityEnforcement: 'strict',
          maxWeight: 250,
          weightUnit: 'kg',
          maxUnits: 20,
          unitOfMeasure: 'carton',
        },
      },
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.json().data.totalCount).toBe(5);
    expect(previewRes.json().data.conflictCount).toBe(0);

    const createRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/bulk`,
      payload: {
        zoneId: dedicatedZoneId,
        parentLocationId: shelfId,
        prefix: 'A01-R01-S01-B',
        levelType: 'bin',
        locationType: 'picking',
        rangeStart: 1,
        rangeEnd: 5,
        padWidth: 2,
        capacity: {
          capacityEnforcement: 'strict',
          maxWeight: 250,
          weightUnit: 'kg',
          maxUnits: 20,
          unitOfMeasure: 'carton',
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.json().data.createdCount).toBe(5);
    expect(createRes.json().data.locations[0].effectiveClientId).toBe(clientId);
    expect(createRes.json().data.locations[0].effectiveClientCode).toBe('ACME-IN');
    expect(createRes.json().data.locations[0].qrPayload).toBe('LOC:WH-BLR-01:A01-R01-S01-B01');

    // Audit logs recorded
    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}/audit-logs`,
    });
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.json().data.items.length).toBeGreaterThanOrEqual(5);
  });

  it('disables header-based principal resolution in production mode (401)', async () => {
    const prodApp = await buildApp({ config: { NODE_ENV: 'production' }, pool });
    const res = await prodApp.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      headers: {
        'x-actor-id': 'spoofed-admin',
        'x-actor-role': 'warehouse_admin',
      },
      payload: {},
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('AUTHENTICATION_REQUIRED');
    await prodApp.close();
  });
});
