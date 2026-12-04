import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { createPool, type DbPool } from '../src/db/connection.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('P4 inbound receiving & inboundOps remediation tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const adminId = randomUUID();
  const rcvId = randomUUID();
  const mgrId = randomUUID();
  const whA = randomUUID();
  const whB = randomUUID();
  const zoneA = randomUUID();
  const zoneB = randomUUID();
  const dockA = randomUUID();
  const dockB = randomUUID();
  const clientId = randomUUID();
  let stdProdId = '';
  let serProdId = '';
  let expProdId = '';

  const H = (userId: string, role: string, global = false) => ({
    'x-actor-id': userId,
    'x-actor-role': role,
    'x-actor-global': String(global),
  });

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! } as AppConfig)!;
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: process.env.DATABASE_URL! } as AppConfig,
      pool,
      testPrincipalResolver: async (req) => {
        const userId = (req.headers['x-actor-id'] as string) ?? adminId;
        const role = (req.headers['x-actor-role'] as string) ?? 'warehouse_admin';
        const global = req.headers['x-actor-global'] === 'true' || role === 'warehouse_admin';
        req.principal = {
          userId,
          roles: [role as 'warehouse_admin' | 'warehouse_manager' | 'receiving_operator'],
          hasGlobalWarehouseAccess: global,
          warehouseIds: [whA],
        };
      },
    });
    await app.ready();

    const sfx = `P4R${randomUUID().slice(0, 6)}`;
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name) VALUES
       ($1, $4, 'x', 'P4 Admin'), ($2, $5, 'x', 'P4 Rcv'), ($3, $6, 'x', 'P4 Mgr')`,
      [adminId, rcvId, mgrId, `${sfx}-a@qa.local`, `${sfx}-r@qa.local`, `${sfx}-m@qa.local`],
    );
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, working_days, address_line1, city, state, postal_code) VALUES
       ($1, $3, 'P4 WH A', 'fulfillment', 'active', '["mon"]'::jsonb, 'QA', 'Harda', 'MP', '000000'),
       ($2, $4, 'P4 WH B', 'fulfillment', 'active', '["mon"]'::jsonb, 'QA', 'Harda', 'MP', '000000')`,
      [whA, whB, `${sfx}A`, `${sfx}B`],
    );
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status) VALUES
       ($1, $3, 'ZP4A', 'ZA', 'ambient', 'non_hazardous', 'shared', 'active'),
       ($2, $4, 'ZP4B', 'ZB', 'ambient', 'non_hazardous', 'shared', 'active')`,
      [zoneA, zoneB, whA, whB],
    );
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, is_leaf_storable, is_receiving_eligible, is_picking_eligible, status) VALUES
       ($1, $3, $5, $7, $7, $7, 'floor_bay', true, true, false, 'active'),
       ($2, $4, $6, $8, $8, $8, 'floor_bay', true, true, false, 'active')`,
      [dockA, dockB, whA, whB, zoneA, zoneB, `D-${sfx}A`, `D-${sfx}B`],
    );
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'P4 Client', 'P4 Client', 'active', 'p4@qa.local', 'QA', 'INR')`,
      [clientId, sfx],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active) VALUES
       ($1, $3, $4, true), ($2, $3, $5, true)`,
      [randomUUID(), randomUUID(), clientId, whA, whB],
    );
    const mkProd = async (skuCode: string, extra: Record<string, unknown> = {}) => {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: H(adminId, 'warehouse_admin', true),
        payload: { clientId, skuCode, name: skuCode, baseUom: 'unit', status: 'active', ...extra },
      });
      expect(r.statusCode, r.body).toBe(201);
      return r.json().data.id as string;
    };
    stdProdId = await mkProd(`STD-${sfx}`);
    serProdId = await mkProd(`SER-${sfx}`, { trackSerial: true });
    expProdId = await mkProd(`EXP-${sfx}`, { trackExpiry: true });
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  async function createArrivedInbound(warehouseId: string, productId: string, expectedQty = 10) {
    const c = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound',
      headers: H(adminId, 'warehouse_admin', true),
      payload: {
        warehouseId,
        clientId,
        referenceType: 'PO',
        referenceNumber: `PO-${randomUUID().slice(0, 8)}`,
        lines: [{ productId, expectedQty, expectedUomCode: 'unit' }],
      },
    });
    expect(c.statusCode, c.body).toBe(201);
    const order = c.json().data;
    const rel = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${order.id}/release`,
      headers: H(adminId, 'warehouse_admin', true),
      payload: { version: order.version },
    });
    expect(rel.statusCode).toBe(200);
    const arr = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound/${order.id}/check-in`,
      headers: H(adminId, 'warehouse_admin', true),
      payload: { version: rel.json().data.version },
    });
    expect(arr.statusCode).toBe(200);
    return { order: arr.json().data, lineId: order.lines[0].id as string };
  }

  it('P4-01 & P4-05: concurrent startReceivingSession succeeds and generated numbers do not collide', async () => {
    const { order } = await createArrivedInbound(whA, stdProdId, 10);
    const start = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/receipts',
        headers: H(rcvId, 'receiving_operator'),
        payload: { warehouseId: whA, clientId, inboundOrderId: order.id, receivingLocationId: dockA },
      });
    const [r1, r2] = await Promise.all([start(), start()]);
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(201);
    expect(r1.json().data.grnNumber).not.toBe(r2.json().data.grnNumber);
  });

  it('P4-02 & P4-06: cancelReceipt reverts inbound line qty and counter cannot self-approve discrepancy', async () => {
    const { order, lineId } = await createArrivedInbound(whA, stdProdId, 10);
    const r1 = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: H(rcvId, 'receiving_operator'),
      payload: { warehouseId: whA, clientId, inboundOrderId: order.id, receivingLocationId: dockA },
    });
    expect(r1.statusCode).toBe(201);
    const rec1 = r1.json().data;

    // Manager records overage line (discrepancy created_by = mgrId)
    const lineRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec1.id}/lines`,
      headers: H(mgrId, 'warehouse_manager'),
      payload: {
        inboundLineId: lineId,
        productId: stdProdId,
        countedUomCode: 'unit',
        countedQty: 12,
        acceptedQty: 12,
        expectedReceiptVersion: rec1.version,
      },
    });
    expect(lineRes.statusCode).toBe(201);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/receipts/${rec1.id}`,
      headers: H(adminId, 'warehouse_admin', true),
    });
    const discId = detail.json().data.discrepancies[0].id as string;

    // Counter (mgrId) cannot approve their own discrepancy or complete the receipt
    const selfRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec1.id}/discrepancies/${discId}/resolve`,
      headers: H(mgrId, 'warehouse_manager'),
      payload: { resolutionStatus: 'approved', resolutionNotes: 'self approve' },
    });
    expect(selfRes.statusCode).toBe(403);

    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${rec1.id}/cancel`,
      headers: H(adminId, 'warehouse_admin', true),
      payload: { version: detail.json().data.version, reason: 'QA cancel test' },
    });
    expect(cancelRes.statusCode).toBe(200);

    const ibCheck = await pool.query<{ received_accepted_base_qty: string; line_status: string }>(
      `SELECT received_accepted_base_qty::text, line_status FROM inbound_lines WHERE id = $1`,
      [lineId],
    );
    expect(Number(ibCheck.rows[0]!.received_accepted_base_qty)).toBe(0);
    expect(ibCheck.rows[0]!.line_status).toBe('open');
  });

  it('P4-03 & P4-04: serial tracking sum mismatch and omitted expiry tracking return 422', async () => {
    const serIb = await createArrivedInbound(whA, serProdId, 5);
    const recSer = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: H(rcvId, 'receiving_operator'),
      payload: { warehouseId: whA, clientId, inboundOrderId: serIb.order.id, receivingLocationId: dockA },
    });
    const rSer = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${recSer.json().data.id}/lines`,
      headers: H(rcvId, 'receiving_operator'),
      payload: {
        inboundLineId: serIb.lineId,
        productId: serProdId,
        countedUomCode: 'unit',
        countedQty: 5,
        acceptedQty: 5,
        expectedReceiptVersion: recSer.json().data.version,
        tracking: [{ serialNumber: `SN-${randomUUID().slice(0, 6)}`, qtyBase: 1 }],
      },
    });
    expect(rSer.statusCode).toBe(422);

    const expIb = await createArrivedInbound(whA, expProdId, 3);
    const recExp = await app.inject({
      method: 'POST',
      url: '/api/v1/receipts',
      headers: H(rcvId, 'receiving_operator'),
      payload: { warehouseId: whA, clientId, inboundOrderId: expIb.order.id, receivingLocationId: dockA },
    });
    const rExp = await app.inject({
      method: 'POST',
      url: `/api/v1/receipts/${recExp.json().data.id}/lines`,
      headers: H(rcvId, 'receiving_operator'),
      payload: {
        inboundLineId: expIb.lineId,
        productId: expProdId,
        countedUomCode: 'unit',
        countedQty: 3,
        acceptedQty: 3,
        expectedReceiptVersion: recExp.json().data.version,
      },
    });
    expect(rExp.statusCode).toBe(422);
  });

  it('P4-07 & P4-08: QC decision is final (409) and container rejects cross-warehouse inbound orders (400)', async () => {
    const ibB = await createArrivedInbound(whB, stdProdId, 2);
    const crossContainer = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound-ops/containers',
      headers: H(adminId, 'warehouse_admin', true),
      payload: {
        warehouseId: whA,
        containerNumber: `CONT-${randomUUID().slice(0, 6)}`,
        inboundOrderIds: [ibB.order.id],
      },
    });
    expect(crossContainer.statusCode).toBe(400);

    const qcCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/inbound-ops/qc',
      headers: H(rcvId, 'receiving_operator'),
      payload: {
        warehouseId: whA,
        productId: stdProdId,
        inspectionType: 'visual',
        inspectedQtyBase: 5,
        rejectedQtyBase: 5,
        outcome: 'rejected',
      },
    });
    expect(qcCreate.statusCode, qcCreate.body).toBe(201);
    const qcId = qcCreate.json().data.id as string;

    const d1 = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound-ops/qc/${qcId}/decide`,
      headers: H(mgrId, 'warehouse_manager'),
      payload: { decision: 'approved' },
    });
    expect(d1.statusCode).toBe(200);

    const d2 = await app.inject({
      method: 'POST',
      url: `/api/v1/inbound-ops/qc/${qcId}/decide`,
      headers: H(mgrId, 'warehouse_manager'),
      payload: { decision: 'rejected' },
    });
    expect(d2.statusCode).toBe(409);
  });
});
