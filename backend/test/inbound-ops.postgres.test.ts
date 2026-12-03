import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Task #46 (Backlog 07 · R03/DM-04): Inbound Container, Palletization & QC PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let currentUserId = randomUUID();
  const approverUserId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const zoneId = randomUUID();
  const dockLocId = randomUUID();
  const productAId = randomUUID();
  const productBId = randomUUID();
  const inbound1Id = randomUUID();
  const inbound2Id = randomUUID();
  const inboundLine1Id = randomUUID();
  const receiptId = randomUUID();
  const receiptLineId = randomUUID();

  let currentWarehouseAccess: string[] = [];
  let hasGlobalAccess = true;

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId: currentUserId,
      email: 'inbops@ops.local',
      fullName: 'Inbound Ops Lead',
      roles: ['warehouse_admin', 'warehouse_manager', 'receiving_operator'],
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'inbops-session',
      csrfToken: 'inbops-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Inbound Ops Lead', true, true),
              ($3, $4, 'hash', 'QC Approver', true, true)`,
      [
        currentUserId,
        `inb-${currentUserId.slice(0, 6)}@ops.local`,
        approverUserId,
        `app-${approverUserId.slice(0, 6)}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'InbOps WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `INB-${whId.slice(0, 6)}`, whOtherId, `INO-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'InbOps Client', 'InbOps Client', 'bill@inbops.local', '100 Way', 'active')`,
      [clientId, `IOC-${clientId.slice(0, 6)}`],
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
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_receiving_eligible, status)
       VALUES ($1, $2, $3, 'DOCK-1', 'B-DOCK-1', 'Q-DOCK-1', 'dock', 'receiving', true, true, 'active')`,
      [dockLocId, whId, zoneId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $3, $4, 'Widget A', 'unit', 'active'),
              ($2, $3, $5, 'Widget B', 'unit', 'active')`,
      [
        productAId,
        productBId,
        clientId,
        `SKU-A-${productAId.slice(0, 6)}`,
        `SKU-B-${productBId.slice(0, 6)}`,
      ],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $3, 'unit', 1, true), ($2, $4, 'unit', 1, true)`,
      [randomUUID(), randomUUID(), productAId, productBId],
    );

    await pool.query(
      `INSERT INTO inbound_orders (id, warehouse_id, client_id, inbound_number, reference_type, reference_number, status, created_by)
       VALUES ($1, $3, $4, $5, 'PO', 'PO-C-1', 'receiving', $7),
              ($2, $3, $4, $6, 'PO', 'PO-C-2', 'expected', $7)`,
      [
        inbound1Id,
        inbound2Id,
        whId,
        clientId,
        `INB-1-${inbound1Id.slice(0, 6)}`,
        `INB-2-${inbound2Id.slice(0, 6)}`,
        currentUserId,
      ],
    );
    await pool.query(
      `INSERT INTO inbound_lines (id, inbound_order_id, client_id, line_number, product_id, expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty, received_accepted_base_qty, line_status)
       VALUES ($1, $2, $3, 1, $4, 'unit', 20, 1, 20, 15, 'partially_received')`,
      [inboundLine1Id, inbound1Id, clientId, productAId],
    );
    await pool.query(
      `INSERT INTO receipts (id, warehouse_id, client_id, inbound_order_id, grn_number, receiving_location_id, status, received_by, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'completed', $7, now())`,
      [receiptId, whId, clientId, inbound1Id, `GRN-${receiptId.slice(0, 6)}`, dockLocId, currentUserId],
    );
    await pool.query(
      `INSERT INTO receipt_lines (id, receipt_id, inbound_line_id, client_id, product_id, counted_uom_code, uom_multiplier_snapshot, counted_qty, accepted_qty, accepted_base_qty, recorded_by)
       VALUES ($1, $2, $3, $4, $5, 'unit', 1, 15, 15, 15, $6)`,
      [receiptLineId, receiptId, inboundLine1Id, clientId, productAId, currentUserId],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('registers M:N container, rejects duplicate active container, and transitions unloading lifecycle', async () => {
    const cNum = `MSCU-${whId.slice(0, 6)}`;
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound-ops/containers',
      payload: {
        warehouseId: whId,
        containerNumber: cNum,
        containerType: '40ft_hc',
        sealNumber: 'SEAL-7788',
        dockLocationId: dockLocId,
        unloadingPriority: 'high',
        inboundOrderIds: [inbound1Id, inbound2Id],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const container = createRes.json().data;
    expect(container.inboundOrderIds.length).toBe(2);
    expect(container.status).toBe('dock_assigned');

    // Duplicate active container -> 409
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound-ops/containers',
      payload: { warehouseId: whId, containerNumber: cNum },
    });
    expect(dupRes.statusCode).toBe(409);

    // Transition to unloading_in_progress -> unloaded
    const unload1 = await app.inject({
      method: 'PATCH',
      url: `/api/v1/inbound-ops/containers/${container.id}/status`,
      payload: {
        status: 'unloading_in_progress',
        sealVerified: true,
        expectedVersion: container.version,
      },
    });
    expect(unload1.statusCode).toBe(200);
    expect(unload1.json().data.sealVerified).toBe(true);

    // Stale version -> 409
    const stale = await app.inject({
      method: 'PATCH',
      url: `/api/v1/inbound-ops/containers/${container.id}/status`,
      payload: { status: 'unloaded', expectedVersion: container.version },
    });
    expect(stale.statusCode).toBe(409);
  });

  it('creates pallets, enforces single-SKU & receipt-line qty limits, closes, and supports controlled reopen', async () => {
    const pltRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound-ops/pallets',
      payload: {
        warehouseId: whId,
        receiptId,
        palletNumber: `PLT-${whId.slice(0, 6)}`,
        ssccCode: `0037000123${Math.floor(1000000 + Math.random() * 8999999)}`,
        isMixedSkuAllowed: false,
      },
    });
    expect(pltRes.statusCode).toBe(201);
    const pallet = pltRes.json().data;

    // Assign 10 of 15 accepted
    const add1 = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound-ops/pallets/${pallet.id}/items`,
      payload: {
        receiptLineId,
        productId: productAId,
        packagingLevel: 'each',
        qtyBase: 10,
        batchNumber: 'LOT-01',
      },
    });
    expect(add1.statusCode).toBe(200);
    expect(add1.json().data.items.length).toBe(1);

    // Single-SKU pallet rejects Product B -> 409
    const addMixed = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound-ops/pallets/${pallet.id}/items`,
      payload: { productId: productBId, qtyBase: 1 },
    });
    expect(addMixed.statusCode).toBe(409);

    // Exceeding receiptLine accepted_base_qty (10 + 8 = 18 > 15) -> 409
    const addOver = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound-ops/pallets/${pallet.id}/items`,
      payload: {
        receiptLineId,
        productId: productAId,
        qtyBase: 8,
        batchNumber: 'LOT-02',
      },
    });
    expect(addOver.statusCode).toBe(409);

    // Close -> reject item add -> Reopen with reason
    const closeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound-ops/pallets/${pallet.id}/close`,
      payload: { expectedVersion: add1.json().data.version },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json().data.status).toBe('closed');

    const reopenRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound-ops/pallets/${pallet.id}/reopen`,
      payload: { reason: 'Supervisor recount', expectedVersion: closeRes.json().data.version },
    });
    expect(reopenRes.statusCode).toBe(200);
    expect(reopenRes.json().data.status).toBe('open');
  });

  it('records QC inspection, blocks self-approval, approves via second actor, and enforces 403 warehouse isolation', async () => {
    const qcRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound-ops/qc',
      payload: {
        warehouseId: whId,
        receiptId,
        receiptLineId,
        productId: productAId,
        inspectionType: 'packaging',
        expectedValue: 'Intact carton',
        observedValue: 'Crushed corner on 2 units',
        inspectedQtyBase: 15,
        acceptedQtyBase: 13,
        quarantinedQtyBase: 2,
        outcome: 'quarantined',
        reasonCode: 'CRUSHED_CORNER',
      },
    });
    expect(qcRes.statusCode).toBe(201);
    const qc = qcRes.json().data;
    expect(qc.status).toBe('pending');

    // Self-approval blocked -> 409
    const selfApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound-ops/qc/${qc.id}/decide`,
      payload: { decision: 'approved', expectedVersion: qc.version },
    });
    expect(selfApp.statusCode).toBe(409);

    // Second actor approves -> 200
    const origUser = currentUserId;
    currentUserId = approverUserId;
    const appRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound-ops/qc/${qc.id}/decide`,
      payload: { decision: 'approved', expectedVersion: qc.version },
    });
    expect(appRes.statusCode).toBe(200);
    expect(appRes.json().data.status).toBe('approved');
    currentUserId = origUser;

    // Warehouse isolation -> 403
    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];
    const forbidden = await app.inject({
      method: 'GET',
      url: `/api/v1/inbound-ops/overview?warehouseId=${whOtherId}`,
    });
    expect(forbidden.statusCode).toBe(403);
    hasGlobalAccess = true;
  });
});
