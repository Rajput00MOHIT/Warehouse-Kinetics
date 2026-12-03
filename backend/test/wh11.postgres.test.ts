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

describePg('WH-11 Live PostgreSQL HTTP & RBAC Integration (WH11-D01)', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let sessionApp: FastifyInstance;

  let managerUserId: string;
  let pickerUserId: string;
  let receiverUserId: string;
  let financeUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let binId: string;
  let dockId: string;
  let productId: string;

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

  async function seedPackedOrder(qty: number): Promise<{ orderId: string; packTaskId: string }> {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id,
         base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at
       ) VALUES ($1, $2, $3, $4, $5, 'unit', 'available', $6, 0, NOW())
       ON CONFLICT (warehouse_id, client_id, product_id, location_id, stock_state, COALESCE(batch_number, ''), COALESCE(serial_number, ''), COALESCE(expiry_date, DATE '9999-12-31'))
       DO UPDATE SET on_hand_qty_base = inventory_balances.on_hand_qty_base + EXCLUDED.on_hand_qty_base`,
      [randomUUID(), warehouseId, clientId, productId, binId, qty],
    );

    const order = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: mgrH,
        payload: {
          warehouseId,
          clientId,
          orderReference: `W11-ORD-${randomUUID().slice(0, 8)}`,
          priority: 'high',
          lines: [{ productId, orderedQty: qty }],
        },
      })
    ).json().data.order;

    const conf = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${order.id}/confirm`,
        headers: mgrH,
        payload: { version: order.version },
      })
    ).json().data;
    const alloc = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${order.id}/allocate`,
        headers: mgrH,
        payload: { version: conf.version },
      })
    ).json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/release-to-picking`,
      headers: mgrH,
      payload: { version: alloc.order.version },
    });

    let pickTask = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/picking/tasks/materialize',
        headers: mgrH,
        payload: { orderId: order.id },
      })
    ).json().data;
    pickTask = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${pickTask.id}/assign`,
        headers: mgrH,
        payload: { assignToUserId: pickerUserId, version: pickTask.version },
      })
    ).json().data;
    pickTask = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${pickTask.id}/start`,
        headers: pkrH,
        payload: { version: pickTask.version },
      })
    ).json().data;

    for (const line of pickTask.lines) {
      pickTask = (
        await app.inject({
          method: 'POST',
          url: `/api/v1/picking/tasks/${pickTask.id}/confirm-pick`,
          headers: pkrH,
          payload: {
            taskLineId: line.id,
            pickedQtyBase: line.targetBaseQty,
            locationId: line.locationId,
            productId,
            idempotencyKey: `w11p-${randomUUID()}`,
            version: pickTask.version,
          },
        })
      ).json().data.task;
    }

    let packTask = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/packing/tasks/materialize',
        headers: mgrH,
        payload: { orderId: order.id },
      })
    ).json().data;

    // Cannot create shipment before packing is completed
    const prematureShip = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/shipments',
      headers: mgrH,
      payload: { orderId: order.id },
    });
    expect(prematureShip.statusCode).toBe(409);

    packTask = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/packing/tasks/${packTask.id}/start`,
        headers: pkrH,
        payload: { version: packTask.version },
      })
    ).json().data;

    const pkg1 = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/packing/tasks/${packTask.id}/packages`,
        headers: pkrH,
        payload: { cartonTypeCode: 'CTN-A', weightKg: 1.5, version: packTask.version },
      })
    ).json().data;
    packTask = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${packTask.id}`, headers: pkrH })).json().data;
    const pkg2 = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/packing/tasks/${packTask.id}/packages`,
        headers: pkrH,
        payload: { cartonTypeCode: 'CTN-B', weightKg: 2.0, version: packTask.version },
      })
    ).json().data;
    packTask = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${packTask.id}`, headers: pkrH })).json().data;

    const half1 = Math.floor(qty / 2);
    const half2 = qty - half1;
    await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${packTask.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg1.id,
        taskLineId: packTask.lines[0].id,
        productId,
        packedQtyBase: half1,
        idempotencyKey: `w11pk1-${randomUUID()}`,
        version: packTask.version,
      },
    });
    packTask = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${packTask.id}`, headers: pkrH })).json().data;
    await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${packTask.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg2.id,
        taskLineId: packTask.lines[0].id,
        productId,
        packedQtyBase: half2,
        idempotencyKey: `w11pk2-${randomUUID()}`,
        version: packTask.version,
      },
    });

    await app.inject({
      method: 'POST',
      url: `/api/v1/packing/packages/${pkg1.id}/seal`,
      headers: pkrH,
      payload: { version: pkg1.version },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/packing/packages/${pkg2.id}/seal`,
      headers: pkrH,
      payload: { version: pkg2.version },
    });
    packTask = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${packTask.id}`, headers: pkrH })).json().data;
    const completed = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${packTask.id}/complete`,
      headers: pkrH,
      payload: { version: packTask.version },
    });
    expect(completed.statusCode).toBe(200);
    return { orderId: order.id, packTaskId: packTask.id };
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

    sessionApp = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
    });
    await sessionApp.ready();

    managerUserId = randomUUID();
    pickerUserId = randomUUID();
    receiverUserId = randomUUID();
    financeUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();

    const pwHash = await hashPassword('OpsTestPassword@2026!');
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $2, $3, 'WH11 Manager'),
       ($4, $5, $3, 'WH11 Picker'),
       ($6, $7, $3, 'WH11 Receiver'),
       ($8, $9, $3, 'WH11 Finance')`,
      [
        managerUserId,
        `wh11-mgr-${suffix}@example.com`,
        pwHash,
        pickerUserId,
        `wh11-pkr-${suffix}@example.com`,
        receiverUserId,
        `wh11-rcv-${suffix}@example.com`,
        financeUserId,
        `wh11-fin-${suffix}@example.com`,
      ],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES
       ($1, 'warehouse_manager'),
       ($2, 'picking_operator'),
       ($3, 'receiving_operator'),
       ($4, 'finance_manager')`,
      [managerUserId, pickerUserId, receiverUserId, financeUserId],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'WH11 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
              ($3, $4, 'WH11 Other', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `W11A-${suffix}`, otherWarehouseId, `W11B-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES
       ($1, $5), ($2, $5), ($3, $5), ($4, $5)`,
      [managerUserId, pickerUserId, receiverUserId, financeUserId, warehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'Z11', 'Dispatch Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );

    binId = randomUUID();
    dockId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_picking_eligible, is_dispatch_eligible, status)
       VALUES
       ($1, $3, $4, $5, $5, $5, 'bin', true, true, false, 'active'),
       ($2, $3, $4, $6, $6, $6, 'dock', true, false, true, 'active')`,
      [binId, dockId, warehouseId, zoneId, `B11-${suffix}`, `DCK11-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'WH11 Client', 'WH11 Client', 'active', 'c11@example.com', '100 Main')`,
      [clientId, `C11-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status) VALUES ($1, $2, $3, 'WH11 SKU', 'unit', 'active')`,
      [productId, clientId, `SKU11-${suffix}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier) VALUES ($1, $2, 'unit', 1)`,
      [randomUUID(), productId],
    );
  });

  afterAll(async () => {
    await app?.close();
    await sessionApp?.close();
    await pool?.end();
  });

  it('executes full WH-11 standalone shipment lifecycle, LPN verification, idempotency, summary, immutability, and zero inventory mutation', async () => {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    const { orderId } = await seedPackedOrder(4);

    // Non-dispatch-eligible location rejected
    const badLoc = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/shipments',
      headers: mgrH,
      payload: { orderId, dispatchLocationId: binId },
    });
    expect(badLoc.statusCode).toBe(400);

    // Create shipment (201) + idempotent replay (200)
    const create1 = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/shipments',
      headers: mgrH,
      payload: {
        orderId,
        dispatchLocationId: dockId,
        consigneeName: 'Acme Buyer',
        deliveryAddressLine1: '42 Harbor Rd',
        deliveryCity: 'Bengaluru',
        carrierName: 'BlueDart',
      },
    });
    expect(create1.statusCode).toBe(201);
    let shipment = create1.json().data;
    expect(shipment.packages).toHaveLength(2);
    expect(shipment.status).toBe('staged');

    const createReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/shipments',
      headers: mgrH,
      payload: { orderId },
    });
    expect(createReplay.statusCode).toBe(200);
    expect(createReplay.json().data.idempotentReplay).toBe(true);

    // Confirm blocked before LPN verification
    const unverifiedConfirm = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${shipment.id}/confirm`,
      headers: pkrH,
      payload: { idempotencyKey: `disp-${randomUUID()}`, version: shipment.version },
    });
    expect(unverifiedConfirm.statusCode).toBe(409);

    // Wrong LPN rejected
    const wrongLpn = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${shipment.id}/verify-lpn`,
      headers: pkrH,
      payload: {
        packageId: shipment.packages[0].packageId,
        lpnCode: 'WRONG-LPN',
        version: shipment.version,
      },
    });
    expect(wrongLpn.statusCode).toBe(400);

    // Verify both packages
    for (const pkg of shipment.packages) {
      const vRes = await app.inject({
        method: 'POST',
        url: `/api/v1/dispatch/shipments/${shipment.id}/verify-lpn`,
        headers: pkrH,
        payload: {
          packageId: pkg.packageId,
          lpnCode: pkg.lpnCode,
          version: shipment.version,
        },
      });
      expect(vRes.statusCode).toBe(200);
      shipment = vRes.json().data;
    }
    expect(shipment.status).toBe('loading');
    expect(shipment.packages.every((p: { verifiedBy: string | null }) => p.verifiedBy === pickerUserId)).toBe(true);

    const ledgerBefore = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM inventory_ledger_entries WHERE warehouse_id = $1 AND source_module = 'wh11'`,
      [warehouseId],
    );
    expect(ledgerBefore.rows[0]!.cnt).toBe(0);

    // Confirm dispatch + idempotent replay + conflict
    const dispKey = `disp-k-${randomUUID()}`;
    const confRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${shipment.id}/confirm`,
      headers: pkrH,
      payload: { idempotencyKey: dispKey, handoverNotes: 'Handed to driver', version: shipment.version },
    });
    expect(confRes.statusCode).toBe(200);
    expect(confRes.json().data.status).toBe('dispatched');
    expect(confRes.json().data.idempotentReplay).toBe(false);

    const confReplay = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${shipment.id}/confirm`,
      headers: pkrH,
      payload: { idempotencyKey: dispKey, handoverNotes: 'Handed to driver', version: shipment.version },
    });
    expect(confReplay.statusCode).toBe(200);
    expect(confReplay.json().data.idempotentReplay).toBe(true);

    const confConflict = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${shipment.id}/confirm`,
      headers: pkrH,
      payload: { idempotencyKey: dispKey, handoverNotes: 'Different note', version: shipment.version },
    });
    expect(confConflict.statusCode).toBe(409);

    // Internal dispatch summary
    const sumRes = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/shipments/${shipment.id}/summary`,
      headers: pkrH,
    });
    expect(sumRes.statusCode).toBe(200);
    expect(sumRes.json().data.packageCount).toBe(2);
    expect(sumRes.json().data.verifiedPackageCount).toBe(2);
    expect(sumRes.json().data.totalWeightKg).toBe(3.5);

    // Immutability triggers on terminal shipment and shipment_packages
    await expect(
      pool.query(`UPDATE shipments SET carrier_name = 'Tamper' WHERE id = $1`, [shipment.id]),
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query(`UPDATE shipment_packages SET lpn_code = 'Tamper' WHERE shipment_id = $1`, [shipment.id]),
    ).rejects.toThrow(/immutable/i);

    // Zero WH-11 inventory ledger entries
    const ledgerAfter = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM inventory_ledger_entries WHERE warehouse_id = $1 AND source_module = 'wh11'`,
      [warehouseId],
    );
    expect(ledgerAfter.rows[0]!.cnt).toBe(0);
  });

  it('supports pre-dispatch cancel + package reassignment, optional dispatch_load, non-self exceptions, and RBAC', async () => {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };
    const rcvH = { 'x-actor-id': receiverUserId, 'x-actor-role': 'receiving_operator' };
    const finH = { 'x-actor-id': financeUserId, 'x-actor-role': 'finance_manager' };

    expect((await sessionApp.inject({ method: 'GET', url: '/api/v1/dispatch/shipments' })).statusCode).toBe(401);

    const { orderId } = await seedPackedOrder(4);

    // Picker cannot create shipment (manage-only); receiver & finance cannot read
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/dispatch/shipments',
          headers: pkrH,
          payload: { orderId },
        })
      ).statusCode,
    ).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/v1/dispatch/shipments', headers: rcvH })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/v1/dispatch/shipments', headers: finH })).statusCode).toBe(403);

    // Create shipment 1, then cancel pre-dispatch -> releases packages
    const s1 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/shipments',
        headers: mgrH,
        payload: { orderId },
      })
    ).json().data;
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${s1.id}/cancel`,
      headers: mgrH,
      payload: { cancelReason: 'Carrier rescheduled', version: s1.version },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().data.status).toBe('cancelled');

    // Create dispatch load and replacement shipment 2 reusing released packages
    const load = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/loads',
        headers: mgrH,
        payload: { warehouseId, carrierName: 'DHL', vehicleNumber: 'KA01-9999' },
      })
    ).json().data;

    let s2 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/shipments',
        headers: mgrH,
        payload: { orderId, loadId: load.id },
      })
    ).json().data;
    expect(s2.packages).toHaveLength(2);

    // Warehouse isolation check
    const wrongWh = await app.inject({
      method: 'GET',
      url: `/api/v1/dispatch/shipments/${s2.id}`,
      headers: {
        'x-actor-id': managerUserId,
        'x-actor-role': 'warehouse_manager',
        'x-warehouse-ids': otherWarehouseId,
      },
    });
    expect(wrongWh.statusCode).toBe(403);

    // Exception report + non-self resolution
    const excRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/shipments/${s2.id}/report-exception`,
      headers: pkrH,
      payload: {
        packageId: s2.packages[0].packageId,
        exceptionType: 'damaged_at_dock',
        reason: 'Corner dented at dock',
        version: s2.version,
      },
    });
    expect(excRes.statusCode).toBe(201);
    const exc = excRes.json().data;

    const selfResolve = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/exceptions/${exc.id}/resolve`,
      headers: { 'x-actor-id': pickerUserId, 'x-actor-role': 'warehouse_manager' },
      payload: { resolutionAction: 'reopen', resolutionNotes: 'Self attempt' },
    });
    expect(selfResolve.statusCode).toBe(403);

    const resolveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/exceptions/${exc.id}/resolve`,
      headers: mgrH,
      payload: { resolutionAction: 'reopen', resolutionNotes: 'Inspected outer wrap OK' },
    });
    expect(resolveRes.statusCode).toBe(200);

    // Verify LPNs and confirm load dispatch
    s2 = (await app.inject({ method: 'GET', url: `/api/v1/dispatch/shipments/${s2.id}`, headers: pkrH })).json().data;
    for (const pkg of s2.packages) {
      s2 = (
        await app.inject({
          method: 'POST',
          url: `/api/v1/dispatch/shipments/${s2.id}/verify-lpn`,
          headers: pkrH,
          payload: { packageId: pkg.packageId, lpnCode: pkg.lpnCode, version: s2.version },
        })
      ).json().data;
    }

    const loadConfirm = await app.inject({
      method: 'POST',
      url: `/api/v1/dispatch/loads/${load.id}/confirm`,
      headers: pkrH,
      payload: { idempotencyKey: `load-${randomUUID()}`, version: load.version },
    });
    expect(loadConfirm.statusCode).toBe(200);
    expect(loadConfirm.json().data.status).toBe('dispatched');
    expect(loadConfirm.json().data.shipments[0].status).toBe('dispatched');

    // Immutability trigger on terminal dispatch_loads
    await expect(
      pool.query(`UPDATE dispatch_loads SET carrier_name = 'Tamper' WHERE id = $1`, [load.id]),
    ).rejects.toThrow(/immutable/i);
  });
});
