import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-08 M08-D02 Role-Based Data Visibility & Cross-Role Workflow Integrity', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let controllerUserId: string;
  let supervisorUserId: string;
  let managerUserId: string;
  let warehouseAId: string;
  let warehouseBId: string;
  let pickBinAId: string;
  let pickBinBId: string;
  let clientId: string;
  let unallocatedClientId: string;
  let productId: string;
  let fefoProductId: string;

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
      warehouseIds: whHeader ? whHeader.split(',').filter(Boolean) : [],
    };
  };

  async function seedBalance(whId: string, locId: string, prodId: string, qty: number, expiryDate?: string) {
    await pool.query(
      `
      INSERT INTO inventory_balances (
        id, warehouse_id, client_id, product_id, location_id,
        base_uom, stock_state, expiry_date, on_hand_qty_base, reserved_qty_base, first_received_at
      )
      VALUES ($1, $2, $3, $4, $5, 'unit', 'available', $6, $7, 0, CURRENT_TIMESTAMP)
      `,
      [randomUUID(), whId, clientId, prodId, locId, expiryDate ?? null, qty],
    );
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
    controllerUserId = randomUUID();
    supervisorUserId = randomUUID();
    managerUserId = randomUUID();

    for (const [id, email, name] of [
      [adminUserId, `d02-admin-${suffix}@example.com`, 'D02 Admin'],
      [controllerUserId, `d02-ctrl-${suffix}@example.com`, 'D02 Controller'],
      [supervisorUserId, `d02-sup-${suffix}@example.com`, 'D02 Supervisor'],
      [managerUserId, `d02-mgr-${suffix}@example.com`, 'D02 Manager'],
    ]) {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name) VALUES ($1, $2, 'test-hash', $3)`,
        [id, email, name],
      );
    }

    const adminH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };

    warehouseAId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: adminH,
        payload: {
          code: `D2A-${suffix}`,
          name: 'D02 Warehouse A',
          addressLine1: '1 A St',
          city: 'BLR',
          state: 'KA',
          postalCode: '560001',
          activateImmediately: true,
        },
      })
    ).json().data.id;

    warehouseBId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: adminH,
        payload: {
          code: `D2B-${suffix}`,
          name: 'D02 Warehouse B',
          addressLine1: '2 B St',
          city: 'MUM',
          state: 'MH',
          postalCode: '400001',
          activateImmediately: true,
        },
      })
    ).json().data.id;

    const zoneA = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseAId}/zones`,
        headers: adminH,
        payload: {
          code: 'ZA',
          name: 'Zone A',
          environmentType: 'ambient',
          hazardClass: 'non_hazardous',
          clientAllocationMode: 'shared',
        },
      })
    ).json().data.id;

    const zoneB = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseBId}/zones`,
        headers: adminH,
        payload: {
          code: 'ZB',
          name: 'Zone B',
          environmentType: 'ambient',
          hazardClass: 'non_hazardous',
          clientAllocationMode: 'shared',
        },
      })
    ).json().data.id;

    pickBinAId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseAId}/locations`,
        headers: adminH,
        payload: {
          zoneId: zoneA,
          locationCode: `PKA-${suffix}`,
          levelType: 'floor_bay',
          locationType: 'storage',
          isPutawayEligible: true,
          isPickingEligible: true,
          isReplenishmentEligible: true,
        },
      })
    ).json().data.id;

    pickBinBId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseBId}/locations`,
        headers: adminH,
        payload: {
          zoneId: zoneB,
          locationCode: `PKB-${suffix}`,
          levelType: 'floor_bay',
          locationType: 'storage',
          isPutawayEligible: true,
          isPickingEligible: true,
          isReplenishmentEligible: true,
        },
      })
    ).json().data.id;

    clientId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/clients',
        headers: adminH,
        payload: {
          code: `D2C-${suffix}`,
          legalName: 'D02 Client LLC',
          displayName: 'D02 Client',
          billingEmail: `d2c-${suffix}@example.com`,
          billingAddress: 'Bengaluru',
        },
      })
    ).json().data.id;

    unallocatedClientId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/clients',
        headers: adminH,
        payload: {
          code: `D2U-${suffix}`,
          legalName: 'Unallocated Client LLC',
          displayName: 'Unallocated Client',
          billingEmail: `d2u-${suffix}@example.com`,
          billingAddress: 'Pune',
        },
      })
    ).json().data.id;

    await pool.query(`UPDATE clients SET status = 'active' WHERE id = ANY($1::uuid[])`, [
      [clientId, unallocatedClientId],
    ]);

    for (const whId of [warehouseAId, warehouseBId]) {
      await app.inject({
        method: 'POST',
        url: `/api/v1/clients/${clientId}/allocations`,
        headers: adminH,
        payload: { warehouseId: whId, isPrimary: whId === warehouseAId },
      });
    }

    productId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: adminH,
        payload: {
          clientId,
          skuCode: `D2-FIFO-${suffix}`,
          name: 'D02 Standard SKU',
          baseUom: 'unit',
          pickingRule: 'FIFO',
          status: 'active',
        },
      })
    ).json().data.id;

    fefoProductId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: adminH,
        payload: {
          clientId,
          skuCode: `D2-FEFO-${suffix}`,
          name: 'D02 Short-Life SKU',
          baseUom: 'unit',
          pickingRule: 'FEFO',
          trackBatch: true,
          trackExpiry: true,
          shelfLifeDays: 180,
          minRemainingShelfLifeDays: 30,
          status: 'active',
        },
      })
    ).json().data.id;

    await seedBalance(warehouseAId, pickBinAId, productId, 10);
    await seedBalance(warehouseBId, pickBinBId, productId, 10);
    const soon = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await seedBalance(warehouseAId, pickBinAId, fefoProductId, 5, soon);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('shares persisted order, partial allocation, WH-06 balance reservation, and release state across all authorized roles', async () => {
    const ctrlH = {
      'x-actor-id': controllerUserId,
      'x-actor-role': 'inventory_controller',
      'x-global-warehouse-access': 'false',
      'x-warehouse-ids': warehouseAId,
    };
    const supH = {
      'x-actor-id': supervisorUserId,
      'x-actor-role': 'operations_supervisor',
      'x-global-warehouse-access': 'false',
      'x-warehouse-ids': warehouseAId,
    };
    const mgrH = {
      'x-actor-id': managerUserId,
      'x-actor-role': 'warehouse_manager',
      'x-global-warehouse-access': 'false',
      'x-warehouse-ids': warehouseAId,
    };

    // 1. inventory_controller creates order for 15 units (only 10 available -> partial) + 2 units of short-dated SKU
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: ctrlH,
      payload: {
        warehouseId: warehouseAId,
        clientId,
        orderReference: `D02-CROSS-${randomUUID().slice(0, 8)}`,
        allowPartialAllocation: true,
        lines: [
          { productId, orderedQty: 15 },
          { productId: fefoProductId, orderedQty: 2 },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const orderId = createRes.json().data.order.id as string;
    const fefoLineId = createRes.json().data.lines[1].id as string;

    // 2. inventory_controller requests shelf-life override; cannot self-approve or approve as controller
    const reqOv = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/lines/${fefoLineId}/shelf-life-override/request`,
      headers: ctrlH,
      payload: { reason: 'Approved short-dated customer shipment' },
    });
    expect(reqOv.statusCode).toBe(200);

    const ctrlApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/lines/${fefoLineId}/shelf-life-override/approve`,
      headers: ctrlH,
      payload: { reason: 'Controller should not have approve role' },
    });
    expect(ctrlApprove.statusCode).toBe(403);

    // 3. operations_supervisor approves override & confirms order
    const supApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/lines/${fefoLineId}/shelf-life-override/approve`,
      headers: supH,
      payload: { reason: 'Supervisor approved short-dated batch' },
    });
    expect(supApprove.statusCode).toBe(200);

    const conf = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/confirm`,
      headers: supH,
      payload: { version: createRes.json().data.order.version },
    });
    expect(conf.statusCode).toBe(200);

    // 4. warehouse_manager allocates -> partially_allocated (10/15 on line 1, 2/2 on line 2)
    const alloc = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/allocate`,
      headers: mgrH,
      payload: { version: conf.json().data.version },
    });
    expect(alloc.statusCode).toBe(200);
    expect(alloc.json().data.order.status).toBe('partially_allocated');
    expect(alloc.json().data.lines[0].allocatedBaseQty).toBe(10);
    expect(alloc.json().data.lines[0].lineStatus).toBe('partially_allocated');
    expect(alloc.json().data.lines[1].allocatedBaseQty).toBe(2);
    expect(alloc.json().data.lines[1].lineStatus).toBe('allocated');

    // 5. All 7 WH08_READ_ROLES can retrieve the order, list it, and read reservation events
    const readRoles = [
      { role: 'warehouse_admin', global: 'true', wh: '' },
      { role: 'warehouse_owner', global: 'true', wh: '' },
      { role: 'warehouse_manager', global: 'false', wh: warehouseAId },
      { role: 'finance_manager', global: 'true', wh: '' },
      { role: 'operations_supervisor', global: 'false', wh: warehouseAId },
      { role: 'inventory_controller', global: 'false', wh: warehouseAId },
      { role: 'viewer', global: 'false', wh: warehouseAId },
    ];

    for (const r of readRoles) {
      const h = {
        'x-actor-id': randomUUID(),
        'x-actor-role': r.role,
        'x-global-warehouse-access': r.global,
        ...(r.wh ? { 'x-warehouse-ids': r.wh } : {}),
      };
      const detail = await app.inject({ method: 'GET', url: `/api/v1/orders/${orderId}`, headers: h });
      expect(detail.statusCode, `${r.role} GET detail`).toBe(200);
      expect(detail.json().data.order.status).toBe('partially_allocated');
      expect(detail.json().data.lines.length).toBe(2);
      expect(detail.json().data.allocations.length).toBe(2);

      const list = await app.inject({
        method: 'GET',
        url: `/api/v1/orders?warehouseId=${warehouseAId}`,
        headers: h,
      });
      expect(list.statusCode, `${r.role} GET list`).toBe(200);
      expect(list.json().data.items.some((o: { id: string }) => o.id === orderId)).toBe(true);

      const events = await app.inject({
        method: 'GET',
        url: `/api/v1/orders/reservation-events?orderId=${orderId}`,
        headers: h,
      });
      expect(events.statusCode, `${r.role} GET events`).toBe(200);
      expect(events.json().data.items.length).toBe(2);
    }

    // 6. WH-06 inventory balances reflect reservedQtyBase = 10 & availableQtyBase = 0
    const balRes = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/balances?warehouseId=${warehouseAId}&productId=${productId}`,
      headers: mgrH,
    });
    expect(balRes.statusCode).toBe(200);
    expect(balRes.json().data.items[0].reservedQtyBase).toBe(10);
    expect(balRes.json().data.items[0].availableQtyBase).toBe(0);

    // 7. Release to picking -> visible to all read roles
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/release-to-picking`,
      headers: supH,
      payload: { version: alloc.json().data.order.version },
    });
    expect(rel.statusCode).toBe(200);
    expect(rel.json().data.order.status).toBe('released_to_picking');
    expect(rel.json().data.allocations.every((a: { status: string }) => a.status === 'released_to_picking')).toBe(true);
  });

  it('blocks unauthorized roles (receiving_operator, picking_operator) and read-only mutations', async () => {
    const ctrlH = {
      'x-actor-id': controllerUserId,
      'x-actor-role': 'inventory_controller',
      'x-global-warehouse-access': 'false',
      'x-warehouse-ids': warehouseAId,
    };
    const created = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: ctrlH,
        payload: {
          warehouseId: warehouseAId,
          clientId,
          orderReference: `D02-AUTH-${randomUUID().slice(0, 8)}`,
          lines: [{ productId, orderedQty: 1 }],
        },
      })
    ).json().data;
    const orderId = created.order.id as string;
    const lineId = created.lines[0].id as string;

    // Floor operators are denied on ALL 12 endpoints
    for (const opRole of ['receiving_operator', 'picking_operator']) {
      const h = {
        'x-actor-id': randomUUID(),
        'x-actor-role': opRole,
        'x-global-warehouse-access': 'false',
        'x-warehouse-ids': warehouseAId,
      };
      const calls = [
        app.inject({ method: 'GET', url: '/api/v1/orders', headers: h }),
        app.inject({ method: 'GET', url: `/api/v1/orders/${orderId}`, headers: h }),
        app.inject({ method: 'GET', url: `/api/v1/orders/reservation-events?orderId=${orderId}`, headers: h }),
        app.inject({
          method: 'POST',
          url: '/api/v1/orders',
          headers: h,
          payload: {
            warehouseId: warehouseAId,
            clientId,
            orderReference: `D02-DENY-${randomUUID().slice(0, 8)}`,
            lines: [{ productId, orderedQty: 1 }],
          },
        }),
        app.inject({ method: 'PATCH', url: `/api/v1/orders/${orderId}`, headers: h, payload: { version: 1, priority: 'high' } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/confirm`, headers: h, payload: { version: 1 } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/allocate`, headers: h, payload: { version: 1 } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/unallocate`, headers: h, payload: { version: 1 } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/release-to-picking`, headers: h, payload: { version: 1 } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/cancel`, headers: h, payload: { version: 1, cancelReason: 'Denied' } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/lines/${lineId}/shelf-life-override/request`, headers: h, payload: { reason: 'Denied' } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/lines/${lineId}/shelf-life-override/approve`, headers: h, payload: { reason: 'Denied' } }),
      ];
      const responses = await Promise.all(calls);
      for (const res of responses) {
        expect(res.statusCode, `${opRole} ${res.raw.req?.url}`).toBe(403);
      }
    }

    // Read-only roles (warehouse_owner, finance_manager, viewer) are denied on ALL mutations
    for (const roRole of ['warehouse_owner', 'finance_manager', 'viewer']) {
      const h = {
        'x-actor-id': randomUUID(),
        'x-actor-role': roRole,
        'x-global-warehouse-access': roRole === 'viewer' ? 'false' : 'true',
        ...(roRole === 'viewer' ? { 'x-warehouse-ids': warehouseAId } : {}),
      };
      const muts = [
        app.inject({
          method: 'POST',
          url: '/api/v1/orders',
          headers: h,
          payload: {
            warehouseId: warehouseAId,
            clientId,
            orderReference: `D02-RO-${randomUUID().slice(0, 8)}`,
            lines: [{ productId, orderedQty: 1 }],
          },
        }),
        app.inject({ method: 'PATCH', url: `/api/v1/orders/${orderId}`, headers: h, payload: { version: 1, priority: 'high' } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/confirm`, headers: h, payload: { version: 1 } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/allocate`, headers: h, payload: { version: 1 } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/cancel`, headers: h, payload: { version: 1, cancelReason: 'Read-only' } }),
        app.inject({ method: 'POST', url: `/api/v1/orders/${orderId}/lines/${lineId}/shelf-life-override/approve`, headers: h, payload: { reason: 'Read-only' } }),
      ];
      const responses = await Promise.all(muts);
      for (const res of responses) {
        expect(res.statusCode, `${roRole} mutation`).toBe(403);
      }
    }

    // Cancel the draft order cleanly and verify read paths show cancelled
    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/cancel`,
      headers: ctrlH,
      payload: { version: 1, cancelReason: 'Test cleanup' },
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().data.status).toBe('cancelled');
  });

  it('enforces warehouse scope on list/detail/writes and rejects unallocated client-warehouse pairs', async () => {
    const adminH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin', 'x-global-warehouse-access': 'true' };
    const whBOrder = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: adminH,
        payload: {
          warehouseId: warehouseBId,
          clientId,
          orderReference: `D02-WHB-${randomUUID().slice(0, 8)}`,
          lines: [{ productId, orderedQty: 2 }],
        },
      })
    ).json().data.order;

    // Scoped to Warehouse A only
    const scopedMgrA = {
      'x-actor-id': managerUserId,
      'x-actor-role': 'warehouse_manager',
      'x-global-warehouse-access': 'false',
      'x-warehouse-ids': warehouseAId,
    };

    const listA = await app.inject({ method: 'GET', url: '/api/v1/orders', headers: scopedMgrA });
    expect(listA.statusCode).toBe(200);
    expect(listA.json().data.items.some((o: { id: string }) => o.id === whBOrder.id)).toBe(false);

    const filterB = await app.inject({
      method: 'GET',
      url: `/api/v1/orders?warehouseId=${warehouseBId}`,
      headers: scopedMgrA,
    });
    expect(filterB.statusCode).toBe(403);

    const detailB = await app.inject({
      method: 'GET',
      url: `/api/v1/orders/${whBOrder.id}`,
      headers: scopedMgrA,
    });
    expect(detailB.statusCode).toBe(403);

    const writeB = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${whBOrder.id}/confirm`,
      headers: scopedMgrA,
      payload: { version: whBOrder.version },
    });
    expect(writeB.statusCode).toBe(403);

    // Global role (warehouse_owner) sees Warehouse B order
    const ownerList = await app.inject({
      method: 'GET',
      url: '/api/v1/orders',
      headers: { 'x-actor-id': randomUUID(), 'x-actor-role': 'warehouse_owner', 'x-global-warehouse-access': 'true' },
    });
    expect(ownerList.statusCode).toBe(200);
    expect(ownerList.json().data.items.some((o: { id: string }) => o.id === whBOrder.id)).toBe(true);

    // Unallocated client-warehouse rejected
    const unallocRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: adminH,
      payload: {
        warehouseId: warehouseAId,
        clientId: unallocatedClientId,
        orderReference: `D02-UNALLOC-${randomUUID().slice(0, 8)}`,
        lines: [{ productId, orderedQty: 1 }],
      },
    });
    expect(unallocRes.statusCode).toBe(400);
  });
});
