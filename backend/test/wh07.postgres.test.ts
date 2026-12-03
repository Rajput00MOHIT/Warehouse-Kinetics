import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-07 Live PostgreSQL Migration 0011, Replenishment, Movements & RBAC', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let opUserId: string;
  let pickerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let rcvLocId: string;
  let reserveBinId: string;
  let pickBinId: string;
  let quarantineLocId: string;
  let clientId: string;
  let productId: string;
  let serialProductId: string;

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

  async function seedStockViaPutaway(opts: {
    skuProductId: string;
    locationId: string;
    qty: number;
    serialNumber?: string;
  }) {
    const h = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const inbound = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/inbound',
        headers: h,
        payload: {
          warehouseId,
          clientId,
          referenceType: 'PO',
          referenceNumber: `PO07-${randomUUID().slice(0, 6)}`,
          lines: [{ productId: opts.skuProductId, expectedUomCode: 'unit', expectedQty: opts.qty }],
        },
      })
    ).json().data;
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/release`,
      headers: h,
      payload: { version: inbound.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${inbound.id}/check-in`,
      headers: h,
      payload: { version: rel.json().data.version },
    });

    const rec = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/receipts',
        headers: h,
        payload: { warehouseId, clientId, inboundOrderId: inbound.id, receivingLocationId: rcvLocId },
      })
    ).json().data;
    const rl = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/receipts/${rec.id}/lines`,
        headers: h,
        payload: {
          inboundLineId: inbound.lines[0].id,
          productId: opts.skuProductId,
          countedUomCode: 'unit',
          countedQty: opts.qty,
          acceptedQty: opts.qty,
          expectedReceiptVersion: rec.version,
          ...(opts.serialNumber ? { tracking: [{ serialNumber: opts.serialNumber, qtyBase: 1 }] } : {}),
        },
      })
    ).json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec.id}/complete`,
      headers: h,
      payload: { version: rec.version },
    });

    const task = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/putaway/tasks',
        headers: h,
        payload: { receiptLineId: rl.id },
      })
    ).json().data;
    const claimed = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/putaway/tasks/${task.id}/claim`,
        headers: h,
        payload: { version: task.version },
      })
    ).json().data;
    const started = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/putaway/tasks/${task.id}/start`,
        headers: h,
        payload: { version: claimed.version },
      })
    ).json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: h,
      payload: {
        actualLocationId: opts.locationId,
        placedUomCode: 'unit',
        placedQty: opts.qty,
        expectedTaskVersion: started.version,
        ...(opts.serialNumber ? { tracking: [{ serialNumber: opts.serialNumber, qtyBase: 1 }] } : {}),
      },
    });
  }

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({ config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! }, pool, testPrincipalResolver: resolver });

    const users = await pool.query<{ id: string; email: string }>(`SELECT id, email FROM users ORDER BY created_at ASC`);
    adminUserId = users.rows.find((u) => u.email === 'admin@ops.local')?.id ?? users.rows[0]!.id;
    opUserId = users.rows.find((u) => u.email === 'receiver@ops.local')?.id ?? adminUserId;
    pickerUserId = users.rows.find((u) => u.email === 'picker@ops.local')?.id ?? opUserId;
    const h = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };

    warehouseId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: h,
        payload: { code: `PG07-${suffix}`, name: 'Live PG WH07', addressLine1: 'P7', city: 'BLR', state: 'KA', postalCode: '560058', activateImmediately: true },
      })
    ).json().data.id;

    otherWarehouseId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: h,
        payload: { code: `PG07B-${suffix}`, name: 'Live PG WH07 B', addressLine1: 'P7B', city: 'MUM', state: 'MH', postalCode: '400001', activateImmediately: true },
      })
    ).json().data.id;

    const zoneId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/zones`,
        headers: h,
        payload: { code: 'Z-07', name: 'Storage Zone 7', environmentType: 'ambient', hazardClass: 'non_hazardous', clientAllocationMode: 'shared' },
      })
    ).json().data.id;

    rcvLocId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: { zoneId, locationCode: 'RCV-7', levelType: 'dock', locationType: 'receiving', isReceivingEligible: true, isPutawayEligible: false, isPickingEligible: false, isReplenishmentEligible: false },
      })
    ).json().data.id;

    reserveBinId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: { zoneId, locationCode: 'RES-7A', levelType: 'floor_bay', locationType: 'storage', isPutawayEligible: true, isPickingEligible: false, isReplenishmentEligible: false },
      })
    ).json().data.id;

    pickBinId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: { zoneId, locationCode: 'PCK-7A', levelType: 'floor_bay', locationType: 'storage', isPutawayEligible: true, isPickingEligible: true, isReplenishmentEligible: true },
      })
    ).json().data.id;

    quarantineLocId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: { zoneId, locationCode: 'QRN-7A', levelType: 'floor_bay', locationType: 'quarantine', isPutawayEligible: true, isPickingEligible: false, isReplenishmentEligible: false },
      })
    ).json().data.id;

    const clientRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: h,
      payload: { code: `PGC07-${suffix}`, legalName: 'Client 07 Pvt Ltd', displayName: 'Client 07', billingEmail: 'pg07@c.in', billingAddress: 'Bengaluru, Karnataka' },
    });
    expect(clientRes.statusCode).toBe(201);
    clientId = clientRes.json().data.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/clients/${clientId}/allocations`,
      headers: h,
      payload: { warehouseId, isPrimary: true },
    });

    productId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: h,
        payload: { clientId, skuCode: `SKU07-${suffix}`, name: 'Standard SKU 07', baseUom: 'unit', pickingRule: 'FIFO', status: 'active' },
      })
    ).json().data.id;

    serialProductId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: h,
        payload: { clientId, skuCode: `SER07-${suffix}`, name: 'Serial SKU 07', baseUom: 'unit', trackSerial: true, status: 'active' },
      })
    ).json().data.id;

    await seedStockViaPutaway({ skuProductId: productId, locationId: reserveBinId, qty: 20 });
    await seedStockViaPutaway({ skuProductId: serialProductId, locationId: reserveBinId, qty: 1, serialNumber: `SN07-${suffix}` });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('enforces WH-07 RBAC and warehouse scope server-side', async () => {
    const viewerH = { 'x-actor-id': opUserId, 'x-actor-role': 'viewer' };
    const financeH = { 'x-actor-id': opUserId, 'x-actor-role': 'finance_manager' };
    const ownerH = { 'x-actor-id': opUserId, 'x-actor-role': 'warehouse_owner' };
    const pickerH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };
    const scopedOtherH = {
      'x-actor-id': adminUserId,
      'x-actor-role': 'warehouse_manager',
      'x-global-warehouse-access': 'false',
      'x-warehouse-ids': otherWarehouseId,
    };

    for (const h of [viewerH, financeH, ownerH]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/movements/ad-hoc',
        headers: h,
        payload: {
          warehouseId,
          clientId,
          productId,
          fromLocationId: reserveBinId,
          toLocationId: pickBinId,
          stockState: 'available',
          qty: 1,
          reasonCode: 'consolidation',
        },
      });
      expect(res.statusCode).toBe(403);
    }

    // picking_operator cannot configure slotting rules, evaluate replenishment, or create tasks
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/replenishment/slotting-rules',
          headers: pickerH,
          payload: { warehouseId, clientId, productId, pickLocationId: pickBinId, minQtyBase: 2, maxQtyBase: 10 },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/replenishment/evaluate',
          headers: pickerH,
          payload: { warehouseId },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/movements/tasks',
          headers: pickerH,
          payload: { warehouseId, clientId, productId, sourceLocationId: reserveBinId, destinationLocationId: pickBinId, targetQtyBase: 2 },
        })
      ).statusCode,
    ).toBe(403);

    // Cross-warehouse scope blocked
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/replenishment/evaluate',
          headers: scopedOtherH,
          payload: { warehouseId },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('executes ad-hoc bin-to-bin transfer with paired ledger, idempotency replay, fingerprint conflict, and serial safety', async () => {
    const h = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };
    const idemKey = `adhoc-${randomUUID()}`;

    const res1 = await app.inject({
      method: 'POST',
      url: '/api/v1/movements/ad-hoc',
      headers: h,
      payload: {
        warehouseId,
        clientId,
        productId,
        fromLocationId: reserveBinId,
        toLocationId: pickBinId,
        stockState: 'available',
        qty: 5,
        reasonCode: 'consolidation',
        idempotencyKey: idemKey,
      },
    });
    expect(res1.statusCode).toBe(201);
    const exec1 = res1.json().data;
    expect(exec1.movedBaseQty).toBe(5);
    expect(exec1.idempotentReplay).toBe(false);
    expect(exec1.outLedgerEntryId).not.toBe(exec1.inLedgerEntryId);

    // Idempotent replay
    const resReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/movements/ad-hoc',
      headers: h,
      payload: {
        warehouseId,
        clientId,
        productId,
        fromLocationId: reserveBinId,
        toLocationId: pickBinId,
        stockState: 'available',
        qty: 5,
        reasonCode: 'consolidation',
        idempotencyKey: idemKey,
      },
    });
    expect(resReplay.statusCode).toBe(201);
    expect(resReplay.json().data.idempotentReplay).toBe(true);
    expect(resReplay.json().data.transferGroupId).toBe(exec1.transferGroupId);

    // Payload fingerprint mismatch -> 409
    const resMismatch = await app.inject({
      method: 'POST',
      url: '/api/v1/movements/ad-hoc',
      headers: h,
      payload: {
        warehouseId,
        clientId,
        productId,
        fromLocationId: reserveBinId,
        toLocationId: pickBinId,
        stockState: 'available',
        qty: 6,
        reasonCode: 'consolidation',
        idempotencyKey: idemKey,
      },
    });
    expect(resMismatch.statusCode).toBe(409);

    // Serialized transfer preserves uq_inv_balance_active_serial
    const serialRes = await app.inject({
      method: 'POST',
      url: '/api/v1/movements/ad-hoc',
      headers: h,
      payload: {
        warehouseId,
        clientId,
        productId: serialProductId,
        fromLocationId: reserveBinId,
        toLocationId: pickBinId,
        stockState: 'available',
        serialNumber: `SN07-${suffix}`,
        qty: 1,
        reasonCode: 'serial_relocation',
      },
    });
    expect(serialRes.statusCode).toBe(201);

    // Execution record is immutable via DB trigger
    await expect(
      pool.query(`UPDATE internal_movement_executions SET reason_notes = 'hacked' WHERE id = $1`, [exec1.id]),
    ).rejects.toThrow(/immutable/i);
  });

  it('runs task-based movement lifecycle, exception hold with non-self resolution, and min/max replenishment deduplication', async () => {
    const mgrH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_manager' };
    const opH = { 'x-actor-id': opUserId, 'x-actor-role': 'picking_operator' };
    const pickerH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    // Create slotting rule: min=8, max=12 (currently pickBin has 5 from earlier ad-hoc move -> deficit 7)
    const ruleRes = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/slotting-rules',
      headers: mgrH,
      payload: { warehouseId, clientId, productId, pickLocationId: pickBinId, minQtyBase: 8, maxQtyBase: 12 },
    });
    expect(ruleRes.statusCode).toBe(201);

    // First evaluation creates 1 replenishment task for 7 units
    const eval1 = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/evaluate',
      headers: mgrH,
      payload: { warehouseId, productId },
    });
    expect(eval1.statusCode).toBe(200);
    expect(eval1.json().data.tasksCreated.length).toBe(1);
    const replTask = eval1.json().data.tasksCreated[0];
    expect(replTask.targetQtyBase).toBe(7);

    // Second evaluation immediately after creates 0 tasks (open-task deduplication)
    const eval2 = await app.inject({
      method: 'POST',
      url: '/api/v1/replenishment/evaluate',
      headers: mgrH,
      payload: { warehouseId, productId },
    });
    expect(eval2.statusCode).toBe(200);
    expect(eval2.json().data.tasksCreated.length).toBe(0);

    // Assign to opUserId; pickerUserId cannot start/execute opUserId's assigned task
    await app.inject({
      method: 'POST',
      url: `/api/v1/movements/tasks/${replTask.id}/assign`,
      headers: mgrH,
      payload: { assignedTo: opUserId, version: 1 },
    });
    expect(
      (await app.inject({ method: 'POST', url: `/api/v1/movements/tasks/${replTask.id}/start`, headers: pickerH, payload: { version: 2 } })).statusCode,
    ).toBe(403);

    // opUserId starts and reports exception
    await app.inject({ method: 'POST', url: `/api/v1/movements/tasks/${replTask.id}/start`, headers: opH, payload: { version: 2 } });
    const excRes = await app.inject({
      method: 'POST',
      url: `/api/v1/movements/tasks/${replTask.id}/exceptions`,
      headers: opH,
      payload: { exceptionType: 'source_short', affectedQtyBase: 2, reason: 'Pallet short', version: 3 },
    });
    expect(excRes.statusCode).toBe(201);
    const excId = excRes.json().data.exception.id;

    // Self-resolution blocked (403)
    const selfRes = await app.inject({
      method: 'POST',
      url: `/api/v1/movements/tasks/${replTask.id}/exceptions/${excId}/resolve`,
      headers: { 'x-actor-id': opUserId, 'x-actor-role': 'operations_supervisor' },
      payload: { resolutionStatus: 'reopened', resolutionNotes: 'Self attempt' },
    });
    expect(selfRes.statusCode).toBe(403);

    // Non-self resolution by manager succeeds
    const resolveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/movements/tasks/${replTask.id}/exceptions/${excId}/resolve`,
      headers: mgrH,
      payload: { resolutionStatus: 'reopened', resolutionNotes: 'Confirmed stock available' },
    });
    expect(resolveRes.statusCode).toBe(200);

    // Execute full 7 units -> task becomes completed and immutable
    const execRes = await app.inject({
      method: 'POST',
      url: `/api/v1/movements/tasks/${replTask.id}/execute`,
      headers: opH,
      payload: { fromLocationId: reserveBinId, toLocationId: pickBinId, qty: 7, version: 5 },
    });
    expect(execRes.statusCode).toBe(200);
    expect(execRes.json().data.task.status).toBe('completed');

    // Terminal task immutability trigger
    await expect(
      pool.query(`UPDATE internal_movement_tasks SET priority = 'urgent' WHERE id = $1`, [replTask.id]),
    ).rejects.toThrow(/immutable/i);

    // Confirm WH-08 boundary: reserved_qty_base remains 0 across all balances
    const resCheck = await pool.query<{ max_res: string }>(
      `SELECT COALESCE(MAX(reserved_qty_base), 0) AS max_res FROM inventory_balances WHERE warehouse_id = $1`,
      [warehouseId],
    );
    expect(parseFloat(resCheck.rows[0]!.max_res)).toBe(0);

    // Confirm quarantine location still rejects non-available into pick bin
    const badStateMove = await app.inject({
      method: 'POST',
      url: '/api/v1/movements/ad-hoc',
      headers: mgrH,
      payload: {
        warehouseId,
        clientId,
        productId,
        fromLocationId: reserveBinId,
        toLocationId: quarantineLocId,
        stockState: 'damaged',
        qty: 1,
        reasonCode: 'damage',
      },
    });
    expect(badStateMove.statusCode).toBe(409);
  });

  it('hardens concurrent idempotency, partial task execution, resourced exception validation, and assign checks', async () => {
    const mgrH = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_manager' };
    const opH = { 'x-actor-id': opUserId, 'x-actor-role': 'picking_operator' };
    const pickerH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    // 1. Concurrent ad-hoc requests with same idempotencyKey -> exactly 1 execution created, both succeed (1 replay)
    const concKey = `conc-${randomUUID()}`;
    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/movements/ad-hoc',
        headers: mgrH,
        payload: {
          warehouseId,
          clientId,
          productId,
          fromLocationId: reserveBinId,
          toLocationId: pickBinId,
          stockState: 'available',
          qty: 1,
          reasonCode: 'conc_test',
          idempotencyKey: concKey,
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/movements/ad-hoc',
        headers: mgrH,
        payload: {
          warehouseId,
          clientId,
          productId,
          fromLocationId: reserveBinId,
          toLocationId: pickBinId,
          stockState: 'available',
          qty: 1,
          reasonCode: 'conc_test',
          idempotencyKey: concKey,
        },
      }),
    ]);
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(201);
    expect(r1.json().data.transferGroupId).toBe(r2.json().data.transferGroupId);

    // 2. Create task-based movement (target=4), assign invalid user -> 404, assign valid user -> partial execute (2 + 2)
    const taskRes = await app.inject({
      method: 'POST',
      url: '/api/v1/movements/tasks',
      headers: mgrH,
      payload: {
        warehouseId,
        clientId,
        productId,
        sourceLocationId: reserveBinId,
        destinationLocationId: pickBinId,
        targetQtyBase: 4,
      },
    });
    expect(taskRes.statusCode).toBe(201);
    const taskId = taskRes.json().data.id;

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/movements/tasks/${taskId}/assign`,
          headers: mgrH,
          payload: { assignedTo: randomUUID(), version: 1 },
        })
      ).statusCode,
    ).toBe(404);

    await app.inject({
      method: 'POST',
      url: `/api/v1/movements/tasks/${taskId}/assign`,
      headers: mgrH,
      payload: { assignedTo: opUserId, version: 1 },
    });

    // Wrong operator cannot report exception on assigned task
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/movements/tasks/${taskId}/exceptions`,
          headers: pickerH,
          payload: { exceptionType: 'source_short', affectedQtyBase: 1, reason: 'Wrong op', version: 2 },
        })
      ).statusCode,
    ).toBe(403);

    await app.inject({
      method: 'POST',
      url: `/api/v1/movements/tasks/${taskId}/start`,
      headers: opH,
      payload: { version: 2 },
    });

    // Source mismatch on assigned task -> 409
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/movements/tasks/${taskId}/execute`,
          headers: opH,
          payload: { fromLocationId: quarantineLocId, toLocationId: pickBinId, qty: 2, version: 3 },
        })
      ).statusCode,
    ).toBe(409);

    // Partial execute 2 of 4 -> remains in_progress, then execute remaining 2 -> completed
    const part1 = await app.inject({
      method: 'POST',
      url: `/api/v1/movements/tasks/${taskId}/execute`,
      headers: opH,
      payload: { fromLocationId: reserveBinId, toLocationId: pickBinId, qty: 2, version: 3 },
    });
    expect(part1.statusCode).toBe(200);
    expect(part1.json().data.task.status).toBe('in_progress');
    expect(part1.json().data.task.remainingQtyBase).toBe(2);

    const part2 = await app.inject({
      method: 'POST',
      url: `/api/v1/movements/tasks/${taskId}/execute`,
      headers: opH,
      payload: { fromLocationId: reserveBinId, toLocationId: pickBinId, qty: 2, version: 4 },
    });
    expect(part2.statusCode).toBe(200);
    expect(part2.json().data.task.status).toBe('completed');
    expect(part2.json().data.task.remainingQtyBase).toBe(0);
  });
});
