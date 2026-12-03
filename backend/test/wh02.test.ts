import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newDb } from 'pg-mem';
import type { FastifyInstance } from 'fastify';
import type { DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

function createInMemoryPgPool(): DbPool {
  const mem = newDb({ noAstCoverageCheck: true });
  const pgAdapter = mem.adapters.createPg();
  const PoolCtor = pgAdapter.Pool as unknown as new () => DbPool;
  return new PoolCtor();
}

describe('WH-02 Client & Contract Setup API + DB Integration', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let warehouseId: string;
  let clientId: string;
  let contract1Id: string;
  let contract2Id: string;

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
      testPrincipalResolver: headerTestPrincipalResolver,
    });

    const whRes = await app.inject({
      method: 'POST',
      url: '/api/v1/warehouses',
      payload: {
        code: 'WH-MUM-01',
        name: 'Mumbai Bhiwandi 3PL',
        addressLine1: 'Bhiwandi Logistics Park',
        city: 'Thane',
        state: 'Maharashtra',
        postalCode: '421302',
      },
    });
    warehouseId = whRes.json().data.id;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('creates client, contact, warehouse allocation, and activates client', async () => {
    const cRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: { 'x-actor-id': 'fin-creator', 'x-actor-role': 'finance_manager' },
      payload: {
        code: 'retail-co',
        legalName: 'Retail Co India Pvt Ltd',
        displayName: 'Retail Co',
        taxCountry: 'IN',
        taxIdType: 'IN_GSTIN',
        taxIdentifier: '27AAAPA1234A1Z5',
        billingEmail: 'ap@retailco.in',
        billingAddress: 'Andheri East, Mumbai',
      },
    });
    expect(cRes.statusCode).toBe(201);
    expect(cRes.json().data.code).toBe('RETAIL-CO');
    expect(cRes.json().data.status).toBe('onboarding');
    clientId = cRes.json().data.id;

    // Cannot activate without warehouse allocation
    const earlyActivate = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/status`,
      payload: { status: 'active', reason: 'Attempting early activation' },
    });
    expect(earlyActivate.statusCode).toBe(400);

    const allocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/allocations`,
      payload: { warehouseId, ownershipRule: 'dedicated_only' },
    });
    expect(allocRes.statusCode).toBe(201);

    const activateRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/status`,
      payload: { status: 'active', reason: 'Onboarding checks completed' },
    });
    expect(activateRes.statusCode).toBe(200);
    expect(activateRes.json().data.status).toBe('active');
  });

  it('enforces creator != approver and role-based approval (finance_manager / warehouse_owner)', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts`,
      headers: { 'x-actor-id': 'fin-creator', 'x-actor-role': 'finance_manager' },
      payload: {
        warehouseId,
        contractNumber: 'CNT-RETAIL-2026-V1',
        effectiveDate: '2026-01-01',
        expiryDate: '2026-12-31',
        billingFrequency: 'monthly',
        freeStorageDays: 7,
        minimumBillingAmount: 50000,
        rules: [
          {
            chargeCategory: 'storage',
            activityType: 'pallet_storage',
            billingUnit: 'pallet_day',
            rateAmount: 45,
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    contract1Id = createRes.json().data.id;

    const submitRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contract1Id}/submit`,
      headers: { 'x-actor-id': 'fin-creator', 'x-actor-role': 'finance_manager' },
    });
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.json().data.status).toBe('pending_approval');

    // Creator cannot approve own contract (403)
    const selfApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contract1Id}/approve`,
      headers: { 'x-actor-id': 'fin-creator', 'x-actor-role': 'finance_manager' },
    });
    expect(selfApprove.statusCode).toBe(403);

    // warehouse_admin cannot approve (must be finance_manager or warehouse_owner) (403)
    const wrongRoleApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contract1Id}/approve`,
      headers: { 'x-actor-id': 'admin-user', 'x-actor-role': 'warehouse_admin' },
    });
    expect(wrongRoleApprove.statusCode).toBe(403);

    // Independent warehouse_owner approves (200)
    const ownerApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contract1Id}/approve`,
      headers: { 'x-actor-id': 'owner-1', 'x-actor-role': 'warehouse_owner' },
    });
    expect(ownerApprove.statusCode).toBe(200);
    expect(ownerApprove.json().data.status).toBe('active');
    expect(ownerApprove.json().data.approvedBy).toBe('owner-1');
  });

  it('blocks in-place rate edits on active contracts and rejects overlapping active contracts', async () => {
    const editActiveRule = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contract1Id}/rules`,
      payload: {
        chargeCategory: 'handling',
        activityType: 'inbound_unloading',
        billingUnit: 'carton',
        rateAmount: 12,
      },
    });
    expect(editActiveRule.statusCode).toBe(409);

    // Create overlapping contract v2 and try to approve
    const c2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts`,
      headers: { 'x-actor-id': 'fin-creator', 'x-actor-role': 'finance_manager' },
      payload: {
        warehouseId,
        contractNumber: 'CNT-RETAIL-2026-V2',
        effectiveDate: '2026-06-01',
        expiryDate: '2027-05-31',
        rules: [
          {
            chargeCategory: 'storage',
            activityType: 'pallet_storage',
            billingUnit: 'pallet_day',
            rateAmount: 50,
          },
        ],
      },
    });
    expect(c2Res.statusCode).toBe(201);
    contract2Id = c2Res.json().data.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contract2Id}/submit`,
      headers: { 'x-actor-id': 'fin-creator', 'x-actor-role': 'finance_manager' },
    });

    const overlapApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contract2Id}/approve`,
      headers: { 'x-actor-id': 'owner-1', 'x-actor-role': 'warehouse_owner' },
    });
    expect(overlapApprove.statusCode).toBe(409);
  });

  it('prevents offboarding when active contract or WH-01 zone reference exists, and logs global audit events', async () => {
    const offboardActive = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/status`,
      payload: { status: 'offboarded', reason: 'Attempt offboard with active contract' },
    });
    expect(offboardActive.statusCode).toBe(409);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/v1/clients/${clientId}/audit-logs`,
    });
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.json().data.items.length).toBeGreaterThanOrEqual(4);
  });

  it('supports contract rejection and termination, and blocks offboarding when WH-01 zone references client', async () => {
    // Reject contract2 (pending_approval -> draft)
    const rejectRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contract2Id}/reject`,
      headers: { 'x-actor-id': 'owner-1', 'x-actor-role': 'warehouse_owner' },
      payload: { reason: 'Rate needs revision for Q3' },
    });
    expect(rejectRes.statusCode).toBe(200);
    expect(rejectRes.json().data.status).toBe('draft');
    expect(rejectRes.json().data.rejectionReason).toBe('Rate needs revision for Q3');

    // Terminate contract1 (active -> terminated)
    const termRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/contracts/${contract1Id}/terminate`,
      headers: { 'x-actor-id': 'owner-1', 'x-actor-role': 'warehouse_owner' },
      payload: { reason: 'Replaced by new agreement' },
    });
    expect(termRes.statusCode).toBe(200);
    expect(termRes.json().data.status).toBe('terminated');

    // Create a WH-01 dedicated zone referencing clientId
    const zoneRes = await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/zones`,
      payload: {
        code: 'Z-RETAIL',
        name: 'Retail Dedicated Zone',
        clientAllocationMode: 'dedicated',
        defaultClientId: clientId,
      },
    });
    expect(zoneRes.statusCode).toBe(201);

    // Offboarding must still be blocked due to WH-01 zone reference (even with 0 active contracts)
    const offboardZoneRef = await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/status`,
      payload: { status: 'offboarded', reason: 'Attempt offboard while zone linked' },
    });
    expect(offboardZoneRef.statusCode).toBe(409);
  });
});
