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

describePg('WMS-LABEL01: Labels & Printing Management Live PostgreSQL Integration Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let supervisorUserId: string;
  let operatorUserId: string;
  let viewerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let zoneId: string;
  let locationId: string;
  let locationCode: string;
  let productId: string;
  let skuCode: string;
  let orderId: string;
  let packageId: string;
  let packageNumber: string;
  let equipmentId: string;
  let assetTag: string;
  let gatePassId: string;
  let passNumber: string;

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
    zoneId = randomUUID();
    locationId = randomUUID();
    locationCode = `A01-R01-B${suffix}`;
    productId = randomUUID();
    skuCode = `SKU-LBL-${suffix}`;
    orderId = randomUUID();
    packageId = randomUUID();
    packageNumber = `PKG-${suffix}-01`;
    equipmentId = randomUUID();
    assetTag = `EQ-LBL-${suffix}`;
    gatePassId = randomUUID();
    passNumber = `GP-${suffix}-01`;

    // 1. Insert warehouses
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES 
         ($1, $2, $3, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '101 Print Way', 'City', 'State', '123456', 'IN', 4),
         ($4, $5, $6, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '202 Isolation Blvd', 'City', 'State', '123456', 'IN', 4)
       ON CONFLICT (id) DO NOTHING`,
      [
        warehouseId, `WH-LB1-${suffix}`, `Warehouse Label 1 ${suffix}`,
        otherWarehouseId, `WH-LB2-${suffix}`, `Warehouse Label 2 ${suffix}`,
      ],
    );

    // 2. Insert users and roles
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES 
         ($1, $2, 'hash', 'Label Admin', true, true),
         ($3, $4, 'hash', 'Label Supervisor', true, false),
         ($5, $6, 'hash', 'Label Operator', true, false),
         ($7, $8, 'hash', 'Label Viewer', true, false)
       ON CONFLICT (id) DO NOTHING`,
      [
        adminUserId, `lbl-admin-${suffix}@test.com`,
        supervisorUserId, `lbl-sup-${suffix}@test.com`,
        operatorUserId, `lbl-op-${suffix}@test.com`,
        viewerUserId, `lbl-view-${suffix}@test.com`,
      ],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES 
         ($1, 'warehouse_admin'),
         ($2, 'operations_supervisor'),
         ($3, 'picking_operator'),
         ($4, 'viewer')
       ON CONFLICT DO NOTHING`,
      [adminUserId, supervisorUserId, operatorUserId, viewerUserId],
    );

    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id)
       VALUES ($1, $2), ($3, $4), ($5, $6), ($7, $8)
       ON CONFLICT DO NOTHING`,
      [adminUserId, warehouseId, supervisorUserId, warehouseId, operatorUserId, warehouseId, viewerUserId, warehouseId],
    );

    // 3. Insert Client
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, $3, $4, 'active', 'billing@test.com', '123 Test St')
       ON CONFLICT (id) DO NOTHING`,
      [clientId, `CL-LB-${suffix}`, `Label Client ${suffix}`, `Label Client ${suffix}`],
    );

    // 4. Insert Zone & Location (WH-01)
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, $4, 'ambient', 'general', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [zoneId, warehouseId, `ZN-LB-${suffix}`, `Zone Label ${suffix}`],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, status)
       VALUES ($1, $2, $3, $4, $4, $5, 'bin', 'storage', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [locationId, warehouseId, zoneId, locationCode, `LOC:WH-LB1-${suffix}:${locationCode}`],
    );

    // 5. Insert Product & Barcode (WH-03)
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, $4, 'unit', 'ambient', 'non_hazardous', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [productId, clientId, skuCode, `Label Test Widget ${suffix}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1.0, true)
       ON CONFLICT (product_id, uom_code) DO NOTHING`,
      [randomUUID(), productId],
    );

    await pool.query(
      `INSERT INTO product_barcodes (id, product_id, client_id, uom_code, barcode_value, barcode_type, is_primary)
       VALUES ($1, $2, $3, 'unit', $4, 'CODE128', true)
       ON CONFLICT (client_id, barcode_value) DO NOTHING`,
      [randomUUID(), productId, clientId, `BAR-${skuCode}`],
    );

    // 6. Insert Order, Tasks, Package & Shipment (WH-08 / WH-10 / WH-11)
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1, $2, $3, 'shared_allowed', true)
       ON CONFLICT (client_id, warehouse_id) DO NOTHING`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO outbound_orders (id, warehouse_id, client_id, order_number, order_reference, status, priority, created_by)
       VALUES ($1, $2, $3, $4, $5, 'allocated', 'normal', $6)
       ON CONFLICT (id) DO NOTHING`,
      [orderId, warehouseId, clientId, `ORD-LB-${suffix}`, `REF-LB-${suffix}`, adminUserId],
    );

    const pickTaskId = randomUUID();
    await pool.query(
      `INSERT INTO pick_tasks (id, task_number, warehouse_id, client_id, order_id, status, priority, created_by)
       VALUES ($1, $2, $3, $4, $5, 'pending', 'normal', $6)
       ON CONFLICT (id) DO NOTHING`,
      [pickTaskId, `PT-LB-${suffix}`, warehouseId, clientId, orderId, adminUserId],
    );

    const packTaskId = randomUUID();
    await pool.query(
      `INSERT INTO pack_tasks (id, task_number, warehouse_id, client_id, order_id, pick_task_id, status, priority, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'normal', $7)
       ON CONFLICT (id) DO NOTHING`,
      [packTaskId, `PKT-LB-${suffix}`, warehouseId, clientId, orderId, pickTaskId, adminUserId],
    );

    await pool.query(
      `INSERT INTO pack_packages (id, warehouse_id, client_id, order_id, task_id, package_number, lpn_code, carton_type_code, status, weight_kg, sealed_by, sealed_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'BOX-M', 'sealed', 3.45, $8, CURRENT_TIMESTAMP, $8)
       ON CONFLICT (id) DO NOTHING`,
      [packageId, warehouseId, clientId, orderId, packTaskId, packageNumber, `LPN-${suffix}`, adminUserId],
    );

    const shipmentId = randomUUID();
    await pool.query(
      `INSERT INTO shipments (id, shipment_number, warehouse_id, client_id, order_id, pack_task_id, status, carrier_name, tracking_number, consignee_name, delivery_city, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'staged', 'FEDEX', $7, 'Alice Recipient', 'City', $8)
       ON CONFLICT (id) DO NOTHING`,
      [shipmentId, `SHP-LB-${suffix}`, warehouseId, clientId, orderId, packTaskId, `TRK-FDX-${suffix}`, adminUserId],
    );

    await pool.query(
      `INSERT INTO shipment_packages (id, shipment_id, package_id, warehouse_id, client_id, lpn_code)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO NOTHING`,
      [randomUUID(), shipmentId, packageId, warehouseId, clientId, `LPN-${suffix}`],
    );

    // 7. Insert Equipment (WH-EQUIP)
    await pool.query(
      `INSERT INTO equipment (id, warehouse_id, asset_tag, name, category, status, condition, operating_hours)
       VALUES ($1, $2, $3, $4, 'forklift', 'available', 'good', 150.0)
       ON CONFLICT (id) DO NOTHING`,
      [equipmentId, warehouseId, assetTag, `Print Forklift ${suffix}`],
    );

    // 8. Insert Gate Pass (WH-GATE)
    await pool.query(
      `INSERT INTO gate_passes (id, warehouse_id, pass_number, vehicle_number, driver_name, carrier_name, direction, status, created_by)
       VALUES ($1, $2, $3, $4, 'Driver Dave', 'Express Freight', 'inbound', 'registered', $5)
       ON CONFLICT (id) DO NOTHING`,
      [gatePassId, warehouseId, passNumber, `DL-01-AB-${suffix}`, adminUserId],
    );

    app = await buildApp({ pool, testPrincipalResolver: resolver });
    await app.ready();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  describe('Label Templates Management', () => {
    let createdTemplateId: string;

    it('lists seeded default templates', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/labels/templates?warehouseId=${warehouseId}`,
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.length).toBeGreaterThanOrEqual(5);
      expect(json.data.some((t: { code: string }) => t.code === 'SYS-LOC-4X2')).toBe(true);
      expect(json.data.some((t: { code: string }) => t.code === 'SYS-SKU-4X2')).toBe(true);
      expect(json.data.some((t: { code: string }) => t.code === 'SYS-PKG-4X6')).toBe(true);
    });

    it('creates a warehouse-specific custom label template', async () => {
      const payload = {
        warehouseId,
        name: `Custom Location Bin Template ${suffix}`,
        code: `CUST-LOC-${suffix}`,
        entityType: 'location',
        labelSize: '4x2',
        format: 'svg',
        contentTemplate: '{"title": "{{locationCode}}", "barcode": "{{barcodeValue}}", "zone": "{{zoneCode}}"}',
        isDefault: false,
      };

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/templates',
        headers: {
          'x-actor-id': adminUserId,
          'x-actor-role': 'warehouse_admin',
        },
        payload,
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.data.code).toBe(`CUST-LOC-${suffix}`);
      expect(json.data.entityType).toBe('location');
      createdTemplateId = json.data.id;
    });

    it('updates a custom label template', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: `/api/v1/labels/templates/${createdTemplateId}`,
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
        payload: {
          name: `Updated Location Bin Template ${suffix}`,
        },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().data.name).toBe(`Updated Location Bin Template ${suffix}`);
    });
  });

  describe('Multi-Entity Label Preview & Generation', () => {
    it('generates a location rack/bin label with SVG barcode and QR payload', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/preview',
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {
          warehouseId,
          entityType: 'location',
          entityId: locationCode,
          labelSize: '4x2',
          format: 'svg',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.title).toBe(locationCode);
      expect(json.data.barcodeSvg).toContain('<svg');
      expect(json.data.barcodeSvg).toContain(locationCode);
      expect(json.data.qrSvg).toContain('<svg');
      expect(json.data.zplPayload).toContain('^XA');
      expect(json.data.zplPayload).toContain(locationCode);
      expect(json.data.htmlPayload).toContain('<!DOCTYPE html>');
    });

    it('generates a product SKU label', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/preview',
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {
          warehouseId,
          entityType: 'product',
          entityId: skuCode,
          labelSize: '4x2',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.title).toBe(skuCode);
      expect(json.data.subtitle).toContain('Label Test Widget');
      expect(json.data.barcodeValue).toBe(`BAR-${skuCode}`);
    });

    it('generates a shipping carton / package 4x6 label with carrier tracking', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/preview',
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
        payload: {
          warehouseId,
          entityType: 'package',
          entityId: packageNumber,
          labelSize: '4x6',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.title).toBe(packageNumber);
      expect(json.data.barcodeValue).toBe(`TRK-FDX-${suffix}`);
      expect(json.data.metadata.recipient).toBe('Alice Recipient');
    });

    it('generates an equipment asset tag label', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/preview',
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
        payload: {
          warehouseId,
          entityType: 'equipment',
          entityId: assetTag,
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.title).toBe(assetTag);
      expect(json.data.metadata.category).toBe('forklift');
    });

    it('generates a gate entry vehicle pass badge', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/preview',
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
        },
        payload: {
          warehouseId,
          entityType: 'gate_pass',
          entityId: passNumber,
          labelSize: '4x6',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.title).toBe(passNumber);
      expect(json.data.metadata.driverName).toBe('Driver Dave');
    });
  });

  describe('Label Printing & Audit History', () => {
    let printedLogId: string;

    it('prints a label and creates an audit print log', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/print',
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {
          warehouseId,
          entityType: 'location',
          entityId: locationCode,
          labelSize: '4x2',
          copies: 2,
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.data.printLog).toBeDefined();
      expect(json.data.printLog.copies).toBe(2);
      expect(json.data.printLog.entityReference).toBe(locationCode);
      expect(json.data.printLog.isReprint).toBe(false);
      printedLogId = json.data.printLog.id;
    });

    it('rejects reprinting when reprint reason is missing', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/labels/reprint/${printedLogId}`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {},
      });

      expect(res.statusCode).toBe(400);
    });

    it('reprints a label with valid reprint reason', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/labels/reprint/${printedLogId}`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
        payload: {
          reason: 'damaged_label',
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.data.printLog.isReprint).toBe(true);
      expect(json.data.printLog.reprintReason).toBe('damaged_label');
    });

    it('queries label print history audit logs', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/labels/history?warehouseId=${warehouseId}&entityType=location`,
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.length).toBeGreaterThanOrEqual(2); // original print + reprint
      expect(json.meta.total).toBeGreaterThanOrEqual(2);
    });
  });

  describe('KPI Summary & RBAC Scope Enforcement', () => {
    it('returns warehouse label summary metrics', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/labels/summary?warehouseId=${warehouseId}`,
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.totalPrinted).toBeGreaterThanOrEqual(2);
      expect(json.data.reprintCount).toBeGreaterThanOrEqual(1);
      expect(json.data.locationLabels).toBeGreaterThanOrEqual(2);
    });

    it('denies viewer mutation (POST /labels/print) with 403 Forbidden', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/print',
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
        },
        payload: {
          warehouseId,
          entityType: 'location',
          entityId: locationCode,
        },
      });

      expect(res.statusCode).toBe(403);
    });

    it('denies cross-warehouse printing when actor is not scoped', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/print',
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          warehouseId: otherWarehouseId,
          entityType: 'location',
          entityId: locationCode,
        },
      });

      expect(res.statusCode).toBe(403);
    });

    it('creates a printer and executes a calibration test-print job', async () => {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/printers',
        headers: {
          'x-actor-id': supervisorUserId,
          'x-actor-role': 'warehouse_admin',
        },
        payload: {
          warehouseId,
          printerName: `Zebra Test ${Date.now()}`,
          printerType: 'browser_fallback',
          connectionMethod: 'browser',
          printLanguage: 'zpl',
          labelSize: '4x6',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const printerId = createRes.json().data.id as string;

      const testRes = await app.inject({
        method: 'POST',
        url: `/api/v1/labels/printers/${printerId}/test-print`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'picking_operator',
        },
      });
      expect(testRes.statusCode).toBe(201);
      expect(testRes.json().data.status).toBe('completed');
      expect(testRes.json().data.entityType).toBe('printer_test');
    });
  });
});
