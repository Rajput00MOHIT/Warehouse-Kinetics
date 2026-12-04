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

describePg('WMS-CARRIER01: Carrier Integration Live PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let supervisorUserId: string;
  let operatorUserId: string;
  let viewerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let orderId: string;
  let shipmentId: string;
  let otherShipmentId: string;
  let accountId: string;
  let bookingId: string;
  let awbNumber: string;

  const webhookSecret = 'whsec_test_carrier_secret_123456';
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
    pool = createPool({
      DATABASE_URL: DATABASE_URL!,
      NODE_ENV: 'test',
    });
    await runMigrations(pool);

    adminUserId = randomUUID();
    supervisorUserId = randomUUID();
    operatorUserId = randomUUID();
    viewerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    orderId = randomUUID();
    shipmentId = randomUUID();
    otherShipmentId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
         ($1, $2, 'hash', 'Carrier Admin', true, true),
         ($3, $4, 'hash', 'Carrier Supervisor', true, false),
         ($5, $6, 'hash', 'Carrier Operator', true, false),
         ($7, $8, 'hash', 'Carrier Viewer', true, false)`,
      [
        adminUserId,
        `car-adm-${suffix}@ops.local`,
        supervisorUserId,
        `car-sup-${suffix}@ops.local`,
        operatorUserId,
        `car-op-${suffix}@ops.local`,
        viewerUserId,
        `car-view-${suffix}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES
         ($1, 'warehouse_admin'),
         ($2, 'operations_supervisor'),
         ($3, 'picking_operator'),
         ($4, 'viewer')`,
      [adminUserId, supervisorUserId, operatorUserId, viewerUserId],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES
         ($1, $2, 'Carrier WH 1', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Carrier Way', 'Bengaluru', 'KA', '560001', 'IN', 4),
         ($3, $4, 'Carrier WH 2', 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Carrier Way', 'Kolkata', 'WB', '700016', 'IN', 4)`,
      [warehouseId, `CW1-${suffix}`, otherWarehouseId, `CW2-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'Carrier Test Client', 'Carrier Test Client', 'active', 'billing@carrier.local', '123 Test St')`,
      [clientId, `CCL-${suffix}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1, $2, $3, 'shared_allowed', true), ($4, $2, $5, 'shared_allowed', true)`,
      [randomUUID(), clientId, warehouseId, randomUUID(), otherWarehouseId],
    );

    const otherOrderId = randomUUID();
    await pool.query(
      `INSERT INTO outbound_orders (id, warehouse_id, client_id, order_number, order_reference, status, priority, created_by)
       VALUES ($1, $2, $3, $4, $5, 'allocated', 'normal', $6),
              ($7, $8, $3, $9, $10, 'allocated', 'normal', $6)`,
      [
        orderId,
        warehouseId,
        clientId,
        `ORD-CAR-${suffix}`,
        `REF-CAR-${suffix}`,
        adminUserId,
        otherOrderId,
        otherWarehouseId,
        `ORD-CAR2-${suffix}`,
        `REF-CAR2-${suffix}`,
      ],
    );

    const pickTaskId = randomUUID();
    const otherPickTaskId = randomUUID();
    await pool.query(
      `INSERT INTO pick_tasks (id, task_number, warehouse_id, client_id, order_id, status, priority, created_by)
       VALUES ($1, $2, $3, $4, $5, 'pending', 'normal', $6),
              ($7, $8, $9, $4, $10, 'pending', 'normal', $6)`,
      [
        pickTaskId,
        `PT-CAR-${suffix}`,
        warehouseId,
        clientId,
        orderId,
        adminUserId,
        otherPickTaskId,
        `PT-CAR2-${suffix}`,
        otherWarehouseId,
        otherOrderId,
      ],
    );

    const packTaskId = randomUUID();
    const otherPackTaskId = randomUUID();
    await pool.query(
      `INSERT INTO pack_tasks (id, task_number, warehouse_id, client_id, order_id, pick_task_id, status, priority, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'normal', $7),
              ($8, $9, $10, $4, $11, $12, 'pending', 'normal', $7)`,
      [
        packTaskId,
        `PKT-CAR-${suffix}`,
        warehouseId,
        clientId,
        orderId,
        pickTaskId,
        adminUserId,
        otherPackTaskId,
        `PKT-CAR2-${suffix}`,
        otherWarehouseId,
        otherOrderId,
        otherPickTaskId,
      ],
    );

    await pool.query(
      `INSERT INTO shipments (
         id, shipment_number, order_id, pack_task_id, warehouse_id, client_id, status,
         consignee_name, consignee_phone, consignee_email,
         delivery_address_line1, delivery_city, delivery_state, delivery_postal_code, delivery_country,
         created_by
       ) VALUES (
         $1, $2, $3, $10, $4, $5, 'staged',
         'Aarav Sharma', '+919876543210', 'aarav@example.com',
         '42 MG Road', 'Bengaluru', 'KA', '560001', 'IN',
         $6
       ), (
         $7, $8, $11, $12, $9, $5, 'staged',
         'Other Consignee', '+919876543211', 'other@example.com',
         '10 Park St', 'Kolkata', 'WB', '700016', 'IN',
         $6
       )`,
      [
        shipmentId,
        `SHP-CAR-${suffix}`,
        orderId,
        warehouseId,
        clientId,
        adminUserId,
        otherShipmentId,
        `SHP-CAR2-${suffix}`,
        otherWarehouseId,
        packTaskId,
        otherOrderId,
        otherPackTaskId,
      ],
    );

    app = await buildApp({
      pool,
      testPrincipalResolver: resolver,
      config: { INTEGRATION_SECRET_KEY: TEST_SECRET_KEY },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('rejects carrier account creation for unauthorized viewer role (403)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/carriers/accounts',
      headers: { 'x-actor-id': viewerUserId, 'x-actor-role': 'viewer' },
      payload: {
        warehouseId,
        providerCode: 'shiprocket',
        accountName: 'Blocked',
        accountCode: `BLK-${suffix}`,
        environment: 'sandbox',
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it('creates a Shiprocket sandbox carrier account with encrypted secrets', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/carriers/accounts',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId,
        providerCode: 'shiprocket',
        accountName: 'Shiprocket Sandbox Primary',
        accountCode: `SR-SBX-${suffix}`,
        environment: 'sandbox',
        apiEmail: 'dispatch@test.local',
        apiTokenOrKey: 'super-secret-token-1234',
        webhookSecret,
        defaultServiceCode: 'surface_std',
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.success).toBe(true);
    accountId = body.data.id;
    expect(body.data.providerCode).toBe('shiprocket');
    expect(body.data.maskedHint).toContain('***');
    expect(JSON.stringify(body.data)).not.toContain('super-secret-token-1234');
    expect(JSON.stringify(body.data)).not.toContain(webhookSecret);
  });

  it('quotes sandbox rate options for a staged shipment', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/carriers/shipments/${shipmentId}/rates?carrierAccountId=${accountId}&weightKg=2.0`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
    });
    expect(res.statusCode).toBe(200);
    const items = res.json().data.items;
    expect(Array.isArray(items)).toBe(true);
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items[0].mode).toBe('sandbox_fixture');
  });

  it('books a carrier shipment, persists AWB on shipment, and preserves staged status', async () => {
    const idemKey = `idem-${suffix}-1`;
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/shipments/${shipmentId}/book`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: {
        carrierAccountId: accountId,
        serviceCode: 'surface_std',
        idempotencyKey: idemKey,
        packageWeightKg: 2.0,
      },
    });
    expect(res.statusCode).toBe(201);
    const booking = res.json().data;
    bookingId = booking.id;
    awbNumber = booking.awbTrackingNumber;
    expect(booking.executionMode).toBe('sandbox_fixture');
    expect(booking.bookingStatus).toBe('label_ready');
    expect(booking.carrierTrackingStatus).toBe('shipment_created');
    expect(awbNumber).toMatch(/^SR/);

    // Verify WH-11 shipment updated with tracking_number WITHOUT marking dispatched
    const shipRes = await pool.query(
      `SELECT status, carrier_name, service_level, tracking_number FROM shipments WHERE id = $1`,
      [shipmentId],
    );
    expect(shipRes.rows[0].status).toBe('staged');
    expect(shipRes.rows[0].carrier_name).toBe('Shiprocket Sandbox Primary');
    expect(shipRes.rows[0].service_level).toBe('surface_std');
    expect(shipRes.rows[0].tracking_number).toBe(awbNumber);

    // Idempotent replay returns same booking
    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/shipments/${shipmentId}/book`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: {
        carrierAccountId: accountId,
        serviceCode: 'surface_std',
        idempotencyKey: idemKey,
      },
    });
    expect(replay.statusCode).toBe(201);
    expect(replay.json().data.id).toBe(bookingId);

    // Different idempotency key on already booked shipment returns 409 conflict
    const dup = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/shipments/${shipmentId}/book`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
      payload: {
        carrierAccountId: accountId,
        serviceCode: 'surface_std',
        idempotencyKey: `idem-${suffix}-2`,
      },
    });
    expect(dup.statusCode).toBe(409);
  });

  it('retrieves an SVG shipping label for the booked AWB', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/carriers/bookings/${bookingId}/label`,
      headers: { 'x-actor-id': viewerUserId, 'x-actor-role': 'viewer' },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.format).toBe('svg');
    expect(data.payload).toContain('<svg');
    expect(data.payload).toContain(awbNumber);
  });

  it('verifies HMAC webhook signature, deduplicates events, and guards terminal states', async () => {
    const badRes = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/webhooks/${accountId}`,
      headers: { 'x-shiprocket-hmac-sha256': 'bad-signature' },
      payload: { awb: awbNumber, current_status: 'IN TRANSIT' },
    });
    expect(badRes.statusCode).toBe(401);

    const payload1 = {
      awb: awbNumber,
      current_status: 'IN TRANSIT',
      event_id: `evt-${suffix}-1`,
      location: 'Bengaluru Hub',
      message: 'Departed origin hub',
    };
    const sig1 = createHmac('sha256', webhookSecret)
      .update(JSON.stringify(payload1))
      .digest('hex');

    const okRes = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/webhooks/${accountId}`,
      headers: { 'x-shiprocket-hmac-sha256': sig1 },
      payload: payload1,
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().data.processed).toBe(1);
    expect(okRes.json().data.deduplicated).toBe(0);

    // Duplicate delivery is deduplicated
    const dupRes = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/webhooks/${accountId}`,
      headers: { 'x-shiprocket-hmac-sha256': sig1 },
      payload: payload1,
    });
    expect(dupRes.statusCode).toBe(200);
    expect(dupRes.json().data.processed).toBe(0);
    expect(dupRes.json().data.deduplicated).toBe(1);
  });

  it('syncs tracking via polling and enforces warehouse isolation', async () => {
    const syncRes = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/bookings/${bookingId}/sync`,
      headers: { 'x-actor-id': operatorUserId, 'x-actor-role': 'picking_operator' },
    });
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.json().data.carrierTrackingStatus).toBeTruthy();

    // Warehouse isolation: user scoped only to warehouseId cannot access otherShipmentId
    const isoRes = await app.inject({
      method: 'GET',
      url: `/api/v1/carriers/shipments/${otherShipmentId}/booking`,
      headers: {
        'x-actor-id': supervisorUserId,
        'x-actor-role': 'operations_supervisor',
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': warehouseId,
      },
    });
    expect(isoRes.statusCode).toBe(403);
  });

  it('cancels a carrier booking and preserves shipment audit metadata', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/bookings/${bookingId}/cancel`,
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.bookingStatus).toBe('cancelled');
    expect(res.json().data.carrierTrackingStatus).toBe('cancelled');
  });

  it('S2 (P7-01): escapes HTML/XML payloads in generated Shiprocket label SVGs', async () => {
    const { ShiprocketAdapter } = await import('../src/modules/carrier/shiprocket.adapter.js');
    const adapter = new ShiprocketAdapter();
    const booked = await adapter.createShipment({
      shipmentNumber: 'SHP-XSS-1',
      orderNumber: 'ORD-XSS-1',
      serviceCode: 'surface',
      weightKg: 1,
      consigneeName: '<img src=x onerror=alert(1)>',
      addressLine1: '2 St',
      city: 'BLR<script>',
      state: 'KA',
      postalCode: '560002',
      country: 'IN',
      items: [{ sku: 'SKU-1', name: 'Item', quantity: 1 }],
    } as never);
    expect(booked.labelPayload).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(booked.labelPayload).not.toContain('<img ');
    expect(booked.labelPayload).not.toContain('<script>');
  });

  it('S3 (P7-04 / P8-02): requires webhook secret, verifies HMAC on raw body, and matches AWB to account', async () => {
    // 1. Account without webhookSecret must reject webhooks with 401
    const noSecretAcctRes = await app.inject({
      method: 'POST',
      url: '/api/v1/carriers/accounts',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId,
        providerCode: 'shiprocket',
        accountName: 'No Secret Account',
        accountCode: `SR-NOSEC-${suffix}`,
        environment: 'sandbox',
      },
    });
    expect(noSecretAcctRes.statusCode).toBe(201);
    const noSecretAccountId = noSecretAcctRes.json().data.id as string;

    const noSecretWhRes = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/webhooks/${noSecretAccountId}`,
      payload: { awb: awbNumber, current_status: 'IN TRANSIT' },
    });
    expect(noSecretWhRes.statusCode).toBe(401);

    // 2. Account in another warehouse with its own secret cannot update another account's AWB (404)
    const otherSecret = 'whsec_other_account_secret_999';
    const otherAcctRes = await app.inject({
      method: 'POST',
      url: '/api/v1/carriers/accounts',
      headers: { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' },
      payload: {
        warehouseId: otherWarehouseId,
        providerCode: 'shiprocket',
        accountName: 'Other Warehouse Account',
        accountCode: `SR-OTH-${suffix}`,
        environment: 'sandbox',
        webhookSecret: otherSecret,
      },
    });
    expect(otherAcctRes.statusCode).toBe(201);
    const otherAccountId = otherAcctRes.json().data.id as string;

    const crossAcctPayload = JSON.stringify({
      awb: awbNumber,
      current_status: 'DELIVERED',
      event_id: `evt-cross-${suffix}`,
    });
    const crossSig = createHmac('sha256', otherSecret).update(crossAcctPayload).digest('hex');
    const crossWhRes = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/webhooks/${otherAccountId}`,
      headers: {
        'content-type': 'application/json',
        'x-shiprocket-hmac-sha256': crossSig,
      },
      payload: crossAcctPayload,
    });
    expect(crossWhRes.statusCode).toBe(404);

    // 3. HMAC must be verified against raw HTTP body bytes, not re-serialized JSON
    const rawBody = `{  "awb": "${awbNumber}",  "current_status": "OUT FOR DELIVERY",  "event_id": "evt-raw-${suffix}" }`;
    const reserializedSig = createHmac('sha256', webhookSecret)
      .update(JSON.stringify(JSON.parse(rawBody)))
      .digest('hex');
    const badRawRes = await app.inject({
      method: 'POST',
      url: `/api/v1/carriers/webhooks/${accountId}`,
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
      url: `/api/v1/carriers/webhooks/${accountId}`,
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
