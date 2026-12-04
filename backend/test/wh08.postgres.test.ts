import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-08 Live PostgreSQL Migration 0012, Order Fulfillment, Allocation & RBAC', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let coordinatorUserId: string;
  let supervisorUserId: string;
  let pickerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let pickBinAId: string;
  let pickBinBId: string;
  let nonPickBinId: string;
  let clientId: string;
  let fifoProductId: string;
  let fefoProductId: string;
  let lifoProductId: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? adminUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    const global = req.headers['x-global-warehouse-access'] !== 'false';
    const whHeader = req.headers['x-warehouse-ids'] as string | undefined;
    req.principal = {
      userId: actorId,
      roles: [actorRole as 'warehouse_admin'],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader ? whHeader.split(',') : [],
    };
  };

  async function seedAvailableBalance(opts: {
    productId: string;
    locationId: string;
    qty: number;
    batchNumber?: string | null;
    expiryDate?: string | null;
    firstReceivedAt: string;
  }): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `
      INSERT INTO inventory_balances (
        id, warehouse_id, client_id, product_id, location_id,
        base_uom, stock_state, batch_number, expiry_date,
        on_hand_qty_base, reserved_qty_base, first_received_at
      )
      VALUES ($1, $2, $3, $4, $5, 'unit', 'available', $6, $7, $8, 0, $9)
      `,
      [
        id,
        warehouseId,
        clientId,
        opts.productId,
        opts.locationId,
        opts.batchNumber ?? null,
        opts.expiryDate ?? null,
        opts.qty,
        opts.firstReceivedAt,
      ],
    );
    return id;
  }

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
      testPrincipalResolver: resolver,
    });
    await app.ready();

    adminUserId = randomUUID();
    coordinatorUserId = randomUUID();
    supervisorUserId = randomUUID();
    pickerUserId = randomUUID();

    for (const [id, email, name] of [
      [adminUserId, `wh08-admin-${suffix}@example.com`, 'WH08 Admin'],
      [coordinatorUserId, `wh08-coord-${suffix}@example.com`, 'WH08 Coordinator'],
      [supervisorUserId, `wh08-sup-${suffix}@example.com`, 'WH08 Supervisor'],
      [pickerUserId, `wh08-pick-${suffix}@example.com`, 'WH08 Picker'],
    ]) {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name) VALUES ($1, $2, 'test-hash', $3)`,
        [id, email, name],
      );
    }

    const h = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };

    const wh1 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: h,
        payload: {
          code: `W8A-${suffix}`,
          name: 'WH08 Primary',
          addressLine1: '100 Main St',
          city: 'BLR',
          state: 'KA',
          postalCode: '560058',
          activateImmediately: true,
        },
      })
    ).json().data;
    warehouseId = wh1.id;

    const wh2 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: h,
        payload: {
          code: `W8B-${suffix}`,
          name: 'WH08 Secondary',
          addressLine1: '200 Side St',
          city: 'MUM',
          state: 'MH',
          postalCode: '400001',
          activateImmediately: true,
        },
      })
    ).json().data;
    otherWarehouseId = wh2.id;

    const zone = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/zones`,
        headers: h,
        payload: {
          code: 'Z8A',
          name: 'Zone 8A',
          environmentType: 'ambient',
          hazardClass: 'non_hazardous',
          clientAllocationMode: 'shared',
        },
      })
    ).json().data;

    await app.inject({
      method: 'POST',
      url: `/api/v1/warehouses/${warehouseId}/locations`,
      headers: h,
      payload: {
        zoneId: zone.id,
        locationCode: `RCV8-${suffix}`,
        levelType: 'dock',
        locationType: 'receiving',
        isReceivingEligible: true,
        isPutawayEligible: false,
        isPickingEligible: false,
        isReplenishmentEligible: false,
      },
    });

    const pickA = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: {
          zoneId: zone.id,
          locationCode: `PK8A-${suffix}`,
          levelType: 'floor_bay',
          locationType: 'storage',
          isPutawayEligible: true,
          isPickingEligible: true,
          isReplenishmentEligible: true,
        },
      })
    ).json().data;
    pickBinAId = pickA.id;

    const pickB = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: {
          zoneId: zone.id,
          locationCode: `PK8B-${suffix}`,
          levelType: 'floor_bay',
          locationType: 'storage',
          isPutawayEligible: true,
          isPickingEligible: true,
          isReplenishmentEligible: true,
        },
      })
    ).json().data;
    pickBinBId = pickB.id;

    const nonPick = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: {
          zoneId: zone.id,
          locationCode: `RSV8-${suffix}`,
          levelType: 'floor_bay',
          locationType: 'storage',
          isPutawayEligible: true,
          isPickingEligible: false,
          isReplenishmentEligible: true,
        },
      })
    ).json().data;
    nonPickBinId = nonPick.id;

    const client = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/clients',
        headers: h,
        payload: {
          code: `C8-${suffix}`,
          legalName: 'WH08 Client LLC',
          displayName: 'WH08 Client',
          billingEmail: `c8-${suffix}@example.com`,
          billingAddress: 'Bengaluru, Karnataka',
        },
      })
    ).json().data;
    clientId = client.id;

    await pool.query(`UPDATE clients SET status = 'active' WHERE id = $1`, [clientId]);

    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/allocations`,
      headers: h,
      payload: { warehouseId, isPrimary: true },
    });

    const createProduct = async (sku: string, rule: 'FIFO' | 'FEFO' | 'LIFO', expiry?: { minDays: number }) => {
      const created = (
        await app.inject({
          method: 'POST',
          url: '/api/v1/products',
          headers: h,
          payload: {
            clientId,
            skuCode: sku,
            name: `Prod ${sku}`,
            baseUom: 'unit',
            pickingRule: rule,
            status: 'active',
            ...(expiry
              ? {
                  trackBatch: true,
                  trackExpiry: true,
                  shelfLifeDays: 180,
                  minRemainingShelfLifeDays: expiry.minDays,
                }
              : {}),
          },
        })
      ).json().data;
      return created.id as string;
    };

    fifoProductId = await createProduct(`SKU8-FIFO-${suffix}`, 'FIFO');
    fefoProductId = await createProduct(`SKU8-FEFO-${suffix}`, 'FEFO', { minDays: 30 });
    lifoProductId = await createProduct(`SKU8-LIFO-${suffix}`, 'LIFO');
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('replays migration 0012 idempotently without errors', async () => {
    await expect(runMigrations(pool)).resolves.not.toThrow();
    const res = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM schema_migrations WHERE version = '0012_wh08_order_fulfillment.sql'`,
    );
    expect(res.rows[0]?.cnt).toBe(1);
  });

  it('creates orders with idempotency replay and rejects mismatched fingerprint', async () => {
    const h = { 'x-actor-id': coordinatorUserId, 'x-actor-role': 'inventory_controller' };
    const key = `idem-${randomUUID()}`;
    const payload = {
      warehouseId,
      clientId,
      orderReference: `REF-${randomUUID().slice(0, 8)}`,
      priority: 'high',
      allowPartialAllocation: true,
      lines: [{ productId: fifoProductId, orderedQty: 3 }],
      idempotencyKey: key,
    };

    const res1 = await app.inject({ method: 'POST', url: '/api/v1/orders', headers: h, payload });
    expect(res1.statusCode).toBe(201);
    const d1 = res1.json().data;
    expect(d1.order.status).toBe('draft');
    expect(d1.order.idempotentReplay).toBe(false);

    const res2 = await app.inject({ method: 'POST', url: '/api/v1/orders', headers: h, payload });
    expect(res2.statusCode).toBe(200);
    expect(res2.json().data.order.id).toBe(d1.order.id);
    expect(res2.json().data.order.idempotentReplay).toBe(true);

    const res3 = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: h,
      payload: { ...payload, priority: 'urgent' },
    });
    expect(res3.statusCode).toBe(409);
    expect(res3.json().error.code).toBe('CONFLICT');
  });

  it('enforces FIFO, FEFO, LIFO, and picking-eligible location rules', async () => {
    const h = { 'x-actor-id': coordinatorUserId, 'x-actor-role': 'inventory_controller' };

    // Seed non-picking-eligible stock (must be ignored) and two picking-eligible bins for FIFO
    await seedAvailableBalance({
      productId: fifoProductId,
      locationId: nonPickBinId,
      qty: 50,
      firstReceivedAt: '2025-01-01T00:00:00.000Z',
    });
    const oldBalId = await seedAvailableBalance({
      productId: fifoProductId,
      locationId: pickBinAId,
      qty: 4,
      firstReceivedAt: '2025-02-01T00:00:00.000Z',
    });
    const newBalId = await seedAvailableBalance({
      productId: fifoProductId,
      locationId: pickBinBId,
      qty: 10,
      firstReceivedAt: '2025-03-01T00:00:00.000Z',
    });

    // Seed LIFO stock
    const lifoOldId = await seedAvailableBalance({
      productId: lifoProductId,
      locationId: pickBinAId,
      qty: 5,
      firstReceivedAt: '2025-02-01T00:00:00.000Z',
    });
    const lifoNewId = await seedAvailableBalance({
      productId: lifoProductId,
      locationId: pickBinBId,
      qty: 5,
      firstReceivedAt: '2025-04-01T00:00:00.000Z',
    });

    const ord = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: h,
        payload: {
          warehouseId,
          clientId,
          orderReference: `REF-RULES-${randomUUID().slice(0, 8)}`,
          lines: [
            { productId: fifoProductId, orderedQty: 4 },
            { productId: lifoProductId, orderedQty: 3 },
          ],
        },
      })
    ).json().data.order;

    const confirmed = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${ord.id}/confirm`,
        headers: h,
        payload: { version: ord.version },
      })
    ).json().data;

    const allocated = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${ord.id}/allocate`,
        headers: h,
        payload: { version: confirmed.version },
      })
    ).json().data;

    expect(allocated.order.status).toBe('allocated');
    const fifoAlloc = allocated.allocations.find((a: { productId: string }) => a.productId === fifoProductId);
    const lifoAlloc = allocated.allocations.find((a: { productId: string }) => a.productId === lifoProductId);
    expect(fifoAlloc.balanceId).toBe(oldBalId);
    expect(lifoAlloc.balanceId).toBe(lifoNewId);
    expect(fifoAlloc.balanceId).not.toBe(newBalId);
    expect(lifoAlloc.balanceId).not.toBe(lifoOldId);
  });

  it('enforces shelf-life minimum and non-self shelf-life override approval', async () => {
    const coordHeaders = { 'x-actor-id': coordinatorUserId, 'x-actor-role': 'inventory_controller' };
    const supHeaders = { 'x-actor-id': supervisorUserId, 'x-actor-role': 'operations_supervisor' };

    const soon = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await seedAvailableBalance({
      productId: fefoProductId,
      locationId: pickBinAId,
      qty: 5,
      batchNumber: `B-SOON-${suffix}`,
      expiryDate: soon,
      firstReceivedAt: '2025-05-01T00:00:00.000Z',
    });

    const created = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: coordHeaders,
        payload: {
          warehouseId,
          clientId,
          orderReference: `REF-SL-${randomUUID().slice(0, 8)}`,
          lines: [{ productId: fefoProductId, orderedQty: 2 }],
        },
      })
    ).json().data;
    const ord = created.order;
    const line = created.lines[0];

    const conf = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${ord.id}/confirm`,
        headers: coordHeaders,
        payload: { version: ord.version },
      })
    ).json().data;

    // Without override, stock with 10 days remaining (< 30) is excluded -> backordered
    const alloc1 = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${ord.id}/allocate`,
        headers: coordHeaders,
        payload: { version: conf.version },
      })
    ).json().data;
    expect(alloc1.order.status).toBe('backordered');
    expect(alloc1.allocations.length).toBe(0);

    // Request override
    const reqRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ord.id}/lines/${line.id}/shelf-life-override/request`,
      headers: coordHeaders,
      payload: { reason: 'Customer agreed to short-dated batch' },
    });
    expect(reqRes.statusCode).toBe(200);

    // Self-approval by same user (even if supervisor role) must be blocked (403)
    const selfApp = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ord.id}/lines/${line.id}/shelf-life-override/approve`,
      headers: { 'x-actor-id': coordinatorUserId, 'x-actor-role': 'operations_supervisor' },
      payload: { reason: 'Self-approve attempt' },
    });
    expect(selfApp.statusCode).toBe(403);
    expect(selfApp.json().error.code).toBe('PERMISSION_DENIED');

    // Non-self approval by supervisor succeeds
    const supApp = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ord.id}/lines/${line.id}/shelf-life-override/approve`,
      headers: supHeaders,
      payload: { reason: 'Approved by supervisor' },
    });
    expect(supApp.statusCode).toBe(200);

    // Now allocation succeeds
    const alloc2 = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${ord.id}/allocate`,
        headers: coordHeaders,
        payload: { version: alloc1.order.version },
      })
    ).json().data;
    expect(alloc2.order.status).toBe('allocated');
    expect(alloc2.allocations.length).toBe(1);
    expect(alloc2.allocations[0].batchNumber).toBe(`B-SOON-${suffix}`);
  });

  it('prevents oversell under concurrent allocation and blocks WH-07 move of reserved stock', async () => {
    const h = { 'x-actor-id': coordinatorUserId, 'x-actor-role': 'inventory_controller' };
    const adminH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };

    // Create a dedicated product with exactly 5 units available
    const raceProd = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: adminH,
        payload: { clientId, skuCode: `SKU8-RACE-${suffix}`, name: 'Race SKU', baseUom: 'unit', pickingRule: 'FIFO', status: 'active' },
      })
    ).json().data;
    const balId = await seedAvailableBalance({
      productId: raceProd.id,
      locationId: pickBinAId,
      qty: 5,
      firstReceivedAt: '2025-06-01T00:00:00.000Z',
    });

    const mkConfirmedOrder = async () => {
      const o = (
        await app.inject({
          method: 'POST',
          url: '/api/v1/orders',
          headers: h,
          payload: {
            warehouseId,
            clientId,
            orderReference: `REF-RACE-${randomUUID().slice(0, 8)}`,
            allowPartialAllocation: false,
            lines: [{ productId: raceProd.id, orderedQty: 4 }],
          },
        })
      ).json().data.order;
      return (
        await app.inject({
          method: 'POST',
          url: `/api/v1/orders/${o.id}/confirm`,
          headers: h,
          payload: { version: o.version },
        })
      ).json().data;
    };

    const [o1, o2] = await Promise.all([mkConfirmedOrder(), mkConfirmedOrder()]);
    const [r1, r2] = await Promise.all([
      app.inject({ method: 'POST', url: `/api/v1/orders/${o1.id}/allocate`, headers: h, payload: { version: o1.version } }),
      app.inject({ method: 'POST', url: `/api/v1/orders/${o2.id}/allocate`, headers: h, payload: { version: o2.version } }),
    ]);

    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    const statuses = [r1.json().data.order.status, r2.json().data.order.status].sort();
    expect(statuses).toEqual(['allocated', 'backordered']);

    const balRow = await pool.query(`SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE id = $1`, [
      balId,
    ]);
    expect(Number(balRow.rows[0].reserved_qty_base)).toBe(4);

    // WH-07 ad-hoc transfer of 2 units (only 1 unreserved available) must fail
    const wh07Move = await app.inject({
      method: 'POST',
      url: '/api/v1/movements/ad-hoc',
      headers: adminH,
      payload: {
        warehouseId,
        clientId,
        productId: raceProd.id,
        fromLocationId: pickBinAId,
        toLocationId: pickBinBId,
        stockState: 'available',
        qty: 2,
        reasonCode: 'consolidation',
      },
    });
    expect(wh07Move.statusCode).toBe(409);
  });

  it('supports unallocate, release-to-picking, post-release immutability, and RBAC/scope', async () => {
    const h = { 'x-actor-id': coordinatorUserId, 'x-actor-role': 'inventory_controller' };
    const created = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: h,
        payload: {
          warehouseId,
          clientId,
          orderReference: `REF-REL-${randomUUID().slice(0, 8)}`,
          lines: [{ productId: fifoProductId, orderedQty: 2 }],
        },
      })
    ).json().data;
    const ord = created.order;

    // Pre-allocation edit works
    const edited = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${ord.id}`,
      headers: h,
      payload: { priority: 'urgent', version: ord.version },
    });
    expect(edited.statusCode).toBe(200);

    const conf = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${ord.id}/confirm`,
        headers: h,
        payload: { version: edited.json().data.order.version },
      })
    ).json().data;

    const alloc = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${ord.id}/allocate`,
        headers: h,
        payload: { version: conf.version },
      })
    ).json().data;
    expect(alloc.order.status).toBe('allocated');

    // Unallocate returns to confirmed and releases reservation
    const unalloc = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${ord.id}/unallocate`,
        headers: h,
        payload: { version: alloc.order.version },
      })
    ).json().data;
    expect(unalloc.order.status).toBe('confirmed');
    expect(unalloc.allocations[0].status).toBe('unreserved');

    // Re-allocate and release to picking
    const realloc = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${ord.id}/allocate`,
        headers: h,
        payload: { version: unalloc.order.version },
      })
    ).json().data;
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ord.id}/release-to-picking`,
      headers: h,
      payload: { version: realloc.order.version },
    });
    expect(rel.statusCode).toBe(200);
    expect(rel.json().data.order.status).toBe('released_to_picking');

    // Post-release cancel and edit are blocked
    const cancelAfter = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${ord.id}/cancel`,
      headers: h,
      payload: { cancelReason: 'Too late', version: rel.json().data.order.version },
    });
    expect(cancelAfter.statusCode).toBe(409);

    // DB triggers enforce immutability
    await expect(
      pool.query(`UPDATE outbound_orders SET priority = 'normal' WHERE id = $1`, [ord.id]),
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query(`UPDATE reservation_events SET qty_delta_base = 999 WHERE order_id = $1`, [ord.id]),
    ).rejects.toThrow(/immutable/i);

    // RBAC & warehouse scope checks
    const pickerCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' },
      payload: {
        warehouseId,
        clientId,
        orderReference: `REF-RBAC-${randomUUID().slice(0, 8)}`,
        lines: [{ productId: fifoProductId, orderedQty: 1 }],
      },
    });
    expect(pickerCreate.statusCode).toBe(403);

    const viewerCrossWh = await app.inject({
      method: 'GET',
      url: `/api/v1/orders/${ord.id}`,
      headers: {
        'x-actor-id': pickerUserId,
        'x-actor-role': 'viewer',
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': otherWarehouseId,
      },
    });
    expect(viewerCrossWh.statusCode).toBe(403);

    const eventsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/orders/reservation-events?orderId=${ord.id}`,
      headers: { 'x-actor-id': pickerUserId, 'x-actor-role': 'viewer' },
    });
    expect(eventsRes.statusCode).toBe(200);
    expect(eventsRes.json().data.items.length).toBe(3); // allocate, unallocate, re-allocate
  });

  it('P9-01: allocates an order with two lines for the same SKU from a single balance without 409', async () => {
    const h = { 'x-actor-id': coordinatorUserId, 'x-actor-role': 'inventory_controller' };
    const adminH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const dupProd = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: adminH,
        payload: {
          clientId,
          skuCode: `SKU8-DUPLINE-${Date.now()}`,
          name: 'Dup Line SKU',
          baseUom: 'unit',
          pickingRule: 'FIFO',
          status: 'active',
        },
      })
    ).json().data;
    const balId = await seedAvailableBalance({
      productId: dupProd.id,
      locationId: pickBinAId,
      qty: 10,
      firstReceivedAt: '2025-06-01T00:00:00.000Z',
    });

    const created = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: h,
        payload: {
          warehouseId,
          clientId,
          orderReference: `REF-P901-${randomUUID().slice(0, 8)}`,
          allowPartialAllocation: false,
          lines: [
            { productId: dupProd.id, orderedQty: 3 },
            { productId: dupProd.id, orderedQty: 4 },
          ],
        },
      })
    ).json().data;

    const conf = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${created.order.id}/confirm`,
      headers: h,
      payload: { version: created.order.version },
    });
    expect(conf.statusCode).toBe(200);

    const alloc = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${created.order.id}/allocate`,
      headers: h,
      payload: { version: conf.json().data.version },
    });
    expect(alloc.statusCode).toBe(200);
    expect(alloc.json().data.order.status).toBe('allocated');

    const balRow = await pool.query(`SELECT reserved_qty_base FROM inventory_balances WHERE id = $1`, [balId]);
    expect(Number(balRow.rows[0].reserved_qty_base)).toBe(7);
  });

  it('P9-06 & P9-07: returns pg DATE as string without timezone shift and computes today in warehouse timezone', async () => {
    const { getTodayDateStr, daysBetweenDateStrings } = await import('../src/utils/dates.js');
    const dateRes = await pool.query<{ d: unknown }>(`SELECT '2026-12-15'::date AS d`);
    expect(typeof dateRes.rows[0]!.d).toBe('string');
    expect(dateRes.rows[0]!.d).toBe('2026-12-15');

    // At 20:00 UTC on Dec 3, it is already Dec 4 (01:30 AM) in Asia/Kolkata
    const utcEvening = new Date('2026-12-03T20:00:00.000Z');
    expect(getTodayDateStr('UTC', utcEvening)).toBe('2026-12-03');
    expect(getTodayDateStr('Asia/Kolkata', utcEvening)).toBe('2026-12-04');
    // Stock expiring on Dec 3 is already expired (-1 days) in Asia/Kolkata at 20:00 UTC
    expect(daysBetweenDateStrings(getTodayDateStr('Asia/Kolkata', utcEvening), '2026-12-03')).toBe(-1);
  });
});
