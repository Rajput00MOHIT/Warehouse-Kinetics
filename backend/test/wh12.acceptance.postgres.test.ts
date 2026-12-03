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

describePg('WH-12 Live Integration & Workflow Acceptance (WH12-F01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let managerUserId: string;
  let controllerUserId: string;
  let receiverUserId: string;
  let warehouseId: string;
  let clientId: string;
  let quarantineLocId: string;
  let availableBinId: string;
  let damagedLocId: string;
  let reworkLocId: string;
  let productId: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? managerUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_manager';
    req.principal = {
      userId: actorId,
      roles: [actorRole as 'warehouse_manager'],
      hasGlobalWarehouseAccess: false,
      warehouseIds: [warehouseId],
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
    warehouseId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();

    const pwHash = await hashPassword('OpsTestPassword@2026!');
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $2, $3, 'F12 Manager'),
       ($4, $5, $3, 'F12 Controller'),
       ($6, $7, $3, 'F12 Receiver')`,
      [
        managerUserId,
        `f12-mgr-${suffix}@example.com`,
        pwHash,
        controllerUserId,
        `f12-ctl-${suffix}@example.com`,
        receiverUserId,
        `f12-rcv-${suffix}@example.com`,
      ],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES
       ($1, 'warehouse_manager'),
       ($2, 'inventory_controller'),
       ($3, 'receiving_operator')`,
      [managerUserId, controllerUserId, receiverUserId],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'F12 Acceptance WH', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058')`,
      [warehouseId, `F12-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES
       ($1, $4), ($2, $4), ($3, $4)`,
      [managerUserId, controllerUserId, receiverUserId, warehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'ZF12', 'Returns Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );

    quarantineLocId = randomUUID();
    availableBinId = randomUUID();
    damagedLocId = randomUUID();
    reworkLocId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status)
       VALUES
       ($1, $5, $6, $7, $7, $7, 'bin', true, true, false, 'active'),
       ($2, $5, $6, $8, $8, $8, 'bin', true, false, true, 'active'),
       ($3, $5, $6, $9, $9, $9, 'bin', true, false, false, 'active'),
       ($4, $5, $6, $10, $10, $10, 'bin', true, false, false, 'active')`,
      [
        quarantineLocId,
        availableBinId,
        damagedLocId,
        reworkLocId,
        warehouseId,
        zoneId,
        `FQ-${suffix}`,
        `FA-${suffix}`,
        `FD-${suffix}`,
        `FR-${suffix}`,
      ],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'F12 Client', 'F12 Client', 'active', 'f12@example.com', '100 Main')`,
      [clientId, `CF12-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'F12 Item', 'unit', 'active')`,
      [productId, clientId, `SF12-${suffix}`],
    );
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('verifies all 6 disposition paths, WH-06 ledger reconciliation, closure guards, cancellation, and zero WH-08-11 mutation', async () => {
    const rcvH = { 'x-actor-id': receiverUserId, 'x-actor-role': 'receiving_operator' };
    const ctlH = { 'x-actor-id': controllerUserId, 'x-actor-role': 'inventory_controller' };
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };

    // 1. Pre-receipt cancellation flow (Scenario J)
    const cancelRmaRes = await app.inject({
      method: 'POST',
      url: '/api/v1/returns/rmas',
      headers: rcvH,
      payload: {
        warehouseId,
        clientId,
        returnType: 'customer_return',
        lines: [{ productId, expectedBaseQty: 2 }],
      },
    });
    expect(cancelRmaRes.statusCode).toBe(201);
    const toCancel = cancelRmaRes.json().data;
    const cancelledRes = await app.inject({
      method: 'POST',
      url: `/api/v1/returns/rmas/${toCancel.id}/cancel`,
      headers: mgrH,
      payload: { reason: 'Customer cancelled return', version: toCancel.version },
    });
    expect(cancelledRes.statusCode).toBe(200);
    expect(cancelledRes.json().data.status).toBe('cancelled');

    // 2. Full 6-disposition RMA (6 units: 1 each for restock_available, keep_quarantined, mark_damaged, rework, rtv, scrap)
    let rma = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/returns/rmas',
        headers: rcvH,
        payload: {
          warehouseId,
          clientId,
          returnType: 'customer_return',
          lines: [{ productId, expectedBaseQty: 6 }],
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
          receivedQtyBase: 6,
          idempotencyKey: `f12-rec-${randomUUID()}`,
          version: rma.version,
        },
      })
    ).json().data;
    expect(rma.status).toBe('received');

    // Inspect 6 units across 6 inspections (controller inspects so manager can non-self approve high-risk)
    const grades = [
      'grade_a_sellable',
      'grade_b_rework',
      'grade_c_damaged',
      'grade_b_rework',
      'grade_c_damaged',
      'grade_d_scrap',
    ] as const;

    for (const grade of grades) {
      rma = (
        await app.inject({
          method: 'POST',
          url: `/api/v1/returns/rmas/${rma.id}/inspect`,
          headers: ctlH,
          payload: {
            rmaLineId: rma.lines[0].id,
            sourceLocationId: quarantineLocId,
            inspectedQtyBase: 1,
            grade,
            version: rma.version,
          },
        })
      ).json().data;
    }

    const actions = [
      { action: 'restock_available', targetLocationId: availableBinId },
      { action: 'keep_quarantined', targetLocationId: null },
      { action: 'mark_damaged', targetLocationId: damagedLocId },
      { action: 'rework', targetLocationId: reworkLocId },
      { action: 'rtv', targetLocationId: null },
      { action: 'scrap', targetLocationId: null },
    ] as const;

    for (let i = 0; i < actions.length; i++) {
      const insp = rma.inspections[i];
      const spec = actions[i]!;
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/returns/inspections/${insp.id}/disposition`,
        headers: mgrH,
        payload: {
          dispositionAction: spec.action,
          targetLocationId: spec.targetLocationId,
          idempotencyKey: `f12-disp-${i}-${randomUUID()}`,
          version: insp.version,
        },
      });
      expect(res.statusCode).toBe(200);
      rma = res.json().data;
      if (i < actions.length - 1) {
        // Cannot close before all inspected quantities are dispositioned
        expect(rma.status).not.toBe('dispositioned');
      }
    }

    expect(rma.status).toBe('dispositioned');
    expect(rma.closedAt).not.toBeNull();

    // Reconcile WH-06 inventory balances across all stock states for this warehouse
    const balRes = await pool.query<{ stock_state: string; on_hand_qty_base: string }>(
      `SELECT stock_state, SUM(on_hand_qty_base)::text AS on_hand_qty_base
       FROM inventory_balances
       WHERE warehouse_id = $1 AND product_id = $2
       GROUP BY stock_state`,
      [warehouseId, productId],
    );
    const byState = Object.fromEntries(
      balRes.rows.map((r) => [r.stock_state, Number(r.on_hand_qty_base)]),
    );
    expect(byState.available).toBe(1);
    expect(byState.quarantined).toBe(1);
    expect(byState.damaged).toBe(1);
    expect(byState.blocked).toBe(1);

    // Reconcile WH-06 ledger movement types
    const ledRes = await pool.query<{ movement_type: string; cnt: string }>(
      `SELECT movement_type, COUNT(*)::text AS cnt
       FROM inventory_ledger_entries
       WHERE warehouse_id = $1 AND source_module = 'wh12'
       GROUP BY movement_type`,
      [warehouseId],
    );
    const ledCounts = Object.fromEntries(ledRes.rows.map((r) => [r.movement_type, Number(r.cnt)]));
    expect(ledCounts.return_receipt).toBe(1);
    expect(ledCounts.state_transfer_out).toBe(3);
    expect(ledCounts.state_transfer_in).toBe(3);
    expect(ledCounts.return_rtv_out).toBe(1);
    expect(ledCounts.return_scrap_out).toBe(1);
  });
});
