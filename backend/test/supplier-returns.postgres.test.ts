import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Task #50 (DEV-R09 · R09): Supplier Returns & Financial Debit PostgreSQL Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;

  let currentUserId = randomUUID();
  const approverId = randomUUID();
  const whId = randomUUID();
  const whOtherId = randomUUID();
  const clientId = randomUUID();
  const zoneId = randomUUID();
  const locId = randomUUID();
  const productId = randomUUID();

  let hasGlobalAccess = true;
  let currentWarehouseAccess: string[] = [];
  let currentRoles: string[] = ['warehouse_admin', 'warehouse_manager', 'operations_supervisor'];

  const resolver: TestPrincipalResolver = async (request) => {
    request.principal = {
      userId: currentUserId,
      email: 'suppret@ops.local',
      fullName: 'Supplier Return User',
      roles: currentRoles,
      hasGlobalWarehouseAccess: hasGlobalAccess,
      warehouseIds: currentWarehouseAccess,
      sessionId: 'sr-session',
      csrfToken: 'sr-csrf',
    };
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! });
    await runMigrations(pool);
    app = await buildApp({ pool, testPrincipalResolver: resolver });

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1, $2, 'hash', 'Requester', true, true),
              ($3, $4, 'hash', 'Approver', true, true)`,
      [
        currentUserId,
        `sr1-${currentUserId.slice(0, 6)}@ops.local`,
        approverId,
        `sr2-${approverId.slice(0, 6)}@ops.local`,
      ],
    );

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES ($1, $2, 'SR WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '1 Main', 'Austin', 'TX', '78701', 'UTC', 'active'),
              ($3, $4, 'Other WH', 'fulfillment', '["mon","tue","wed","thu","fri"]'::jsonb, '2 Main', 'Austin', 'TX', '78702', 'UTC', 'active')`,
      [whId, `SR-${whId.slice(0, 6)}`, whOtherId, `SRO-${whOtherId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES ($1, $2, 'SR Client', 'SR Client', 'bill@sr.local', '100 Way', 'active')`,
      [clientId, `SRC-${clientId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, whId],
    );

    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'QUAR', 'Quarantine', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, whId],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, status)
       VALUES ($1, $2, $3, 'Q-01', 'B-Q-01', 'Q-Q-01', 'bin', 'quarantine', true, 'active')`,
      [locId, whId, zoneId],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'Defective SKU', 'unit', 'active')`,
      [productId, clientId, `SKU-SR-${productId.slice(0, 6)}`],
    );

    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, on_hand_qty_base, reserved_qty_base, stock_state)
       VALUES ($1, $2, $3, $4, $5, 'unit', 12, 0, 'quarantined')`,
      [randomUUID(), whId, clientId, productId, locId],
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('runs supplier return lifecycle with non-self approval, WH-06 ledger write-off, debit note, and settlement', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/supplier-returns',
      payload: {
        warehouseId: whId,
        clientId,
        supplierName: 'Acme Manufacturing Ltd',
        reasonCode: 'defective_inbound',
        currency: 'INR',
        lines: [{ productId, locationId: locId, stockState: 'quarantined', qtyBase: 5, unitCost: 250 }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const srId = createRes.json().data.id;
    let ver = createRes.json().data.version;
    expect(createRes.json().data.totalDebitAmount).toBe(1250);

    // Self-approval blocked -> 403
    const selfApp = await app.inject({
      method: 'POST',
      url: `/api/v1/supplier-returns/${srId}/approve`,
      payload: { version: ver },
    });
    expect(selfApp.statusCode).toBe(403);

    // Distinct approver approves -> 200
    const origUser = currentUserId;
    currentUserId = approverId;
    const appRes = await app.inject({
      method: 'POST',
      url: `/api/v1/supplier-returns/${srId}/approve`,
      payload: { version: ver },
    });
    expect(appRes.statusCode).toBe(200);
    expect(appRes.json().data.status).toBe('approved');
    ver = appRes.json().data.version;
    currentUserId = origUser;

    // Ship & post WH-06 ledger adjustment_out
    const shipRes = await app.inject({
      method: 'POST',
      url: `/api/v1/supplier-returns/${srId}/ship`,
      payload: { version: ver },
    });
    expect(shipRes.statusCode).toBe(200);
    expect(shipRes.json().data.status).toBe('shipped');
    ver = shipRes.json().data.version;

    // Verify WH-06 balance & ledger entry
    const balCheck = await pool.query<{ on_hand_qty_base: string }>(
      `SELECT on_hand_qty_base FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2 AND stock_state = 'quarantined'`,
      [whId, productId],
    );
    expect(Number(balCheck.rows[0]!.on_hand_qty_base)).toBe(7);

    const ledCheck = await pool.query<{ qty_delta_base: string; reason_code: string }>(
      `SELECT qty_delta_base, reason_code FROM inventory_ledger_entries WHERE source_entity_id = $1`,
      [srId],
    );
    expect(ledCheck.rows.length).toBe(1);
    expect(Number(ledCheck.rows[0]!.qty_delta_base)).toBe(-5);
    expect(ledCheck.rows[0]!.reason_code).toBe('supplier_return');

    // Issue debit note & settle
    const dnRes = await app.inject({
      method: 'POST',
      url: `/api/v1/supplier-returns/${srId}/issue-debit`,
      payload: { version: ver, debitNoteNumber: 'DN-TEST-001' },
    });
    expect(dnRes.statusCode).toBe(200);
    expect(dnRes.json().data.debitNoteNumber).toBe('DN-TEST-001');
    ver = dnRes.json().data.version;

    const settleRes = await app.inject({
      method: 'POST',
      url: `/api/v1/supplier-returns/${srId}/settle`,
      payload: { version: ver },
    });
    expect(settleRes.statusCode).toBe(200);
    expect(settleRes.json().data.status).toBe('settled');
  });

  it('enforces viewer RBAC 403 and cross-warehouse isolation', async () => {
    const origRoles = currentRoles;
    currentRoles = ['viewer'];
    const rbacCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/supplier-returns',
      payload: {
        warehouseId: whId,
        clientId,
        supplierName: 'Blocked',
        lines: [{ productId, locationId: locId, qtyBase: 1, unitCost: 10 }],
      },
    });
    expect(rbacCreate.statusCode).toBe(403);
    currentRoles = origRoles;

    hasGlobalAccess = false;
    currentWarehouseAccess = [whId];
    const crossWh = await app.inject({
      method: 'GET',
      url: `/api/v1/supplier-returns?warehouseId=${whOtherId}`,
    });
    expect(crossWh.statusCode).toBe(403);
    hasGlobalAccess = true;
  });
});
