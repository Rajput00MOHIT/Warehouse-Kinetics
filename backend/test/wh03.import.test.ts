import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newDb } from 'pg-mem';
import type { FastifyInstance } from 'fastify';
import { RoleSchema, PRODUCT_IMPORT_MAX_BYTES, type Role } from '@ops/contracts';
import type { DbPool } from '../src/db/connection.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';

function createInMemoryPgPool(): DbPool {
  const mem = newDb({ noAstCoverageCheck: true });
  const pgAdapter = mem.adapters.createPg();
  const PoolCtor = pgAdapter.Pool as unknown as new () => DbPool;
  return new PoolCtor();
}

const importTestPrincipalResolver: TestPrincipalResolver = async (request) => {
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
    userId:
      typeof actorIdHeader === 'string' && actorIdHeader.trim()
        ? actorIdHeader.trim()
        : 'test-admin',
    roles: roles.length > 0 ? roles : ['warehouse_admin'],
    hasGlobalWarehouseAccess,
    warehouseIds,
  };
};

describe('WH-03 CSV Bulk Import API + Validation + Atomic Commit', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let warehouseAId: string;
  let warehouseBId: string;
  let clientAId: string;
  let clientBId: string;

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
      testPrincipalResolver: importTestPrincipalResolver,
    });

    const whA = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: 'WH-IMP-A',
        name: 'Import WH A',
        addressLine1: 'Plot 1',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560058',
      },
    });
    warehouseAId = whA.json().data.id;

    const whB = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: 'WH-IMP-B',
        name: 'Import WH B',
        addressLine1: 'Plot 2',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400001',
      },
    });
    warehouseBId = whB.json().data.id;

    const cA = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: 'IMP-A',
        legalName: 'Import Client A',
        displayName: 'Import A',
        billingEmail: 'a@imp.in',
        billingAddress: 'Bengaluru',
      },
    });
    clientAId = cA.json().data.id;

    const cB = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      payload: {
        code: 'IMP-B',
        legalName: 'Import Client B',
        displayName: 'Import B',
        billingEmail: 'b@imp.in',
        billingAddress: 'Mumbai',
      },
    });
    clientBId = cB.json().data.id;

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

    // Seed one existing product in Client B with shared EAN13 to test cross-client warning
    await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: {
        clientId: clientBId,
        skuCode: 'EXISTING-B',
        name: 'Existing Client B Item',
        primaryBarcode: { barcodeValue: '8901111111111', barcodeType: 'EAN13' },
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('previews valid multi-row grouped CSV with cross-client warning, commits atomically, logs audit, and blocks replay', async () => {
    const csvContent = [
      'clientCode,skuCode,name,baseUom,status,pickingRule,trackBatch,trackExpiry,shelfLifeDays,weightKg,lengthCm,widthCm,heightCm,uomCode,uomMultiplier,barcodeValue,barcodeType,isPrimaryBarcode',
      'IMP-A,TEA-100,Green Tea 100g,unit,active,FEFO,true,true,365,0.125,10,8,5,unit,,8901111111111,EAN13,true',
      'IMP-A,TEA-100,,,,,true,true,,,,,,carton,24,18901111111118,GTIN14,true',
      'IMP-A,SUGAR-KG,Bulk Sugar,kg,draft,FIFO,false,false,,1.000,,,,kg,,SUGAR-001,CODE128,true',
    ].join('\n');

    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      headers: { 'x-actor-role': 'inventory_controller' },
      payload: { clientId: clientAId, csvContent },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json().data;
    expect(preview.eligibleForCommit).toBe(true);
    expect(preview.totalRows).toBe(3);
    expect(preview.validRows).toBe(3);
    expect(preview.invalidRows).toBe(0);
    expect(preview.productCount).toBe(2);
    expect(preview.warningCount).toBe(1);
    expect(preview.warnings[0].code).toBe('CROSS_CLIENT_BARCODE_MATCH');

    const commitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/commit',
      headers: { 'x-actor-role': 'inventory_controller' },
      payload: { clientId: clientAId, csvContent, previewHash: preview.previewHash },
    });
    expect(commitRes.statusCode).toBe(201);
    const committed = commitRes.json().data;
    expect(committed.productsCreated).toBe(2);
    expect(committed.uomsCreated).toBe(3); // 2 base + 1 carton
    expect(committed.barcodesCreated).toBe(3);
    expect(committed.productIds).toHaveLength(2);

    // Replay commit must return 409 CONFLICT
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/commit',
      headers: { 'x-actor-role': 'inventory_controller' },
      payload: { clientId: clientAId, csvContent, previewHash: preview.previewHash },
    });
    expect(replayRes.statusCode).toBe(409);

    // Verify audit log created
    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${committed.productIds[0]}/audit-logs`,
    });
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.json().data.items[0].action).toBe('bulk_import');
    expect(auditRes.json().data.items[0].warehouseId).toBeNull();
  });

  it('rejects missing/invalid headers, malformed rows, invalid precision, invalid UOMs, and invalid tracking rules', async () => {
    const badHeaders = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { clientId: clientAId, csvContent: 'unknownCol,name\nX,Y' },
    });
    expect(badHeaders.statusCode).toBe(200);
    expect(badHeaders.json().data.eligibleForCommit).toBe(false);
    expect(badHeaders.json().data.errors[0].code).toBe('CSV_HEADER_ERROR');

    const malformedRow = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { clientId: clientAId, csvContent: 'skuCode,name\nSKU-X' },
    });
    expect(malformedRow.statusCode).toBe(200);
    expect(malformedRow.json().data.eligibleForCommit).toBe(false);

    const invalidRulesCsv = [
      'skuCode,name,baseUom,pickingRule,trackSerial,trackExpiry,weightKg,lengthCm,widthCm,heightCm,uomCode,uomMultiplier',
      'BAD-PREC,Bad Precision,kg,FIFO,false,false,1.12345,10.123,5,5,,',
      'BAD-TRACK,Bad Tracking,kg,FEFO,true,false,1,10,5,5,carton,-2',
    ].join('\n');

    const rulesPreview = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { clientId: clientAId, csvContent: invalidRulesCsv },
    });
    expect(rulesPreview.statusCode).toBe(200);
    const p = rulesPreview.json().data;
    expect(p.eligibleForCommit).toBe(false);
    expect(p.invalidRows).toBe(2);

    // Attempting to commit invalid preview must fail with 400 and insert 0 rows
    const commitBad = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/commit',
      payload: { clientId: clientAId, csvContent: invalidRulesCsv, previewHash: p.previewHash },
    });
    expect(commitBad.statusCode).toBe(400);
  });

  it('detects intra-file duplicates, DB conflicts between preview and commit, and rolls back atomically', async () => {
    const dupCsv = [
      'skuCode,name,barcodeValue,barcodeType',
      'DUP-1,Item One,8902222222222,EAN13',
      'DUP-1,Item One,,',
      'DUP-2,Item Two,8902222222222,EAN13',
    ].join('\n');

    const dupPreview = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { clientId: clientAId, csvContent: dupCsv },
    });
    expect(dupPreview.json().data.eligibleForCommit).toBe(false);
    const codes = (dupPreview.json().data.errors as Array<{ code: string }>).map((e) => e.code);
    expect(codes).toContain('DUPLICATE_SKU_IN_FILE');
    expect(codes).toContain('DUPLICATE_BARCODE_IN_FILE');

    // Race-condition simulation: valid preview, then another request creates SKU-RACE-2 before commit
    const raceCsv = [
      'skuCode,name',
      'RACE-1,Race Product 1',
      'RACE-2,Race Product 2',
    ].join('\n');

    const racePreview = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { clientId: clientAId, csvContent: raceCsv },
    });
    expect(racePreview.json().data.eligibleForCommit).toBe(true);

    await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      payload: { clientId: clientAId, skuCode: 'RACE-2', name: 'Conflicting Product' },
    });

    const raceCommit = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/commit',
      payload: {
        clientId: clientAId,
        csvContent: raceCsv,
        previewHash: racePreview.json().data.previewHash,
      },
    });
    expect(raceCommit.statusCode).toBe(409);

    // RACE-1 must NOT have been partially committed!
    const checkRace1 = await app.inject({
      method: 'GET',
      url: `/api/v1/products?clientId=${clientAId}&search=RACE-1`,
    });
    expect(checkRace1.json().data.items).toHaveLength(0);
  });

  it('enforces RBAC, warehouse-scoped client access, empty scope default-deny, and size/row limits', async () => {
    const validCsv = 'clientCode,skuCode,name\nIMP-B,SCOPE-1,Scoped Item';

    // Viewer RBAC rejection
    const viewerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      headers: { 'x-actor-role': 'viewer' },
      payload: { clientId: clientBId, csvContent: validCsv },
    });
    expect(viewerRes.statusCode).toBe(403);

    // Warehouse A user cannot import for Client B
    const crossScopeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': warehouseAId,
      },
      payload: { clientId: clientBId, csvContent: validCsv },
    });
    expect(crossScopeRes.statusCode).toBe(403);

    // Empty warehouse scope -> default deny
    const emptyScopeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      headers: {
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': '',
      },
      payload: { csvContent: validCsv },
    });
    expect(emptyScopeRes.statusCode).toBe(403);

    // Row limit (> 1000 rows)
    const manyRows = ['skuCode,name'];
    for (let i = 1; i <= 1001; i += 1) {
      manyRows.push(`LIM-${i},Product ${i}`);
    }
    const rowLimitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { clientId: clientAId, csvContent: manyRows.join('\n') },
    });
    expect(rowLimitRes.statusCode).toBe(400);

    // Size limit (> 2 MiB)
    const oversized = 'skuCode,name\nBIG-1,' + 'A'.repeat(PRODUCT_IMPORT_MAX_BYTES + 10);
    const sizeLimitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/import/preview',
      payload: { clientId: clientAId, csvContent: oversized },
    });
    expect(sizeLimitRes.statusCode).toBe(400);
  });
});
