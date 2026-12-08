import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newDb } from 'pg-mem';
import type { FastifyInstance } from 'fastify';
import { RoleSchema, type Role } from '@ops/contracts';
import type { DbPool } from '../src/db/connection.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import {
  generateSsccFromPrefix,
  validateBarcodeFormat,
  validateSsccAgainstPrefix,
} from '../src/modules/wh03/wh03.barcode.utils.js';

const wh03TestPrincipalResolver: TestPrincipalResolver = async (request) => {
  if (request.headers['x-unauthenticated'] === 'true') return;
  const actorIdHeader = request.headers['x-actor-id'];
  const actorRoleHeader = request.headers['x-actor-role'];
  const globalHeader = request.headers['x-global-warehouse-access'];
  const whIdsHeader = request.headers['x-warehouse-ids'];

  const rawRoles =
    typeof actorRoleHeader === 'string' && actorRoleHeader.trim().length > 0
      ? actorRoleHeader.split(',').map((r) => r.trim())
      : ['warehouse_admin'];
  const roles = rawRoles
    .map((r) => RoleSchema.safeParse(r))
    .filter((r): r is { success: true; data: Role } => r.success)
    .map((r) => r.data);

  const hasGlobalWarehouseAccess = globalHeader === 'false' ? false : true;
  const warehouseIds =
    typeof whIdsHeader === 'string' && whIdsHeader.trim().length > 0
      ? whIdsHeader
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  request.principal = {
    userId: typeof actorIdHeader === 'string' && actorIdHeader.trim() ? actorIdHeader.trim() : 'test-admin',
    roles: roles.length > 0 ? roles : ['warehouse_admin'],
    hasGlobalWarehouseAccess,
    warehouseIds,
  };
};

function createInMemoryPgPool(): DbPool {
  const mem = newDb({ noAstCoverageCheck: true });
  const pgAdapter = mem.adapters.createPg();
  const PoolCtor = pgAdapter.Pool as unknown as new () => DbPool;
  return new PoolCtor();
}

