import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-01 Create Location: Hierarchy & Validation Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminId = '';
  let warehouseId = '';
  let otherWarehouseId = '';
  let zoneId = '';
  let otherZoneId = '';
  let preExistingLocId = '';

  const sfx = `hl${String(Date.now()).slice(-6)}`;

  const resolver: TestPrincipalResolver = async (req) => {
    req.principal = {
      userId: adminId,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    } as never;
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL!, NODE_ENV: 'test' } as never)!;
    await runMigrations(pool);

    adminId = randomUUID();
    await pool.query(
      `INSERT INTO users (id, email, full_name, password_hash, has_global_warehouse_access)
       VALUES ($1, $2, 'Hierarchy Admin', 'hash', true)`,
      [adminId, `hier-${sfx}@test.local`],
    );
    await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_admin')`, [adminId]);

    app = await buildApp({ pool, testPrincipalResolver: resolver });
    await app.ready();

    const whRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `WH-${sfx.toUpperCase()}`,
        name: `Hierarchy WH ${sfx}`,
        warehouseType: 'fulfilment_centre',
        timezone: 'Asia/Kolkata',
        workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
        shifts: [{ name: 'General Shift', startTime: '09:00', endTime: '18:00' }],
        addressLine1: '100 Grid Way',
        city: 'Harda',
        state: 'MP',
        postalCode: '461331',
        country: 'IN',
        dockCount: 2,
      },
    });
    expect(whRes.statusCode, whRes.body).toBe(201);
    warehouseId = whRes.json().data.id;

    const otherWhRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `WHO-${sfx.toUpperCase()}`,
        name: `Other WH ${sfx}`,
        warehouseType: 'fulfilment_centre',
        timezone: 'Asia/Kolkata',
        workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
        shifts: [{ name: 'General Shift', startTime: '09:00', endTime: '18:00' }],
        addressLine1: '200 Grid Way',
        city: 'Harda',
        state: 'MP',
        postalCode: '461331',
        country: 'IN',
        dockCount: 1,
      },
    });
    expect(otherWhRes.statusCode, otherWhRes.body).toBe(201);
    otherWarehouseId = otherWhRes.json().data.id;

    const z1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/zones`,
      payload: { code: 'Z01', name: 'Storage Zone', environmentType: 'ambient', hazardClass: 'non_hazardous', clientAllocationMode: 'shared' },
    });
    expect(z1Res.statusCode).toBe(201);
    zoneId = z1Res.json().data.id;

    const z2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/zones`,
      payload: { code: 'Z02', name: 'Reserve Zone', environmentType: 'ambient', hazardClass: 'non_hazardous', clientAllocationMode: 'shared' },
    });
    expect(z2Res.statusCode).toBe(201);
    otherZoneId = z2Res.json().data.id;

    // Pre-existing location record (Scenario 11)
    const preRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId,
        locationCode: 'FB01',
        levelType: 'floor_bay',
        locationType: 'storage',
      },
    });
    expect(preRes.statusCode).toBe(201);
    preExistingLocId = preRes.json().data.id;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('enforces full Aisle -> Rack -> Shelf -> Bin hierarchy, code consistency, boundaries, and capacity validation', async () => {
    // 1. Create Aisle without parent
    const aisleRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: { zoneId, locationCode: 'A01', levelType: 'aisle', locationType: 'storage' },
    });
    expect(aisleRes.statusCode, aisleRes.body).toBe(201);
    const aisleId = aisleRes.json().data.id;

    // 2. Create Rack under Aisle
    const rackRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: { zoneId, parentLocationId: aisleId, locationCode: 'A01-R01', levelType: 'rack', locationType: 'storage' },
    });
    expect(rackRes.statusCode, rackRes.body).toBe(201);
    const rackId = rackRes.json().data.id;

    // 3. Create Shelf under Rack
    const shelfRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: { zoneId, parentLocationId: rackId, locationCode: 'A01-R01-S01', levelType: 'shelf', locationType: 'storage' },
    });
    expect(shelfRes.statusCode, shelfRes.body).toBe(201);
    const shelfId = shelfRes.json().data.id;

    // 4. Create Bin under Shelf
    const binRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId,
        parentLocationId: shelfId,
        locationCode: 'A01-R01-S01-B01',
        levelType: 'bin',
        locationType: 'storage',
        capacity: { capacityEnforcement: 'advisory', maxWeight: 120, weightUnit: 'kg', maxUnits: 12, unitOfMeasure: 'carton' },
      },
    });
    expect(binRes.statusCode, binRes.body).toBe(201);
    expect(binRes.json().data.isLeafStorable).toBe(true);
    expect(binRes.json().data.locationType).toBe('storage');

    // 5. Reject Bin without parent
    const binNoParent = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: { zoneId, locationCode: 'B99', levelType: 'bin', locationType: 'storage' },
    });
    expect(binNoParent.statusCode).toBe(400);

    // 6. Reject Rack under Shelf
    const rackUnderShelf = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: { zoneId, parentLocationId: shelfId, locationCode: 'A01-R01-S01-R99', levelType: 'rack', locationType: 'storage' },
    });
    expect(rackUnderShelf.statusCode).toBe(400);

    // 8. Reject cross-zone parent and cross-warehouse parent
    const crossZone = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: { zoneId: otherZoneId, parentLocationId: aisleId, locationCode: 'A01-R99', levelType: 'rack', locationType: 'storage' },
    });
    expect(crossZone.statusCode).toBe(409);

    const crossWh = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${otherWarehouseId}/locations`,
      payload: { zoneId, parentLocationId: aisleId, locationCode: 'A01-R98', levelType: 'rack', locationType: 'storage' },
    });
    expect(crossWh.statusCode).toBe(404);

    // 9. Reject inconsistent child code prefix & duplicate location code
    const badPrefix = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: { zoneId, parentLocationId: shelfId, locationCode: 'WRONG-B02', levelType: 'bin', locationType: 'storage' },
    });
    expect(badPrefix.statusCode).toBe(400);

    const dupCode = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: { zoneId, parentLocationId: shelfId, locationCode: 'A01-R01-S01-B01', levelType: 'bin', locationType: 'storage' },
    });
    expect(dupCode.statusCode).toBe(409);

    // 10. Reject invalid capacity
    const badCap = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      payload: {
        zoneId,
        parentLocationId: shelfId,
        locationCode: 'A01-R01-S01-B02',
        levelType: 'bin',
        locationType: 'storage',
        capacity: { capacityEnforcement: 'advisory', maxWeight: -5, weightUnit: 'kg' },
      },
    });
    expect(badCap.statusCode).toBe(400);

    // 11. Verify existing location record unaffected
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/warehouses/${warehouseId}/locations?search=FB01`,
    });
    expect(listRes.statusCode).toBe(200);
    const fb01 = listRes.json().data.items.find((l: { id: string }) => l.id === preExistingLocId);
    expect(fb01).toBeDefined();
    expect(fb01.locationCode).toBe('FB01');
    expect(fb01.parentLocationId).toBeNull();
  });
});
