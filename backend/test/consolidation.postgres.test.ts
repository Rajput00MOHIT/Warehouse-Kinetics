import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { compute3DCartonizationPlan } from '../src/modules/consolidation/cartonization.engine.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describe('Task #40: Pure 3D Volumetric Cartonization Engine Unit Tests', () => {
  const smallBox = {
    id: '11111111-1111-4111-8111-111111111111',
    warehouseId: '00000000-0000-4000-8000-000000000000',
    clientId: null,
    cartonCode: 'BOX-S',
    name: 'Small Box',
    internalLengthCm: 20,
    internalWidthCm: 20,
    internalHeightCm: 20,
    maxWeightKg: 5,
    tareWeightKg: 0.2,
    bufferPercent: 0,
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const largeBox = {
    ...smallBox,
    id: '22222222-2222-4222-8222-222222222222',
    cartonCode: 'BOX-L',
    name: 'Large Box',
    internalLengthCm: 40,
    internalWidthCm: 30,
    internalHeightCm: 30,
    maxWeightKg: 15,
  };

  it('rejects items that have sufficient volume but fail 3D geometric dimension fit, and handles multi-carton split', () => {
    // 25cm long rod has volume 25*2*2 = 100 cm3 (<< 8000 cm3 of BOX-S), but 25cm > 20cm so BOX-S must reject!
    const res = compute3DCartonizationPlan({
      items: [
        {
          productId: 'p1',
          skuCode: 'LONG-ROD',
          qty: 2,
          lengthCm: 25,
          widthCm: 10,
          heightCm: 10,
          weightKg: 8,
          isFragile: false,
          isStackable: true,
          allowRotation: true,
        },
      ],
      cartonTypes: [smallBox, largeBox],
    });

    expect(res.fits).toBe(true);
    // Single BOX-L max weight is 15kg, 2 * 8kg = 16kg -> must split into 2 BOX-L cartons!
    expect(res.cartons.length).toBe(2);
    expect(res.rejectionReasons.some((r) => r.cartonCode === 'BOX-S')).toBe(true);
  });

  it('handles missing dimensions safely without crashing', () => {
    const res = compute3DCartonizationPlan({
      items: [
        {
          productId: 'p2',
          skuCode: 'NO-DIMS',
          qty: 1,
          lengthCm: null,
          widthCm: 10,
          heightCm: 10,
          weightKg: 1,
          isFragile: false,
          isStackable: true,
          allowRotation: true,
        },
      ],
      cartonTypes: [smallBox],
    });
    expect(res.fits).toBe(false);
    expect(res.missingDimensionSkus).toEqual(['NO-DIMS']);
  });
});

