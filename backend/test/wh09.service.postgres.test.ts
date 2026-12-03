import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { RequestPrincipal } from '../src/middleware/auth.js';
import type { AuditActorContext } from '../src/modules/wh01/wh01.service.js';
import { Wh09Service } from '../src/modules/wh09/wh09.service.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-09 Service & Repository Live PostgreSQL Tests (M09-D01-C)', () => {
  let pool: DbPool;
  let service: Wh09Service;

  let managerUserId: string;
  let pickerUserId: string;
  let otherWhUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let binAId: string; // A01-B01
  let binBId: string; // B01-B01
  let productId: string;

  const suffix = String(Date.now()).slice(-6);

  function makePrincipal(
    userId: string,
    role: RequestPrincipal['roles'][number],
    whIds: string[],
    global = false,
  ): RequestPrincipal {
    return {
      userId,
      roles: [role],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whIds,
    };
  }

  function makeActor(userId: string, role: string): AuditActorContext {
    return {
      actorId: userId,
      actorRole: role,
      requestId: randomUUID(),
    };
  }

  async function seedReleasedOrderWithTwoAllocations(opts: {
    qtyBinA: number;
    qtyBinB: number;
    orderStatus?: 'draft' | 'released_to_picking';
  }): Promise<{
    orderId: string;
    allocAId: string;
    allocBId: string;
    balAId: string;
    balBId: string;
  }> {
    const orderId = randomUUID();
    const lineId = randomUUID();
    const balAId = randomUUID();
    const balBId = randomUUID();
    const allocAId = randomUUID();
    const allocBId = randomUUID();
    const totalQty = opts.qtyBinA + opts.qtyBinB;

    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id,
         base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at
       ) VALUES
       ($1, $3, $4, $5, $6, 'unit', 'available', $7, $7, NOW()),
       ($2, $3, $4, $5, $8, 'unit', 'available', $9, $9, NOW())
       ON CONFLICT (warehouse_id, client_id, product_id, location_id, stock_state, COALESCE(batch_number, ''), COALESCE(serial_number, ''), COALESCE(expiry_date, DATE '9999-12-31'))
       DO UPDATE SET
         on_hand_qty_base = inventory_balances.on_hand_qty_base + EXCLUDED.on_hand_qty_base,
         reserved_qty_base = inventory_balances.reserved_qty_base + EXCLUDED.reserved_qty_base`,
      [balAId, balBId, warehouseId, clientId, productId, binAId, opts.qtyBinA, binBId, opts.qtyBinB],
    );

    const actualBalA = await pool.query<{ id: string }>(
      `SELECT id FROM inventory_balances WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3 AND location_id = $4 AND stock_state = 'available'`,
      [warehouseId, clientId, productId, binAId],
    );
    const actualBalB = await pool.query<{ id: string }>(
      `SELECT id FROM inventory_balances WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3 AND location_id = $4 AND stock_state = 'available'`,
      [warehouseId, clientId, productId, binBId],
    );
    const resolvedBalAId = actualBalA.rows[0]!.id;
    const resolvedBalBId = actualBalB.rows[0]!.id;

    const status = opts.orderStatus ?? 'released_to_picking';
    await pool.query(
      `INSERT INTO outbound_orders (
         id, order_number, order_reference, warehouse_id, client_id,
         status, priority, released_by, released_at, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, 'high', $7, $8, $7)`,
      [
        orderId,
        `ORD-${randomUUID().slice(0, 8)}`,
        `REF-${randomUUID().slice(0, 8)}`,
        warehouseId,
        clientId,
        status,
        managerUserId,
        status === 'released_to_picking' ? new Date() : null,
      ],
    );

    await pool.query(
      `INSERT INTO outbound_order_lines (
         id, order_id, line_number, warehouse_id, client_id, product_id,
         ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty,
         allocated_base_qty, line_status
       ) VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, $6, $6, $6, $7)`,
      [
        lineId,
        orderId,
        warehouseId,
        clientId,
        productId,
        totalQty,
        status === 'released_to_picking' ? 'released' : 'open',
      ],
    );

    // Intentionally insert Bin B first, Bin A second to verify location_code ASC ordering
    await pool.query(
      `INSERT INTO order_allocations (
         id, order_id, order_line_id, warehouse_id, client_id, product_id,
         location_id, balance_id, stock_state, allocated_base_qty, picked_base_qty,
         status, allocated_by
       ) VALUES
       ($1, $3, $4, $5, $6, $7, $8, $9, 'available', $10, 0, $11, $12),
       ($2, $3, $4, $5, $6, $7, $13, $14, 'available', $15, 0, $11, $12)`,
      [
        allocBId,
        allocAId,
        orderId,
        lineId,
        warehouseId,
        clientId,
        productId,
        binBId,
        resolvedBalBId,
        opts.qtyBinB,
        status === 'released_to_picking' ? 'released_to_picking' : 'reserved',
        managerUserId,
        binAId,
        resolvedBalAId,
        opts.qtyBinA,
      ],
    );

    return { orderId, allocAId, allocBId, balAId: resolvedBalAId, balBId: resolvedBalBId };
  }

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    service = new Wh09Service(pool);

    managerUserId = randomUUID();
    pickerUserId = randomUUID();
    otherWhUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();

    for (const [id, email, name, role] of [
      [managerUserId, `wh09-mgr-${suffix}@example.com`, 'WH09 Manager', 'warehouse_manager'],
      [pickerUserId, `wh09-pkr-${suffix}@example.com`, 'WH09 Picker', 'picking_operator'],
      [otherWhUserId, `wh09-oth-${suffix}@example.com`, 'WH09 OtherWH', 'warehouse_manager'],
    ] as const) {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name) VALUES ($1, $2, 'hash', $3)`,
        [id, email, name],
      );
      await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, $2)`, [id, role]);
    }

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'WH09 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
              ($3, $4, 'WH09 Other', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `W9A-${suffix}`, otherWarehouseId, `W9B-${suffix}`],
    );

    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $3), ($2, $3), ($4, $5)`,
      [managerUserId, pickerUserId, warehouseId, otherWhUserId, otherWarehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'Z1', 'Pick Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );

    binAId = randomUUID();
    binBId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_picking_eligible, status)
       VALUES
       ($1, $3, $4, $5, $5, $5, 'bin', true, true, 'active'),
       ($2, $3, $4, $6, $6, $6, 'bin', true, true, 'active')`,
      [binAId, binBId, warehouseId, zoneId, `A01-B01-${suffix}`, `B01-B01-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'WH09 Client LLC', 'WH09 Client', 'active', 'wh09@example.com', '100 Main')`,
      [clientId, `C9-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status) VALUES ($1, $2, $3, 'WH09 Widget', 'unit', 'active')`,
      [productId, clientId, `SKU9-${suffix}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier) VALUES ($1, $2, 'unit', 1)`,
      [randomUUID(), productId],
    );
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('enforces materialization eligibility, location_code ASC ordering, idempotent replay, and warehouse isolation', async () => {
    const mgr = makePrincipal(managerUserId, 'warehouse_manager', [warehouseId]);
    const otherMgr = makePrincipal(otherWhUserId, 'warehouse_manager', [otherWarehouseId]);
    const actor = makeActor(managerUserId, 'warehouse_manager');

    // Draft order rejected
    const draft = await seedReleasedOrderWithTwoAllocations({
      qtyBinA: 3,
      qtyBinB: 2,
      orderStatus: 'draft',
    });
    await expect(
      service.materializePickTask(mgr, { orderId: draft.orderId }, actor),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Released order succeeds
    const rel = await seedReleasedOrderWithTwoAllocations({ qtyBinA: 4, qtyBinB: 6 });

    // Cross-warehouse isolation
    await expect(
      service.materializePickTask(otherMgr, { orderId: rel.orderId }, actor),
    ).rejects.toMatchObject({ statusCode: 403 });

    const task = await service.materializePickTask(mgr, { orderId: rel.orderId }, actor);
    expect(task.status).toBe('pending');
    expect(task.idempotentReplay).toBe(false);
    expect(task.lines).toHaveLength(2);
    // Deterministic location_code ASC ordering: A01-B01 before B01-B01
    expect(task.lines![0]!.locationId).toBe(binAId);
    expect(task.lines![1]!.locationId).toBe(binBId);

    // Idempotent replay
    const replay = await service.materializePickTask(mgr, { orderId: rel.orderId }, actor);
    expect(replay.id).toBe(task.id);
    expect(replay.idempotentReplay).toBe(true);
  });

  it('executes 5-way atomic commit for partial and full picks, idempotency replay/conflict, and over-pick rejection', async () => {
    const mgr = makePrincipal(managerUserId, 'warehouse_manager', [warehouseId]);
    const pkr = makePrincipal(pickerUserId, 'picking_operator', [warehouseId]);
    const mgrActor = makeActor(managerUserId, 'warehouse_manager');
    const pkrActor = makeActor(pickerUserId, 'picking_operator');

    const { orderId, allocAId, balAId } = await seedReleasedOrderWithTwoAllocations({
      qtyBinA: 5,
      qtyBinB: 3,
    });
    const task = await service.materializePickTask(mgr, { orderId }, mgrActor);
    const claimed = await service.claimPickTask(pkr, task.id, { version: task.version }, pkrActor);
    const started = await service.startPickTask(pkr, task.id, { version: claimed.version }, pkrActor);

    const lineA = started.lines![0]!;
    const lineB = started.lines![1]!;

    // Wrong location rejected (400)
    await expect(
      service.confirmPick(
        pkr,
        task.id,
        {
          taskLineId: lineA.id,
          pickedQtyBase: 2,
          locationId: binBId,
          productId,
          idempotencyKey: `bad-loc-${randomUUID()}`,
          version: started.version,
        },
        pkrActor,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    // Over-pick rejected (400)
    await expect(
      service.confirmPick(
        pkr,
        task.id,
        {
          taskLineId: lineA.id,
          pickedQtyBase: 6,
          locationId: binAId,
          productId,
          idempotencyKey: `over-${randomUUID()}`,
          version: started.version,
        },
        pkrActor,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    // Partial pick 2 of 5 on line A
    const key1 = `pick-1-${randomUUID()}`;
    const balBefore = await pool.query<{ on_hand_qty_base: string; reserved_qty_base: string }>(
      `SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE id = $1`,
      [balAId],
    );
    const ohBefore = Number(balBefore.rows[0]!.on_hand_qty_base);
    const resBefore = Number(balBefore.rows[0]!.reserved_qty_base);

    const p1 = await service.confirmPick(
      pkr,
      task.id,
      {
        taskLineId: lineA.id,
        pickedQtyBase: 2,
        locationId: binAId,
        productId,
        idempotencyKey: key1,
        version: started.version,
      },
      pkrActor,
    );
    expect(p1.execution.idempotentReplay).toBe(false);
    expect(p1.execution.pickedQtyBase).toBe(2);

    // Verify 5-way state
    const balAfter = await pool.query<{ on_hand_qty_base: string; reserved_qty_base: string }>(
      `SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE id = $1`,
      [balAId],
    );
    expect(Number(balAfter.rows[0]!.on_hand_qty_base)).toBe(ohBefore - 2);
    expect(Number(balAfter.rows[0]!.reserved_qty_base)).toBe(resBefore - 2);

    const allocAfter = await pool.query<{ picked_base_qty: string; status: string }>(
      `SELECT picked_base_qty, status FROM order_allocations WHERE id = $1`,
      [allocAId],
    );
    expect(Number(allocAfter.rows[0]!.picked_base_qty)).toBe(2);
    expect(allocAfter.rows[0]!.status).toBe('partially_picked');

    const ledgerRes = await pool.query<{ movement_type: string; qty_delta_base: string }>(
      `SELECT movement_type, qty_delta_base FROM inventory_ledger_entries WHERE id = $1`,
      [p1.execution.wh06LedgerRefId],
    );
    expect(ledgerRes.rows[0]!.movement_type).toBe('pick_out');
    expect(Number(ledgerRes.rows[0]!.qty_delta_base)).toBe(-2);

    const resEvt = await pool.query<{ event_type: string; qty_delta_base: string }>(
      `SELECT event_type, qty_delta_base FROM reservation_events WHERE id = $1`,
      [p1.execution.resEventRefId],
    );
    expect(resEvt.rows[0]!.event_type).toBe('release');
    expect(Number(resEvt.rows[0]!.qty_delta_base)).toBe(-2);

    // Idempotent replay with same key & payload
    const p1Replay = await service.confirmPick(
      pkr,
      task.id,
      {
        taskLineId: lineA.id,
        pickedQtyBase: 2,
        locationId: binAId,
        productId,
        idempotencyKey: key1,
        version: started.version,
      },
      pkrActor,
    );
    expect(p1Replay.execution.idempotentReplay).toBe(true);
    expect(p1Replay.execution.id).toBe(p1.execution.id);

    // Conflicting payload with same key -> 409
    await expect(
      service.confirmPick(
        pkr,
        task.id,
        {
          taskLineId: lineA.id,
          pickedQtyBase: 3,
          locationId: binAId,
          productId,
          idempotencyKey: key1,
          version: started.version,
        },
        pkrActor,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Complete remaining 3 on line A and 3 on line B
    const p2 = await service.confirmPick(
      pkr,
      task.id,
      {
        taskLineId: lineA.id,
        pickedQtyBase: 3,
        locationId: binAId,
        productId,
        idempotencyKey: `pick-2-${randomUUID()}`,
        version: p1.task.version,
      },
      pkrActor,
    );
    const p3 = await service.confirmPick(
      pkr,
      task.id,
      {
        taskLineId: lineB.id,
        pickedQtyBase: 3,
        locationId: binBId,
        productId,
        idempotencyKey: `pick-3-${randomUUID()}`,
        version: p2.task.version,
      },
      pkrActor,
    );
    expect(p3.task.status).toBe('completed');
    expect(p3.task.completedAt).not.toBeNull();
  });

  it('handles concurrent pick attempts via FOR UPDATE serialization without over-picking', async () => {
    const mgr = makePrincipal(managerUserId, 'warehouse_manager', [warehouseId]);
    const pkr = makePrincipal(pickerUserId, 'picking_operator', [warehouseId]);
    const mgrActor = makeActor(managerUserId, 'warehouse_manager');
    const pkrActor = makeActor(pickerUserId, 'picking_operator');

    const { orderId } = await seedReleasedOrderWithTwoAllocations({ qtyBinA: 4, qtyBinB: 2 });
    const task = await service.materializePickTask(mgr, { orderId }, mgrActor);
    const assigned = await service.assignPickTask(
      mgr,
      task.id,
      { assignToUserId: pickerUserId, version: task.version },
      mgrActor,
    );
    const started = await service.startPickTask(pkr, task.id, { version: assigned.version }, pkrActor);
    const lineA = started.lines![0]!;

    const results = await Promise.allSettled([
      service.confirmPick(
        pkr,
        task.id,
        {
          taskLineId: lineA.id,
          pickedQtyBase: 3,
          locationId: binAId,
          productId,
          idempotencyKey: `conc-1-${randomUUID()}`,
          version: started.version,
        },
        pkrActor,
      ),
      service.confirmPick(
        pkr,
        task.id,
        {
          taskLineId: lineA.id,
          pickedQtyBase: 3,
          locationId: binAId,
          productId,
          idempotencyKey: `conc-2-${randomUUID()}`,
          version: started.version,
        },
        pkrActor,
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });

  it('enforces non-self exception resolution, short_close reservation release, and cancel eligibility', async () => {
    const mgr = makePrincipal(managerUserId, 'warehouse_manager', [warehouseId]);
    const pkr = makePrincipal(pickerUserId, 'picking_operator', [warehouseId]);
    const mgrActor = makeActor(managerUserId, 'warehouse_manager');
    const pkrActor = makeActor(pickerUserId, 'picking_operator');

    // 1. Cancel eligible task (0 picks)
    const o1 = await seedReleasedOrderWithTwoAllocations({ qtyBinA: 2, qtyBinB: 2 });
    const t1 = await service.materializePickTask(mgr, { orderId: o1.orderId }, mgrActor);
    const cancelled = await service.cancelPickTask(
      mgr,
      t1.id,
      { cancelReason: 'Order deprioritized', version: t1.version },
      mgrActor,
    );
    expect(cancelled.status).toBe('cancelled');

    // 2. Partial pick + exception + non-self short_close
    const o2 = await seedReleasedOrderWithTwoAllocations({ qtyBinA: 5, qtyBinB: 2 });
    const t2 = await service.materializePickTask(mgr, { orderId: o2.orderId }, mgrActor);
    const c2 = await service.claimPickTask(pkr, t2.id, { version: t2.version }, pkrActor);
    const s2 = await service.startPickTask(pkr, t2.id, { version: c2.version }, pkrActor);
    const lineA = s2.lines![0]!;
    const lineB = s2.lines![1]!;

    // Pick 2 of 5 on line A
    const p2 = await service.confirmPick(
      pkr,
      t2.id,
      {
        taskLineId: lineA.id,
        pickedQtyBase: 2,
        locationId: binAId,
        productId,
        idempotencyKey: `sc-pick-${randomUUID()}`,
        version: s2.version,
      },
      pkrActor,
    );

    // Cancel blocked when picked_base_qty > 0
    await expect(
      service.cancelPickTask(
        mgr,
        t2.id,
        { cancelReason: 'Should fail', version: p2.task.version },
        mgrActor,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Report exception on line A for remaining 3
    const exc = await service.reportPickException(
      pkr,
      t2.id,
      {
        taskLineId: lineA.id,
        exceptionType: 'stock_short',
        affectedQtyBase: 3,
        reason: 'Bin only had 2 units physically',
        version: p2.task.version,
      },
      pkrActor,
    );
    expect(exc.resolutionStatus).toBe('open');

    // Self-resolution blocked (picker cannot resolve own exception, even if role checked)
    await expect(
      service.resolvePickException(
        makePrincipal(pickerUserId, 'warehouse_manager', [warehouseId]),
        exc.id,
        { resolutionAction: 'short_close', resolutionNotes: 'Self attempt' },
        pkrActor,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });

    const balBeforeSC = await pool.query<{ on_hand_qty_base: string; reserved_qty_base: string }>(
      `SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE id = $1`,
      [o2.balAId],
    );

    // Non-self manager short-closes line A
    const resolved = await service.resolvePickException(
      mgr,
      exc.id,
      {
        resolutionAction: 'short_close',
        resolutionNotes: 'Short-closed remaining 3 units; advisory WH-06 cycle count noted',
      },
      mgrActor,
    );
    expect(resolved.exception.resolutionStatus).toBe('short_closed');
    expect(resolved.task.status).toBe('in_progress'); // line B still pending

    const balAfterSC = await pool.query<{ on_hand_qty_base: string; reserved_qty_base: string }>(
      `SELECT on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE id = $1`,
      [o2.balAId],
    );
    // on_hand unchanged, reserved decremented by remaining 3
    expect(Number(balAfterSC.rows[0]!.on_hand_qty_base)).toBe(
      Number(balBeforeSC.rows[0]!.on_hand_qty_base),
    );
    expect(Number(balAfterSC.rows[0]!.reserved_qty_base)).toBe(
      Number(balBeforeSC.rows[0]!.reserved_qty_base) - 3,
    );

    // Complete line B -> task becomes short_closed
    const finalPick = await service.confirmPick(
      pkr,
      t2.id,
      {
        taskLineId: lineB.id,
        pickedQtyBase: 2,
        locationId: binBId,
        productId,
        idempotencyKey: `sc-fin-${randomUUID()}`,
        version: resolved.task.version,
      },
      pkrActor,
    );
    expect(finalPick.task.status).toBe('short_closed');
  });
});
