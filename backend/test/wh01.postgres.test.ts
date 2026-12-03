import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

const hasLiveDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasLiveDb)('WH-01 Live PostgreSQL & API Acceptance', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const suffix = Date.now().toString(36).toUpperCase();
  let clientId = '';
  let otherClientId = '';
  let warehouseId = '';
  let secondWarehouseId = '';

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: async (request) => {
        if (request.headers['x-warehouse-ids']) {
          request.principal = {
            userId: String(request.headers['x-actor-id'] ?? 'scoped-user'),
            roles: [String(request.headers['x-actor-role'] ?? 'warehouse_manager') as 'warehouse_manager'],
            hasGlobalWarehouseAccess: false,
            warehouseIds: String(request.headers['x-warehouse-ids']).split(','),
          };
          return;
        }
        return headerTestPrincipalResolver(request);
      },
    });

    const c1 = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: `PGWH01A-${suffix}`,
        legalName: 'Live PG WH01 Client A Pvt Ltd',
        displayName: 'Live PG WH01 Client A',
        billingEmail: 'wh01a@client.in',
        billingAddress: 'Bengaluru',
      },
    });
    expect(c1.statusCode).toBe(201);
    clientId = c1.json().data.id;

    const c2 = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: `PGWH01B-${suffix}`,
        legalName: 'Live PG WH01 Client B Pvt Ltd',
        displayName: 'Live PG WH01 Client B',
        billingEmail: 'wh01b@client.in',
        billingAddress: 'Mumbai',
      },
    });
    expect(c2.statusCode).toBe(201);
    otherClientId = c2.json().data.id;
  });

  afterAll(async () => {
    if (warehouseId) {
      await pool.query('DELETE FROM audit_logs WHERE warehouse_id = $1', [warehouseId]).catch(() => {});
      await pool.query('DELETE FROM locations WHERE warehouse_id = $1', [warehouseId]).catch(() => {});
      await pool.query('DELETE FROM zones WHERE warehouse_id = $1', [warehouseId]).catch(() => {});
      await pool.query('DELETE FROM warehouses WHERE id = $1', [warehouseId]).catch(() => {});
    }
    if (secondWarehouseId) {
      await pool.query('DELETE FROM audit_logs WHERE warehouse_id = $1', [secondWarehouseId]).catch(() => {});
      await pool.query('DELETE FROM warehouses WHERE id = $1', [secondWarehouseId]).catch(() => {});
    }
    if (clientId) {
      await pool.query('DELETE FROM clients WHERE id = $1', [clientId]).catch(() => {});
    }
    if (otherClientId) {
      await pool.query('DELETE FROM clients WHERE id = $1', [otherClientId]).catch(() => {});
    }
    await app?.close();
    await pool?.end();
  });

  it('AC-WH01-01: creates, lists, updates, and transitions warehouse status with validation', async () => {
    const invalidRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: { code: '', name: 'X' },
    });
    expect(invalidRes.statusCode).toBe(400);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `pg-wh1-${suffix}`,
        name: `Live PG Warehouse ${suffix}`,
        warehouseType: '3pl_multi_client',
        addressLine1: 'Plot 42, Peenya Industrial Area',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560058',
        country: 'IN',
        dockCount: 4,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const wh = createRes.json().data;
    warehouseId = wh.id;
    expect(wh.code).toBe(`PG-WH1-${suffix}`);
    expect(wh.timezone).toBe('Asia/Kolkata');

    const getRes = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}`,
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().data.id).toBe(warehouseId);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/warehouses/${warehouseId}`,
      payload: { dockCount: 6 },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.dockCount).toBe(6);

    const maintRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/status`,
      payload: { status: 'maintenance', reason: 'Annual floor epoxy curing' },
    });
    expect(maintRes.statusCode).toBe(200);
    expect(maintRes.json().data.status).toBe('maintenance');

    const activeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/status`,
      payload: { status: 'active', reason: 'Maintenance completed' },
    });
    expect(activeRes.statusCode).toBe(200);
    expect(activeRes.json().data.status).toBe('active');
  });

  it('AC-WH01-02/03/04/06: enforces 0004 client FK, zone inheritance, hierarchy, bulk preview/create, duplicate 409, and quarantine default', async () => {
    const dedicatedZoneRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/zones`,
      payload: {
        code: 'Z01',
        name: 'Dedicated Ambient Zone',
        environmentType: 'ambient',
        hazardClass: 'non_hazardous',
        clientAllocationMode: 'dedicated',
        defaultClientId: clientId,
      },
    });
    expect(dedicatedZoneRes.statusCode).toBe(201);
    const zoneId = dedicatedZoneRes.json().data.id;

    // Conflicting client override rejected
    const conflictClientLoc = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId,
        locationCode: 'Z01-CONFLICT',
        locationType: 'storage',
        levelType: 'floor_bay',
        clientAllocationOverride: 'dedicated',
        overrideClientId: otherClientId,
      },
    });
    expect(conflictClientLoc.statusCode).toBe(409);

    // Build Aisle -> Rack -> Shelf -> Bin
    const aisleRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId,
        locationCode: 'Z01-A01',
        locationType: 'storage',
        levelType: 'aisle',
      },
    });
    expect(aisleRes.statusCode).toBe(201);
    const aisleId = aisleRes.json().data.id;

    const rackRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId,
        parentLocationId: aisleId,
        locationCode: 'Z01-A01-R01',
        locationType: 'storage',
        levelType: 'rack',
      },
    });
    expect(rackRes.statusCode).toBe(201);
    const rackId = rackRes.json().data.id;

    const shelfRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId,
        parentLocationId: rackId,
        locationCode: 'Z01-A01-R01-SA',
        locationType: 'storage',
        levelType: 'shelf',
      },
    });
    expect(shelfRes.statusCode).toBe(201);
    const shelfId = shelfRes.json().data.id;

    // Duplicate locationCode rejected with 409
    const dupRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId,
        parentLocationId: rackId,
        locationCode: 'Z01-A01-R01-SA',
        locationType: 'storage',
        levelType: 'shelf',
      },
    });
    expect(dupRes.statusCode).toBe(409);

    // Bulk preview & create bins
    const bulkPayload = {
      zoneId,
      parentLocationId: shelfId,
      prefix: 'Z01-A01-R01-SA-B',
      rangeStart: 1,
      rangeEnd: 3,
      padWidth: 2,
      locationType: 'picking',
      levelType: 'bin',
    };
    const previewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/bulk-preview`,
      payload: bulkPayload,
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.json().data.conflictCount).toBe(0);

    const bulkRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/bulk`,
      payload: bulkPayload,
    });
    expect(bulkRes.statusCode).toBe(201);
    expect(bulkRes.json().data.createdCount).toBe(3);

    // Re-preview detects collisions
    const rePreviewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/bulk-preview`,
      payload: bulkPayload,
    });
    expect(rePreviewRes.statusCode).toBe(200);
    expect(rePreviewRes.json().data.conflictCount).toBe(3);

    // AC-WH01-06: Quarantine location defaults isPickingEligible = false
    const qRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId,
        locationCode: 'Z01-QUAR-01',
        locationType: 'quarantine',
        levelType: 'floor_bay',
      },
    });
    expect(qRes.statusCode).toBe(201);
    expect(qRes.json().data.isPickingEligible).toBe(false);
  });

  it('AC-WH01-05 & 0002 trigger: blocks location with reason, writes audit log, and enforces DB immutability trigger', async () => {
    const locsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}/locations?search=Z01-QUAR-01`,
    });
    expect(locsRes.statusCode).toBe(200);
    const quarId = locsRes.json().data.items[0].id;

    const blockRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations/${quarId}/status`,
      payload: { status: 'blocked', reason: 'Rack inspection freeze' },
    });
    expect(blockRes.statusCode).toBe(200);
    expect(blockRes.json().data.status).toBe('blocked');

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}/audit-logs`,
    });
    expect(auditRes.statusCode).toBe(200);
    const logs = auditRes.json().data.items;
    expect(logs.length).toBeGreaterThan(0);

    // Verify live PostgreSQL 0002 trigger prevents UPDATE/DELETE on audit_logs
    // Note: in local dev/test, test user may or may not own trigger; trigger raises exception on UPDATE/DELETE
    await expect(
      pool.query('UPDATE audit_logs SET reason = $1 WHERE id = $2', ['tampered', logs[0].id]),
    ).rejects.toThrow();
    await expect(
      pool.query('DELETE FROM audit_logs WHERE id = $1', [logs[0].id]),
    ).rejects.toThrow();
  });

  it('RBAC & warehouse scope: enforces role denials and scoped warehouse isolation', async () => {
    const wh2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `pg-wh2-${suffix}`,
        name: `Live PG Warehouse 2 ${suffix}`,
        warehouseType: 'fulfilment_centre',
        addressLine1: 'Plot 99',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411001',
        country: 'IN',
      },
    });
    expect(wh2Res.statusCode).toBe(201);
    secondWarehouseId = wh2Res.json().data.id;

    // Unauthenticated rejected
    const unauth = await app.inject({
      method: 'GET',
      url: '/api/v1/warehouses',
      headers: { 'x-unauthenticated': 'true' },
    });
    expect(unauth.statusCode).toBe(401);

    // Viewer cannot create
    const viewerCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      headers: { 'x-actor-id': 'viewer-1', 'x-actor-role': 'viewer' },
      payload: {
        code: `NOPE-${suffix}`,
        name: 'Should Fail',
        warehouseType: 'general_storage',
        addressLine1: 'Line 1',
        city: 'Delhi',
        state: 'DL',
        postalCode: '110001',
        country: 'IN',
      },
    });
    expect(viewerCreate.statusCode).toBe(403);

    // Warehouse-scoped manager can read warehouseId but is denied secondWarehouseId
    const scopedHeaders = {
      'x-actor-id': 'mgr-1',
      'x-actor-role': 'warehouse_manager',
      'x-warehouse-ids': warehouseId,
    };
    const allowedGet = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}`,
      headers: scopedHeaders,
    });
    expect(allowedGet.statusCode).toBe(200);

    const deniedGet = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${secondWarehouseId}`,
      headers: scopedHeaders,
    });
    expect(deniedGet.statusCode).toBe(403);
  });
});