describe('WH-03 Product & Master Data API + DB Integration', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let warehouseAId: string;
  let warehouseBId: string;
  let clientAId: string;
  let clientBId: string;
  let productAId: string;
  let cartonUomId: string;
  let cartonBarcodeId: string;

  beforeAll(async () => {
    pool = createInMemoryPgPool();
    await runMigrations(pool, {
      maxMigration: '0020_wh03_product_media.sql',
      excludeFiles: [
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
      ],
    });
    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: wh03TestPrincipalResolver,
    });

    const whARes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: 'WH-A-01',
        name: 'Warehouse A',
        addressLine1: 'Plot 1',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560058',
      },
    });
    warehouseAId = whARes.json().data.id;

    const whBRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: 'WH-B-01',
        name: 'Warehouse B',
        addressLine1: 'Plot 2',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400001',
      },
    });
    warehouseBId = whBRes.json().data.id;

    const cARes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: 'CLIENT-A',
        legalName: 'Client A Pvt Ltd',
        displayName: 'Client A',
        billingEmail: 'a@client.in',
        billingAddress: 'Bengaluru',
      },
    });
    clientAId = cARes.json().data.id;

    const cBRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: 'CLIENT-B',
        legalName: 'Client B Pvt Ltd',
        displayName: 'Client B',
        billingEmail: 'b@client.in',
        billingAddress: 'Mumbai',
      },
    });
    clientBId = cBRes.json().data.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientAId}/allocations`,
      payload: { warehouseId: warehouseAId, ownershipRule: 'shared_allowed' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientBId}/allocations`,
      payload: { warehouseId: warehouseBId, ownershipRule: 'shared_allowed' },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('creates, lists, fetches detail, and updates a product with automatic base UOM and primary barcode', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { 'x-actor-role': 'inventory_controller' },
      payload: {
        clientId: clientAId,
        skuCode: 'sku-001',
        name: 'Organic Green Tea 100g',
        baseUom: 'unit',
        environmentType: 'ambient',
        hazardClass: 'fragile',
        pickingRule: 'FEFO',
        trackBatch: true,
        trackExpiry: true,
        shelfLifeDays: 365,
        minRemainingShelfLifeDays: 60,
        weightKg: 0.15,
        lengthCm: 10,
        widthCm: 8,
        heightCm: 5,
        primaryBarcode: {
          barcodeValue: '8901234567890',
          barcodeType: 'EAN13',
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().data;
    expect(created.skuCode).toBe('SKU-001');
    expect(created.status).toBe('draft');
    expect(created.uoms).toHaveLength(1);
    expect(created.uoms[0].isBase).toBe(true);
    expect(created.barcodes).toHaveLength(1);
    expect(created.barcodes[0].isPrimary).toBe(true);
    productAId = created.id;

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products?clientId=${clientAId}&search=8901234567890`,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().data.items).toHaveLength(1);

    const updateRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productAId}`,
      headers: { 'x-actor-role': 'inventory_controller' },
      payload: { name: 'Organic Green Tea 100g Tin' },
    });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.json().data.name).toBe('Organic Green Tea 100g Tin');
  });

  it('enforces client-scoped SKU uniqueness and cross-client barcode ambiguity', async () => {
    // Duplicate SKU within same client -> 409
    const dupSku = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId: clientAId,
        skuCode: 'SKU-001',
        name: 'Duplicate SKU',
      },
    });
    expect(dupSku.statusCode).toBe(409);

    // Same SKU and same EAN13 in Client B -> allowed
    const prodBRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId: clientBId,
        skuCode: 'SKU-001',
        name: 'Client B Organic Green Tea',
        primaryBarcode: {
          barcodeValue: '8901234567890',
          barcodeType: 'EAN13',
        },
      },
    });
    expect(prodBRes.statusCode).toBe(201);

    // Duplicate barcode within Client A -> 409
    const prodA2 = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId: clientAId,
        skuCode: 'SKU-002',
        name: 'Another Tea',
        primaryBarcode: {
          barcodeValue: '8901234567890',
          barcodeType: 'EAN13',
        },
      },
    });
    expect(prodA2.statusCode).toBe(409);

    // Context-free lookup returns explicit ambiguity
    const ambRes = await app.inject({
      method: 'GET',
      url: '/api/v1/products/lookup/barcode?barcode=8901234567890',
    });
    expect(ambRes.statusCode).toBe(200);
    expect(ambRes.json().data.resolution).toBe('ambiguous');
    expect(ambRes.json().data.matches).toHaveLength(2);

    // Client-scoped lookup returns exact match
    const exactRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/lookup/barcode?barcode=8901234567890&clientId=${clientAId}`,
    });
    expect(exactRes.statusCode).toBe(200);
    expect(exactRes.json().data.resolution).toBe('exact');
    expect(exactRes.json().data.matches[0].clientId).toBe(clientAId);
  });

  it('manages packaging UOMs, primary barcodes, deletion restrictions, and serial/precision rules', async () => {
    const uomRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productAId}/uoms`,
      payload: {
        uomCode: 'carton',
        baseQuantityMultiplier: 12,
        weightKg: 2.0,
      },
    });
    expect(uomRes.statusCode).toBe(201);
    cartonUomId = uomRes.json().data.id;

    const bcRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productAId}/barcodes`,
      payload: {
        uomCode: 'carton',
        barcodeValue: '18901234567897',
        barcodeType: 'GTIN14',
        isPrimary: true,
      },
    });
    expect(bcRes.statusCode).toBe(201);
    cartonBarcodeId = bcRes.json().data.id;

    // Cannot delete UOM while barcode references it (ON DELETE RESTRICT)
    const delUomFail = await app.inject({
      method: 'DELETE',
      url: `/api/v1/products/${productAId}/uoms/${cartonUomId}`,
    });
    expect(delUomFail.statusCode).toBe(409);

    // Delete barcode then UOM succeeds
    const delBc = await app.inject({
      method: 'DELETE',
      url: `/api/v1/products/${productAId}/barcodes/${cartonBarcodeId}`,
    });
    expect(delBc.statusCode).toBe(200);

    const delUomOk = await app.inject({
      method: 'DELETE',
      url: `/api/v1/products/${productAId}/uoms/${cartonUomId}`,
    });
    expect(delUomOk.statusCode).toBe(200);

    // Serialized product cannot use kg or fractional multiplier
    const serialKg = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId: clientAId,
        skuCode: 'SER-KG',
        name: 'Invalid Serial Kg',
        baseUom: 'kg',
        trackSerial: true,
      },
    });
    expect(serialKg.statusCode).toBe(400);

    const serialProd = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId: clientAId,
        skuCode: 'SER-UNIT',
        name: 'Serialized Router',
        baseUom: 'unit',
        trackSerial: true,
      },
    });
    expect(serialProd.statusCode).toBe(201);
    const serId = serialProd.json().data.id;

    const fracUom = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${serId}/uoms`,
      payload: { uomCode: 'carton', baseQuantityMultiplier: 2.5 },
    });
    expect(fracUom.statusCode).toBe(400);
  });

  it('enforces lifecycle transitions, warehouse scope, RBAC, audit logs, and migration idempotency', async () => {
    const activateRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productAId}/status`,
      payload: { status: 'active', reason: 'Catalog verified for inbound' },
    });
    expect(activateRes.statusCode).toBe(200);
    expect(activateRes.json().data.status).toBe('active');

    // Active -> draft rejected
    const backToDraft = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productAId}/status`,
      payload: { status: 'draft', reason: 'Revert to draft' },
    });
    expect(backToDraft.statusCode).toBe(409);

    // Scoped user for Warehouse A sees only Client A products
    const scopedList = await app.inject({
      method: 'GET',
      url: '/api/v1/products',
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': warehouseAId,
      },
    });
    expect(scopedList.statusCode).toBe(200);
    const scopedItems = scopedList.json().data.items as Array<{ clientId: string }>;
    expect(scopedItems.every((p) => p.clientId === clientAId)).toBe(true);

    // Empty warehouse scope -> default deny (0 list items, 403 direct access)
    const emptyScopeList = await app.inject({
      method: 'GET',
      url: '/api/v1/products',
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': '',
      },
    });
    expect(emptyScopeList.statusCode).toBe(200);
    expect(emptyScopeList.json().data.items).toHaveLength(0);

    const emptyScopeDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productAId}`,
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': '',
      },
    });
    expect(emptyScopeDetail.statusCode).toBe(403);

    // RBAC rejection: viewer cannot create product
    const viewerCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { 'x-actor-role': 'viewer' },
      payload: { clientId: clientAId, skuCode: 'VIEWER-1', name: 'Blocked' },
    });
    expect(viewerCreate.statusCode).toBe(403);

    // Audit logs recorded with warehouseId = null
    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productAId}/audit-logs`,
    });
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.json().data.items.length).toBeGreaterThanOrEqual(2);
    expect(auditRes.json().data.items[0].entityType).toBe('product');
    expect(auditRes.json().data.items[0].warehouseId).toBeNull();

    // Migration idempotency check
    const rerun = await runMigrations(pool, {
      maxMigration: '0020_wh03_product_media.sql',
      excludeFiles: [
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
      ],
    });
    expect(rerun.applied).toHaveLength(0);
    expect(rerun.skipped).toContain('0006_wh03_product_master.sql');
  });
});

