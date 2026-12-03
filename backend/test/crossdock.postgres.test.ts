import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Task #43 (Backlog 04): Opportunistic & Planned Cross-Docking Live PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const userId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const zoneId = randomUUID();
  const recvLocId = randomUUID();
  const stageLocId = randomUUID();
  const productPlannedId = randomUUID();
  const productOppId = randomUUID();
  const productQuarantineId = randomUUID();

  const plannedInboundOrderId = randomUUID();
  const plannedInboundLineId = randomUUID();
  const plannedOutboundOrderId = randomUUID();
  const plannedOutboundLineId = randomUUID();

  const oppInboundOrderId = randomUUID();
  const oppInboundLineId = randomUUID();
  const oppReceiptId = randomUUID();
  const oppReceiptLineId = randomUUID();
  const oppOutboundOrderId = randomUUID();
  const oppOutboundLineId = randomUUID();

  const quarantineInboundOrderId = randomUUID();
  const quarantineInboundLineId = randomUUID();
  const quarantineReceiptId = randomUUID();
  const quarantineReceiptLineId = randomUUID();
  const quarantineOutboundOrderId = randomUUID();
  const quarantineOutboundLineId = randomUUID();

  let currentWarehouseAccess: string[] = [];
  let hasGlobalAccess = true;

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId,
      email: 'crossdock@ops.local',
      fullName: 'Cross-Dock Operator',
      roles: ['warehouse_admin', 'warehouse_manager', 'operator'],
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'cd-session',
      csrfToken: 'cd-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Cross-Dock Operator', true, true)`,
      [userId, `cd-${userId.slice(0, 6)}@ops.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'CD WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `CD-${whId.slice(0, 6)}`, whOtherId, `CDO-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'CD Client LLC', 'CD Client', 'bill@cd.local', '100 Way', 'active')`,
      [clientId, `CDC-${clientId.slice(0, 6)}`],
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
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_picking_eligible, is_dispatch_eligible, status)
       VALUES ($1, $2, $3, 'RCV-01', 'BAR-RCV-01', 'QR-RCV-01', 'dock', 'receiving', true, false, false, 'active'),
              ($4, $2, $3, 'STG-01', 'BAR-STG-01', 'QR-STG-01', 'dock', 'staging', true, true, true, 'active')`,
      [recvLocId, whId, zoneId, stageLocId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $4, $5, 'Planned SKU', 'unit', 'active'),
              ($2, $4, $6, 'Opportunistic SKU', 'unit', 'active'),
              ($3, $4, $7, 'Quarantine SKU', 'unit', 'active')`,
      [
        productPlannedId,
        productOppId,
        productQuarantineId,
        clientId,
        `SKU-PL-${productPlannedId.slice(0, 6)}`,
        `SKU-OP-${productOppId.slice(0, 6)}`,
        `SKU-QR-${productQuarantineId.slice(0, 6)}`,
      ],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $4, 'unit', 1, true),
              ($2, $5, 'unit', 1, true),
              ($3, $6, 'unit', 1, true)`,
      [randomUUID(), randomUUID(), randomUUID(), productPlannedId, productOppId, productQuarantineId],
    );

    // 1. Planned Cross-Dock fixtures (expected inbound + confirmed outbound)
    await pool.query(
      `INSERT INTO inbound_orders (id, warehouse_id, client_id, inbound_number, reference_type, reference_number, status, created_by)
       VALUES ($1, $2, $3, $4, 'PO', 'PO-PL-1', 'expected', $5)`,
      [plannedInboundOrderId, whId, clientId, `INB-PL-${plannedInboundOrderId.slice(0, 6)}`, userId],
    );
    await pool.query(
      `INSERT INTO inbound_lines (id, inbound_order_id, client_id, line_number, product_id, expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty, line_status)
       VALUES ($1, $2, $3, 1, $4, 'unit', 20, 1, 20, 'open')`,
      [plannedInboundLineId, plannedInboundOrderId, clientId, productPlannedId],
    );
    await pool.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, created_by)
       VALUES ($1, $2, 'REF-PL-1', $3, $4, 'confirmed', 'high', $5)`,
      [plannedOutboundOrderId, `OUT-PL-${plannedOutboundOrderId.slice(0, 6)}`, whId, clientId, userId],
    );
    await pool.query(
      `INSERT INTO outbound_order_lines (id, order_id, line_number, warehouse_id, client_id, product_id, ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty, line_status)
       VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, 15, 15, 'open')`,
      [plannedOutboundLineId, plannedOutboundOrderId, whId, clientId, productPlannedId],
    );

    // 2. Opportunistic Cross-Dock fixtures (completed receipt + available unreserved stock at RCV-01 + confirmed outbound)
    await pool.query(
      `INSERT INTO inbound_orders (id, warehouse_id, client_id, inbound_number, reference_type, reference_number, status, created_by)
       VALUES ($1, $2, $3, $4, 'PO', 'PO-OP-1', 'completed', $5)`,
      [oppInboundOrderId, whId, clientId, `INB-OP-${oppInboundOrderId.slice(0, 6)}`, userId],
    );
    await pool.query(
      `INSERT INTO inbound_lines (id, inbound_order_id, client_id, line_number, product_id, expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty, received_accepted_base_qty, line_status)
       VALUES ($1, $2, $3, 1, $4, 'unit', 12, 1, 12, 12, 'received')`,
      [oppInboundLineId, oppInboundOrderId, clientId, productOppId],
    );
    await pool.query(
      `INSERT INTO receipts (id, warehouse_id, client_id, inbound_order_id, grn_number, receiving_location_id, status, received_by, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'completed', $7, now())`,
      [oppReceiptId, whId, clientId, oppInboundOrderId, `GRN-OP-${oppReceiptId.slice(0, 6)}`, recvLocId, userId],
    );
    await pool.query(
      `INSERT INTO receipt_lines (id, receipt_id, inbound_line_id, client_id, product_id, counted_uom_code, uom_multiplier_snapshot, counted_qty, accepted_qty, accepted_base_qty, recorded_by)
       VALUES ($1, $2, $3, $4, $5, 'unit', 1, 12, 12, 12, $6)`,
      [oppReceiptLineId, oppReceiptId, oppInboundLineId, clientId, productOppId, userId],
    );
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, on_hand_qty_base, reserved_qty_base, stock_state)
       VALUES ($1, $2, $3, $4, $5, 'unit', 12, 0, 'available')`,
      [randomUUID(), whId, clientId, productOppId, recvLocId],
    );
    await pool.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, created_by)
       VALUES ($1, $2, 'REF-OP-1', $3, $4, 'confirmed', 'urgent', $5)`,
      [oppOutboundOrderId, `OUT-OP-${oppOutboundOrderId.slice(0, 6)}`, whId, clientId, userId],
    );
    await pool.query(
      `INSERT INTO outbound_order_lines (id, order_id, line_number, warehouse_id, client_id, product_id, ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty, line_status)
       VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, 10, 10, 'open')`,
      [oppOutboundLineId, oppOutboundOrderId, whId, clientId, productOppId],
    );

    // 3. Quarantine / Ineligible fixture (stock is in quarantine, 0 available)
    await pool.query(
      `INSERT INTO inbound_orders (id, warehouse_id, client_id, inbound_number, reference_type, reference_number, status, created_by)
       VALUES ($1, $2, $3, $4, 'PO', 'PO-QR-1', 'completed', $5)`,
      [quarantineInboundOrderId, whId, clientId, `INB-QR-${quarantineInboundOrderId.slice(0, 6)}`, userId],
    );
    await pool.query(
      `INSERT INTO inbound_lines (id, inbound_order_id, client_id, line_number, product_id, expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty, received_accepted_base_qty, line_status)
       VALUES ($1, $2, $3, 1, $4, 'unit', 5, 1, 5, 5, 'received')`,
      [quarantineInboundLineId, quarantineInboundOrderId, clientId, productQuarantineId],
    );
    await pool.query(
      `INSERT INTO receipts (id, warehouse_id, client_id, inbound_order_id, grn_number, receiving_location_id, status, received_by, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'completed', $7, now())`,
      [quarantineReceiptId, whId, clientId, quarantineInboundOrderId, `GRN-QR-${quarantineReceiptId.slice(0, 6)}`, recvLocId, userId],
    );
    await pool.query(
      `INSERT INTO receipt_lines (id, receipt_id, inbound_line_id, client_id, product_id, counted_uom_code, uom_multiplier_snapshot, counted_qty, accepted_qty, accepted_base_qty, recorded_by)
       VALUES ($1, $2, $3, $4, $5, 'unit', 1, 5, 5, 5, $6)`,
      [quarantineReceiptLineId, quarantineReceiptId, quarantineInboundLineId, clientId, productQuarantineId, userId],
    );
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, on_hand_qty_base, reserved_qty_base, stock_state)
       VALUES ($1, $2, $3, $4, $5, 'unit', 5, 0, 'quarantined')`,
      [randomUUID(), whId, clientId, productQuarantineId, recvLocId],
    );
    await pool.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, created_by)
       VALUES ($1, $2, 'REF-QR-1', $3, $4, 'confirmed', 'normal', $5)`,
      [quarantineOutboundOrderId, `OUT-QR-${quarantineOutboundOrderId.slice(0, 6)}`, whId, clientId, userId],
    );
    await pool.query(
      `INSERT INTO outbound_order_lines (id, order_id, line_number, warehouse_id, client_id, product_id, ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty, line_status)
       VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, 5, 5, 'open')`,
      [quarantineOutboundLineId, quarantineOutboundOrderId, whId, clientId, productQuarantineId],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('matches planned cross-dock candidates from expected inbound lines', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/cross-dock/match',
      payload: {
        warehouseId: whId,
        mode: 'planned',
        inboundOrderId: plannedInboundOrderId,
        stagingLocationId: stageLocId,
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.createdCount).toBe(1);
    expect(body.data.plans[0].mode).toBe('planned');
    expect(body.data.plans[0].status).toBe('proposed_match');
    expect(body.data.plans[0].plannedQtyBase).toBe(15);
    expect(['eligible', 'partially_eligible']).toContain(body.data.plans[0].eligibilityStatus);
  });

  it('matches opportunistic cross-dock candidates and rejects quarantine stock with explainability', async () => {
    const quarantineRes = await app.inject({
      method: 'POST',
      url: '/api/v1/cross-dock/match',
      payload: {
        warehouseId: whId,
        mode: 'opportunistic',
        receiptId: quarantineReceiptId,
        stagingLocationId: stageLocId,
      },
    });
    expect(quarantineRes.statusCode).toBe(200);
    expect(quarantineRes.json().data.createdCount).toBe(0);
    expect(quarantineRes.json().data.ineligibleReasons.length).toBeGreaterThan(0);

    const oppRes = await app.inject({
      method: 'POST',
      url: '/api/v1/cross-dock/match',
      payload: {
        warehouseId: whId,
        mode: 'opportunistic',
        receiptId: oppReceiptId,
        stagingLocationId: stageLocId,
      },
    });
    expect(oppRes.statusCode).toBe(200);
    const body = oppRes.json();
    expect(body.data.createdCount).toBe(1);
    expect(body.data.plans[0].mode).toBe('opportunistic');
    expect(body.data.plans[0].plannedQtyBase).toBe(10);
  });

  it('confirms, stages partially & fully via WH-07 + WH-08, enforces idempotency and 409 version lock', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/cross-dock/plans?warehouseId=${whId}&mode=opportunistic`,
    });
    expect(listRes.statusCode).toBe(200);
    const plan = listRes.json().data[0];

    // Confirm
    const confirmRes = await app.inject({
      method: 'POST',
      url: `/api/v1/cross-dock/plans/${plan.id}/confirm`,
      payload: { version: plan.version },
    });
    expect(confirmRes.statusCode).toBe(200);
    expect(confirmRes.json().data.status).toBe('confirmed');

    // Stale version conflict
    const conflictRes = await app.inject({
      method: 'POST',
      url: `/api/v1/cross-dock/plans/${plan.id}/stage`,
      payload: {
        stagingLocationId: stageLocId,
        qtyBase: 4,
        expectedVersion: plan.version, // stale
      },
    });
    expect(conflictRes.statusCode).toBe(409);

    // Partial stage (4 of 10)
    const idemKey = `cd-idem-${randomUUID()}`;
    const stage1 = await app.inject({
      method: 'POST',
      url: `/api/v1/cross-dock/plans/${plan.id}/stage`,
      payload: {
        stagingLocationId: stageLocId,
        qtyBase: 4,
        idempotencyKey: idemKey,
        expectedVersion: confirmRes.json().data.version,
      },
    });
    expect(stage1.statusCode).toBe(200);
    expect(stage1.json().data.status).toBe('partially_fulfilled');
    expect(stage1.json().data.stagedQtyBase).toBe(4);

    // Idempotent duplicate returns same state without double-staging
    const stageDup = await app.inject({
      method: 'POST',
      url: `/api/v1/cross-dock/plans/${plan.id}/stage`,
      payload: {
        stagingLocationId: stageLocId,
        qtyBase: 4,
        idempotencyKey: idemKey,
      },
    });
    expect(stageDup.statusCode).toBe(200);
    expect(stageDup.json().data.stagedQtyBase).toBe(4);

    // Complete remaining 6 -> ready_for_dispatch
    const stage2 = await app.inject({
      method: 'POST',
      url: `/api/v1/cross-dock/plans/${plan.id}/stage`,
      payload: {
        stagingLocationId: stageLocId,
        qtyBase: 6,
        idempotencyKey: `cd-idem-${randomUUID()}`,
        expectedVersion: stage1.json().data.version,
      },
    });
    expect(stage2.statusCode).toBe(200);
    expect(stage2.json().data.status).toBe('ready_for_dispatch');
    expect(stage2.json().data.stagedQtyBase).toBe(10);

    // Verify WH-08 allocation reserved stock at staging location
    const balRes = await pool.query(
      `SELECT reserved_qty_base FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3`,
      [whId, productOppId, stageLocId],
    );
    expect(Number(balRes.rows[0]?.reserved_qty_base ?? 0)).toBeGreaterThanOrEqual(10);
  });

  it('cancels a planned cross-dock plan and enforces warehouse isolation', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/cross-dock/plans?warehouseId=${whId}&mode=planned`,
    });
    const plan = listRes.json().data[0];

    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/cross-dock/plans/${plan.id}/cancel`,
      payload: { reason: 'Outbound order cancelled by planner' },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().data.status).toBe('cancelled');
    expect(cancelRes.json().data.cancelReason).toBe('Outbound order cancelled by planner');

    const summaryRes = await app.inject({
      method: 'GET',
      url: `/api/v1/cross-dock/summary?warehouseId=${whId}`,
    });
    expect(summaryRes.statusCode).toBe(200);
    expect(summaryRes.json().data.readyForDispatchCount).toBe(1);

    // Warehouse scoping 403 check
    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];
    const forbiddenRes = await app.inject({
      method: 'GET',
      url: `/api/v1/cross-dock/plans?warehouseId=${whOtherId}`,
    });
    expect(forbiddenRes.statusCode).toBe(403);
    hasGlobalAccess = true;
  });
});
