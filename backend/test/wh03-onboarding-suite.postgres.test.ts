import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { PNG } from 'pngjs';
import {
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import { RoleSchema, type Role } from '@ops/contracts';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { renderBarcodePngBuffer } from '../src/modules/wh03/wh03.barcode.utils.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

function decodePngBarcode(pngBuf: Buffer): string {
  const png = PNG.sync.read(pngBuf);
  const luminances = new Uint8ClampedArray(png.width * png.height);
  for (let i = 0; i < png.width * png.height; i += 1) {
    const r = png.data[i * 4]!;
    const g = png.data[i * 4 + 1]!;
    const b = png.data[i * 4 + 2]!;
    luminances[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  const source = new RGBLuminanceSource(luminances, png.width, png.height);
  const bitmap = new BinaryBitmap(new HybridBinarizer(source));
  const reader = new MultiFormatReader();
  reader.setHints(new Map([[DecodeHintType.TRY_HARDER, true]]));
  return reader.decode(bitmap).getText();
}

describe('WH-03 Barcode Image Decoding Verification', () => {
  it('decodes generated EAN13, CODE128, and INTERNAL barcode PNGs to exact stored values', async () => {
    const ean13 = '8906000001011';
    const code128 = 'BOAT-AD141-CTN40';
    const internal = 'WK-BOATIN-UNT-A1B2C3';

    expect(decodePngBarcode(await renderBarcodePngBuffer({ value: ean13, barcodeType: 'EAN13' }))).toBe(ean13);
    expect(decodePngBarcode(await renderBarcodePngBuffer({ value: code128, barcodeType: 'CODE128' }))).toBe(code128);
    expect(decodePngBarcode(await renderBarcodePngBuffer({ value: internal, barcodeType: 'INTERNAL' }))).toBe(internal);
  });
});

describePg('WH-03 Automated Onboarding, Templates, Barcodes & Scan-to-Onboard Integration Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminId = '';
  let whAId = '';
  let whBId = '';
  let clientAId = '';
  let clientBId = '';
  let clientACode = '';
  let clientBCode = '';
  const sfx = `onb${String(Date.now()).slice(-6)}`;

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
       VALUES ($1, $2, 'WH03 Onb Admin', 'hash', true)`,
      [adminId, `onb-${sfx}@test.local`],
    );
    await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_admin')`, [adminId]);

    app = await buildApp({ pool, testPrincipalResolver: resolver });
    await app.ready();

    const whA = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: { code: `WHA-${sfx.toUpperCase()}`, name: 'WH A', addressLine1: '1 St', city: 'Indore', state: 'MP', postalCode: '452001' },
    });
    whAId = whA.json().data.id;

    const whB = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: { code: `WHB-${sfx.toUpperCase()}`, name: 'WH B', addressLine1: '2 St', city: 'Bhopal', state: 'MP', postalCode: '462001' },
    });
    whBId = whB.json().data.id;

    clientACode = `CA-${sfx.toUpperCase()}`;
    clientBCode = `CB-${sfx.toUpperCase()}`;

    const cA = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: { code: clientACode, displayName: 'Client A', legalName: 'Client A Ltd', billingEmail: `ca-${sfx}@test.local`, billingAddress: 'Indore' },
    });
    clientAId = cA.json().data.id;
    await pool.query(`INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1,$2,$3,true)`, [randomUUID(), clientAId, whAId]);

    const cB = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: { code: clientBCode, displayName: 'Client B', legalName: 'Client B Ltd', billingEmail: `cb-${sfx}@test.local`, billingAddress: 'Bhopal' },
    });
    clientBId = cB.json().data.id;
    await pool.query(`INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1,$2,$3,true)`, [randomUUID(), clientBId, whBId]);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('supports mapped columns bulk create, multi-client update, packaging templates, bulk barcodes, internal generation, scan-to-onboard, and audit logs', async () => {
    // 1. Bulk create with custom column mapping across 2 clients
    const mappedCsv = [
      'Client,SKU,Product Name,Category,Weight',
      `${clientACode},SKU-100,Earbuds Pro,Electronics,0.12`,
      `${clientBCode},SKU-200,Cotton Tee,Clothing,0.22`,
    ].join('\n');
    const columnMapping = {
      Client: 'clientCode',
      SKU: 'skuCode',
      'Product Name': 'name',
      Category: 'category',
      Weight: 'weightKg',
    };

    const prev1 = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { mode: 'create_only', columnMapping, csvContent: mappedCsv },
    });
    expect(prev1.statusCode, prev1.body).toBe(200);
    expect(prev1.json().data.eligibleForCommit).toBe(true);
    expect(prev1.json().data.clientSummaries).toHaveLength(2);

    const comm1 = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/commit',
      payload: { mode: 'create_only', columnMapping, csvContent: mappedCsv, previewHash: prev1.json().data.previewHash },
    });
    expect(comm1.statusCode, comm1.body).toBe(201);
    const [prodAId, prodBId] = comm1.json().data.productIds as string[];

    // 2. Bulk update existing SKU-100 without supplying name
    const updCsv = `clientCode,skuCode,weightKg\n${clientACode},SKU-100,0.18`;
    const prev2 = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { mode: 'create_and_update', csvContent: updCsv },
    });
    expect(prev2.json().data.eligibleForCommit).toBe(true);
    const comm2 = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/commit',
      payload: { mode: 'create_and_update', csvContent: updCsv, previewHash: prev2.json().data.previewHash },
    });
    expect(comm2.statusCode).toBe(201);
    expect(comm2.json().data.productsUpdated).toBe(1);

    // 3. Packaging Template: create global template and apply with per-product override
    const tplRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/packaging-templates',
      payload: { scope: 'global', name: `Carton-${sfx}`, uomCode: 'carton', baseQuantityMultiplier: 20, weightKg: 5 },
    });
    expect(tplRes.statusCode, tplRes.body).toBe(201);
    const tplId = tplRes.json().data.id;

    const applyPrev = await app.inject({
      method: 'POST',
      url: `/api/v1/products/packaging-templates/${tplId}/apply`,
      payload: { dryRun: true, items: [{ productId: prodAId, baseQuantityMultiplier: 24 }] },
    });
    expect(applyPrev.statusCode).toBe(200);
    expect(applyPrev.json().data.items[0].hasOverride).toBe(true);
    expect(applyPrev.json().data.items[0].effectiveMultiplier).toBe(24);

    const applyCommit = await app.inject({
      method: 'POST',
      url: `/api/v1/products/packaging-templates/${tplId}/apply`,
      payload: { dryRun: false, items: [{ productId: prodAId, baseQuantityMultiplier: 24 }] },
    });
    expect(applyCommit.statusCode).toBe(200);
    expect(applyCommit.json().data.createdCount).toBe(1);

    // 4. Bulk Barcode Mapping + Check-Digit Validation + Primary Promotion
    const badEanCsv = `clientCode,skuCode,uomCode,barcodeValue,barcodeType,isPrimaryBarcode\n${clientACode},SKU-100,unit,8906000001010,EAN13,true`;
    const badBcPrev = await app.inject({
      method: 'POST',
      url: '/api/v1/products/barcodes/import/preview',
      payload: { mode: 'add_only', csvContent: badEanCsv },
    });
    expect(badBcPrev.json().data.eligibleForCommit).toBe(false);
    expect(badBcPrev.json().data.errors[0].code).toBe('INVALID_BARCODE_FORMAT');

    const goodBcCsv = [
      'clientCode,skuCode,uomCode,barcodeValue,barcodeType,isPrimaryBarcode',
      `${clientACode},SKU-100,unit,8906000001011,EAN13,true`,
      `${clientACode},SKU-100,carton,SKU100-CTN24,CODE128,true`,
    ].join('\n');
    const goodBcPrev = await app.inject({
      method: 'POST',
      url: '/api/v1/products/barcodes/import/preview',
      payload: { mode: 'upsert_primary', csvContent: goodBcCsv },
    });
    expect(goodBcPrev.json().data.eligibleForCommit).toBe(true);
    const goodBcComm = await app.inject({
      method: 'POST',
      url: '/api/v1/products/barcodes/import/commit',
      payload: { mode: 'upsert_primary', csvContent: goodBcCsv, previewHash: goodBcPrev.json().data.previewHash },
    });
    expect(goodBcComm.statusCode).toBe(201);
    expect(goodBcComm.json().data.barcodesCreated).toBe(2);

    // 5. Internal Barcode Generation + SVG
    const genRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${prodBId}/barcodes/generate-internal`,
      payload: { uomCode: 'unit', isPrimary: true },
    });
    expect(genRes.statusCode, genRes.body).toBe(201);
    expect(genRes.json().data.barcode.barcodeType).toBe('INTERNAL');
    expect(genRes.json().data.svgMarkup).toContain('<svg');

    // 6. Scan-to-Onboard: link_existing + create_product + cross-client 403
    const crossClientOnboard = await app.inject({
      method: 'POST',
      url: '/api/v1/products/scan-onboard',
      headers: { 'x-global-warehouse-access': 'false', 'x-warehouse-ids': whAId },
      payload: { action: 'link_existing', clientId: clientBId, productId: prodBId, barcodeValue: 'CROSS-999', barcodeType: 'CODE128', uomCode: 'unit' },
    });
    expect(crossClientOnboard.statusCode).toBe(403);

    const onboardNew = await app.inject({
      method: 'POST',
      url: '/api/v1/products/scan-onboard',
      payload: {
        action: 'create_product',
        clientId: clientAId,
        skuCode: 'SCAN-NEW-01',
        name: 'Scanned New Product',
        baseUom: 'unit',
        uomCode: 'carton',
        baseQuantityMultiplier: 12,
        barcodeValue: 'SCAN-CARTON-01',
        barcodeType: 'CODE128',
        isPrimary: true,
      },
    });
    expect(onboardNew.statusCode, onboardNew.body).toBe(201);
    expect(onboardNew.json().data.match.skuCode).toBe('SCAN-NEW-01');
    expect(onboardNew.json().data.match.baseQuantityMultiplier).toBe(12);

    // 7. Verify audit logs recorded
    const auditRes = await pool.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE action IN ('bulk_import','apply_packaging_template','bulk_barcode_import','generate_internal_barcode','scan_onboard_create')`,
    );
    const actions = new Set(auditRes.rows.map((r) => r.action));
    expect(actions.has('bulk_import')).toBe(true);
    expect(actions.has('apply_packaging_template')).toBe(true);
    expect(actions.has('bulk_barcode_import')).toBe(true);
    expect(actions.has('generate_internal_barcode')).toBe(true);
    expect(actions.has('scan_onboard_create')).toBe(true);
  });
});
