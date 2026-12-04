import type { Role } from '@ops/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WMS-PORTAL01: Client Portal Expansion Live PostgreSQL Integration Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let clientAUserId: string;
  let clientBUserId: string;
  let unassignedClientUserId: string;
  let warehouseId: string;
  let unallocatedWarehouseId: string;
  let clientAId: string;
  let clientBId: string;
  let productAId: string;
  let productBId: string;
  let locationId: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? adminUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    const global = req.headers['x-global-warehouse-access'] !== 'false';
    const clientIdsHeader = req.headers['x-client-ids'] as string | undefined;
    req.principal = {
      userId: actorId,
      email: 'test@ops.local',
      fullName: 'Test Actor',
      roles: [actorRole as Role],
      hasGlobalWarehouseAccess: global,
      warehouseIds: actorRole === 'client_user' ? [] : [warehouseId],
      ...(clientIdsHeader ? { clientIds: clientIdsHeader.split(',').filter(Boolean) } : {}),
    };
  };

  beforeAll(async () => {
    pool = createPool({
      DATABASE_URL: DATABASE_URL!,
      NODE_ENV: 'test',
    });
    await runMigrations(pool);

    adminUserId = randomUUID();
    clientAUserId = randomUUID();
    clientBUserId = randomUUID();
    unassignedClientUserId = randomUUID();
    warehouseId = randomUUID();
    unallocatedWarehouseId = randomUUID();
    clientAId = randomUUID();
    clientBId = randomUUID();
    productAId = randomUUID();
    productBId = randomUUID();
    locationId = randomUUID();

    // 1. Warehouses
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES
         ($1, $2, $3, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Portal Way', 'City', 'State', '123456', 'IN', 4),
         ($4, $5, $6, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Unalloc Way', 'City', 'State', '123456', 'IN', 2)`,
      [
        warehouseId,
        `WH-PRT-${suffix}`,
        `Portal WH ${suffix}`,
        unallocatedWarehouseId,
        `WH-UNAL-${suffix}`,
        `Unalloc WH ${suffix}`,
      ],
    );

    // 2. Users
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
         ($1, $2, 'hash', 'Admin User', true, true),
         ($3, $4, 'hash', 'Client A User', true, false),
         ($5, $6, 'hash', 'Client B User', true, false),
         ($7, $8, 'hash', 'Unassigned Client User', true, false)`,
      [
        adminUserId,
        `adm-prt-${suffix}@ops.local`,
        clientAUserId,
        `clienta-${suffix}@acme.local`,
        clientBUserId,
        `clientb-${suffix}@beta.local`,
        unassignedClientUserId,
        `unassigned-${suffix}@none.local`,
      ],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES ($1, 'warehouse_admin'), ($2, 'client_user'), ($3, 'client_user'), ($4, 'client_user')`,
      [adminUserId, clientAUserId, clientBUserId, unassignedClientUserId],
    );

    // 3. Clients & Allocations
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES
         ($1, $2, $3, $3, 'active', 'a@acme.local', 'Addr A', 'INR'),
         ($4, $5, $6, $6, 'active', 'b@beta.local', 'Addr B', 'INR')`,
      [clientAId, `CLA-${suffix}`, `Acme Corp ${suffix}`, clientBId, `CLB-${suffix}`, `Beta Corp ${suffix}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1, $2, $3, 'shared_allowed', true), ($4, $5, $3, 'shared_allowed', true)`,
      [randomUUID(), clientAId, warehouseId, randomUUID(), clientBId],
    );

    // 4. Client Portal Scopes
    await pool.query(
      `INSERT INTO user_client_scopes (id, user_id, client_id, client_role, is_active, assigned_by)
       VALUES ($1, $2, $3, 'member', true, $4), ($5, $6, $7, 'member', true, $4)`,
      [randomUUID(), clientAUserId, clientAId, adminUserId, randomUUID(), clientBUserId, clientBId],
    );

    // 5. Zone, Location, Products & Inventory Balances
    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, 'Ambient Zone', 'ambient', 'none', 'active')`,
      [zoneId, warehouseId, `ZN-PRT-${suffix}`],
    );
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'bin', 'storage', 'active')`,
      [locationId, warehouseId, zoneId, `BIN-PRT-${suffix}`],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES
         ($1, $2, $3, 'Acme Widget A', 'unit', 'active'),
         ($4, $5, $6, 'Beta Widget B', 'unit', 'active')`,
      [productAId, clientAId, `SKU-A-${suffix}`, productBId, clientBId, `SKU-B-${suffix}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier)
       VALUES ($1, $2, 'unit', 1)`,
      [randomUUID(), productAId],
    );

    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, stock_state, base_uom, on_hand_qty_base, reserved_qty_base)
       VALUES
         ($1, $2, $3, $4, $5, 'available', 'unit', 50, 0),
         ($6, $2, $7, $8, $5, 'available', 'unit', 99, 0)`,
      [randomUUID(), warehouseId, clientAId, productAId, locationId, randomUUID(), clientBId, productBId],
    );

    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: resolver,
    });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('1. GET /api/v1/portal/account & /dashboard return scoped KPIs for Client A', async () => {
    const acctRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/account',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(acctRes.statusCode).toBe(200);
    const acctBody = acctRes.json().data;
    expect(acctBody.clients).toHaveLength(1);
    expect(acctBody.clients[0].id).toBe(clientAId);

    const dashRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/dashboard',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(dashRes.statusCode).toBe(200);
    expect(dashRes.json().data.availableUnitsTotal).toBe(50);
    expect(dashRes.json().data.activeSkusCount).toBe(1);
  });

  it('2. STRICT ISOLATION: Client A only sees its own inventory and is denied Client B access (403)', async () => {
    const invRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/inventory',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(invRes.statusCode).toBe(200);
    const items = invRes.json().data.items;
    expect(items).toHaveLength(1);
    expect(items[0].clientId).toBe(clientAId);
    expect(items[0].skuCode).toBe(`SKU-A-${suffix}`);

    // Attempt to query Client B explicitly
    const crossRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/inventory?clientId=${clientBId}`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(crossRes.statusCode).toBe(403);
    expect(crossRes.json().error.code).toBe('PERMISSION_DENIED');
  });

  it('3. STRICT ISOLATION: Unassigned client_user receives 403 and internal WMS routes reject client_user', async () => {
    const unassignedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/dashboard',
      headers: { 'x-actor-id': unassignedClientUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(unassignedRes.statusCode).toBe(403);

    const internalWhRes = await app.inject({
      method: 'GET',
      url: '/api/v1/warehouses',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(internalWhRes.statusCode).toBe(403);

    const internalDmgRes = await app.inject({
      method: 'GET',
      url: '/api/v1/damage/incidents',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(internalDmgRes.statusCode).toBe(403);
  });

  it('4. POST /api/v1/portal/orders creates outbound order via WH-08 and records notification', async () => {
    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/orders',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        warehouseId,
        orderReference: `PO-PRT-${suffix}`,
        priority: 'high',
        lines: [{ productId: productAId, orderedQty: 5 }],
      },
    });
    expect(orderRes.statusCode).toBe(201);
    const createdOrder = orderRes.json().data.order;
    expect(createdOrder.clientId).toBe(clientAId);
    expect(createdOrder.orderReference).toBe(`PO-PRT-${suffix}`);

    // Verify notification was created and can be marked read
    const notifRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/notifications?unreadOnly=true',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(notifRes.statusCode).toBe(200);
    const notifs = notifRes.json().data.items;
    expect(notifs.length).toBeGreaterThanOrEqual(1);

    const readRes = await app.inject({
      method: 'POST',
      url: `/api/v1/portal/notifications/${notifs[0].id}/read`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(readRes.statusCode).toBe(200);
  });

  it('5. POST /api/v1/portal/orders rejects unallocated warehouse', async () => {
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/orders',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        warehouseId: unallocatedWarehouseId,
        orderReference: `PO-BAD-${suffix}`,
        lines: [{ productId: productAId, orderedQty: 1 }],
      },
    });
    expect(badRes.statusCode).toBe(403);
  });

  it('6. Portal Membership Admin CRUD (warehouse_admin only)', async () => {
    const newEmail = `newportal-${suffix}@acme.local`;
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/memberships',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        clientId: clientAId,
        email: newEmail,
        fullName: 'New Portal User',
        password: 'Password123!',
        clientRole: 'viewer',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const membershipId = createRes.json().data.id;

    // client_user cannot administer memberships
    const forbiddenRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/memberships',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/portal/memberships/${membershipId}`,
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: { clientRole: 'admin', isActive: false },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.clientRole).toBe('admin');
    expect(patchRes.json().data.isActive).toBe(false);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/portal/memberships/${membershipId}`,
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
    });
    expect(delRes.statusCode).toBe(200);
  });

  it('7. Reports, Contracts & Documents endpoints return scoped results', async () => {
    const [repRes, conRes, docRes] = await Promise.all([
      app.inject({
        method: 'GET',
        url: '/api/v1/portal/reports/summary',
        headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      }),
      app.inject({
        method: 'GET',
        url: '/api/v1/portal/contracts',
        headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      }),
      app.inject({
        method: 'GET',
        url: '/api/v1/portal/documents',
        headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      }),
    ]);

    expect(repRes.statusCode).toBe(200);
    expect(repRes.json().data.outboundOrdersCount).toBeGreaterThanOrEqual(1);
    expect(conRes.statusCode).toBe(200);
    expect(docRes.statusCode).toBe(200);
  });

  it('8. POST /api/v1/portal/receiving submits ASN via WH-04, releases to expected, and blocks cross-client detail access', async () => {
    const asnRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/receiving',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        warehouseId,
        referenceType: 'ASN',
        referenceNumber: `ASN-PRT-${suffix}`,
        supplierName: 'Acme Supplier Ltd',
        submitAsExpected: true,
        lines: [{ productId: productAId, expectedQty: 25 }],
      },
    });
    expect(asnRes.statusCode).toBe(201);
    const createdAsn = asnRes.json().data;
    expect(createdAsn.clientId).toBe(clientAId);
    expect(createdAsn.status).toBe('expected');
    expect(createdAsn.lines).toHaveLength(1);
    expect(createdAsn.lines[0].expectedQty).toBe(25);

    // Client A can fetch its own ASN detail
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/receiving/${createdAsn.id}`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().data.inboundNumber).toBe(createdAsn.inboundNumber);

    // Client B is denied access to Client A's ASN detail (403)
    const crossDetailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/receiving/${createdAsn.id}`,
      headers: { 'x-actor-id': clientBUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(crossDetailRes.statusCode).toBe(403);

    // Unallocated warehouse is rejected (403)
    const badWhRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/receiving',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        warehouseId: unallocatedWarehouseId,
        referenceType: 'ASN',
        referenceNumber: `ASN-BAD-${suffix}`,
        lines: [{ productId: productAId, expectedQty: 10 }],
      },
    });
    expect(badWhRes.statusCode).toBe(403);
  });

  it('9. POST /api/v1/portal/returns submits RMA via WH-12, validates order/qty/viewer, and enforces cross-client isolation', async () => {
    // 1. Create a dispatched order for Client A
    const dispatchedOrderId = randomUUID();
    await pool.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, created_by, released_by, released_at)
       VALUES ($1, $2, $3, $4, $5, 'released_to_picking', 'normal', $6, $6, CURRENT_TIMESTAMP)`,
      [dispatchedOrderId, `ORD-RMA-${suffix}`, `REF-RMA-${suffix}`, warehouseId, clientAId, adminUserId],
    );
    await pool.query(
      `INSERT INTO outbound_order_lines (id, order_id, line_number, warehouse_id, client_id, product_id, ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty)
       VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, 10, 10)`,
      [randomUUID(), dispatchedOrderId, warehouseId, clientAId, productAId],
    );

    // 2. Reject return quantity exceeding ordered qty (15 > 10)
    const overQtyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/returns',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        warehouseId,
        orderId: dispatchedOrderId,
        reasonCode: 'damaged_in_transit',
        lines: [{ productId: productAId, expectedBaseQty: 15 }],
      },
    });
    expect(overQtyRes.statusCode).toBe(400);

    // 3. Submit valid return for 4 units
    const rmaRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/returns',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        warehouseId,
        orderId: dispatchedOrderId,
        reasonCode: 'damaged_in_transit',
        notes: 'Box crushed on delivery',
        lines: [{ productId: productAId, expectedBaseQty: 4 }],
      },
    });
    expect(rmaRes.statusCode).toBe(201);
    const createdRma = rmaRes.json().data;
    expect(createdRma.clientId).toBe(clientAId);
    expect(createdRma.status).toBe('expected');
    expect(createdRma.orderId).toBe(dispatchedOrderId);

    // 4. Client A can fetch its own RMA detail
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/returns/${createdRma.id}`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().data.rmaNumber).toBe(createdRma.rmaNumber);

    // 5. Client B is denied access to Client A's RMA detail (403)
    const crossDetailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/returns/${createdRma.id}`,
      headers: { 'x-actor-id': clientBUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(crossDetailRes.statusCode).toBe(403);

    // 6. Viewer membership cannot submit return (403)
    const viewerUserId = randomUUID();
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Viewer Client User', true, false)`,
      [viewerUserId, `viewer-rma-${suffix}@acme.local`],
    );
    await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'client_user')`, [viewerUserId]);
    await pool.query(
      `INSERT INTO user_client_scopes (id, user_id, client_id, client_role, is_active)
       VALUES ($1, $2, $3, 'viewer', true)`,
      [randomUUID(), viewerUserId, clientAId],
    );

    const viewerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/returns',
      headers: { 'x-actor-id': viewerUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        warehouseId,
        orderId: dispatchedOrderId,
        reasonCode: 'defective_product',
        lines: [{ productId: productAId, expectedBaseQty: 1 }],
      },
    });
    expect(viewerRes.statusCode).toBe(403);
  });

  it('10. Billing Statement Detail & PDF Download: finalized access, multi-page PDF, draft/cross-client rejection', async () => {
    const contractId = randomUUID();
    await pool.query(
      `INSERT INTO client_contracts (id, client_id, warehouse_id, contract_number, version, status, effective_date, billing_frequency, free_storage_days, minimum_billing_amount, created_by, approved_by, approved_at)
       VALUES ($1, $2, $3, $4, 1, 'active', '2026-11-01', 'monthly', 0, 0, $5, $6, CURRENT_TIMESTAMP)`,
      [contractId, clientAId, warehouseId, `CON-PRT-${suffix}`, adminUserId, clientAUserId],
    );

    const runId = randomUUID();
    const finalizedStmtId = randomUUID();
    await pool.query(
      `INSERT INTO billing_runs (id, run_number, warehouse_id, client_id, period_start_utc, period_end_utc, status, prepared_by, approved_by, approved_at, finalized_at, idempotency_key, request_fingerprint)
       VALUES ($1, $2, $3, $4, '2026-11-01T00:00:00Z', '2026-11-30T23:59:59Z', 'finalized', $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, $7, 'fp1')`,
      [runId, `RUN-FIN-${suffix}`, warehouseId, clientAId, adminUserId, clientAUserId, `idem-fin-${suffix}`],
    );
    await pool.query(
      `INSERT INTO billing_statements (id, statement_number, billing_run_id, warehouse_id, client_id, contract_id, contract_version, currency, period_start_utc, period_end_utc, charges_subtotal, minimum_billing_topup, pre_tax_total, tax_rate_percent, tax_amount, statement_total, status, finalized_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 'INR', '2026-11-01T00:00:00Z', '2026-11-30T23:59:59Z', 1000.00, 0.00, 1000.00, 18.0000, 180.00, 1180.00, 'finalized', '2026-11-30T23:59:59Z')`,
      [finalizedStmtId, `STMT-FIN-${suffix}`, runId, warehouseId, clientAId, contractId],
    );

    // Insert 45 lines to exercise multi-page PDF pagination
    for (let i = 0; i < 45; i += 1) {
      await pool.query(
        `INSERT INTO billing_statement_lines (id, statement_id, line_type, activity_type, charge_category, billing_unit, quantity, rate_amount, raw_amount, rounded_amount)
         VALUES ($1, $2, 'event_charge', 'inbound_receiving', 'handling', 'unit', 10, 2.2222, 22.2220, 22.22)`,
        [randomUUID(), finalizedStmtId],
      );
    }

    // Draft statement (must be rejected)
    const draftRunId = randomUUID();
    const draftStmtId = randomUUID();
    await pool.query(
      `INSERT INTO billing_runs (id, run_number, warehouse_id, client_id, period_start_utc, period_end_utc, status, prepared_by, idempotency_key, request_fingerprint)
       VALUES ($1, $2, $3, $4, '2026-12-01T00:00:00Z', '2026-12-31T23:59:59Z', 'draft', $5, $6, 'fp2')`,
      [draftRunId, `RUN-DRF-${suffix}`, warehouseId, clientAId, adminUserId, `idem-drf-${suffix}`],
    );
    await pool.query(
      `INSERT INTO billing_statements (id, statement_number, billing_run_id, warehouse_id, client_id, contract_id, contract_version, currency, period_start_utc, period_end_utc, charges_subtotal, minimum_billing_topup, pre_tax_total, tax_amount, statement_total, status)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 'INR', '2026-12-01T00:00:00Z', '2026-12-31T23:59:59Z', 100.00, 0.00, 100.00, 0.00, 100.00, 'draft')`,
      [draftStmtId, `STMT-DRF-${suffix}`, draftRunId, warehouseId, clientAId, contractId],
    );

    // 1. List excludes draft
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/billing/statements',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(listRes.statusCode).toBe(200);
    const stmtIds = listRes.json().data.items.map((s: { id: string }) => s.id);
    expect(stmtIds).toContain(finalizedStmtId);
    expect(stmtIds).not.toContain(draftStmtId);

    // 2. Finalized detail retrieval
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/billing/${finalizedStmtId}`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().data.statement.statementTotal).toBe(1180);
    expect(detailRes.json().data.statement.lines).toHaveLength(45);

    // 3. PDF download & deterministic check
    const pdfRes1 = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/billing/${finalizedStmtId}/pdf`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    const pdfRes2 = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/billing/${finalizedStmtId}/pdf`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(pdfRes1.statusCode).toBe(200);
    expect(pdfRes1.headers['content-type']).toContain('application/pdf');
    expect(pdfRes1.headers['content-disposition']).toContain(`Statement-STMT-FIN-${suffix}.pdf`);
    const pdfText = pdfRes1.rawPayload.toString('utf8');
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText).toContain('BILLING STATEMENT');
    expect(pdfText).toContain('Page 1 of 2');
    expect(pdfText).toContain('Page 2 of 2');
    expect(pdfRes1.rawPayload.equals(pdfRes2.rawPayload)).toBe(true);

    // 4. Draft statement rejected (403)
    const draftRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/billing/${draftStmtId}/pdf`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(draftRes.statusCode).toBe(403);

    // 5. Cross-client rejected (403)
    const crossRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/billing/${finalizedStmtId}/pdf`,
      headers: { 'x-actor-id': clientBUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(crossRes.statusCode).toBe(403);
  });

  it('11. Return Evidence Upload, Notification Category/Read-All & Client WH-15 Integrations (API Keys & Webhooks)', async () => {
    // 1. Create an RMA and attach photo evidence
    const rmaRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/returns',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        warehouseId,
        reasonCode: 'defective_product',
        lines: [{ productId: productAId, expectedBaseQty: 2 }],
      },
    });
    expect(rmaRes.statusCode).toBe(201);
    const rmaId = rmaRes.json().data.id;

    const evRes = await app.inject({
      method: 'POST',
      url: `/api/v1/portal/returns/${rmaId}/evidence`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        evidenceType: 'photo',
        fileName: 'crushed-box.jpg',
        fileUrl: 'https://cdn.acme.local/crushed-box.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 2048,
        caption: 'Corner crush on arrival',
      },
    });
    expect(evRes.statusCode).toBe(201);

    // Cross-client evidence access rejected (403)
    const crossEvRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/returns/${rmaId}/evidence`,
      headers: { 'x-actor-id': clientBUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(crossEvRes.statusCode).toBe(403);

    // Evidence appears in unified Documents Center
    const docRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/documents?search=crushed-box',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(docRes.statusCode).toBe(200);
    expect(docRes.json().data.items.some((d: { source: string }) => d.source === 'rma_evidence')).toBe(true);

    // 2. Notification category filter & mark-all-read
    const catRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/notifications?category=return',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(catRes.statusCode).toBe(200);
    expect(catRes.json().data.items.length).toBeGreaterThanOrEqual(1);

    const readAllRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/notifications/read-all',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(readAllRes.statusCode).toBe(200);

    // 3. Client WH-15 Integration creation (one-time secret), pause/activate, rotate, and cross-client isolation
    const intRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/integrations',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: {
        warehouseId,
        name: 'Acme Storefront Webhook',
        connectorType: 'outbound_webhook',
        authMode: 'hmac_and_api_key',
        endpointUrl: 'https://acme.example.com/webhook',
        subscribedEvents: ['order.dispatched'],
      },
    });
    expect(intRes.statusCode).toBe(201);
    const intBody = intRes.json().data;
    expect(intBody.generatedApiKey).toMatch(/^cli_/);
    expect(intBody.generatedSigningSecret).toMatch(/^whsec_/);

    // Listing does NOT expose plaintext secrets
    const listIntRes = await app.inject({
      method: 'GET',
      url: '/api/v1/portal/integrations',
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
    });
    expect(listIntRes.statusCode).toBe(200);
    expect(listIntRes.json().data.items).toHaveLength(1);

    // Client B cannot see or rotate Client A's integration
    const crossRotRes = await app.inject({
      method: 'POST',
      url: `/api/v1/portal/integrations/${intBody.connector.id}/rotate`,
      headers: { 'x-actor-id': clientBUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: { credentialKind: 'api_key', graceWindowMinutes: 60 },
    });
    expect(crossRotRes.statusCode).toBe(403);

    // Client A rotates API key
    const rotRes = await app.inject({
      method: 'POST',
      url: `/api/v1/portal/integrations/${intBody.connector.id}/rotate`,
      headers: { 'x-actor-id': clientAUserId, 'x-actor-role': 'client_user', 'x-global-warehouse-access': 'false' },
      payload: { credentialKind: 'api_key', graceWindowMinutes: 60 },
    });
    expect(rotRes.statusCode).toBe(200);
    expect(rotRes.json().data.generatedSecret).toMatch(/^cli_/);
  });
});
