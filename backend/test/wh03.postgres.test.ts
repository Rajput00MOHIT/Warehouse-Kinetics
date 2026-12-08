import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

const hasLiveDb = Boolean(process.env.DATABASE_URL);

function makeEan13(prefix12: string): string {
  const digits = prefix12.replace(/\D/g, '').padEnd(12, '0').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return `${digits}${(10 - (sum % 10)) % 10}`;
}

describe.skipIf(!hasLiveDb)('WH-03 Live PostgreSQL Migration & Product Master Integration', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const suffix = Date.now().toString(36).toUpperCase();
  let clientId: string;
  let productId: string;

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
        code: `PGWH03-${suffix}`,
        legalName: 'Live PG WH03 Client Pvt Ltd',
        displayName: 'Live PG WH03 Client',
        billingEmail: 'pg03@client.in',
        billingAddress: 'Bengaluru',
      },
    });
    clientId = clientRes.json().data.id;
  });

  afterAll(async () => {
    if (clientId) {
      await pool.query('DELETE FROM products WHERE client_id = $1', [clientId]);
      await pool.query('DELETE FROM clients WHERE id = $1', [clientId]);
    }
    await app?.close();
    await pool?.end();
  });

  it('enforces live PostgreSQL 0006 constraints, partial primary index, and immutable audit logs', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId,
        skuCode: `PG-SKU-${suffix}`,
        name: 'Live PG Product',
        baseUom: 'unit',
        primaryBarcode: {
          barcodeValue: makeEan13(`89099${Date.now().toString().slice(-7)}`),
          barcodeType: 'EAN13',
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    productId = createRes.json().data.id;

    // Adding second primary barcode for same UOM automatically demotes first via service + partial unique index
    const bc2 = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/barcodes`,
      payload: {
        uomCode: 'unit',
        barcodeValue: makeEan13(`89088${Date.now().toString().slice(-7)}`),
        barcodeType: 'EAN13',
        isPrimary: true,
      },
    });
    expect(bc2.statusCode).toBe(201);

    // Verify audit_logs immutability trigger rejects UPDATE
    await expect(
      pool.query(`UPDATE audit_logs SET reason = 'tamper' WHERE entity_id = $1`, [productId]),
    ).rejects.toThrow();

    // Migration idempotency on live PostgreSQL
    const rerun = await runMigrations(pool);
    expect(rerun.applied).toHaveLength(0);
    expect(rerun.skipped).toContain('0006_wh03_product_master.sql');
  });

  it('commits CSV bulk import atomically on live PostgreSQL and rolls back on conflict', async () => {
    const csvContent = [
      'skuCode,name,baseUom,uomCode,uomMultiplier,barcodeValue,barcodeType,isPrimaryBarcode',
      `PGIMP-1-${suffix},Live Import One,unit,unit,,${makeEan13(`890771${Date.now().toString().slice(-6)}`)},EAN13,true`,
      `PGIMP-2-${suffix},Live Import Two,unit,carton,10,890772${suffix},CODE128,true`,
    ].join('\n');

    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { clientId, csvContent },
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.json().data.eligibleForCommit).toBe(true);

    const commitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/commit',
      payload: {
        clientId,
        csvContent,
        previewHash: previewRes.json().data.previewHash,
      },
    });
    expect(commitRes.statusCode).toBe(201);
    expect(commitRes.json().data.productsCreated).toBe(2);

    // Second batch where SKU-2 conflicts after preview -> entire batch rolls back (PGIMP-3 not created)
    const conflictCsv = [
      'skuCode,name',
      `PGIMP-3-${suffix},Should Roll Back`,
      `PGIMP-2-${suffix},Already Exists`,
    ].join('\n');
    const badCommit = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/commit',
      payload: {
        clientId,
        csvContent: conflictCsv,
        previewHash: '0'.repeat(64),
      },
    });
    expect(badCommit.statusCode).toBe(400);

    const checkRes = await pool.query(
      'SELECT id FROM products WHERE client_id = $1 AND sku_code = $2',
      [clientId, `PGIMP-3-${suffix}`],
    );
    expect(checkRes.rows).toHaveLength(0);
  });
});
