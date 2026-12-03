import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WMS Complete E2E, RBAC & Data Integrity QA Suite', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let currentRoles: string[] = ['warehouse_admin'];
  let currentWhIds: string[] = [];
  let hasGlobal = true;
  const userId = randomUUID();

  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const zoneId = randomUUID();
  const recvLocId = randomUUID();
  const pickLocId = randomUUID();
  const stageLocId = randomUUID();
  const packLocId = randomUUID();
  const dispatchLocId = randomUUID();
  const productId = randomUUID();

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId,
      email: 'qa-e2e@ops.local',
      fullName: 'QA E2E Runner',
      roles: currentRoles as never,
      hasGlobalWarehouseAccess: hasGlobal,
      warehouseIds: currentWhIds,
      sessionId: 'qa-e2e-session',
      csrfToken: 'qa-e2e-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'QA E2E Runner', true, true)`,
      [userId, `qa-e2e-${userId.slice(0, 6)}@ops.local`],
    );

    // WH-01 + WH-02 setup
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'QA E2E WH1', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'QA E2E WH2', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `QAE-${whId.slice(0, 6)}`, whOtherId, `QAO-${whOtherId.slice(0, 6)}`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'QA E2E Client', 'QA E2E Client', 'qa@e2e.local', '100 Way', 'active')`,
      [clientId, `QEC-${clientId.slice(0, 6)}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id) VALUES ($1, $2, $3)`,
      [randomUUID(), clientId, whId],
    );
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'AMB', 'Ambient', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, whId],
    );
    await pool.query(
      `INSERT INTO locations (
         id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type,
         is_leaf_storable, is_receiving_eligible, is_putaway_eligible, is_picking_eligible, is_replenishment_eligible, is_dispatch_eligible,
         capacity_enforcement, usable_capacity_pct, max_units, unit_of_measure, status
       ) VALUES
         ($1, $6, $7, 'RCV-1', 'B-RCV-1', 'Q-RCV-1', 'dock', 'receiving', true, true, false, false, false, false, 'none', 100, null, null, 'active'),
         ($2, $6, $7, 'PCK-1', 'B-PCK-1', 'Q-PCK-1', 'bin', 'storage', true, false, true, true, true, false, 'strict', 100, 100, 'unit', 'active'),
         ($3, $6, $7, 'STG-1', 'B-STG-1', 'Q-STG-1', 'dock', 'staging', true, false, true, true, false, true, 'none', 100, null, null, 'active'),
         ($4, $6, $7, 'PAK-1', 'B-PAK-1', 'Q-PAK-1', 'bin', 'packing', true, false, true, false, false, true, 'none', 100, null, null, 'active'),
         ($5, $6, $7, 'DSP-1', 'B-DSP-1', 'Q-DSP-1', 'dock', 'dispatch', true, false, false, false, false, true, 'none', 100, null, null, 'active')`,
      [recvLocId, pickLocId, stageLocId, packLocId, dispatchLocId, whId, zoneId],
    );

    // WH-03 Product + UOM + Barcode
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status, weight_kg, length_cm, width_cm, height_cm)
       VALUES ($1, $2, $3, 'QA E2E SKU', 'unit', 'active', 2, 20, 20, 10)`,
      [productId, clientId, `QES-${productId.slice(0, 6)}`],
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

  it('executes E2E Inbound -> Receipt -> Putaway -> Ledger Reconciliation -> Order Allocation -> Picking', async () => {
    // 1. Create Inbound Order (WH-04)
    const inbRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      payload: {
        warehouseId: whId,
        clientId,
        referenceType: 'PO',
        referenceNumber: 'PO-E2E-1',
        lines: [{ productId, expectedUomCode: 'unit', expectedQty: 20 }],
      },
    });
    expect(inbRes.statusCode).toBe(201);
    const inboundId = inbRes.json().data.id;

    const relInb = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inboundId}/release`,
      payload: { version: inbRes.json().data.version },
    });
    expect(relInb.statusCode).toBe(200);

    const chkInb = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inboundId}/check-in`,
      payload: { version: relInb.json().data.version },
    });
    expect(chkInb.statusCode).toBe(200);

    // 2. Create Receipt & Record Count & Complete (WH-04)
    const recRes = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      payload: {
        warehouseId: whId,
        clientId,
        inboundOrderId: inboundId,
        receivingLocationId: recvLocId,
      },
    });
    expect(recRes.statusCode).toBe(201);
    const receiptId = recRes.json().data.id;
    const inboundLineId = inbRes.json().data.lines[0].id;

    const lineRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receiptId}/lines`,
      payload: {
        inboundLineId,
        productId,
        countedUomCode: 'unit',
        countedQty: 20,
        acceptedQty: 20,
        damagedQty: 0,
        rejectedQty: 0,
        expectedReceiptVersion: recRes.json().data.version,
      },
    });
    expect(lineRes.statusCode).toBe(201);

    const compRec = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${receiptId}/complete`,
      payload: { version: lineRes.json().data.receipt?.version ?? recRes.json().data.version + 1 },
    });
    expect(compRec.statusCode).toBe(200);

    // 3. Put-away into PCK-1 (WH-05)
    const receiptLineId =
      lineRes.json().data.line?.id ??
      lineRes.json().data.id ??
      compRec.json().data.lines?.[0]?.id;
    const matPut = await app.inject({
      method: 'POST',
      url: '/api/v1/putaway/tasks',
      payload: { receiptLineId },
    });
    expect([200, 201]).toContain(matPut.statusCode);
    const putTask = matPut.json().data.task ?? matPut.json().data;

    const claimPut = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${putTask.id}/claim`,
      payload: { version: putTask.version },
    });
    expect(claimPut.statusCode).toBe(200);

    const startPut = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${putTask.id}/start`,
      payload: { version: claimPut.json().data.version },
    });
    expect(startPut.statusCode).toBe(200);

    const execPut = await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${putTask.id}/placements`,
      payload: {
        actualLocationId: pickLocId,
        placedUomCode: 'unit',
        placedQty: 20,
        expectedTaskVersion: startPut.json().data.version,
        idempotencyKey: `e2e-put-${randomUUID()}`,
      },
    });
    expect([200, 201]).toContain(execPut.statusCode);

    // 4. Verify WH-06 Ledger & Balance Reconciliation
    const balRes = await pool.query<{ bal: string; led: string }>(
      `SELECT
         (SELECT COALESCE(SUM(on_hand_qty_base), 0) FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2)::text AS bal,
         (SELECT COALESCE(SUM(qty_delta_base), 0) FROM inventory_ledger_entries WHERE warehouse_id = $1 AND product_id = $2)::text AS led`,
      [whId, productId],
    );
    expect(Number(balRes.rows[0]?.bal)).toBe(20);
    expect(Number(balRes.rows[0]?.led)).toBe(20);

    // 5. Outbound Order -> Confirm -> Allocate -> Release (WH-08)
    const ordRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        warehouseId: whId,
        clientId,
        orderReference: 'SO-E2E-1',
        priority: 'high',
        lines: [{ productId, orderedUomCode: 'unit', orderedQty: 5 }],
      },
    });
    expect(ordRes.statusCode).toBe(201);
    const order = ordRes.json().data.order ?? ordRes.json().data;

    const confOrd = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/confirm`,
      payload: { version: order.version },
    });
    expect(confOrd.statusCode).toBe(200);

    const allocOrd = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/allocate`,
      payload: { version: confOrd.json().data.version },
    });
    expect(allocOrd.statusCode).toBe(200);
    expect(allocOrd.json().data.order.status).toBe('allocated');

    const relOrd = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/release-to-picking`,
      payload: { version: allocOrd.json().data.order.version },
    });
    expect(relOrd.statusCode).toBe(200);

    // 6. Materialize & verify Pick Task created (WH-09)
    const matPick = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      payload: { orderId: order.id },
    });
    expect([200, 201]).toContain(matPick.statusCode);

    const pickList = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/tasks?warehouseId=${whId}&orderId=${order.id}`,
    });
    expect(pickList.statusCode).toBe(200);
    expect(pickList.json().data.items.length).toBeGreaterThanOrEqual(1);
  });

  it('enforces RBAC viewer read-only and cross-warehouse isolation across modules', async () => {
    currentRoles = ['viewer'];
    const deniedProd = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/packaging`,
      payload: { packagingLevel: 'case', childQty: 6 },
    });
    expect(deniedProd.statusCode).toBe(403);

    const deniedCap = await app.inject({
      method: 'POST',
      url: '/api/v1/capacity/environmental-readings',
      payload: { warehouseId: whId, locationId: pickLocId, recordedTempC: 22 },
    });
    expect(deniedCap.statusCode).toBe(403);

    currentRoles = ['warehouse_admin'];
    hasGlobal = false;
    currentWhIds = [whId];

    const deniedCrossWh = await app.inject({
      method: 'GET',
      url: `/api/v1/capacity/overview?warehouseId=${whOtherId}`,
    });
    expect(deniedCrossWh.statusCode).toBe(403);

    hasGlobal = true;
  });
});
