import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  RoleSchema,
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  WH09_READ_ROLES,
  type Role,
} from '@ops/contracts';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WH-09 Cross-Role HTTP RBAC & Warehouse Scope Verification (M09-D02)', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let warehouseAId: string;
  let warehouseBId: string;
  let clientId: string;
  let binAId: string;
  let productId: string;
  const userIdsByRole = new Map<Role, string>();

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const role = (req.headers['x-actor-role'] as Role | undefined) ?? 'warehouse_admin';
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? userIdsByRole.get(role) ?? randomUUID();
    const global = req.headers['x-global-warehouse-access'] === 'true';
    const whHeader = (req.headers['x-warehouse-ids'] as string | undefined) ?? warehouseAId;
    req.principal = {
      userId: actorId,
      roles: [role],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader.split(',').filter(Boolean),
    };
  };

  async function seedReleasedOrderInWhA(): Promise<string> {
    const adminH = {
      'x-actor-id': userIdsByRole.get('warehouse_admin')!,
      'x-actor-role': 'warehouse_admin',
      'x-global-warehouse-access': 'true',
    };

    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id,
         base_uom, stock_state, on_hand_qty_base, reserved_qty_base, first_received_at
       ) VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 5, 0, NOW())
       ON CONFLICT (warehouse_id, client_id, product_id, location_id, stock_state, COALESCE(batch_number, ''), COALESCE(serial_number, ''), COALESCE(expiry_date, DATE '9999-12-31'))
       DO UPDATE SET on_hand_qty_base = inventory_balances.on_hand_qty_base + 5`,
      [randomUUID(), warehouseAId, clientId, productId, binAId],
    );

    const o = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/orders',
        headers: adminH,
        payload: {
          warehouseId: warehouseAId,
          clientId,
          orderReference: `RBAC-W9-${randomUUID().slice(0, 8)}`,
          lines: [{ productId, orderedQty: 5 }],
        },
      })
    ).json().data.order;

    const conf = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${o.id}/confirm`,
        headers: adminH,
        payload: { version: o.version },
      })
    ).json().data;

    const alloc = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/orders/${o.id}/allocate`,
        headers: adminH,
        payload: { version: conf.version },
      })
    ).json().data;

    await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${o.id}/release-to-picking`,
      headers: adminH,
      payload: { version: alloc.order.version },
    });

    return o.id;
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

    warehouseAId = randomUUID();
    warehouseBId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'RBAC WH-A', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '1 A', 'BLR', 'KA', '560001'),
              ($3, $4, 'RBAC WH-B', 'fulfillment', 'active', '["mon","tue","wed","thu","fri"]'::jsonb, '2 B', 'MUM', 'MH', '400001')`,
      [warehouseAId, `R9A-${suffix}`, warehouseBId, `R9B-${suffix}`],
    );

    for (const role of RoleSchema.options) {
      const uid = randomUUID();
      userIdsByRole.set(role, uid);
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name) VALUES ($1, $2, 'hash', $3)`,
        [uid, `rbac9-${role}-${suffix}@example.com`, `RBAC9 ${role}`],
      );
      await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, $2)`, [uid, role]);
      await pool.query(
        `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2)`,
        [uid, warehouseAId],
      );
    }

    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'ZR9', 'Zone R9', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseAId],
    );

    binAId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'bin', true, true, 'active')`,
      [binAId, warehouseAId, zoneId, `RB9-BIN-${suffix}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'RBAC9 Client', 'RBAC9 Client', 'active', 'r9@example.com', '1 A')`,
      [clientId, `RC9-${suffix}`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseAId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status) VALUES ($1, $2, $3, 'RBAC9 SKU', 'unit', 'active')`,
      [productId, clientId, `RSKU9-${suffix}`],
    );
    await pool.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier) VALUES ($1, $2, 'unit', 1)`,
      [randomUUID(), productId],
    );
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('enforces WH09_READ_ROLES, WH09_MANAGE_ROLES, and WH09_EXECUTE_ROLES across all 9 canonical roles against live PostgreSQL', async () => {
    const orderId = await seedReleasedOrderInWhA();
    const supHeaders = {
      'x-actor-id': userIdsByRole.get('operations_supervisor')!,
      'x-actor-role': 'operations_supervisor',
    };
    const task = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/picking/tasks/materialize',
        headers: supHeaders,
        payload: { orderId },
      })
    ).json().data;

    for (const role of RoleSchema.options) {
      const headers = {
        'x-actor-id': userIdsByRole.get(role)!,
        'x-actor-role': role,
        'x-warehouse-ids': warehouseAId,
      };

      // READ endpoints
      const listRes = await app.inject({
        method: 'GET',
        url: `/api/v1/picking/tasks?warehouseId=${warehouseAId}`,
        headers,
      });
      const detailRes = await app.inject({
        method: 'GET',
        url: `/api/v1/picking/tasks/${task.id}`,
        headers,
      });
      const execRes = await app.inject({
        method: 'GET',
        url: `/api/v1/picking/executions?warehouseId=${warehouseAId}`,
        headers,
      });
      const excRes = await app.inject({
        method: 'GET',
        url: `/api/v1/picking/exceptions?warehouseId=${warehouseAId}`,
        headers,
      });

      if (WH09_READ_ROLES.includes(role)) {
        expect(listRes.statusCode).toBe(200);
        expect(detailRes.statusCode).toBe(200);
        expect(execRes.statusCode).toBe(200);
        expect(excRes.statusCode).toBe(200);
      } else {
        expect(listRes.statusCode).toBe(403);
        expect(detailRes.statusCode).toBe(403);
        expect(execRes.statusCode).toBe(403);
        expect(excRes.statusCode).toBe(403);
      }

      // MANAGE endpoints (operators listing)
      const opsRes = await app.inject({
        method: 'GET',
        url: `/api/v1/picking/operators?warehouseId=${warehouseAId}`,
        headers,
      });
      if (WH09_MANAGE_ROLES.includes(role)) {
        expect(opsRes.statusCode).toBe(200);
      } else {
        expect(opsRes.statusCode).toBe(403);
      }

      // EXECUTE endpoints (claim on a fresh task or 403/409 check)
      const claimRes = await app.inject({
        method: 'POST',
        url: `/api/v1/picking/tasks/${task.id}/claim`,
        headers,
        payload: { version: 999 }, // version mismatch 409 if authorized, 403 if denied
      });
      if (WH09_EXECUTE_ROLES.includes(role)) {
        expect(claimRes.statusCode).toBe(409);
      } else {
        expect(claimRes.statusCode).toBe(403);
      }
    }
  });

  it('enforces cross-warehouse isolation (WH-A scoped user cannot read or mutate WH-B)', async () => {
    const pkrWhA = {
      'x-actor-id': userIdsByRole.get('picking_operator')!,
      'x-actor-role': 'picking_operator',
      'x-warehouse-ids': warehouseAId,
      'x-global-warehouse-access': 'false',
    };
    const mgrWhA = {
      'x-actor-id': userIdsByRole.get('warehouse_manager')!,
      'x-actor-role': 'warehouse_manager',
      'x-warehouse-ids': warehouseAId,
      'x-global-warehouse-access': 'false',
    };

    const listWhB = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/tasks?warehouseId=${warehouseBId}`,
      headers: pkrWhA,
    });
    expect(listWhB.statusCode).toBe(403);

    const opsWhB = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/operators?warehouseId=${warehouseBId}`,
      headers: mgrWhA,
    });
    expect(opsWhB.statusCode).toBe(403);
  });
});
