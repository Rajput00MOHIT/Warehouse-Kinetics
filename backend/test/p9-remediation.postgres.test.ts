import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const sfx = `P9reg${String(Date.now()).slice(-7)}`;

describe('P9 remediation regression tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let warehouseId = '';
  let clientId = '';
  let adminId = '';
  let locAId = '';
  let locBId = '';

  const resolver: TestPrincipalResolver = async (req) => {
    req.principal = {
      userId: adminId,
      roles: ['warehouse_admin', 'warehouse_manager', 'picking_operator', 'packing_operator'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    } as never;
  };

  async function createProduct(opts?: { trackExpiry?: boolean; minDays?: number | null }) {
    const productId = randomUUID();
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, track_expiry, min_remaining_shelf_life_days, picking_rule, status)
       VALUES ($1, $2, $3, $4, 'unit', $5, $6, $7, 'active')`,
      [
        productId,
        clientId,
        `SKU-${sfx}-${productId.slice(0, 6)}`,
        'P9 Product',
        opts?.trackExpiry ?? false,
        opts?.minDays ?? null,
        opts?.trackExpiry ? 'FEFO' : 'FIFO',
      ],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
       VALUES ($1, $2, 'unit', 1, true)`,
      [randomUUID(), productId],
    );
    return productId;
  }

  async function addStock(productId: string, locationId: string, qty: number, expiryDate?: string | null) {
    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id, stock_state,
         base_uom, on_hand_qty_base, reserved_qty_base, expiry_date
       ) VALUES ($1, $2, $3, $4, $5, 'available', 'unit', $6, 0, $7)`,
      [randomUUID(), warehouseId, clientId, productId, locationId, qty, expiryDate ?? null],
    );
  }

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL!, NODE_ENV: 'test' } as never)!;
    warehouseId = randomUUID();
    clientId = randomUUID();
    adminId = randomUUID();
    const zoneId = randomUUID();
    locAId = randomUUID();
    locBId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, full_name, password_hash, has_global_warehouse_access)
       VALUES ($1, $2, $3, 'hash', true)`,
      [adminId, `${sfx.toLowerCase()}@harda-qa.local`, `Admin ${sfx}`],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, $3, 'fulfillment', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'Harda', 'MP', '461331')`,
      [warehouseId, `WH-${sfx}`, `WH ${sfx}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, $3, $3, 'active', 'p9@harda-qa.local', '100 Main', 'INR')`,
      [clientId, `CL-${sfx}`, `Client ${sfx}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active)
       VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, status)
       VALUES ($1, $2, $3, 'Pick Zone', 'active')`,
      [zoneId, warehouseId, `Z-${sfx}`],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'bin', 'storage', 'active'),
              ($5, $2, $3, $6, $6, $6, 'bin', 'storage', 'active')`,
      [locAId, warehouseId, zoneId, `A-${sfx}`, locBId, `B-${sfx}`],
    );

    app = await buildApp({
      pool,
      testPrincipalResolver: resolver,
      config: { NODE_ENV: 'test' },
    } as never);
  });

  afterAll(async () => {
    vi.useRealTimers();
    await app?.close();
    await pool?.end();
  });

  it('P9-01: allocates an order with duplicate SKU lines across two bins without 409', async () => {
    const productId = await createProduct();
    await addStock(productId, locAId, 6);
    await addStock(productId, locBId, 6);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        warehouseId,
        clientId,
        orderReference: `DUP-${sfx}`,
        lines: [
          { productId, orderedQty: 6 },
          { productId, orderedQty: 6 },
        ],
      },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const order = createRes.json().data.order;

    const confRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/confirm`,
      payload: { version: order.version },
    });
    expect(confRes.statusCode).toBe(200);

    const allocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/allocate`,
      payload: { version: confRes.json().data.version },
    });
    expect(allocRes.statusCode, allocRes.body).toBe(200);
    expect(allocRes.json().data.order.status).toBe('allocated');
    expect(allocRes.json().data.allocations).toHaveLength(2);
  });

  it('P9-02: allows editing lines after allocate -> unallocate (200, not 500)', async () => {
    const productId = await createProduct();
    await addStock(productId, locAId, 5);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        warehouseId,
        clientId,
        orderReference: `EDIT-${sfx}`,
        lines: [{ productId, orderedQty: 3 }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const order = createRes.json().data.order;

    const conf = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/confirm`,
      payload: { version: order.version },
    });
    const alloc = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/allocate`,
      payload: { version: conf.json().data.version },
    });
    expect(alloc.statusCode).toBe(200);

    const unalloc = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/unallocate`,
      payload: { version: alloc.json().data.order.version },
    });
    expect(unalloc.statusCode).toBe(200);
    expect(unalloc.json().data.order.status).toBe('confirmed');

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${order.id}`,
      payload: {
        version: unalloc.json().data.order.version,
        lines: [{ productId, orderedQty: 2 }],
      },
    });
    expect(patchRes.statusCode, patchRes.body).toBe(200);
    expect(patchRes.json().data.lines[0].orderedQty).toBe(2);
  });

  it('P9-03: concurrent createOrder with same idempotencyKey returns 201 and 200 replays', async () => {
    const productId = await createProduct();
    const payload = {
      warehouseId,
      clientId,
      orderReference: `IDEM-${sfx}`,
      idempotencyKey: `idem-${sfx}-${randomUUID()}`,
      lines: [{ productId, orderedQty: 1 }],
    };

    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        app.inject({ method: 'POST', url: '/api/v1/orders', payload }),
      ),
    );
    const codes = results.map((r) => r.statusCode).sort((a, b) => a - b);
    expect(codes).toEqual([200, 200, 200, 201]);
  });

  it('P9-05: concurrent pack-task materialize returns 201 + 200 replays without 500', async () => {
    const productId = await createProduct();
    await addStock(productId, locAId, 4);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        warehouseId,
        clientId,
        orderReference: `PACK-${sfx}`,
        lines: [{ productId, orderedQty: 3 }],
      },
    });
    const order = createRes.json().data.order;
    const conf = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/confirm`,
      payload: { version: order.version },
    });
    const alloc = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/allocate`,
      payload: { version: conf.json().data.version },
    });
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/release-to-picking`,
      payload: { version: alloc.json().data.order.version },
    });
    expect(rel.statusCode).toBe(200);

    const pickMat = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      payload: { orderId: order.id },
    });
    expect([200, 201]).toContain(pickMat.statusCode);
    let pickTask = pickMat.json().data;
    const line = pickTask.lines[0];

    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${pickTask.id}/assign`,
      payload: { assignToUserId: adminId, version: pickTask.version },
    });
    expect(assignRes.statusCode, assignRes.body).toBe(200);
    pickTask = assignRes.json().data;

    const startRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${pickTask.id}/start`,
      payload: { version: pickTask.version },
    });
    expect(startRes.statusCode, startRes.body).toBe(200);
    pickTask = startRes.json().data;

    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${pickTask.id}/confirm-pick`,
      payload: {
        taskLineId: line.id,
        pickedQtyBase: line.targetBaseQty,
        locationId: line.locationId,
        productId,
        idempotencyKey: `pk-${sfx}`,
        version: pickTask.version,
      },
    });
    expect([200, 201]).toContain(itemRes.statusCode);
    pickTask = itemRes.json().data.task ?? itemRes.json().data;
    if (pickTask.status !== 'completed') {
      const compRes = await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${pickTask.id}/complete`,
        payload: { version: pickTask.version },
      });
      expect(compRes.statusCode, compRes.body).toBe(200);
    }

    await pool.query(`DELETE FROM pack_task_lines WHERE task_id IN (SELECT id FROM pack_tasks WHERE order_id = $1)`, [order.id]);
    await pool.query(`DELETE FROM pack_tasks WHERE order_id = $1`, [order.id]);

    const packResults = await Promise.all(
      Array.from({ length: 3 }, () =>
        app.inject({
          method: 'POST',
          url: '/api/v1/packing/tasks/materialize',
          payload: { orderId: order.id },
        }),
      ),
    );
    const packCodes = packResults.map((r) => r.statusCode);
    expect(packCodes.every((c) => c === 200 || c === 201)).toBe(true);
    const taskCountRes = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pack_tasks WHERE order_id = $1`,
      [order.id],
    );
    expect(taskCountRes.rows[0]?.n).toBe(1);
  });

  it('P9-06: allocation excludes stock expired in warehouse-local timezone (Asia/Kolkata)', async () => {
    const productId = await createProduct({ trackExpiry: true });
    // Warehouse is Asia/Kolkata (+05:30). 2026-12-03T20:00:00Z is 2026-12-04 01:30 IST.
    await addStock(productId, locAId, 5, '2026-12-03');

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        warehouseId,
        clientId,
        orderReference: `TZ-${sfx}`,
        lines: [{ productId, orderedQty: 2 }],
      },
    });
    const order = createRes.json().data.order;
    const conf = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/confirm`,
      payload: { version: order.version },
    });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T20:00:00.000Z'));
    try {
      const allocRes = await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${order.id}/allocate`,
        payload: { version: conf.json().data.version },
      });
      expect(allocRes.statusCode, allocRes.body).toBe(200);
      expect(allocRes.json().data.allocations).toHaveLength(0);
      expect(allocRes.json().data.order.status).toBe('backordered');
    } finally {
      vi.useRealTimers();
    }
  });
});
