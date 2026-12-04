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

describePg('WH-10 Live PostgreSQL HTTP & RBAC Integration (WH10-D01)', () => {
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
  let binAId: string;
  let binBId: string;
  let productId: string;

  const suffix = String(Date.now()).slice(-6);
  const testPassword = 'OpsTestPassword@2026!';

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

  async function seedAndPickOrder(qtyA: number, qtyB: number): Promise<{ orderId: string; pickTaskId: string }> {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    for (const [locId, qty] of [
      [binAId, qtyA],
      [binBId, qtyB],
    ] as const) {
      await pool.query(
        `INSERT INTO inventory_balances (
           id, warehouse_id, client_id, product_id, location_id,
           base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at
         ) VALUES ($1, $2, $3, $4, $5, 'unit', 'available', $6, 0, NOW())
         ON CONFLICT (warehouse_id, client_id, product_id, location_id, stock_state, COALESCE(batch_number, ''), COALESCE(serial_number, ''), COALESCE(expiry_date, DATE '9999-12-31'))
         DO UPDATE SET on_hand_qty_base = inventory_balances.on_hand_qty_base + EXCLUDED.on_hand_qty_base`,
        [randomUUID(), warehouseId, clientId, productId, locId, qty],
      );
    }

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: mgrH,
      payload: {
        warehouseId,
        clientId,
        orderReference: `W10-ORD-${randomUUID().slice(0, 8)}`,
        priority: 'high',
        lines: [{ productId, orderedQty: qtyA + qtyB }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const order = createRes.json().data.order;

    const confRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/confirm`,
      headers: mgrH,
      payload: { version: order.version },
    });
    expect(confRes.statusCode).toBe(200);

    const allocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/allocate`,
      headers: mgrH,
      payload: { version: confRes.json().data.version },
    });
    expect(allocRes.statusCode).toBe(200);

    const relRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/release-to-picking`,
      headers: mgrH,
      payload: { version: allocRes.json().data.order.version },
    });
    expect(relRes.statusCode).toBe(200);

    const matPickRes = await app.inject({
      method: 'POST',
      url: '/api/v1/picking/tasks/materialize',
      headers: mgrH,
      payload: { orderId: order.id },
    });
    expect([200, 201]).toContain(matPickRes.statusCode);
    let pickTask = matPickRes.json().data;

    // Cannot materialize pack task before picking is completed
    const prematurePack = await app.inject({
      method: 'POST',
      url: '/api/v1/packing/tasks/materialize',
      headers: mgrH,
      payload: { orderId: order.id },
    });
    expect(prematurePack.statusCode).toBe(409);

    const assignPick = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${pickTask.id}/assign`,
      headers: mgrH,
      payload: { assignToUserId: pickerUserId, version: pickTask.version },
    });
    expect(assignPick.statusCode).toBe(200);
    pickTask = assignPick.json().data;

    const startPick = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${pickTask.id}/start`,
      headers: pkrH,
      payload: { version: pickTask.version },
    });
    expect(startPick.statusCode).toBe(200);
    pickTask = startPick.json().data;

    for (const line of pickTask.lines) {
      const confirmRes = await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${pickTask.id}/confirm-pick`,
        headers: pkrH,
        payload: {
          taskLineId: line.id,
          pickedQtyBase: line.targetBaseQty,
          locationId: line.locationId,
          productId,
          idempotencyKey: `w10p-${randomUUID()}`,
          version: pickTask.version,
        },
      });
      if (confirmRes.statusCode !== 201) {
        console.error('CONFIRM PICK ERR:', confirmRes.statusCode, confirmRes.body);
      }
      expect(confirmRes.statusCode).toBe(201);
      pickTask = confirmRes.json().data.task;
    }

    expect(pickTask.status).toBe('completed');
    return { orderId: order.id, pickTaskId: pickTask.id };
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

    const pwHash = await hashPassword(testPassword);
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $2, $3, 'WH10 HTTP Manager'),
       ($4, $5, $3, 'WH10 HTTP Picker'),
       ($6, $7, $3, 'WH10 HTTP Receiver'),
       ($8, $9, $3, 'WH10 HTTP Finance')`,
      [
        managerUserId,
        `wh10-mgr-${suffix}@example.com`,
        pwHash,
        pickerUserId,
        `wh10-pkr-${suffix}@example.com`,
        receiverUserId,
        `wh10-rcv-${suffix}@example.com`,
        financeUserId,
        `wh10-fin-${suffix}@example.com`,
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
       VALUES ($1, $2, 'WH10 Primary', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'BLR', 'KA', '560058'),
              ($3, $4, 'WH10 Other', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Side', 'MUM', 'MH', '400001')`,
      [warehouseId, `W10A-${suffix}`, otherWarehouseId, `W10B-${suffix}`],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES
       ($1, $5), ($2, $5), ($3, $5), ($4, $5)`,
      [managerUserId, pickerUserId, receiverUserId, financeUserId, warehouseId],
    );

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'Z10', 'Pack Zone', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );

    binAId = randomUUID();
    binBId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_picking_eligible, status)
       VALUES
       ($1, $3, $4, $5, $5, $5, 'bin', true, true, 'active'),
       ($2, $3, $4, $6, $6, $6, 'bin', true, true, 'active')`,
      [binAId, binBId, warehouseId, zoneId, `A10-${suffix}`, `B10-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'WH10 Client', 'WH10 Client', 'active', 'c10@example.com', '100 Main')`,
      [clientId, `C10-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status) VALUES ($1, $2, $3, 'WH10 SKU', 'unit', 'active')`,
      [productId, clientId, `SKU10-${suffix}`],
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

  it('executes full WH-08 -> WH-09 -> WH-10 1:N cartonization, idempotency, void/repack without inventory mutation, and immutability', async () => {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };

    const { orderId } = await seedAndPickOrder(5, 3);

    // 1. Materialize (201) + idempotent replay (200)
    const mat1 = await app.inject({
      method: 'POST',
      url: '/api/v1/packing/tasks/materialize',
      headers: mgrH,
      payload: { orderId },
    });
    expect([200, 201]).toContain(mat1.statusCode);
    let task = mat1.json().data;
    expect(task.status).toBe('pending');
    expect(task.lines).toHaveLength(2);
    const line5Id = task.lines.find((l: { pickedBaseQty: number }) => l.pickedBaseQty === 5)?.id;
    const line3Id = task.lines.find((l: { pickedBaseQty: number }) => l.pickedBaseQty === 3)?.id;
    expect(line5Id).toBeTruthy();
    expect(line3Id).toBeTruthy();

    const matReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/packing/tasks/materialize',
      headers: mgrH,
      payload: { orderId },
    });
    expect(matReplay.statusCode).toBe(200);
    expect(matReplay.json().data.idempotentReplay).toBe(true);

    // 2. Claim & Start by picking_operator
    const claimRes = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/claim`,
      headers: pkrH,
      payload: { version: task.version },
    });
    expect(claimRes.statusCode).toBe(200);
    task = claimRes.json().data;
    expect(task.status).toBe('assigned');

    const startRes = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/start`,
      headers: pkrH,
      payload: { version: task.version },
    });
    expect(startRes.statusCode).toBe(200);
    task = startRes.json().data;
    expect(task.status).toBe('in_progress');

    // 3. Create 2 cartons (1:N)
    const pkg1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/packages`,
      headers: pkrH,
      payload: { cartonTypeCode: 'CTN-MED', version: task.version },
    });
    expect(pkg1Res.statusCode).toBe(201);
    const pkg1 = pkg1Res.json().data;

    // Empty seal rejected
    const emptySeal = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/packages/${pkg1.id}/seal`,
      headers: pkrH,
      payload: { version: pkg1.version },
    });
    expect(emptySeal.statusCode).toBe(409);

    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;

    const pkg2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/packages`,
      headers: pkrH,
      payload: { cartonTypeCode: 'CTN-LG', version: task.version },
    });
    expect(pkg2Res.statusCode).toBe(201);
    const pkg2 = pkg2Res.json().data;

    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;

    // 4. Pack line 0 (3 of 5) into pkg1 + idempotency replay + conflict
    const idemKey1 = `pack-k1-${randomUUID()}`;
    const pack1 = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg1.id,
        taskLineId: line5Id,
        productId,
        packedQtyBase: 3,
        idempotencyKey: idemKey1,
        version: task.version,
      },
    });
    expect(pack1.statusCode).toBe(201);
    expect(pack1.json().data.idempotentReplay).toBe(false);

    const pack1Replay = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg1.id,
        taskLineId: line5Id,
        productId,
        packedQtyBase: 3,
        idempotencyKey: idemKey1,
        version: task.version,
      },
    });
    expect(pack1Replay.statusCode).toBe(200);
    expect(pack1Replay.json().data.idempotentReplay).toBe(true);

    const pack1Conflict = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg1.id,
        taskLineId: line5Id,
        productId,
        packedQtyBase: 2,
        idempotencyKey: idemKey1,
        version: task.version,
      },
    });
    expect(pack1Conflict.statusCode).toBe(409);

    // Over-pack rejected
    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    const overPack = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg2.id,
        taskLineId: line5Id,
        productId,
        packedQtyBase: 3,
        idempotencyKey: `pack-over-${randomUUID()}`,
        version: task.version,
      },
    });
    expect(overPack.statusCode).toBe(409);

    // Pack remaining 2 of line 0 + 3 of line 1 into pkg2
    const pack2a = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg2.id,
        taskLineId: line5Id,
        productId,
        packedQtyBase: 2,
        idempotencyKey: `pack-2a-${randomUUID()}`,
        version: task.version,
      },
    });
    expect(pack2a.statusCode).toBe(201);

    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    const pack2b = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/pack-item`,
      headers: pkrH,
      payload: {
        packageId: pkg2.id,
        taskLineId: line3Id,
        productId,
        packedQtyBase: 3,
        idempotencyKey: `pack-2b-${randomUUID()}`,
        version: task.version,
      },
    });
    expect(pack2b.statusCode).toBe(201);

    // Cancel rejected when items are packed
    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    const badCancel = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/cancel`,
      headers: mgrH,
      payload: { cancelReason: 'Should fail', version: task.version },
    });
    expect(badCancel.statusCode).toBe(409);

    // Snapshot inventory ledger & balances before void
    const invBefore = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM inventory_ledger_entries WHERE warehouse_id = $1`,
      [warehouseId],
    );

    // 5. Void pkg2 -> audit-preserved items (is_voided = true), line qtys decremented, zero inventory mutation
    const voidRes = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/packages/${pkg2.id}/void`,
      headers: pkrH,
      payload: { voidReason: 'Carton crushed during taping', version: pkg2.version },
    });
    expect(voidRes.statusCode).toBe(200);
    const voidedPkg2 = voidRes.json().data;
    expect(voidedPkg2.status).toBe('voided');
    expect(voidedPkg2.items.every((i: { isVoided: boolean }) => i.isVoided)).toBe(true);

    const invAfter = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM inventory_ledger_entries WHERE warehouse_id = $1`,
      [warehouseId],
    );
    expect(invAfter.rows[0]!.cnt).toBe(invBefore.rows[0]!.cnt);

    // 6. Repack into pkg3, seal pkg1 and pkg3, and complete task
    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    expect(task.lines.find((l: { id: string }) => l.id === line5Id).packedBaseQty).toBe(3);
    expect(task.lines.find((l: { id: string }) => l.id === line3Id).packedBaseQty).toBe(0);

    const pkg3Res = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/packages`,
      headers: pkrH,
      payload: { cartonTypeCode: 'CTN-LG', version: task.version },
    });
    expect(pkg3Res.statusCode).toBe(201);
    const pkg3 = pkg3Res.json().data;

    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/packing/tasks/${task.id}/pack-item`,
          headers: pkrH,
          payload: {
            packageId: pkg3.id,
            taskLineId: line5Id,
            productId,
            packedQtyBase: 2,
            idempotencyKey: `pack-3a-${randomUUID()}`,
            version: task.version,
          },
        })
      ).statusCode,
    ).toBe(201);

    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/packing/tasks/${task.id}/pack-item`,
          headers: pkrH,
          payload: {
            packageId: pkg3.id,
            taskLineId: line3Id,
            productId,
            packedQtyBase: 3,
            idempotencyKey: `pack-3b-${randomUUID()}`,
            version: task.version,
          },
        })
      ).statusCode,
    ).toBe(201);

    // Seal pkg1 and pkg3
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/packing/packages/${pkg1.id}/seal`,
          headers: pkrH,
          payload: { weightKg: 2.5, lengthCm: 30, widthCm: 20, heightCm: 15, version: pkg1.version },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/packing/packages/${pkg3.id}/seal`,
          headers: pkrH,
          payload: { weightKg: 4.1, version: pkg3.version },
        })
      ).statusCode,
    ).toBe(200);

    task = (await app.inject({ method: 'GET', url: `/api/v1/packing/tasks/${task.id}`, headers: pkrH })).json().data;
    const completeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/complete`,
      headers: pkrH,
      payload: { version: task.version },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json().data.status).toBe('packed');
    expect(completeRes.json().data.completedAt).toBeTruthy();

    // 7. Immutability triggers
    await expect(
      pool.query(`UPDATE pack_tasks SET priority = 'urgent' WHERE id = $1`, [task.id]),
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query(`UPDATE pack_packages SET void_reason = 'tamper' WHERE id = $1`, [pkg2.id]),
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query(`UPDATE pack_package_items SET packed_qty_base = 99 WHERE package_id = $1`, [pkg1.id]),
    ).rejects.toThrow(/immutable/i);
  });

  it('enforces exception hold, non-self resolution, and cross-role/warehouse RBAC', async () => {
    const mgrH = { 'x-actor-id': managerUserId, 'x-actor-role': 'warehouse_manager' };
    const pkrH = { 'x-actor-id': pickerUserId, 'x-actor-role': 'picking_operator' };
    const rcvH = { 'x-actor-id': receiverUserId, 'x-actor-role': 'receiving_operator' };
    const finH = { 'x-actor-id': financeUserId, 'x-actor-role': 'finance_manager' };

    // Unauthenticated rejected
    const unauth = await sessionApp.inject({ method: 'GET', url: '/api/v1/packing/tasks' });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json().error.code).toBe('AUTHENTICATION_REQUIRED');

    const { orderId } = await seedAndPickOrder(2, 2);

    // Picker cannot materialize (manage-only)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/packing/tasks/materialize',
          headers: pkrH,
          payload: { orderId },
        })
      ).statusCode,
    ).toBe(403);

    // Receiver & Finance cannot read or mutate
    expect((await app.inject({ method: 'GET', url: '/api/v1/packing/tasks', headers: rcvH })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/v1/packing/tasks', headers: finH })).statusCode).toBe(403);

    const mat = await app.inject({
      method: 'POST',
      url: '/api/v1/packing/tasks/materialize',
      headers: mgrH,
      payload: { orderId },
    });
    expect([200, 201]).toContain(mat.statusCode);
    let task = mat.json().data;

    // Assign to picker
    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/assign`,
      headers: mgrH,
      payload: { assignToUserId: pickerUserId, version: task.version },
    });
    expect(assignRes.statusCode).toBe(200);
    task = assignRes.json().data;

    // Warehouse isolation check
    const wrongWhRes = await app.inject({
      method: 'GET',
      url: `/api/v1/packing/tasks/${task.id}`,
      headers: {
        'x-actor-id': managerUserId,
        'x-actor-role': 'warehouse_manager',
        'x-warehouse-ids': otherWarehouseId,
      },
    });
    expect(wrongWhRes.statusCode).toBe(403);

    // Picker reports exception -> task enters exception_hold
    const repRes = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/tasks/${task.id}/report-exception`,
      headers: pkrH,
      payload: {
        taskLineId: task.lines[0].id,
        exceptionType: 'damaged_at_pack',
        affectedQtyBase: 2,
        reason: 'Crushed corner on tote item',
        version: task.version,
      },
    });
    expect(repRes.statusCode).toBe(201);
    const exc = repRes.json().data;

    // Self-resolution blocked even if same user has manager role header
    const selfResolve = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/exceptions/${exc.id}/resolve`,
      headers: { 'x-actor-id': pickerUserId, 'x-actor-role': 'warehouse_manager' },
      payload: { resolutionAction: 'reopen', resolutionNotes: 'Self attempt' },
    });
    expect(selfResolve.statusCode).toBe(403);

    // Manager resolves with reopen
    const resolveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/packing/exceptions/${exc.id}/resolve`,
      headers: mgrH,
      payload: { resolutionAction: 'reopen', resolutionNotes: 'Replaced damaged unit at pack station' },
    });
    expect(resolveRes.statusCode).toBe(200);
    expect(resolveRes.json().data.resolutionStatus).toBe('reopened');

    // Operators endpoint returns picker
    const opsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/packing/operators?warehouseId=${warehouseId}`,
      headers: mgrH,
    });
    expect(opsRes.statusCode).toBe(200);
    expect(opsRes.json().data.items.some((u: { id: string }) => u.id === pickerUserId)).toBe(true);
  });
});
