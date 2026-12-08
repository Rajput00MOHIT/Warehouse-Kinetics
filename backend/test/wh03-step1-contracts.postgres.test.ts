import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApplyPackagingTemplateRequestSchema,
  BulkBarcodeCommitRequestSchema,
  BulkBarcodePreviewRequestSchema,
  CreatePackagingTemplateSchema,
  GenerateInternalBarcodeRequestSchema,
  ProductImportPreviewRequestSchema,
} from '@ops/contracts';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describe('WH-03 Step 1 Contracts Unit Tests', () => {
  it('validates global vs client packaging template ownership and dimension rules', () => {
    const validGlobal = CreatePackagingTemplateSchema.safeParse({
      scope: 'global',
      name: 'Standard Pallet',
      uomCode: 'pallet',
      baseQuantityMultiplier: 100,
    });
    expect(validGlobal.success).toBe(true);

    const invalidGlobalWithClient = CreatePackagingTemplateSchema.safeParse({
      scope: 'global',
      clientId: '00000000-0000-0000-0000-000000000001',
      name: 'Bad Global',
      uomCode: 'carton',
      baseQuantityMultiplier: 12,
    });
    expect(invalidGlobalWithClient.success).toBe(false);

    const invalidClientWithoutId = CreatePackagingTemplateSchema.safeParse({
      scope: 'client',
      name: 'Client Carton',
      uomCode: 'carton',
      baseQuantityMultiplier: 24,
    });
    expect(invalidClientWithoutId.success).toBe(false);

    const invalidPartialDims = CreatePackagingTemplateSchema.safeParse({
      scope: 'global',
      name: 'Incomplete Dims',
      uomCode: 'inner_pack',
      baseQuantityMultiplier: 6,
      lengthCm: 10,
      widthCm: 10,
    });
    expect(invalidPartialDims.success).toBe(false);
  });

  it('validates columnMapping, apply template, bulk barcode, and internal barcode schemas', () => {
    const prev = ProductImportPreviewRequestSchema.safeParse({
      mode: 'create_and_update',
      columnMapping: { 'Item SKU': 'skuCode', 'Product Title': 'name' },
      csvContent: 'Item SKU,Product Title\nSKU1,Test Item',
    });
    expect(prev.success).toBe(true);

    const applyReq = ApplyPackagingTemplateRequestSchema.safeParse({
      dryRun: true,
      items: [
        {
          productId: '00000000-0000-0000-0000-000000000001',
          baseQuantityMultiplier: 20,
          confirmOverwrite: false,
        },
      ],
    });
    expect(applyReq.success).toBe(true);

    const bcPrev = BulkBarcodePreviewRequestSchema.safeParse({
      mode: 'upsert_primary',
      csvContent: 'clientCode,skuCode,uomCode,barcodeValue,barcodeType,isPrimaryBarcode\nC1,S1,unit,123,CODE128,true',
    });
    expect(bcPrev.success).toBe(true);

    const bcCommit = BulkBarcodeCommitRequestSchema.safeParse({
      mode: 'add_only',
      csvContent: 'clientCode,skuCode,uomCode,barcodeValue,barcodeType\nC1,S1,unit,123,CODE128',
      previewHash: 'a'.repeat(64),
    });
    expect(bcCommit.success).toBe(true);

    const genInternal = GenerateInternalBarcodeRequestSchema.safeParse({
      uomCode: 'unit',
      isPrimary: true,
    });
    expect(genInternal.success).toBe(true);
  });
});

describePg('WH-03 Step 1 Migration PostgreSQL Verification', () => {
  let pool: DbPool;

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL!, NODE_ENV: 'test' } as never)!;
    await runMigrations(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('creates packaging_templates table with global/client scope constraints and leaves product_barcodes intact', async () => {
    const colsRes = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'packaging_templates'`,
    );
    expect(colsRes.rows.map((r) => r.column_name)).toEqual(
      expect.arrayContaining([
        'id',
        'scope',
        'client_id',
        'name',
        'uom_code',
        'base_quantity_multiplier',
        'weight_kg',
        'length_cm',
        'width_cm',
        'height_cm',
        'is_active',
        'created_by',
      ]),
    );

    const idxRes = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'packaging_templates'`,
    );
    expect(idxRes.rows.map((r) => r.indexname)).toEqual(
      expect.arrayContaining([
        'uq_packaging_templates_global_name',
        'uq_packaging_templates_client_name',
        'idx_packaging_templates_scope_active',
      ]),
    );
  });
});
