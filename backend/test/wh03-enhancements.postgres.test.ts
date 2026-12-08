import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { RoleSchema, type Role } from '@ops/contracts';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-03 Warehouse Filter, Client-Wise Preview & Upsert Import Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let whAId = '';
  let whBId = '';
  let clientAId = '';
  let clientBId = '';
  let adminId = '';
  const sfx = `w3e${String(Date.now()).slice(-6)}`;

  const resolver: TestPrincipalResolver = async (req) => {
    const rawRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    const role = RoleSchema.safeParse(rawRole).success ? (rawRole as Role) : 'warehouse_admin';
    const global = req.headers['x-global-warehouse-access'] !== 'false';
    const whIdsHeader = req.headers['x-warehouse-ids'] as string | undefined;
    req.principal = {
      userId: adminId,
      roles: [role],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whIdsHeader ? whIdsHeader.split(',').filter(Boolean) : [],
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL!, NODE_ENV: 'test' } as never)!;
    await runMigrations(pool);

    adminId = randomUUID();
    await pool.query(
      `INSERT INTO users (id, email, full_name, password_hash, has_global_warehouse_access)
       VALUES ($1, $2, 'WH03 Test Admin', 'hash', true)`,
      [adminId, `wh03-enh-${sfx}@test.local`],
    );
    await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_admin')`, [adminId]);

    app = await buildApp({ pool, testPrincipalResolver: resolver });
    await app.ready();

    const whARes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `WHA-${sfx.toUpperCase()}`,
        name: 'WH Alpha',
        addressLine1: '100 Alpha Rd',
        city: 'Indore',
        state: 'MP',
        postalCode: '452001',
      },
    });
    whAId = whARes.json().data.id;

    const whBRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: `WHB-${sfx.toUpperCase()}`,
        name: 'WH Beta',
        addressLine1: '200 Beta Rd',
        city: 'Bhopal',
        state: 'MP',
        postalCode: '462001',
      },
    });
    whBId = whBRes.json().data.id;

    const cARes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: `CA-${sfx.toUpperCase()}`,
        displayName: 'Client Alpha',
        legalName: 'Client Alpha Pvt Ltd',
        billingEmail: `ca-${sfx}@test.local`,
        billingAddress: '100 Alpha Rd, Indore',
      },
    });
    expect(cARes.statusCode, cARes.body).toBe(201);
    clientAId = cARes.json().data.id;

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active)
       VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientAId, whAId],
    );

    const cBRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: `CB-${sfx.toUpperCase()}`,
        displayName: 'Client Beta',
        legalName: 'Client Beta Pvt Ltd',
        billingEmail: `cb-${sfx}@test.local`,
        billingAddress: '200 Beta Rd, Bhopal',
      },
    });
    expect(cBRes.statusCode, cBRes.body).toBe(201);
    clientBId = cBRes.json().data.id;

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active)
       VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientBId, whBId],
    );
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('filters products by warehouse without duplicates and enforces warehouse authorization', async () => {
    // Create shared SKU-001 on both Client A (WH-A) and Client B (WH-B)
    const pA = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: { clientId: clientAId, skuCode: 'SHARED-001', name: 'Alpha Shared Item' },
    });
    expect(pA.statusCode).toBe(201);

    const pB = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: { clientId: clientBId, skuCode: 'SHARED-001', name: 'Beta Shared Item' },
    });
    expect(pB.statusCode).toBe(201);

    // Filter by WH-A -> returns only Client A's product
    const whAList = await app.inject({
      method: 'GET',
      url: `/api/v1/products?warehouseId=${whAId}`,
    });
    expect(whAList.statusCode).toBe(200);
    expect(whAList.json().data.items.map((i: { id: string }) => i.id)).toEqual([pA.json().data.id]);

    // Unauthorized warehouse filter -> 403
    const unauthWh = await app.inject({
      method: 'GET',
      url: `/api/v1/products?warehouseId=${whBId}`,
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': whAId,
      },
    });
    expect(unauthWh.statusCode).toBe(403);

    // All warehouses for WH-A user -> sees only Client A's product
    const scopedAll = await app.inject({
      method: 'GET',
      url: '/api/v1/products',
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': whAId,
      },
    });
    expect(scopedAll.statusCode).toBe(200);
    expect(scopedAll.json().data.items.map((i: { clientId: string }) => i.clientId)).toEqual([clientAId]);
  });

  it('previews multi-client CSV grouped by client and supports create_only vs create_and_update safely', async () => {
    const codeA = `CA-${sfx.toUpperCase()}`;
    const codeB = `CB-${sfx.toUpperCase()}`;

    // Multi-client preview with SHARED-001 (already exists on both) + NEW-001 on Client A
    const csv = [
      'clientCode,skuCode,name,category,weightKg,uomCode,barcodeValue,barcodeType,isPrimaryBarcode',
      `${codeA},SHARED-001,Alpha Updated Name,Electronics,2.5,unit,8901111111116,EAN13,true`,
      `${codeA},NEW-001,Alpha New Item,Apparel,1.2,unit,8902222222227,EAN13,true`,
      `${codeB},SHARED-001,Beta Shared Item,Electronics,,unit,8903333333338,EAN13,true`,
    ].join('\n');

    // Mode A (create_only): rejects existing SHARED-001 and groups clientSummaries
    const prevA = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { mode: 'create_only', csvContent: csv },
    });
    expect(prevA.statusCode).toBe(200);
    const dataA = prevA.json().data;
    expect(dataA.eligibleForCommit).toBe(false);
    expect(dataA.clientSummaries).toHaveLength(2);
    expect(dataA.clientSummaries.find((c: { clientCode: string }) => c.clientCode === codeA)).toMatchObject({
      newProducts: 1,
      existingProducts: 1,
      skippedProducts: 1,
    });

    // Mode B (create_and_update): eligible, computes fieldChanges, does not overwrite empty weightKg on Client B
    const prevB = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { mode: 'create_and_update', csvContent: csv },
    });
    expect(prevB.statusCode).toBe(200);
    const dataB = prevB.json().data;
    expect(dataB.eligibleForCommit).toBe(true);
    expect(dataB.clientSummaries.find((c: { clientCode: string }) => c.clientCode === codeA)).toMatchObject({
      newProducts: 1,
      existingProducts: 1,
      updatedProducts: 1,
    });
    const row1Changes = dataB.rows[0].fieldChanges as Array<{ field: string; from: string | null; to: string | null }>;
    expect(row1Changes.some((c) => c.field === 'name' && c.to === 'Alpha Updated Name')).toBe(true);
    expect(row1Changes.some((c) => c.field === 'weightKg' && c.to === '2.5')).toBe(true);

    // Commit Mode B
    const commitB = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/commit',
      payload: { mode: 'create_and_update', csvContent: csv, previewHash: dataB.previewHash },
    });
    expect(commitB.statusCode, commitB.body).toBe(201);
    expect(commitB.json().data).toMatchObject({
      productsCreated: 1,
      productsUpdated: 2,
      productsUnchanged: 0,
      barcodesCreated: 3,
    });

    // Verify Client A SHARED-001 updated, Client B SHARED-001 isolated & untouched on name
    const listA = await app.inject({ method: 'GET', url: `/api/v1/products?clientId=${clientAId}&search=SHARED-001` });
    expect(listA.json().data.items[0].name).toBe('Alpha Updated Name');
    expect(listA.json().data.items[0].weightKg).toBe(2.5);

    const listB = await app.inject({ method: 'GET', url: `/api/v1/products?clientId=${clientBId}&search=SHARED-001` });
    expect(listB.json().data.items[0].name).toBe('Beta Shared Item');
  });
});
