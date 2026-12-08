import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-06 Live PostgreSQL Migration 0010, Atomic Posting & Recovery', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let opUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let rcvLocId: string;
  let binAId: string;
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

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({ config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! }, pool, testPrincipalResolver: resolver });

    const users = await pool.query<{ id: string; email: string }>(`SELECT id, email FROM users ORDER BY created_at ASC`);
    adminUserId = users.rows.find((u) => u.email === 'admin@ops.local')?.id ?? users.rows[0]!.id;
    opUserId =
      users.rows.find((u) => u.email === 'receiver@ops.local')?.id ??
      users.rows.find((u) => u.id !== adminUserId)?.id ??
      adminUserId;
    const h = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };

    warehouseId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: h,
        payload: { code: `PG06-${suffix}`, name: 'Live PG WH06', addressLine1: 'P6', city: 'BLR', state: 'KA', postalCode: '560058', activateImmediately: true },
      })
    ).json().data.id;

    otherWarehouseId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/warehouses',
        headers: h,
        payload: { code: `PG06B-${suffix}`, name: 'Live PG WH06 B', addressLine1: 'P6B', city: 'MUM', state: 'MH', postalCode: '400001', activateImmediately: true },
      })
    ).json().data.id;

    const zoneId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/zones`,
        headers: h,
        payload: { code: 'Z-06', name: 'Storage Zone', environmentType: 'ambient', hazardClass: 'non_hazardous', clientAllocationMode: 'shared' },
      })
    ).json().data.id;

    rcvLocId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: { zoneId, locationCode: 'RCV-6', levelType: 'dock', locationType: 'receiving', isReceivingEligible: true, isPutawayEligible: false, isPickingEligible: false },
      })
    ).json().data.id;

    binAId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: { zoneId, locationCode: 'BIN-6A', levelType: 'floor_bay', locationType: 'storage', isPutawayEligible: true, isPickingEligible: true },
      })
    ).json().data.id;

    quarantineLocId = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/warehouses/${warehouseId}/locations`,
        headers: h,
        payload: { zoneId, locationCode: 'QRN-6', levelType: 'floor_bay', locationType: 'quarantine', isPutawayEligible: true, isPickingEligible: false },
      })
    ).json().data.id;

    clientId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/clients',
        headers: h,
        payload: { code: `PGC06-${suffix}`, legalName: 'Live PG WH06 Client', displayName: 'PG WH06', billingEmail: 'pg06@c.in', billingAddress: 'Bengaluru' },
      })
    ).json().data.id;
    await app.inject({ method: 'POST', url: `/api/v1/clients/${clientId}/allocations`, headers: h, payload: { warehouseId, isPrimary: true } });

    productId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: h,
        payload: { clientId, skuCode: `PG06-SKU-${suffix}`, name: 'Live PG WH06 SKU', baseUom: 'unit', status: 'active' },
      })
    ).json().data.id;

    serialProductId = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: h,
        payload: { clientId, skuCode: `PG06-SER-${suffix}`, name: 'Live PG WH06 Serial SKU', baseUom: 'unit', trackSerial: true, status: 'active' },
      })
    ).json().data.id;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  async function createCompletedPlacement(prodId: string, qty: number, locId: string, serials?: string[]) {
    const hAdmin = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const inbound = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/inbound',
        headers: hAdmin,
        payload: { warehouseId, clientId, referenceType: 'PO', referenceNumber: `PO-06-${randomUUID().slice(0, 6)}`, lines: [{ productId: prodId, expectedUomCode: 'unit', expectedQty: qty }] },
      })
    ).json().data;
    const rel = await app.inject({ method: 'POST', url: `/api/v1/inbound/${inbound.id}/release`, headers: hAdmin, payload: { version: inbound.version } });
    await app.inject({ method: 'POST', url: `/api/v1/inbound/${inbound.id}/check-in`, headers: hAdmin, payload: { version: rel.json().data.version } });
    const rec = (await app.inject({ method: 'POST', url: '/api/v1/receipts', headers: hAdmin, payload: { warehouseId, clientId, inboundOrderId: inbound.id, receivingLocationId: rcvLocId } })).json().data;
    const rl = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/receipts/${rec.id}/lines`,
        headers: hAdmin,
        payload: {
          inboundLineId: inbound.lines[0].id,
          productId: prodId,
          countedUomCode: 'unit',
          countedQty: qty,
          acceptedQty: qty,
          expectedReceiptVersion: rec.version,
          ...(serials ? { tracking: serials.map((s) => ({ serialNumber: s, qtyBase: 1 })) } : {}),
        },
      })
    ).json().data;
    await app.inject({ method: 'POST', url: `/api/v1/receipts/${rec.id}/complete`, headers: hAdmin, payload: { version: rec.version } });

    const task = (await app.inject({ method: 'POST', url: '/api/v1/putaway/tasks', headers: hAdmin, payload: { receiptLineId: rl.id } })).json().data;
    const claimed = (await app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${task.id}/claim`, headers: hAdmin, payload: { version: task.version } })).json().data;
    const started = (await app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${task.id}/start`, headers: hAdmin, payload: { version: claimed.version } })).json().data;

    return app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${task.id}/placements`,
      headers: hAdmin,
      payload: {
        actualLocationId: locId,
        placedUomCode: 'unit',
        placedQty: qty,
        expectedTaskVersion: started.version,
        ...(serials ? { tracking: serials.map((s) => ({ serialNumber: s, qtyBase: 1 })) } : {}),
      },
    });
  }

  it('auto-posts WH-05 placements atomically, prevents duplicate posting, enforces immutability & non-negative DB checks, and isolates scope', async () => {
    const hAdmin = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const hViewer = { 'x-actor-id': opUserId, 'x-actor-role': 'viewer' };

    const placeRes = await createCompletedPlacement(productId, 7, binAId);
    expect(placeRes.statusCode).toBe(201);
    const placement = placeRes.json().data;
    expect(placement.wh06PostingStatus).toBe('posted');
    expect(placement.wh06LedgerRefId).toBeTruthy();

    // Verify inventory_balances & inventory_ledger_entries
    const balRes = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/balances?warehouseId=${warehouseId}&productId=${productId}`,
      headers: hAdmin,
    });
    expect(balRes.statusCode).toBe(200);
    expect(balRes.json().data.items).toHaveLength(1);
    expect(balRes.json().data.items[0].onHandQtyBase).toBe(7);
    expect(balRes.json().data.items[0].reservedQtyBase).toBe(0);
    expect(balRes.json().data.items[0].availableQtyBase).toBe(7);
    expect(balRes.json().data.items[0].stockState).toBe('available');
    const balanceId = balRes.json().data.items[0].id;

    // Duplicate posting replay is idempotent
    const replay = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/postings/placements/${placement.id}`,
      headers: hAdmin,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.idempotentReplay).toBe(true);
    expect(replay.json().data.ledgerEntriesCreated).toBe(0);

    // Immutability triggers on inventory_ledger_entries
    await expect(
      pool.query(`UPDATE inventory_ledger_entries SET qty_delta_base = 99 WHERE id = $1`, [placement.wh06LedgerRefId]),
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query(`DELETE FROM inventory_ledger_entries WHERE id = $1`, [placement.wh06LedgerRefId]),
    ).rejects.toThrow(/immutable/i);

    // Strict non-negative & reserved bounds enforced at DB level
    await expect(
      pool.query(`UPDATE inventory_balances SET on_hand_qty_base = -1 WHERE id = $1`, [balanceId]),
    ).rejects.toThrow();
    await expect(
      pool.query(`UPDATE inventory_balances SET reserved_qty_base = 10 WHERE id = $1`, [balanceId]),
    ).rejects.toThrow();

    // RBAC & warehouse scope & no ledger mutation routes
    const viewerPost = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/postings/placements/${placement.id}`,
      headers: hViewer,
    });
    expect(viewerPost.statusCode).toBe(403);

    const outOfScopePost = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/postings/placements/${placement.id}`,
      headers: { ...hAdmin, 'x-global-warehouse-access': 'false', 'x-warehouse-ids': otherWarehouseId },
    });
    expect(outOfScopePost.statusCode).toBe(403);

    const noLedgerDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/inventory/ledger/${placement.wh06LedgerRefId}`,
      headers: hAdmin,
    });
    expect(noLedgerDelete.statusCode).toBe(404);
  });

  it('supports serial tracking, quarantine stock state, and durable pending->posted recovery without partial state', async () => {
    const hAdmin = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };

    // Serial placement into storage bin -> stockState = available, qty=1 per serial
    const serPlace = await createCompletedPlacement(serialProductId, 2, binAId, [`SN6-${suffix}-1`, `SN6-${suffix}-2`]);
    expect(serPlace.statusCode).toBe(201);
    expect(serPlace.json().data.wh06PostingStatus).toBe('posted');

    const serBal = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/balances?warehouseId=${warehouseId}&productId=${serialProductId}`,
      headers: hAdmin,
    });
    expect(serBal.json().data.items).toHaveLength(2);
    expect(serBal.json().data.items.every((b: { stockState: string; onHandQtyBase: number }) => b.stockState === 'available' && b.onHandQtyBase === 1)).toBe(true);

    // Simulate a failed posting targeting quarantineLocId and recover via /postings/recover
    const pendingId = randomUUID();
    const taskRes = await pool.query<{ id: string; receipt_line_id: string }>(`SELECT id, receipt_line_id FROM putaway_tasks WHERE warehouse_id = $1 LIMIT 1`, [warehouseId]);
    await pool.query(
      `INSERT INTO putaway_placements (
         id, task_id, receipt_line_id, warehouse_id, client_id, product_id,
         source_location_id, actual_location_id, placed_uom_code, uom_multiplier_snapshot,
         placed_qty, placed_base_qty, capacity_override_advisory, wh06_posting_status, placed_by, placed_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'unit',1,3,3,false,'pending',$9,NOW())`,
      [pendingId, taskRes.rows[0]!.id, taskRes.rows[0]!.receipt_line_id, warehouseId, clientId, productId, rcvLocId, quarantineLocId, adminUserId],
    );

    // Temporarily deactivate product -> posting fails & rolls back, recording wh06_posting_failures independently
    await pool.query(`UPDATE products SET status = 'discontinued' WHERE id = $1`, [productId]);
    const failPost = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/postings/placements/${pendingId}`,
      headers: hAdmin,
    });
    expect(failPost.statusCode).toBe(409);

    const failList = await app.inject({ method: 'GET', url: `/api/v1/inventory/postings/failures?warehouseId=${warehouseId}`, headers: hAdmin });
    expect(failList.json().data.items.some((f: { placementId: string; status: string }) => f.placementId === pendingId && f.status === 'pending_retry')).toBe(true);

    // Reactivate product and recover via /postings/recover
    await pool.query(`UPDATE products SET status = 'active' WHERE id = $1`, [productId]);
    const recRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/postings/recover',
      headers: hAdmin,
      payload: { warehouseId },
    });
    expect(recRes.statusCode).toBe(200);
    expect(recRes.json().data.postedPlacementIds).toContain(pendingId);

    const qBal = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/balances?warehouseId=${warehouseId}&productId=${productId}&stockState=quarantined`,
      headers: hAdmin,
    });
    expect(qBal.json().data.items).toHaveLength(1);
    expect(qBal.json().data.items[0].onHandQtyBase).toBe(3);
  });

  it('executes stock state transitions, non-self adjustments, blind cycle counts with recount, and WH-05 exception reconciliation on live PostgreSQL', async () => {
    const hAdmin = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const hOp = { 'x-actor-id': opUserId, 'x-actor-role': 'receiving_operator' };
    const hSup = { 'x-actor-id': opUserId, 'x-actor-role': 'operations_supervisor' };

    // 1. Stock State Transition: move 2 of 7 available -> blocked (total on-hand remains 7), plus idempotent replay
    const stRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/state-transitions',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        productId,
        locationId: binAId,
        fromState: 'available',
        toState: 'blocked',
        qtyBase: 2,
        reasonCode: 'QA_HOLD',
        reasonNotes: 'Hold 2 units for quality check',
        idempotencyKey: `st-${suffix}`,
      },
    });
    expect(stRes.statusCode).toBe(200);
    expect(stRes.json().data.idempotentReplay).toBe(false);

    const stReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/state-transitions',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        productId,
        locationId: binAId,
        fromState: 'available',
        toState: 'blocked',
        qtyBase: 2,
        reasonCode: 'QA_HOLD',
        reasonNotes: 'Hold 2 units for quality check',
        idempotencyKey: `st-${suffix}`,
      },
    });
    expect(stReplay.statusCode).toBe(200);
    expect(stReplay.json().data.idempotentReplay).toBe(true);

    // Insufficient source state rejected
    const stFail = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/state-transitions',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        productId,
        locationId: binAId,
        fromState: 'blocked',
        toState: 'damaged',
        qtyBase: 99,
        reasonCode: 'DMG',
        reasonNotes: 'Too much',
      },
    });
    expect(stFail.statusCode).toBe(409);

    // Serial state transfer preserves uq_inv_balance_active_serial
    const serTransfer = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/state-transitions',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        productId: serialProductId,
        locationId: binAId,
        fromState: 'available',
        toState: 'blocked',
        serialNumber: `SN6-${suffix}-1`,
        qtyBase: 1,
        reasonCode: 'SER_HOLD',
        reasonNotes: 'Block single serial unit',
      },
    });
    expect(serTransfer.statusCode).toBe(200);

    // 2. Adjustments: request -> self-approval blocked (403) -> non-self approval (200) -> negative outcome blocked (409)
    const adjReq = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/adjustments',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        productId,
        locationId: binAId,
        stockState: 'available',
        direction: 'increase',
        qtyBase: 4,
        reasonCode: 'FOUND_STOCK',
        reasonNotes: 'Found 4 extra units in bin',
      },
    });
    expect(adjReq.statusCode).toBe(201);
    const adj = adjReq.json().data;

    const selfApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/adjustments/${adj.id}/approve`,
      headers: hAdmin,
      payload: { version: adj.version },
    });
    expect(selfApp.statusCode).toBe(403);

    const nonSelfApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/adjustments/${adj.id}/approve`,
      headers: hSup,
      payload: { version: adj.version },
    });
    expect(nonSelfApp.statusCode).toBe(200);
    expect(nonSelfApp.json().data.status).toBe('approved');
    expect(nonSelfApp.json().data.ledgerEntryId).toBeTruthy();

    // Terminal adjustment cannot be mutated in DB
    await expect(
      pool.query(`UPDATE inventory_adjustments SET qty_base = 999 WHERE id = $1`, [adj.id]),
    ).rejects.toThrow(/immutable/i);

    // Negative adjustment outcome rejected at approval
    const negAdj = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/adjustments',
        headers: hAdmin,
        payload: {
          warehouseId,
          clientId,
          productId,
          locationId: binAId,
          stockState: 'blocked',
          direction: 'decrease',
          qtyBase: 50,
          reasonCode: 'WRITEOFF',
          reasonNotes: 'Excessive decrease',
        },
      })
    ).json().data;
    const negApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/adjustments/${negAdj.id}/approve`,
      headers: hSup,
      payload: { version: negAdj.version },
    });
    expect(negApp.statusCode).toBe(409);

    // 3. Blind Cycle Count: create -> start -> blind snapshot hidden from counter -> count -> recount -> non-self approve
    const ccCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/cycle-counts',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        scopeType: 'location',
        isBlind: true,
        assignedTo: opUserId,
        locationIds: [binAId],
        productIds: [productId],
      },
    });
    expect(ccCreate.statusCode).toBe(201);
    const cc = ccCreate.json().data;
    const availLine = cc.lines.find((l: { stockState: string }) => l.stockState === 'available');
    expect(availLine).toBeDefined();

    // Counter and viewer both see null systemQtySnapshot & varianceQtyBase while blind session is active
    const counterView = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/cycle-counts/${cc.id}`,
      headers: hOp,
    });
    expect(counterView.json().data.lines[0].systemQtySnapshot).toBeNull();
    expect(counterView.json().data.lines[0].varianceQtyBase).toBeNull();

    const viewerView = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/cycle-counts/${cc.id}`,
      headers: { 'x-actor-id': opUserId, 'x-actor-role': 'viewer' },
    });
    expect(viewerView.json().data.lines[0].systemQtySnapshot).toBeNull();
    expect(viewerView.json().data.lines[0].varianceQtyBase).toBeNull();

    await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${cc.id}/start`,
      headers: hOp,
      payload: { version: cc.version },
    });

    // Submit count (available had 5 + 4 = 9 -> count 8, variance -1)
    const count1 = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${cc.id}/lines/${availLine.id}/count`,
      headers: hOp,
      payload: { countedQtyBase: 8 },
    });
    expect(count1.statusCode).toBe(200);
    expect(count1.json().data.systemQtySnapshot).toBeNull();

    // Request recount -> resubmit count
    const recountReq = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${cc.id}/lines/${availLine.id}/request-recount`,
      headers: hAdmin,
    });
    expect(recountReq.statusCode).toBe(200);
    expect(recountReq.json().data.lineStatus).toBe('recount_requested');

    const count2 = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${cc.id}/lines/${availLine.id}/count`,
      headers: hOp,
      payload: { countedQtyBase: 8 },
    });
    expect(count2.statusCode).toBe(200);

    // Self-approval by counter blocked (403); admin approves (200)
    const ccSelfApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${cc.id}/lines/${availLine.id}/approve`,
      headers: hSup,
    });
    expect(ccSelfApp.statusCode).toBe(403);

    const ccApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${cc.id}/lines/${availLine.id}/approve`,
      headers: hAdmin,
    });
    expect(ccApp.statusCode).toBe(200);
    expect(ccApp.json().data.varianceQtyBase).toBe(-1);
    expect(ccApp.json().data.adjustmentId).toBeTruthy();

    // 4. WH-05 Shortfall Reconciliation without mutating terminal putaway_tasks
    const inboundR = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/inbound',
        headers: hAdmin,
        payload: { warehouseId, clientId, referenceType: 'PO', referenceNumber: `PO-REC-${suffix}`, lines: [{ productId, expectedUomCode: 'unit', expectedQty: 4 }] },
      })
    ).json().data;
    const relR = await app.inject({ method: 'POST', url: `/api/v1/inbound/${inboundR.id}/release`, headers: hAdmin, payload: { version: inboundR.version } });
    await app.inject({ method: 'POST', url: `/api/v1/inbound/${inboundR.id}/check-in`, headers: hAdmin, payload: { version: relR.json().data.version } });
    const recR = (await app.inject({ method: 'POST', url: '/api/v1/receipts', headers: hAdmin, payload: { warehouseId, clientId, inboundOrderId: inboundR.id, receivingLocationId: rcvLocId } })).json().data;
    const rlR = (await app.inject({ method: 'POST', url: `/api/v1/receipts/${recR.id}/lines`, headers: hAdmin, payload: { inboundLineId: inboundR.lines[0].id, productId, countedUomCode: 'unit', countedQty: 4, acceptedQty: 4, expectedReceiptVersion: recR.version } })).json().data;
    await app.inject({ method: 'POST', url: `/api/v1/receipts/${recR.id}/complete`, headers: hAdmin, payload: { version: recR.version } });

    const taskR = (await app.inject({ method: 'POST', url: '/api/v1/putaway/tasks', headers: hAdmin, payload: { receiptLineId: rlR.id } })).json().data;
    const claimR = (await app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${taskR.id}/claim`, headers: hOp, payload: { version: taskR.version } })).json().data;
    const startR = (await app.inject({ method: 'POST', url: `/api/v1/putaway/tasks/${taskR.id}/start`, headers: hOp, payload: { version: claimR.version } })).json().data;
    const excR = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/putaway/tasks/${taskR.id}/exceptions`,
        headers: hOp,
        payload: { exceptionType: 'shortfall', affectedQtyBase: 4, reason: '4 units missing in staging', expectedTaskVersion: startR.version },
      })
    ).json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/putaway/tasks/${taskR.id}/exceptions/${excR.id}/resolve`,
      headers: hAdmin,
      payload: { resolutionStatus: 'escalated_to_wh06', resolutionNotes: 'Escalate shortfall to WH-06' },
    });

    const reconRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/reconciliations',
      headers: hAdmin,
      payload: { putawayExceptionId: excR.id, reconciliationType: 'shortfall_writeoff', resolutionNotes: 'Write off confirmed staging shortfall' },
    });
    expect(reconRes.statusCode).toBe(201);
    expect(reconRes.json().data.status).toBe('posted');
    expect(reconRes.json().data.ledgerEntryId).toBeTruthy();

    // Duplicate reconciliation prevented
    const reconDup = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/reconciliations',
      headers: hAdmin,
      payload: { putawayExceptionId: excR.id, reconciliationType: 'shortfall_writeoff', resolutionNotes: 'Duplicate attempt' },
    });
    expect(reconDup.statusCode).toBe(409);
  });

  it('P3-01 & freezes: posts counted quantity against live balance and blocks adjustments while warehouse is frozen', async () => {
    const hAdmin = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const hOp = { 'x-actor-id': opUserId, 'x-actor-role': 'inventory_controller' };

    // Read current available balance at binLocId (8 after earlier cycle count)
    const beforeBalRes = await pool.query<{ on_hand_qty_base: string }>(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'available' AND batch_number IS NULL`,
      [warehouseId, productId, binAId],
    );
    const initialQty = Number(beforeBalRes.rows[0]!.on_hand_qty_base);

    // 1. Start cycle count session (snapshot = initialQty)
    const ccCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/cycle-counts',
      headers: hAdmin,
      payload: {
        warehouseId,
        clientId,
        scopeType: 'product',
        locationIds: [binAId],
        productIds: [productId],
        isBlind: false,
        assignedTo: opUserId,
      },
    });
    expect(ccCreate.statusCode).toBe(201);
    const cc = ccCreate.json().data;
    const ccLine = cc.lines.find((l: { stockState: string }) => l.stockState === 'available');
    await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${cc.id}/start`,
      headers: hOp,
      payload: { version: cc.version },
    });

    // 2. While count is open, adjust stock +5 (live balance becomes initialQty + 5)
    const adjReq = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/adjustments',
      headers: hOp,
      payload: {
        warehouseId,
        clientId,
        productId,
        locationId: binAId,
        stockState: 'available',
        direction: 'increase',
        qtyBase: 5,
        reasonCode: 'FOUND_STOCK',
        reasonNotes: 'P3-01 concurrent stock increase',
      },
    });
    expect(adjReq.statusCode).toBe(201);
    const adjApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/adjustments/${adjReq.json().data.id}/approve`,
      headers: hAdmin,
      payload: { version: adjReq.json().data.version },
    });
    expect(adjApp.statusCode).toBe(200);

    // 3. Counter counts initialQty + 5 (matching live balance) -> approve -> book must stay initialQty + 5 (NOT +10!)
    const countRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${cc.id}/lines/${ccLine.id}/count`,
      headers: hOp,
      payload: { countedQtyBase: initialQty + 5 },
    });
    expect(countRes.statusCode).toBe(200);

    const approveCc = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${cc.id}/lines/${ccLine.id}/approve`,
      headers: hAdmin,
    });
    expect(approveCc.statusCode).toBe(200);

    const afterBalRes = await pool.query<{ on_hand_qty_base: string }>(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'available' AND batch_number IS NULL`,
      [warehouseId, productId, binAId],
    );
    expect(Number(afterBalRes.rows[0]!.on_hand_qty_base)).toBe(initialQty + 5);

    // 4. Active count freeze blocks adjustment approval (409), releasing it allows approval (200)
    const freezeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/freezes',
      headers: hAdmin,
      payload: { warehouseId, freezeScope: 'warehouse', reason: 'P3-01 freeze check' },
    });
    expect(freezeRes.statusCode).toBe(201);
    const freezeId = freezeRes.json().data.id as string;

    const adjReq2 = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/adjustments',
      headers: hOp,
      payload: {
        warehouseId,
        clientId,
        productId,
        locationId: binAId,
        stockState: 'available',
        direction: 'increase',
        qtyBase: 1,
        reasonCode: 'FOUND_STOCK',
        reasonNotes: 'P3-01 freeze check adjustment',
      },
    });
    expect(adjReq2.statusCode).toBe(201);

    const blockedApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/adjustments/${adjReq2.json().data.id}/approve`,
      headers: hAdmin,
      payload: { version: adjReq2.json().data.version },
    });
    expect(blockedApp.statusCode).toBe(409);

    await app.inject({
      method: 'POST',
      url: `/api/v1/count-governance/freezes/${freezeId}/release`,
      headers: hAdmin,
    });

    const unblockedApp = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/adjustments/${adjReq2.json().data.id}/approve`,
      headers: hAdmin,
      payload: { version: adjReq2.json().data.version },
    });
    expect(unblockedApp.statusCode).toBe(200);
  });

  it('returns global inventory availability reconciled against ledger', async () => {
    const h = { 'x-actor-id': adminUserId, 'x-actor-role': 'warehouse_admin' };
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/availability?warehouseId=${warehouseId}&productId=${productId}`,
      headers: h,
    });
    expect(res.statusCode).toBe(200);
    const items = res.json().data.items as Array<Record<string, unknown>>;
    expect(items.length).toBeGreaterThanOrEqual(1);
    const row = items[0]!;
    expect(row.warehouseId).toBe(warehouseId);
    expect(row.productId).toBe(productId);
    expect(typeof row.onHandQtyBase).toBe('number');
    expect(typeof row.availableQtyBase).toBe('number');
    expect(typeof row.reservedQtyBase).toBe('number');
    expect(typeof row.blockedQtyBase).toBe('number');
    expect(typeof row.damagedQtyBase).toBe('number');
    expect(typeof row.expiredQtyBase).toBe('number');
    expect(typeof row.qcQtyBase).toBe('number');
    expect(typeof row.pickedQtyBase).toBe('number');
    expect(typeof row.stagedQtyBase).toBe('number');
    expect(typeof row.ledgerOnHandQtyBase).toBe('number');
    expect(row.ledgerVarianceBase).toBe(0);
    expect(row.isLedgerReconciled).toBe(true);
  });
});
