import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { createPool, type DbPool } from '../src/db/connection.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('P3 inventory & count governance remediation tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const adminId = randomUUID();
  const supId = randomUUID();
  const pickId = randomUUID();
  const warehouseId = randomUUID();
  const zoneId = randomUUID();
  const binId = randomUUID();
  const clientId = randomUUID();
  const unitProdId = randomUUID();
  const batchProdId = randomUUID();

  const H = (userId: string, role: string) => ({
    'x-actor-id': userId,
    'x-actor-role': role,
  });

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! } as AppConfig)!;
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: process.env.DATABASE_URL! } as AppConfig,
      pool,
      testPrincipalResolver: async (req) => {
        const userId = (req.headers['x-actor-id'] as string) ?? adminId;
        const role = (req.headers['x-actor-role'] as string) ?? 'warehouse_admin';
        req.principal = {
          userId,
          roles: [role as 'warehouse_admin' | 'operations_supervisor' | 'picking_operator'],
          hasGlobalWarehouseAccess: role === 'warehouse_admin',
          warehouseIds: [warehouseId],
        };
      },
    });
    await app.ready();

    const sfx = `P3R${randomUUID().slice(0, 6)}`;
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $4, 'x', 'P3 Admin'), ($2, $5, 'x', 'P3 Sup'), ($3, $6, 'x', 'P3 Pick')`,
      [adminId, supId, pickId, `${sfx}-a@qa.local`, `${sfx}-s@qa.local`, `${sfx}-p@qa.local`],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'P3 Reg WH', 'fulfillment', 'active', '["mon"]'::jsonb, 'QA', 'Harda', 'MP', '000000')`,
      [warehouseId, sfx],
    );
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
       VALUES ($1, $2, 'ZP3R', 'Z', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneId, warehouseId],
    );
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status)
       VALUES ($1, $2, $3, $4, $4, $4, 'floor_bay', true, true, true, 'active')`,
      [binId, warehouseId, zoneId, `B-${sfx}`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'P3 Client', 'P3 Client', 'active', 'p3@qa.local', 'QA', 'INR')`,
      [clientId, sfx],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES ($1, $2, $3, true)`,
      [randomUUID(), clientId, warehouseId],
    );
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, track_batch, status) VALUES
       ($1, $3, $4, 'P3 Unit SKU', 'unit', false, 'active'),
       ($2, $3, $5, 'P3 Batch SKU', 'unit', true, 'active')`,
      [unitProdId, batchProdId, clientId, `U-${sfx}`, `B-${sfx}`],
    );

    const seedAdj = async (productId: string, qty: number, batchNumber?: string) => {
      const reqRes = await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/adjustments',
        headers: H(adminId, 'warehouse_admin'),
        payload: {
          warehouseId,
          clientId,
          productId,
          locationId: binId,
          stockState: 'available',
          direction: 'increase',
          qtyBase: qty,
          ...(batchNumber ? { batchNumber } : {}),
          reasonCode: 'audit_correction',
          reasonNotes: 'seed stock',
          idempotencyKey: `p3r-${randomUUID()}`,
        },
      });
      expect(reqRes.statusCode, reqRes.body).toBe(201);
      const appRes = await app.inject({
        method: 'POST',
        url: `/api/v1/inventory/adjustments/${reqRes.json().data.id}/approve`,
        headers: H(supId, 'operations_supervisor'),
        payload: { version: reqRes.json().data.version },
      });
      expect(appRes.statusCode).toBe(200);
    };

    await seedAdj(unitProdId, 20);
    await seedAdj(batchProdId, 4, 'LOT-A');
    await seedAdj(batchProdId, 6, 'LOT-B');
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('P3-02: submitCycleCountLine rejects fractional countedQtyBase for base UOM unit with 422', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/cycle-counts',
      headers: H(adminId, 'warehouse_admin'),
      payload: {
        warehouseId,
        clientId,
        scopeType: 'product',
        productId: unitProdId,
        assignedTo: supId,
        isBlind: false,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const session = createRes.json().data;
    const startRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${session.id}/start`,
      headers: H(supId, 'operations_supervisor'),
      payload: { version: session.version },
    });
    expect(startRes.statusCode).toBe(200);

    const submitRes = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/cycle-counts/${session.id}/lines/${session.lines[0].id}/count`,
      headers: H(supId, 'operations_supervisor'),
      payload: { countedQtyBase: 2.5 },
    });
    expect(submitRes.statusCode).toBe(422);
  });

  it('P3-04 & P3-05b: idempotency key mismatch returns 409 and concurrent identical transitions replay 200', async () => {
    const adjKey = `p3r-adj-${randomUUID()}`;
    const adj1 = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/adjustments',
      headers: H(adminId, 'warehouse_admin'),
      payload: {
        warehouseId,
        clientId,
        productId: unitProdId,
        locationId: binId,
        stockState: 'available',
        direction: 'increase',
        qtyBase: 5,
        reasonCode: 'audit_correction',
        reasonNotes: 'first adj',
        idempotencyKey: adjKey,
      },
    });
    expect(adj1.statusCode, adj1.body).toBe(201);

    const adjMismatch = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/adjustments',
      headers: H(adminId, 'warehouse_admin'),
      payload: {
        warehouseId,
        clientId,
        productId: unitProdId,
        locationId: binId,
        stockState: 'available',
        direction: 'decrease',
        qtyBase: 10,
        reasonCode: 'audit_correction',
        reasonNotes: 'mismatch',
        idempotencyKey: adjKey,
      },
    });
    expect(adjMismatch.statusCode).toBe(409);

    const trKey = `p3r-tr-${randomUUID()}`;
    const trMismatch1 = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/state-transitions',
      headers: H(adminId, 'warehouse_admin'),
      payload: {
        warehouseId,
        clientId,
        productId: unitProdId,
        locationId: binId,
        fromState: 'available',
        toState: 'quarantined',
        qtyBase: 1,
        reasonCode: 'quality_hold',
        reasonNotes: 'transition one',
        idempotencyKey: trKey,
      },
    });
    expect(trMismatch1.statusCode).toBe(200);

    const trMismatch2 = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/state-transitions',
      headers: H(adminId, 'warehouse_admin'),
      payload: {
        warehouseId,
        clientId,
        productId: unitProdId,
        locationId: binId,
        fromState: 'available',
        toState: 'quarantined',
        qtyBase: 4,
        reasonCode: 'quality_hold',
        reasonNotes: 'transition two',
        idempotencyKey: trKey,
      },
    });
    expect(trMismatch2.statusCode).toBe(409);

    const sharedTrKey = `p3r-conc-${randomUUID()}`;
    const concResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        app.inject({
          method: 'POST',
          url: '/api/v1/inventory/state-transitions',
          headers: H(adminId, 'warehouse_admin'),
          payload: {
            warehouseId,
            clientId,
            productId: unitProdId,
            locationId: binId,
            fromState: 'available',
            toState: 'quarantined',
            qtyBase: 2,
            reasonCode: 'quality_hold',
            reasonNotes: 'concurrent transition',
            idempotencyKey: sharedTrKey,
          },
        }),
      ),
    );
    expect(concResults.every((r) => r.statusCode === 200)).toBe(true);
    expect(new Set(concResults.map((r) => r.json().data.transferGroupId)).size).toBe(1);
  });

  it('P3-06 & P3-08: dual-blind hides counterOneQtyBase while awaiting_second_count and trigger preserves batch lines', async () => {
    const trigRes = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/triggers/fire',
      headers: H(adminId, 'warehouse_admin'),
      payload: {
        warehouseId,
        triggerType: 'pick_discrepancy',
        productId: batchProdId,
        locationId: binId,
      },
    });
    expect(trigRes.statusCode, trigRes.body).toBe(201);
    const sessionId = trigRes.json().data.cycleCountSessionId as string;

    const sessRes = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/cycle-counts/${sessionId}`,
      headers: H(adminId, 'warehouse_admin'),
    });
    expect(sessRes.statusCode).toBe(200);
    const lines = sessRes.json().data.lines as Array<{ id: string; batchNumber: string | null }>;
    expect(lines.map((l) => l.batchNumber).sort()).toEqual(['LOT-A', 'LOT-B']);

    const dualRes = await app.inject({
      method: 'POST',
      url: '/api/v1/count-governance/dual-verifications',
      headers: H(supId, 'operations_supervisor'),
      payload: {
        warehouseId,
        sessionId,
        cycleCountLineId: lines[0]!.id,
        countedQtyBase: 4,
      },
    });
    expect(dualRes.statusCode).toBe(201);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/count-governance/dual-verifications?warehouseId=${warehouseId}`,
      headers: H(pickId, 'picking_operator'),
    });
    expect(listRes.statusCode).toBe(200);
    const row = (listRes.json().data as Array<{ id: string; counterOneQtyBase: number | null }>).find(
      (x) => x.id === dualRes.json().data.id,
    );
    expect(row?.counterOneQtyBase).toBeNull();
  });
});
