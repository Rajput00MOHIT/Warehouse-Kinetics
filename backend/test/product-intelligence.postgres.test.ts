import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Task #44 (Backlog 05 · R01/DM-02): Product & Packaging Intelligence PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const userId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const clientOtherId = randomUUID();
  const productId = randomUUID();

  let currentWarehouseAccess: string[] = [];
  let hasGlobalAccess = true;

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId,
      email: 'prodintel@ops.local',
      fullName: 'Product Intel Manager',
      roles: ['warehouse_admin', 'warehouse_manager', 'operator'],
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'pi-session',
      csrfToken: 'pi-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Product Intel Manager', true, true)`,
      [userId, `pi-${userId.slice(0, 6)}@ops.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'PI WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `PI-${whId.slice(0, 6)}`, whOtherId, `PIO-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'PI Client LLC', 'PI Client', 'bill@pi.local', '100 Way', 'active'),
              ($3, $4, 'Other Client LLC', 'Other Client', 'bill2@pi.local', '200 Way', 'active')`,
      [clientId, `PIC-${clientId.slice(0, 6)}`, clientOtherId, `PIO-${clientOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id) VALUES ($1, $2, $3), ($4, $5, $6)`,
      [randomUUID(), clientId, whId, randomUUID(), clientOtherId, whOtherId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'Intel Widget', 'unit', 'active')`,
      [productId, clientId, `SKU-PI-${productId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [randomUUID(), productId],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('updates handling & storage intelligence, enforces temp/stack invariants, and records audit history', async () => {
    // Invalid temp range (min > max)
    const badTemp = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}/intelligence`,
      payload: { storageTempMinC: 10, storageTempMaxC: 2 },
    });
    expect(badTemp.statusCode).toBe(400);

    // Invalid doNotStack + maxStackLayers > 1
    const badStack = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}/intelligence`,
      payload: { doNotStack: true, maxStackLayers: 3 },
    });
    expect(badStack.statusCode).toBe(400);

    // Valid update
    const okRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}/intelligence`,
      payload: {
        brand: 'Apex',
        productType: 'standard',
        keepUpright: true,
        doNotStack: true,
        isLiquid: true,
        isTemperatureSensitive: true,
        storageTempMinC: 2,
        storageTempMaxC: 8,
        isFoodGrade: true,
        segregationGroup: 'DAIRY',
      },
    });
    expect(okRes.statusCode).toBe(200);
    const bundle = okRes.json().data;
    expect(bundle.attributes.brand).toBe('Apex');
    expect(bundle.attributes.keepUpright).toBe(true);
    expect(bundle.attributes.storageTempMaxC).toBe(8);

    const histRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productId}/history`,
    });
    expect(histRes.statusCode).toBe(200);
    expect(histRes.json().data.some((h: { action: string }) => h.action === 'product.intelligence.updated')).toBe(true);
  });

  it('builds multi-level packaging hierarchy, prevents cycles, enforces optimistic lock and child protection', async () => {
    // Create each -> case -> pallet
    const eachRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/packaging`,
      payload: { packagingLevel: 'each', childQty: 1 },
    });
    expect(eachRes.statusCode).toBe(201);
    const eachId = eachRes.json().data.id;

    const caseRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/packaging`,
      payload: {
        packagingLevel: 'case',
        parentPackagingId: eachId,
        childQty: 12,
        packagingMaterial: 'corrugated',
        barcodeValue: `CASE-${productId.slice(0, 6)}`,
      },
    });
    expect(caseRes.statusCode).toBe(201);
    expect(caseRes.json().data.totalBaseQty).toBe(12);
    const caseId = caseRes.json().data.id;

    const palletRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/packaging`,
      payload: {
        packagingLevel: 'pallet',
        parentPackagingId: caseId,
        childQty: 40,
        tiPerLayer: 10,
        hiLayers: 4,
      },
    });
    expect(palletRes.statusCode).toBe(201);
    expect(palletRes.json().data.totalBaseQty).toBe(480);
    const palletId = palletRes.json().data.id;

    // Circular hierarchy rejection (make each's parent = pallet)
    const cycleRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}/packaging/${eachId}`,
      payload: { parentPackagingId: palletId },
    });
    expect(cycleRes.statusCode).toBe(400);

    // Delete parent with child fails with 409
    const delParent = await app.inject({
      method: 'DELETE',
      url: `/api/v1/products/${productId}/packaging/${caseId}`,
    });
    expect(delParent.statusCode).toBe(409);

    // Stale version conflict on update
    const staleRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}/packaging/${palletId}`,
      payload: { childQty: 45, expectedVersion: 99 },
    });
    expect(staleRes.statusCode).toBe(409);
  });

  it('supports ISBN/SSCC barcodes, evaluates quality summary, exports CSV, and enforces client isolation', async () => {
    const isbnRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/barcodes`,
      payload: {
        barcodeValue: `9780306406${Math.floor(100 + Math.random() * 899)}`,
        barcodeType: 'ISBN',
        isPrimary: true,
      },
    });
    expect(isbnRes.statusCode).toBe(201);

    const summaryRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/quality/summary?clientId=${clientId}`,
    });
    expect(summaryRes.statusCode).toBe(200);
    expect(summaryRes.json().data.totalProducts).toBeGreaterThanOrEqual(1);

    const exportRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/export?clientId=${clientId}`,
    });
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.body).toContain('skuCode');
    expect(exportRes.body).toContain('Apex');

    // Client isolation check
    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];
    const forbiddenSummary = await app.inject({
      method: 'GET',
      url: `/api/v1/products/quality/summary?clientId=${clientOtherId}`,
    });
    expect(forbiddenSummary.statusCode).toBe(403);
    hasGlobalAccess = true;
  });
});
