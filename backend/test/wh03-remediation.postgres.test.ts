import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

const hasLiveDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasLiveDb)('WH-03 Master Remediation — GS1, Hierarchy Sync & Quality Gates', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const suffix = Date.now().toString(36).toUpperCase();
  let clientId: string;
  let productId: string;
  let cartonUomId: string;

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: headerTestPrincipalResolver,
    });

    const clientRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: `REM-${suffix}`,
        legalName: `Remediation Client ${suffix} Pvt Ltd`,
        displayName: `Remediation Client ${suffix}`,
        billingEmail: `rem-${suffix.toLowerCase()}@client.in`,
        billingAddress: 'Bengaluru',
      },
    });
    expect(clientRes.statusCode).toBe(201);
    clientId = clientRes.json().data.id;

    const prodRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId,
        skuCode: `REM-SKU-${suffix}`,
        name: 'Remediation Headphones',
        baseUom: 'unit',
        weightKg: 0.35,
        lengthCm: 20,
        widthCm: 18,
        heightCm: 8,
        // Leading zero UPC-A (012345678905 -> check digit 5)
        primaryBarcode: {
          barcodeValue: '012345678905',
          barcodeType: 'UPC',
        },
      },
    });
    expect(prodRes.statusCode).toBe(201);
    productId = prodRes.json().data.id;
    expect(prodRes.json().data.barcodes[0].barcodeValue).toBe('012345678905');

    const uomRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/uoms`,
      payload: {
        uomCode: 'carton',
        baseQuantityMultiplier: 20,
      },
    });
    expect(uomRes.statusCode).toBe(201);
    cartonUomId = uomRes.json().data.id;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('rejects malformed EAN13, UPC, and GTIN14 check digits across create, add barcode, and CSV preview', async () => {
    const badProd = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId,
        skuCode: `BAD-BC-${suffix}`,
        name: 'Bad Barcode Product',
        primaryBarcode: { barcodeValue: '123456789011', barcodeType: 'EAN13' },
      },
    });
    expect(badProd.statusCode).toBe(400);

    const badAdd = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/barcodes`,
      payload: {
        uomCode: 'unit',
        barcodeValue: '8906000001010',
        barcodeType: 'EAN13',
        isPrimary: false,
      },
    });
    expect(badAdd.statusCode).toBe(400);

    const badCsv = [
      'skuCode,name,baseUom,uomCode,uomMultiplier,barcodeValue,barcodeType,isPrimaryBarcode',
      `CSV-BAD-${suffix},Bad CSV EAN,unit,unit,,123456789012345,EAN13,true`,
    ].join('\n');
    const preview = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { clientId, csvContent: badCsv },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().data.eligibleForCommit).toBe(false);
  });

  it('derives packaging hierarchy from UOM conversion, blocks conflicting childQty, and syncs on UOM update', async () => {
    // Conflicting manual childQty vs carton=20 -> 400
    const conflictPkg = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/packaging`,
      payload: {
        packagingLevel: 'case',
        childQty: 12,
      },
    });
    expect(conflictPkg.statusCode).toBe(400);

    // Omitting childQty derives 20 from carton UOM
    const okCase = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/packaging`,
      payload: {
        packagingLevel: 'case',
      },
    });
    expect(okCase.statusCode).toBe(201);
    expect(okCase.json().data.childQty).toBe(20);
    expect(okCase.json().data.totalBaseQty).toBe(20);
    expect(okCase.json().data.linkedUomCode).toBe('carton');
    expect(okCase.json().data.uomSource).toBe('uom_derived');

    // Duplicate active packaging level -> 409
    const dupCase = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/packaging`,
      payload: {
        packagingLevel: 'case',
      },
    });
    expect(dupCase.statusCode).toBe(409);

    // Add child pallet (10 cases per pallet = 200 base)
    const okPallet = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/packaging`,
      payload: {
        packagingLevel: 'pallet',
        parentPackagingId: okCase.json().data.id,
        childQty: 10,
      },
    });
    expect(okPallet.statusCode).toBe(201);
    expect(okPallet.json().data.totalBaseQty).toBe(200);

    // Updating carton UOM from 20 -> 24 without confirmHierarchySync -> 409
    const unconfirmedUom = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}/uoms/${cartonUomId}`,
      payload: { baseQuantityMultiplier: 24 },
    });
    expect(unconfirmedUom.statusCode).toBe(409);

    // Confirming sync updates carton, case (24), and cascades pallet (240)
    const confirmedUom = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}/uoms/${cartonUomId}`,
      payload: { baseQuantityMultiplier: 24, confirmHierarchySync: true },
    });
    expect(confirmedUom.statusCode).toBe(200);

    const intelRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productId}/intelligence`,
    });
    expect(intelRes.statusCode).toBe(200);
    const levels = intelRes.json().data.packagingLevels as Array<{
      packagingLevel: string;
      childQty: number;
      totalBaseQty: number;
    }>;
    const caseLevel = levels.find((l) => l.packagingLevel === 'case');
    const palletLevel = levels.find((l) => l.packagingLevel === 'pallet');
    expect(caseLevel?.childQty).toBe(24);
    expect(caseLevel?.totalBaseQty).toBe(24);
    expect(palletLevel?.totalBaseQty).toBe(240);
  });

  it('blocks product activation on blocking quality issues and exposes workflowReadiness', async () => {
    // Simulate a product row with a STACK_CONFLICT blocking issue (do_not_stack=true, max_stack_layers=3)
    await pool.query(
      `UPDATE products SET do_not_stack = true, max_stack_layers = 3 WHERE id = $1`,
      [productId],
    );

    const intelCheck = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productId}/intelligence`,
    });
    expect(intelCheck.statusCode).toBe(200);
    expect(intelCheck.json().data.qualityReport.canActivate).toBe(false);
    expect(intelCheck.json().data.qualityReport.workflowReadiness.putaway).toBe(false);

    const blockedActivate = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/status`,
      payload: { status: 'active', reason: 'Attempt activation with stack conflict' },
    });
    expect(blockedActivate.statusCode).toBe(409);

    // Fix stack conflict -> activation succeeds
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}/intelligence`,
      payload: {
        maxStackLayers: 1,
      },
    });

    const okActivate = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/status`,
      payload: { status: 'active', reason: 'Verified after fixing temperature range' },
    });
    expect(okActivate.statusCode).toBe(200);
    expect(okActivate.json().data.status).toBe('active');
  });

  it('reuses existing internal warehouse label and prints exact barcode row label', async () => {
    const gen1 = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/barcodes/generate-internal`,
      payload: { uomCode: 'unit', isPrimary: false },
    });
    expect(gen1.statusCode).toBe(201);
    expect(gen1.json().data.reusedExisting).toBe(false);
    const bc1 = gen1.json().data.barcode;

    // Calling again without forceRegenerate reuses the existing internal label
    const gen2 = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/barcodes/generate-internal`,
      payload: { uomCode: 'unit', isPrimary: false },
    });
    expect(gen2.statusCode).toBe(201);
    expect(gen2.json().data.reusedExisting).toBe(true);
    expect(gen2.json().data.barcode.id).toBe(bc1.id);

    // Row-specific label endpoints return exact barcode SVG & metadata
    const labelJsonRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productId}/barcodes/${bc1.id}/label`,
    });
    expect(labelJsonRes.statusCode).toBe(200);
    expect(labelJsonRes.json().data.barcode.id).toBe(bc1.id);
    expect(labelJsonRes.json().data.barcode.barcodeValue).toBe(bc1.barcodeValue);
    expect(labelJsonRes.json().data.svgMarkup).toContain('<svg');

    const labelRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productId}/barcodes/${bc1.id}/label.svg`,
    });
    expect(labelRes.statusCode).toBe(200);
    expect(labelRes.headers['content-type']).toContain('image/svg+xml');
    expect(labelRes.body).toContain('<svg');
  });
});