describePg('Task #40: Put-Wall Consolidation & 3D Cartonization Live PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  const userId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const zoneId = randomUUID();
  const pickLocId = randomUUID();
  const stageLocId = randomUUID();
  const productId = randomUUID();
  const otherProductId = randomUUID();
  const orderId = randomUUID();
  const orderLineId = randomUUID();
  const pickTaskId = randomUUID();
  const pickTaskLineId = randomUUID();

  let currentWarehouseAccess: string[] = [];
  let hasGlobalAccess = true;

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId,
      email: 'consol@ops.local',
      fullName: 'Consolidation Operator',
      roles: ['warehouse_admin', 'warehouse_manager', 'packing_operator', 'operator'],
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'consol-session',
      csrfToken: 'consol-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Consolidation Operator', true, true)`,
      [userId, `consol-${userId.slice(0, 6)}@ops.local`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'Consol WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `CSL-${whId.slice(0, 6)}`, whOtherId, `OTH-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'Consol Client LLC', 'Consol Client', 'bill@csl.local', '100 Way', 'active')`,
      [clientId, `CC-${clientId.slice(0, 6)}`],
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
       VALUES ($1, $3, $4, 'PK-C1', 'BC-PK-C1', 'QR-PK-C1', 'bin', 'pick', true, true, false, 'active'),
              ($2, $3, $4, 'STG-C1', 'BC-STG-C1', 'QR-STG-C1', 'floor_bay', 'staging', true, false, true, 'active')`,
      [pickLocId, stageLocId, whId, zoneId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, environment_type, hazard_class, picking_rule, length_cm, width_cm, height_cm, weight_kg, status)
       VALUES ($1, $3, $4, 'Consol Widget', 'unit', 'ambient', 'non_hazardous', 'FIFO', 15, 10, 10, 1.5, 'active'),
              ($2, $3, $5, 'Wrong SKU', 'unit', 'ambient', 'non_hazardous', 'FIFO', 10, 10, 10, 1.0, 'active')`,
      [productId, otherProductId, clientId, `SKU-C1-${productId.slice(0, 6)}`, `SKU-C2-${otherProductId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true), ($3, $4, 'unit', 1, true)`,
      [randomUUID(), productId, randomUUID(), otherProductId],
    );

    const balId = randomUUID();
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base)
       VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 10, 4)`,
      [balId, whId, clientId, productId, pickLocId],
    );

    await pool.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, released_by, released_at, created_by)
       VALUES ($1, $2, $2, $3, $4, 'released_to_picking', 'normal', $5, CURRENT_TIMESTAMP, $5)`,
      [orderId, `ORD-C-${orderId.slice(0, 6)}`, whId, clientId, userId],
    );

    await pool.query(
      `INSERT INTO outbound_order_lines (id, order_id, line_number, warehouse_id, client_id, product_id, ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty, allocated_base_qty, line_status)
       VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, 4, 4, 4, 'allocated')`,
      [orderLineId, orderId, whId, clientId, productId],
    );

    const allocId = randomUUID();
    await pool.query(
      `INSERT INTO order_allocations (id, order_id, order_line_id, warehouse_id, client_id, product_id, location_id, balance_id, stock_state, allocated_base_qty, picked_base_qty, status, allocated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'available', 4, 4, 'picked', $9)`,
      [allocId, orderId, orderLineId, whId, clientId, productId, pickLocId, balId, userId],
    );

    await pool.query(
      `INSERT INTO pick_tasks (id, task_number, warehouse_id, client_id, order_id, status, priority, staging_location_id, assigned_to, assigned_at, started_at, completed_at, created_by)
       VALUES ($1, $2, $3, $4, $5, 'completed', 'normal', $6, $7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, $7)`,
      [pickTaskId, `PT-C-${pickTaskId.slice(0, 6)}`, whId, clientId, orderId, stageLocId, userId],
    );

    await pool.query(
      `INSERT INTO pick_task_lines (id, task_id, order_allocation_id, order_line_id, warehouse_id, client_id, product_id, location_id, base_uom, target_base_qty, picked_base_qty, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'unit', 4, 4, 'picked')`,
      [pickTaskLineId, pickTaskId, allocId, orderLineId, whId, clientId, productId, pickLocId],
    );
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('creates put-wall, assigns order deterministically, validates scans/wrong-SKU/over-qty/idempotency, and releases to WH-10 packing', async () => {
    const createWall = await app.inject({
      method: 'POST',
      url: '/api/v1/consolidation/put-walls',
      payload: { warehouseId: whId, wallCode: 'PW-A', name: 'Wall A', totalCompartments: 4 },
    });
    expect(createWall.statusCode).toBe(201);
    const wallId = createWall.json().data.id as string;
    expect(createWall.json().data.compartments.length).toBe(4);

    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/consolidation/put-walls/${wallId}/assign`,
      payload: { orderId },
    });
    expect(assignRes.statusCode).toBe(200);
    const comp = assignRes.json().data.compartments[0];
    expect(comp.status).toBe('assigned');
    expect(comp.currentOrderId).toBe(orderId);

    const sku1 = `SKU-C1-${productId.slice(0, 6)}`;
    const sku2 = `SKU-C2-${otherProductId.slice(0, 6)}`;

    // Wrong SKU -> 409
    const wrongRes = await app.inject({
      method: 'POST',
      url: `/api/v1/consolidation/compartments/${comp.id}/scan`,
      payload: { skuOrBarcode: sku2, qtyBase: 1 },
    });
    expect(wrongRes.statusCode).toBe(409);

    // Partial scan (2 of 4) with idempotency key
    const idemKey = `scan-${randomUUID()}`;
    const scan1 = await app.inject({
      method: 'POST',
      url: `/api/v1/consolidation/compartments/${comp.id}/scan`,
      payload: { skuOrBarcode: sku1, qtyBase: 2, idempotencyKey: idemKey },
    });
    expect(scan1.statusCode).toBe(200);
    expect(scan1.json().data.status).toBe('consolidating');

    // Duplicate idempotent scan does not double-count
    const scanDup = await app.inject({
      method: 'POST',
      url: `/api/v1/consolidation/compartments/${comp.id}/scan`,
      payload: { skuOrBarcode: sku1, qtyBase: 2, idempotencyKey: idemKey },
    });
    expect(scanDup.statusCode).toBe(200);
    expect(scanDup.json().data.items[0].placedQtyBase).toBe(2);

    // Over-quantity (3 > remaining 2) -> 409
    const overRes = await app.inject({
      method: 'POST',
      url: `/api/v1/consolidation/compartments/${comp.id}/scan`,
      payload: { skuOrBarcode: sku1, qtyBase: 3 },
    });
    expect(overRes.statusCode).toBe(409);

    // Complete remaining 2 -> consolidated
    const scan2 = await app.inject({
      method: 'POST',
      url: `/api/v1/consolidation/compartments/${comp.id}/scan`,
      payload: { skuOrBarcode: sku1, qtyBase: 2 },
    });
    expect(scan2.statusCode).toBe(200);
    expect(scan2.json().data.status).toBe('consolidated');

    // Release to WH-10 packing
    const releaseRes = await app.inject({
      method: 'POST',
      url: `/api/v1/consolidation/compartments/${comp.id}/release-to-pack`,
      payload: {},
    });
    expect(releaseRes.statusCode).toBe(200);
    expect(releaseRes.json().data.packTaskId).toBeTruthy();
    expect(releaseRes.json().data.compartment.status).toBe('available');
  });

  it('creates carton types, recommends 3D cartonization plan for order, and records accept decision', async () => {
    const cRes = await app.inject({
      method: 'POST',
      url: '/api/v1/cartonization/carton-types',
      payload: {
        warehouseId: whId,
        cartonCode: 'BOX-40',
        name: 'Standard 40x30x30',
        internalLengthCm: 40,
        internalWidthCm: 30,
        internalHeightCm: 30,
        maxWeightKg: 20,
        tareWeightKg: 0.3,
        bufferPercent: 5,
      },
    });
    expect(cRes.statusCode).toBe(201);

    const recRes = await app.inject({
      method: 'POST',
      url: '/api/v1/cartonization/recommend',
      payload: { warehouseId: whId, orderId },
    });
    expect(recRes.statusCode).toBe(200);
    const plan = recRes.json().data;
    expect(plan.status).toBe('recommended');
    expect(plan.recommendedCartonsCount).toBe(1);
    expect(plan.cartons[0].cartonCode).toBe('BOX-40');

    const decRes = await app.inject({
      method: 'POST',
      url: `/api/v1/cartonization/plans/${plan.id}/decide`,
      payload: { decision: 'accepted' },
    });
    expect(decRes.statusCode).toBe(200);
    expect(decRes.json().data.status).toBe('accepted');
  });

  it('enforces warehouse isolation', async () => {
    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];

    const forbidden = await app.inject({
      method: 'GET',
      url: `/api/v1/consolidation/put-walls?warehouseId=${whOtherId}`,
    });
    expect(forbidden.statusCode).toBe(403);

    hasGlobalAccess = true;
    currentWarehouseAccess = [];
  });
});
