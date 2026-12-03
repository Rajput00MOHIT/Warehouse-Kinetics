import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';
import { hashPassword } from '../src/modules/auth/password.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-12 Live PostgreSQL HTTP & RBAC Integration (WH12-D01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let managerUserId: string;
  let controllerUserId: string;
  let receiverUserId: string;
  let pickerUserId: string;
  let financeUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let quarantineLocId: string;
  let availableBinId: string;
  let damagedLocId: string;
  let productId: string;
  let expiredProductId: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? managerUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_manager';
    const global = req.headers['x-global-warehouse-access'] === 'true';
    const whHeader = (req.headers['x-warehouse-ids'] as string | undefined) ?? warehouseId;
    req.principal = {
      userId: actorId,
      roles: [actorRole as 'warehouse_manager'],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader.split(',').filter(Boolean),
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);

    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
      testPrincipalResolver: resolver,
    });
    await app.ready();

    managerUserId = randomUUID();
    controllerUserId = randomUUID();
    receiverUserId = randomUUID();
    pickerUserId = randomUUID();
    financeUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();
    expiredProductId = randomUUID();

    const pwHash = await hashPassword('OpsTestPassword@2026!');
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $2, $3, 'WH12 Manager'),
       ($4, $5, $3, 'WH12 Controller'),
       ($6, $7, $3, 'WH12 Receiver'),
       ($8, $9, $3, 'WH12 Picker'),
       ($10, $11, $3, 'WH12 Finance')`,
      [
        managerUserId,
        `wh12-mgr-${suffix}@example.com`,
        pwHash,
        controllerUserId,
        `wh12-ctl-${suffix}@example.com`,
        receiverUserId,
        `wh12-rcv-${suffix}@example.com`,
        pickerUserId,
        `wh12-pkr-${suffix}@example.com`,
        financeUserId,
        `wh12-fin-${suffix}@example.com`,
      ],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES
       ($1, 'warehouse_manager'),
       ($2, 'inventory_controller'),
       ($3, 'receiving_operator'),
       ($4, 'picking_operator'),
       ($5, 'finance_manager')`,
      [managerUserId, controllerUserId, receiverUserId, pickerUserId, financeUserId],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'WH12 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
              ($3, $4, 'WH12 Other', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `W12A-${suffix}`, otherWarehouseId, `W12B-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES
       ($1, $6), ($2, $6), ($3, $6), ($4, $6), ($5, $6)`,
      [managerUserId, controllerUserId, receiverUserId, pickerUserId, financeUserId, warehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'Z12', 'Returns Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );

    quarantineLocId = randomUUID();
    availableBinId = randomUUID();
    damagedLocId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status)
       VALUES
       ($1, $4, $5, $6, $6, $6, 'bin', true, true, false, 'active'),
       ($2, $4, $5, $7, $7, $7, 'bin', true, false, true, 'active'),
       ($3, $4, $5, $8, $8, $8, 'bin', true, false, false, 'active')`,
      [
        quarantineLocId,
        availableBinId,
        damagedLocId,
        warehouseId,
        zoneId,
        `Q12-${suffix}`,
        `B12-${suffix}`,
        `D12-${suffix}`,
      ],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'WH12 Client', 'WH12 Client', 'active', 'c12@example.com', '100 Main')`,
      [clientId, `C12-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $3, $4, 'WH12 Returnable Item', 'unit', 'active'),
              ($2, $3, $5, 'WH12 Expirable Item', 'unit', 'active')`,
      [productId, expiredProductId, clientId, `SKU12-${suffix}`, `EXP12-${suffix}`],
    );
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('executes full pre-authorized RMA -> quarantined receipt -> idempotency -> inspection -> non-self restock & closure', async () => {
    const rcvH = { 'x-actor-id': receiverUserId, 'x-actor-role': 'receiving_operator' };
    const ctlH = { 'x-actor-id': controllerUserId, 'x-actor-role': 'inventory_controller' };
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/returns/rmas',
      headers: rcvH,
      payload: {
        warehouseId,
        clientId,
        returnType: 'customer_return',
        reasonCode: 'wrong_size',
        lines: [{ productId, expectedBaseQty: 5 }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    let rma = createRes.json().data;
    expect(rma.status).toBe('expected');
    expect(rma.lines).toHaveLength(1);

    const idemKey = `rec-${randomUUID()}`;
    const recRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/rmas/${rma.id}/receive`,
      headers: rcvH,
      payload: {
        rmaLineId: rma.lines[0].id,
        locationId: quarantineLocId,
        receivedQtyBase: 5,
        idempotencyKey: idemKey,
        version: rma.version,
      },
    });
    expect(recRes.statusCode).toBe(200);
    rma = recRes.json().data;
    expect(rma.status).toBe('received');
    expect(rma.receipts).toHaveLength(1);

    // Idempotent replay returns 200 without duplicating receipt
    const replayRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/rmas/${rma.id}/receive`,
      headers: rcvH,
      payload: {
        rmaLineId: rma.lines[0].id,
        locationId: quarantineLocId,
        receivedQtyBase: 5,
        idempotencyKey: idemKey,
        version: rma.version,
      },
    });
    expect(replayRes.statusCode).toBe(200);
    expect(replayRes.json().data.receipts).toHaveLength(1);

    // Idempotency conflict with changed payload returns 409
    const conflictRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/rmas/${rma.id}/receive`,
      headers: rcvH,
      payload: {
        rmaLineId: rma.lines[0].id,
        locationId: quarantineLocId,
        receivedQtyBase: 4,
        idempotencyKey: idemKey,
        version: rma.version,
      },
    });
    expect(conflictRes.statusCode).toBe(409);

    // Verify WH-06 quarantined balance and return_receipt ledger entry
    const balRes = await pool.query<{ on_hand_qty_base: string }>(
      `SELECT on_hand_qty_base FROM inventory_balances
       WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'quarantined'`,
      [warehouseId, productId, quarantineLocId],
    );
    expect(Number(balRes.rows[0]?.on_hand_qty_base)).toBe(5);

    const ledgerRes = await pool.query<{ movement_type: string; qty_delta_base: string }>(
      `SELECT movement_type, qty_delta_base FROM inventory_ledger_entries
       WHERE id = $1`,
      [rma.receipts[0].ledgerEntryId],
    );
    expect(ledgerRes.rows[0]?.movement_type).toBe('return_receipt');
    expect(Number(ledgerRes.rows[0]?.qty_delta_base)).toBe(5);

    // Inspect: 3 grade_a_sellable (by controller), 2 grade_c_damaged (by receiver)
    const insp1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/rmas/${rma.id}/inspect`,
      headers: ctlH,
      payload: {
        rmaLineId: rma.lines[0].id,
        sourceLocationId: quarantineLocId,
        inspectedQtyBase: 3,
        grade: 'grade_a_sellable',
        version: rma.version,
      },
    });
    expect(insp1Res.statusCode).toBe(200);
    rma = insp1Res.json().data;
    expect(rma.status).toBe('inspecting');

    const insp2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/rmas/${rma.id}/inspect`,
      headers: rcvH,
      payload: {
        rmaLineId: rma.lines[0].id,
        sourceLocationId: quarantineLocId,
        inspectedQtyBase: 2,
        grade: 'grade_c_damaged',
        version: rma.version,
      },
    });
    expect(insp2Res.statusCode).toBe(200);
    rma = insp2Res.json().data;
    const insp1 = rma.inspections[0];
    const insp2 = rma.inspections[1];

    // Self-approval of restock_available by controller (inspector) is rejected (403)
    const selfApproveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/inspections/${insp1.id}/disposition`,
      headers: ctlH,
      payload: {
        dispositionAction: 'restock_available',
        targetLocationId: availableBinId,
        idempotencyKey: `disp-self-${randomUUID()}`,
        version: insp1.version,
      },
    });
    expect(selfApproveRes.statusCode).toBe(403);

    // Receiving operator cannot perform high-risk restock_available (403)
    const rcvRestockRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/inspections/${insp1.id}/disposition`,
      headers: rcvH,
      payload: {
        dispositionAction: 'restock_available',
        targetLocationId: availableBinId,
        idempotencyKey: `disp-rcv-${randomUUID()}`,
        version: insp1.version,
      },
    });
    expect(rcvRestockRes.statusCode).toBe(403);

    // Different manager approves restock_available -> transfers 3 to available
    const mgrApproveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/inspections/${insp1.id}/disposition`,
      headers: mgrH,
      payload: {
        dispositionAction: 'restock_available',
        targetLocationId: availableBinId,
        idempotencyKey: `disp-mgr-${randomUUID()}`,
        version: insp1.version,
      },
    });
    expect(mgrApproveRes.statusCode).toBe(200);
    rma = mgrApproveRes.json().data;
    expect(rma.status).toBe('inspecting');

    // Receiver dispositions grade_c_damaged as mark_damaged -> transfers 2 to damaged & closes RMA
    const dmgRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/inspections/${insp2.id}/disposition`,
      headers: rcvH,
      payload: {
        dispositionAction: 'mark_damaged',
        targetLocationId: damagedLocId,
        idempotencyKey: `disp-dmg-${randomUUID()}`,
        version: insp2.version,
      },
    });
    expect(dmgRes.statusCode).toBe(200);
    rma = dmgRes.json().data;
    expect(rma.status).toBe('dispositioned');
    expect(rma.closedAt).not.toBeNull();

    const availBal = await pool.query<{ on_hand_qty_base: string }>(
      `SELECT on_hand_qty_base FROM inventory_balances
       WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'available'`,
      [warehouseId, productId, availableBinId],
    );
    expect(Number(availBal.rows[0]?.on_hand_qty_base)).toBe(3);

    // Verify terminal & append-only immutability triggers
    await expect(
      pool.query(`UPDATE rma_requests SET notes = 'tamper' WHERE id = $1`, [rma.id]),
    ).rejects.toThrow();
    await expect(
      pool.query(`UPDATE return_receipts SET received_qty_base = 99 WHERE rma_id = $1`, [rma.id]),
    ).rejects.toThrow();
    await expect(
      pool.query(`UPDATE return_inspections SET grade = 'grade_d_scrap' WHERE id = $1`, [insp1.id]),
    ).rejects.toThrow();
  });

  it('handles unknown SKU exception_hold without polluting inventory_balances, non-self map_sku, and unplanned carrier_rto rtv/scrap', async () => {
    const rcvH = { 'x-actor-id': receiverUserId, 'x-actor-role': 'receiving_operator' };
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/returns/rmas',
      headers: rcvH,
      payload: {
        warehouseId,
        clientId,
        returnType: 'carrier_rto',
        isUnplanned: true,
        carrierName: 'BlueDart',
        trackingNumber: `BD-${suffix}`,
        lines: [{ unknownSkuDescription: 'Unlabeled brown box', expectedBaseQty: 0 }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    let rma = createRes.json().data;
    expect(rma.status).toBe('exception_hold');
    expect(rma.exceptions).toHaveLength(1);
    const ex = rma.exceptions[0];
    expect(ex.exceptionType).toBe('unknown_sku');

    // Cannot receive while in exception_hold / unknown SKU
    const blockedRec = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/rmas/${rma.id}/receive`,
      headers: rcvH,
      payload: {
        rmaLineId: rma.lines[0].id,
        locationId: quarantineLocId,
        receivedQtyBase: 2,
        idempotencyKey: `unk-${randomUUID()}`,
        version: rma.version,
      },
    });
    expect(blockedRec.statusCode).toBe(409);

    // Reporter (receiver) cannot resolve own exception (403)
    const selfResolve = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/exceptions/${ex.id}/resolve`,
      headers: rcvH,
      payload: {
        resolutionAction: 'map_sku',
        mappedProductId: productId,
        resolutionNotes: 'Self attempt',
      },
    });
    expect(selfResolve.statusCode).toBe(403);

    // Manager resolves unknown_sku via map_sku
    const mapRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/exceptions/${ex.id}/resolve`,
      headers: mgrH,
      payload: {
        resolutionAction: 'map_sku',
        mappedProductId: productId,
        resolutionNotes: 'Mapped to SKU12',
      },
    });
    expect(mapRes.statusCode).toBe(200);
    rma = mapRes.json().data;
    expect(rma.status).toBe('expected');
    expect(rma.lines[0].productId).toBe(productId);

    // Receive 2 units -> inspect 1 rtv + 1 scrap -> manager approves both
    rma = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/returns/rmas/${rma.id}/receive`,
        headers: rcvH,
        payload: {
          rmaLineId: rma.lines[0].id,
          locationId: quarantineLocId,
          receivedQtyBase: 2,
          idempotencyKey: `rto-rec-${randomUUID()}`,
          version: rma.version,
        },
      })
    ).json().data;
    expect(rma.status).toBe('received');

    rma = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/returns/rmas/${rma.id}/inspect`,
        headers: rcvH,
        payload: {
          rmaLineId: rma.lines[0].id,
          sourceLocationId: quarantineLocId,
          inspectedQtyBase: 1,
          grade: 'grade_b_rework',
          version: rma.version,
        },
      })
    ).json().data;
    rma = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/returns/rmas/${rma.id}/inspect`,
        headers: rcvH,
        payload: {
          rmaLineId: rma.lines[0].id,
          sourceLocationId: quarantineLocId,
          inspectedQtyBase: 1,
          grade: 'grade_d_scrap',
          version: rma.version,
        },
      })
    ).json().data;

    const rtvDisp = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/inspections/${rma.inspections[0].id}/disposition`,
      headers: mgrH,
      payload: {
        dispositionAction: 'rtv',
        idempotencyKey: `rtv-${randomUUID()}`,
        version: rma.inspections[0].version,
      },
    });
    expect(rtvDisp.statusCode).toBe(200);

    const scrapDisp = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/inspections/${rma.inspections[1].id}/disposition`,
      headers: mgrH,
      payload: {
        dispositionAction: 'scrap',
        idempotencyKey: `scrap-${randomUUID()}`,
        version: rma.inspections[1].version,
      },
    });
    expect(scrapDisp.statusCode).toBe(200);
    expect(scrapDisp.json().data.status).toBe('dispositioned');

    const rtvScrapLedger = await pool.query<{ movement_type: string }>(
      `SELECT movement_type FROM inventory_ledger_entries
       WHERE warehouse_id = $1 AND source_module = 'wh12' AND movement_type IN ('return_rtv_out', 'return_scrap_out')`,
      [warehouseId],
    );
    expect(rtvScrapLedger.rows.map((r) => r.movement_type).sort()).toEqual([
      'return_rtv_out',
      'return_scrap_out',
    ]);
  });

  it('enforces over-return exception_hold, expired grade_a_sellable rejection, RBAC, and warehouse isolation', async () => {
    const rcvH = { 'x-actor-id': receiverUserId, 'x-actor-role': 'receiving_operator' };
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };
    const finH = { 'x-actor-id': financeUserId, 'x-actor-role': 'finance_manager' };

    // RBAC: picking_operator & finance_manager cannot read or create WH-12 RMAs
    const pkrList = await app.inject({ method: 'GET', url: '/api/v1/returns/rmas', headers: pkrH });
    expect(pkrList.statusCode).toBe(403);
    const finList = await app.inject({ method: 'GET', url: '/api/v1/returns/rmas', headers: finH });
    expect(finList.statusCode).toBe(403);

    // Warehouse isolation: cannot create RMA in otherWarehouseId
    const otherWh = await app.inject({
      method: 'POST',
      url: '/api/v1/returns/rmas',
      headers: mgrH,
      payload: {
        warehouseId: otherWarehouseId,
        clientId,
        returnType: 'customer_return',
        lines: [{ productId, expectedBaseQty: 1 }],
      },
    });
    expect(otherWh.statusCode).toBe(403);

    // Over-return triggers exception_hold without creating receipt
    let rma = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/returns/rmas',
        headers: mgrH,
        payload: {
          warehouseId,
          clientId,
          returnType: 'customer_return',
          lines: [{ productId: expiredProductId, expectedBaseQty: 1, expiryDate: '2020-01-01' }],
        },
      })
    ).json().data;

    rma = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/returns/rmas/${rma.id}/receive`,
        headers: rcvH,
        payload: {
          rmaLineId: rma.lines[0].id,
          locationId: quarantineLocId,
          receivedQtyBase: 2,
          idempotencyKey: `over-${randomUUID()}`,
          version: rma.version,
        },
      })
    ).json().data;
    expect(rma.status).toBe('exception_hold');
    expect(rma.receipts).toHaveLength(0);
    expect(rma.exceptions[0].exceptionType).toBe('over_return');

    // Manager accepts overage, then receiver receives 2 units
    rma = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/returns/exceptions/${rma.exceptions[0].id}/resolve`,
        headers: mgrH,
        payload: {
          resolutionAction: 'accept_overage',
          resolutionNotes: 'Approved overage',
        },
      })
    ).json().data;
    expect(rma.status).toBe('expected');

    rma = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/returns/rmas/${rma.id}/receive`,
        headers: rcvH,
        payload: {
          rmaLineId: rma.lines[0].id,
          locationId: quarantineLocId,
          receivedQtyBase: 2,
          idempotencyKey: `over-ok-${randomUUID()}`,
          version: rma.version,
        },
      })
    ).json().data;
    expect(rma.status).toBe('received');

    // Expired stock cannot be graded grade_a_sellable
    const badGrade = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/rmas/${rma.id}/inspect`,
      headers: rcvH,
      payload: {
        rmaLineId: rma.lines[0].id,
        sourceLocationId: quarantineLocId,
        inspectedQtyBase: 2,
        grade: 'grade_a_sellable',
        version: rma.version,
      },
    });
    expect(badGrade.statusCode).toBe(400);
  });
});