describe('WH-03 Barcode Format & GS1 Check Digit Validation', () => {
  it('validates GS1 mod-10 check digits for EAN13, UPC, GTIN14, and SSCC', () => {
    expect(validateBarcodeFormat('4006381333931', 'EAN13')).toBeNull();
    expect(validateBarcodeFormat('4006381333932', 'EAN13')).toContain('Invalid EAN13 check digit');

    expect(validateBarcodeFormat('036000291452', 'UPC')).toBeNull();
    expect(validateBarcodeFormat('036000291453', 'UPC')).toContain('Invalid UPC check digit');

    expect(validateBarcodeFormat('10614141123459', 'GTIN14')).toBeNull();
    expect(validateBarcodeFormat('10614141123450', 'GTIN14')).toContain('Invalid GTIN14 check digit');

    expect(validateBarcodeFormat('006141411234567890', 'SSCC')).toBeNull();
    expect(validateBarcodeFormat('006141411234567891', 'SSCC')).toContain('Invalid SSCC check digit');
  });

  it('generates and validates 18-digit SSCCs against licensed GS1 company prefixes', () => {
    const sscc = generateSsccFromPrefix({
      extensionDigit: '0',
      companyPrefix: '614141',
      serialSequence: 123456789,
    });
    expect(sscc).toHaveLength(18);
    expect(sscc.startsWith('06141410123456789')).toBe(true);
    expect(validateBarcodeFormat(sscc, 'SSCC')).toBeNull();
    expect(validateSsccAgainstPrefix(sscc, '614141')).toBeNull();
    expect(validateSsccAgainstPrefix(sscc, '999999')).toContain('does not match licensed GS1 Company Prefix');
  });
});
