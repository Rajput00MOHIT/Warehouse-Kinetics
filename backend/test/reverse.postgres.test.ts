import type { Role } from '@ops/contracts';
import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;
const TEST_SECRET_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describePg('WMS-REVERSE01: Carrier-Linked Reverse Logistics Live PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let operatorUserId: string;
  let clientUserId: string;
  let otherClientUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let otherClientId: string;
  let zoneId: string;
  let qrZoneId: string;
  let qrLocationId: string;
  let productId: string;
  let rmaId: string;
  let cancelledRmaId: string;
  let gatePassId: string;
  let accountId: string;
  let revId: string;
  let awbNumber: string;

  const webhookSecret = 'whsec_reverse_test_1234567890';
  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? adminUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    const global = req.headers['x-global-warehouse-access'] !== 'false';
    const whHeader = req.headers['x-warehouse-ids'] as string | undefined;
    req.principal = {
      userId: actorId,
      roles: [actorRole as Role],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader ? whHeader.split(',') : [warehouseId],
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL!, NODE_ENV: 'test' });
    await runMigrations(pool);

    adminUserId = randomUUID();
    operatorUserId = randomUUID();
    clientUserId = randomUUID();
    otherClientUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    otherClientId = randomUUID();
    zoneId = randomUUID();
    qrZoneId = randomUUID();
    qrLocationId = randomUUID();
    productId = randomUUID();
    rmaId = randomUUID();
    cancelledRmaId = randomUUID();
    gatePassId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
         ($1, $2, 'hash', 'Rev Admin', true, true),
         ($3, $4, 'hash', 'Rev Operator', true, false),
         ($5, $6, 'hash', 'Rev Client 1', true, false),
         ($7, $8, 'hash', 'Rev Client 2', true, false)`,
      [
        adminUserId, `rev-adm-${suffix}@ops.local`,
        operatorUserId, `rev-op-${suffix}@ops.local`,
        clientUserId, `rev-cl1-${suffix}@ops.local`,
        otherClientUserId, `rev-cl2-${suffix}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES
         ($1, 'warehouse_admin'),
         ($2, 'picking_operator'),
         ($3, 'client_user'),
         ($4, 'client_user')`,
      [adminUserId, operatorUserId, clientUserId, otherClientUserId],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES
         ($1, $2, 'Reverse Hub BLR', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '10 Return Ave', 'Bengaluru', 'KA', '560001', 'IN', 4),
         ($3, $4, 'Reverse Hub DEL', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '20 Return Ave', 'Delhi', 'DL', '110001', 'IN', 4)`,
      [warehouseId, `RWH1-${suffix}`, otherWarehouseId, `RWH2-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES
         ($1, $2, 'Reverse Client 1', 'Reverse Client 1', 'active', 'c1@rev.local', '1 St'),
         ($3, $4, 'Reverse Client 2', 'Reverse Client 2', 'active', 'c2@rev.local', '2 St')`,
      [clientId, `RC1-${suffix}`, otherClientId, `RC2-${suffix}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1, $2, $3, 'shared_allowed', true), ($4, $5, $3, 'shared_allowed', true)`,
      [randomUUID(), clientId, warehouseId, randomUUID(), otherClientId],
    );

    await pool.query(
      `INSERT INTO user_client_scopes (id, user_id, client_id, client_role, is_active)
       VALUES ($1, $2, $3, 'admin', true), ($4, $5, $6, 'admin', true)`,
      [randomUUID(), clientUserId, clientId, randomUUID(), otherClientUserId, otherClientId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES
         ($1, $2, $3, 'Storage Z', 'ambient', 'general', 'active'),
         ($4, $2, $5, 'Quarantine Z', 'ambient', 'general', 'active')`,
      [zoneId, warehouseId, `ZST-${suffix}`, qrZoneId, `ZQR-${suffix}`],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, status)
       VALUES ($1, $2, $3, $4, $4, $5, 'bin', 'quarantine', 'active')`,
      [qrLocationId, warehouseId, qrZoneId, `QRN-${suffix}`, `LOC:RWH1-${suffix}:QRN-${suffix}`],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, 'Returnable Widget', 'unit', 'ambient', 'non_hazardous', 'active')`,
      [productId, clientId, `SKU-REV-${suffix}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1.0, true)`,
      [randomUUID(), productId],
    );

    await pool.query(
      `INSERT INTO rma_requests (id, rma_number, warehouse_id, client_id, return_type, status, cancelled_by, cancelled_at, cancel_reason, created_by)
       VALUES
         ($1, $2, $3, $4, 'customer_return', 'expected', NULL, NULL, NULL, $5),
         ($6, $7, $3, $4, 'customer_return', 'cancelled', $5, CURRENT_TIMESTAMP, 'Test cancelled', $5)`,
      [rmaId, `RMA-REV-${suffix}`, warehouseId, clientId, adminUserId, cancelledRmaId, `RMA-CXL-${suffix}`],
    );

    await pool.query(
      `INSERT INTO rma_lines (id, rma_id, warehouse_id, client_id, product_id, base_uom, expected_base_qty, status)
       VALUES ($1, $2, $3, $4, $5, 'unit', 2, 'expected')`,
      [randomUUID(), rmaId, warehouseId, clientId, productId],
    );

    await pool.query(
      `INSERT INTO gate_passes (id, pass_number, warehouse_id, direction, vehicle_number, driver_name, status, checked_in_at, checked_in_by, created_by)
       VALUES ($1, $2, $3, 'inbound', 'KA01AB1234', 'Ramesh Driver', 'checked_in', CURRENT_TIMESTAMP, $4, $4)`,
      [gatePassId, `GP-REV-${suffix}`, warehouseId, adminUserId],
    );

    app = await buildApp({
      pool,
      testPrincipalResolver: resolver,
      config: { INTEGRATION_SECRET_KEY: TEST_SECRET_KEY },
    });

    const acctRes = await app.inject({
      method: 'POST',
      url: '/api/v1/carriers/accounts',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId,
        providerCode: 'shiprocket',
        accountName: 'Shiprocket Reverse Sandbox',
        accountCode: `SR-REV-${suffix}`,
        environment: 'sandbox',
        webhookSecret,
      },
    });
    accountId = acctRes.json().data.id;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('rejects reverse pickup booking for ineligible cancelled RMA (409)', async () => {
    // Ensure cancelledRmaId is cancelled if earlier insert failed check constraint
    await pool.query(
      `INSERT INTO rma_requests (id, rma_number, warehouse_id, client_id, return_type, status, cancelled_by, cancelled_at, cancel_reason, created_by)
       VALUES ($1, $2, $3, $4, 'customer_return', 'cancelled', $5, CURRENT_TIMESTAMP, 'Already cancelled', $5)
       ON CONFLICT (id) DO NOTHING`,
      [cancelledRmaId, `RMA-CXL-${suffix}`, warehouseId, clientId, adminUserId],
    );

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/${cancelledRmaId}/reverse-pickup`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: {
        carrierAccountId: accountId,
        serviceCode: 'SR_SURFACE',
        pickupContactName: 'Priya Nair',
        pickupAddressLine1: '12 Indiranagar',
        pickupCity: 'Bengaluru',
        pickupState: 'KA',
        pickupPostalCode: '560038',
        idempotencyKey: `rev-cxl-${suffix}`,
      },
    });
    expect(res.statusCode).toBe(409);
  });

  it('books a reverse pickup for an eligible RMA, preserves expected RMA status, and blocks duplicate bookings', async () => {
    const idem = `rev-idem-${suffix}`;
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/${rmaId}/reverse-pickup`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: {
        carrierAccountId: accountId,
        serviceCode: 'SR_SURFACE',
        pickupContactName: 'Priya Nair',
        pickupContactPhone: '+919876543210',
        pickupAddressLine1: '12 Indiranagar',
        pickupCity: 'Bengaluru',
        pickupState: 'KA',
        pickupPostalCode: '560038',
        packageCount: 1,
        weightKg: 2.0,
        scheduledPickupDate: '2026-12-02',
        idempotencyKey: idem,
      },
    });
    expect(res.statusCode).toBe(201);
    const rev = res.json().data;
    revId = rev.id;
    awbNumber = rev.awbTrackingNumber;
    expect(awbNumber).toMatch(/^REV/);
    expect(rev.pickupStatus).toBe('pickup_scheduled');
    expect(rev.warehouseArrivalStatus).toBe('not_arrived');

    // RMA status MUST remain 'expected'
    const rmaCheck = await pool.query(`SELECT status, tracking_number FROM rma_requests WHERE id = $1`, [rmaId]);
    expect(rmaCheck.rows[0].status).toBe('expected');
    expect(rmaCheck.rows[0].tracking_number).toBe(awbNumber);

    // Idempotent replay
    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/${rmaId}/reverse-pickup`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: {
        carrierAccountId: accountId,
        serviceCode: 'SR_SURFACE',
        pickupContactName: 'Priya Nair',
        pickupAddressLine1: '12 Indiranagar',
        pickupCity: 'Bengaluru',
        pickupState: 'KA',
        pickupPostalCode: '560038',
        idempotencyKey: idem,
      },
    });
    expect(replay.statusCode).toBe(201);
    expect(replay.json().data.id).toBe(revId);

    // Duplicate active booking blocked with 409
    const dup = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/${rmaId}/reverse-pickup`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: {
        carrierAccountId: accountId,
        serviceCode: 'SR_SURFACE',
        pickupContactName: 'Priya Nair',
        pickupAddressLine1: '12 Indiranagar',
        pickupCity: 'Bengaluru',
        pickupState: 'KA',
        pickupPostalCode: '560038',
        idempotencyKey: `rev-dup-${suffix}`,
      },
    });
    expect(dup.statusCode).toBe(409);
  });

  it('retrieves return SVG label and increments reprint count', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/reverse-shipments/${revId}/label`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.format).toBe('svg');
    expect(data.payload).toContain('REVERSE RETURN');
    expect(data.payload).toContain(awbNumber);
    expect(data.reprintCount).toBe(1);
  });

  it('normalizes webhook events, deduplicates, guards out-of-order events, and distinguishes carrier delivery from physical WH-12 receiving', async () => {
    const deliverPayload = {
      awb: awbNumber,
      current_status: 'DELIVERED',
      event_id: `rev-evt-del-${suffix}`,
      current_timestamp: '2026-12-03T10:00:00.000Z',
      location: 'Return Hub BLR',
      description: 'Delivered to return dock',
    };
    const sigDel = createHmac('sha256', webhookSecret).update(JSON.stringify(deliverPayload)).digest('hex');

    const delRes = await app.inject({
      method: 'POST',
      url: `/api/v1/reverse-shipments/webhooks/${accountId}`,
      headers: { 'x-shiprocket-hmac-sha256': sigDel },
      payload: deliverPayload,
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().data.processed).toBe(1);

    // Duplicate event is deduplicated
    const dupRes = await app.inject({
      method: 'POST',
      url: `/api/v1/reverse-shipments/webhooks/${accountId}`,
      headers: { 'x-shiprocket-hmac-sha256': sigDel },
      payload: deliverPayload,
    });
    expect(dupRes.json().data.deduplicated).toBe(1);

    // Out-of-order earlier event must NOT regress terminal delivered_to_warehouse
    const oldPayload = {
      awb: awbNumber,
      current_status: 'IN_TRANSIT',
      event_id: `rev-evt-old-${suffix}`,
      current_timestamp: '2026-12-02T12:00:00.000Z',
    };
    const sigOld = createHmac('sha256', webhookSecret).update(JSON.stringify(oldPayload)).digest('hex');
    await app.inject({
      method: 'POST',
      url: `/api/v1/reverse-shipments/webhooks/${accountId}`,
      headers: { 'x-shiprocket-hmac-sha256': sigOld },
      payload: oldPayload,
    });

    const revCheck = await pool.query(
      `SELECT pickup_status, warehouse_arrival_status FROM reverse_shipments WHERE id = $1`,
      [revId],
    );
    expect(revCheck.rows[0].pickup_status).toBe('delivered_to_warehouse');
    expect(revCheck.rows[0].warehouse_arrival_status).toBe('carrier_delivered');

    // Crucial: RMA is still 'expected' and zero inventory ledger entries exist!
    const rmaCheck = await pool.query(`SELECT status FROM rma_requests WHERE id = $1`, [rmaId]);
    expect(rmaCheck.rows[0].status).toBe('expected');
    const ledCheck = await pool.query(
      `SELECT COUNT(*)::text AS cnt FROM inventory_ledger_entries WHERE warehouse_id = $1`,
      [warehouseId],
    );
    expect(Number(ledCheck.rows[0].cnt)).toBe(0);
  });

  it('links gate pass and syncs physical WH-12 receiving to reverse shipment arrival status', async () => {
    const gateRes = await app.inject({
      method: 'POST',
      url: `/api/v1/reverse-shipments/${revId}/link-gate-pass`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: { gatePassId },
    });
    expect(gateRes.statusCode).toBe(200);
    expect(gateRes.json().data.warehouseArrivalStatus).toBe('gate_checked_in');
    expect(gateRes.json().data.gatePassId).toBe(gatePassId);

    // Physical WH-12 receiving
    const lineRes = await pool.query(`SELECT id FROM rma_lines WHERE rma_id = $1 LIMIT 1`, [rmaId]);
    const rmaLineId = lineRes.rows[0].id;
    const recvRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/rmas/${rmaId}/receive`,
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        rmaLineId,
        locationId: qrLocationId,
        receivedQtyBase: 2,
        idempotencyKey: `wh12-recv-${suffix}`,
        version: 1,
      },
    });
    expect(recvRes.statusCode).toBe(200);

    const revCheck = await pool.query(
      `SELECT warehouse_arrival_status FROM reverse_shipments WHERE id = $1`,
      [revId],
    );
    expect(revCheck.rows[0].warehouse_arrival_status).toBe('received');
  });

  it('exposes reverse shipment & label to authorized client portal user and blocks cross-client & cross-warehouse access', async () => {
    // Authorized client user
    const portalRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/returns/${rmaId}/reverse-shipment`,
      headers: { 'x-actor-id': clientUserId, 'x-actor-role': 'client_user' },
    });
    expect(portalRes.statusCode).toBe(200);
    expect(portalRes.json().data.awbTrackingNumber).toBe(awbNumber);
    expect(portalRes.json().data.gatePassId).toBeUndefined();

    const lblRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/returns/${rmaId}/reverse-shipment/label`,
      headers: { 'x-actor-id': clientUserId, 'x-actor-role': 'client_user' },
    });
    expect(lblRes.statusCode).toBe(200);
    expect(lblRes.json().data.payload).toContain(awbNumber);

    // Cross-client blocked (403)
    const crossClient = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/returns/${rmaId}/reverse-shipment`,
      headers: { 'x-actor-id': otherClientUserId, 'x-actor-role': 'client_user' },
    });
    expect(crossClient.statusCode).toBe(403);

    // Cross-warehouse blocked (403)
    const crossWh = await app.inject({
      method: 'GET',
      url: `/api/v1/returns/${rmaId}/reverse-shipment`,
      headers: {
        'x-actor-id': operatorUserId,
        'x-actor-role': 'picking_operator',
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': otherWarehouseId,
      },
    });
    expect(crossWh.statusCode).toBe(403);
  });

  it('S3 (P7-04 / P8-02): requires webhook secret, verifies HMAC on raw body, and matches AWB to account', async () => {
    // 1. Account without webhookSecret must reject reverse webhooks with 401
    const noSecretAcctRes = await app.inject({
      method: 'POST',
      url: '/api/v1/carriers/accounts',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId,
        providerCode: 'shiprocket',
        accountName: 'No Secret Reverse Account',
        accountCode: `REV-NOSEC-${suffix}`,
        environment: 'sandbox',
      },
    });
    expect(noSecretAcctRes.statusCode).toBe(201);
    const noSecretAccountId = noSecretAcctRes.json().data.id as string;

    const noSecretWhRes = await app.inject({
      method: 'POST',
      url: `/api/v1/reverse-shipments/webhooks/${noSecretAccountId}`,
      payload: { awb: awbNumber, current_status: 'IN_TRANSIT' },
    });
    expect(noSecretWhRes.statusCode).toBe(401);

    // 2. Account in another warehouse cannot update another account's reverse AWB (404)
    const otherSecret = 'whsec_other_reverse_secret_999';
    const otherAcctRes = await app.inject({
      method: 'POST',
      url: '/api/v1/carriers/accounts',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId: otherWarehouseId,
        providerCode: 'shiprocket',
        accountName: 'Other Warehouse Reverse Account',
        accountCode: `REV-OTH-${suffix}`,
        environment: 'sandbox',
        webhookSecret: otherSecret,
      },
    });
    expect(otherAcctRes.statusCode).toBe(201);
    const otherAccountId = otherAcctRes.json().data.id as string;

    const crossPayload = JSON.stringify({
      awb: awbNumber,
      current_status: 'PICKED_UP',
      event_id: `rev-cross-${suffix}`,
    });
    const crossSig = createHmac('sha256', otherSecret).update(crossPayload).digest('hex');
    const crossWhRes = await app.inject({
      method: 'POST',
      url: `/api/v1/reverse-shipments/webhooks/${otherAccountId}`,
      headers: {
        'content-type': 'application/json',
        'x-shiprocket-hmac-sha256': crossSig,
      },
      payload: crossPayload,
    });
    expect(crossWhRes.statusCode).toBe(404);

    // 3. HMAC must be verified against raw HTTP body bytes, not re-serialized JSON
    const rawBody = `{  "awb": "${awbNumber}",  "current_status": "OUT_FOR_PICKUP",  "event_id": "rev-raw-${suffix}" }`;
    const reserializedSig = createHmac('sha256', webhookSecret)
      .update(JSON.stringify(JSON.parse(rawBody)))
      .digest('hex');
    const badRawRes = await app.inject({
      method: 'POST',
      url: `/api/v1/reverse-shipments/webhooks/${accountId}`,
      headers: {
        'content-type': 'application/json',
        'x-shiprocket-hmac-sha256': reserializedSig,
      },
      payload: rawBody,
    });
    expect(badRawRes.statusCode).toBe(401);

    const validRawSig = createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    const okRawRes = await app.inject({
      method: 'POST',
      url: `/api/v1/reverse-shipments/webhooks/${accountId}`,
      headers: {
        'content-type': 'application/json',
        'x-shiprocket-hmac-sha256': validRawSig,
      },
      payload: rawBody,
    });
    expect(okRawRes.statusCode).toBe(200);
    expect(okRawRes.json().data.processed).toBe(1);
  });
});
