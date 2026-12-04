import type { Role } from '@ops/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('WMS-DAMAGE01: Damage & Disposition Management Live PostgreSQL Integration Tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminUserId: string;
  let managerUserId: string;
  let inspectorUserId: string;
  let operatorUserId: string;
  let viewerUserId: string;
  let warehouseId: string;
  let otherWarehouseId: string;
  let clientId: string;
  let productId: string;
  let sourceLocId: string;
  let reworkLocId: string;

  const suffix = String(Date.now()).slice(-6);

  const resolver: TestPrincipalResolver = async (req) => {
    const actorId = (req.headers['x-actor-id'] as string | undefined) ?? adminUserId;
    const actorRole = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    const global = req.headers['x-global-warehouse-access'] !== 'false';
    const whHeader = req.headers['x-warehouse-ids'] as string | undefined;
    req.principal = {
      userId: actorId,
      roles: [actorRole as Role],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whHeader ? whHeader.split(',') : [warehouseId],
    };
  };

  beforeAll(async () => {
    pool = createPool({
      DATABASE_URL: DATABASE_URL!,
      NODE_ENV: 'test',
    });
    await runMigrations(pool);

    adminUserId = randomUUID();
    managerUserId = randomUUID();
    inspectorUserId = randomUUID();
    operatorUserId = randomUUID();
    viewerUserId = randomUUID();
    warehouseId = randomUUID();
    otherWarehouseId = randomUUID();
    clientId = randomUUID();
    productId = randomUUID();
    sourceLocId = randomUUID();
    reworkLocId = randomUUID();

    // 1. Warehouses
    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code, country, dock_count)
       VALUES 
         ($1, $2, $3, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Damage Way', 'City', 'State', '123456', 'IN', 4),
         ($4, $5, $6, 'distribution_center', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '200 Other Way', 'City', 'State', '123456', 'IN', 4)
       ON CONFLICT (id) DO NOTHING`,
      [
        warehouseId, `WH-DMG-${suffix}`, `Warehouse Damage ${suffix}`,
        otherWarehouseId, `WH-DMG2-${suffix}`, `Warehouse Damage 2 ${suffix}`,
      ],
    );

    // 2. Users
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES 
         ($1, $2, 'hash', 'Damage Admin', true, true),
         ($3, $4, 'hash', 'Damage Manager', true, false),
         ($5, $6, 'hash', 'Damage Inspector', true, false),
         ($7, $8, 'hash', 'Damage Operator', true, false),
         ($9, $10, 'hash', 'Damage Viewer', true, false)
       ON CONFLICT (id) DO NOTHING`,
      [
        adminUserId, `dmg-admin-${suffix}@test.com`,
        managerUserId, `dmg-mgr-${suffix}@test.com`,
        inspectorUserId, `dmg-insp-${suffix}@test.com`,
        operatorUserId, `dmg-op-${suffix}@test.com`,
        viewerUserId, `dmg-view-${suffix}@test.com`,
      ],
    );

    // 3. User Roles
    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES 
         ($1, 'warehouse_admin'),
         ($2, 'warehouse_manager'),
         ($3, 'operations_supervisor'),
         ($4, 'inventory_controller'),
         ($5, 'viewer')
       ON CONFLICT DO NOTHING`,
      [adminUserId, managerUserId, inspectorUserId, operatorUserId, viewerUserId],
    );

    // 4. Warehouse Scopes
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id)
       VALUES ($1, $2), ($3, $4), ($5, $6), ($7, $8)
       ON CONFLICT DO NOTHING`,
      [
        managerUserId, warehouseId,
        inspectorUserId, warehouseId,
        operatorUserId, warehouseId,
        viewerUserId, warehouseId,
      ],
    );

    // 5. Client & Allocation
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status, currency)
       VALUES ($1, $2, $3, $4, 'billing@test.com', '123 Billing Way', 'active', 'USD')
       ON CONFLICT (id) DO NOTHING`,
      [clientId, `CL-DMG-${suffix}`, `Damage Client Legal ${suffix}`, `Damage Client ${suffix}`],
    );

    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active)
       VALUES ($1, $2, $3, true)
       ON CONFLICT (client_id, warehouse_id) DO NOTHING`,
      [randomUUID(), clientId, warehouseId],
    );

    // 6. Product
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, $4, 'unit', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [productId, clientId, `SKU-DMG-${suffix}`, `Damage Test Item ${suffix}`],
    );

    // 7. Zone & Locations (WH-01)
    const zoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, status)
       VALUES ($1, $2, $3, $4, 'ambient', 'non_hazardous', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [zoneId, warehouseId, `ZN-DMG-${suffix}`, `Zone DMG ${suffix}`],
    );

    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type, status)
       VALUES 
         ($1, $2, $3, $4, $4, $5, 'bin', 'storage', 'active'),
         ($6, $2, $3, $7, $7, $8, 'bin', 'storage', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [
        sourceLocId, warehouseId, zoneId, `BIN-DMG-SRC-${suffix}`, `LOC:SRC:${suffix}`,
        reworkLocId, `BIN-DMG-REW-${suffix}`, `LOC:REW:${suffix}`,
      ],
    );

    // 8. Seed initial available inventory balance (50 units)
    const initialBalanceId = randomUUID();
    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id,
         base_uom, stock_state, on_hand_qty_base, reserved_qty_base,
         first_received_at, last_movement_at, version
       ) VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 50, 0, NOW(), NOW(), 1)
       ON CONFLICT (id) DO NOTHING`,
      [initialBalanceId, warehouseId, clientId, productId, sourceLocId],
    );

    app = await buildApp({
      config: { DATABASE_URL, NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: resolver,
    });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  describe('Damage Incident Lifecycle', () => {
    let incidentId: string;
    let incidentVersion: number;

    it('1. GET /api/v1/damage/summary — returns initial zero/summary metrics', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/damage/summary?warehouseId=${warehouseId}`,
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.success).toBe(true);
      expect(json.data).toBeDefined();
      expect(typeof json.data.totalIncidents).toBe('number');
      expect(typeof json.data.totalQuarantinedQty).toBe('number');
    });

    it('2. POST /api/v1/damage/incidents — reports damage and isolates stock into quarantine via authoritative ledger', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/damage/incidents',
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'inventory_controller',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          warehouseId,
          clientId,
          productId,
          locationId: sourceLocId,
          sourceWorkflow: 'storage',
          damageCategory: 'packaging_crush',
          damageSeverity: 'moderate',
          qtyDamagedBase: 10,
          reasonDescription: 'Forklift crushed outer carton during storage reorganization.',
          estimatedLossAmount: 150.0,
          evidence: [
            {
              evidenceType: 'photo',
              fileName: 'damaged_carton.jpg',
              fileUrl: 'https://storage.ops.internal/damage/damaged_carton.jpg',
              mimeType: 'image/jpeg',
              fileSizeBytes: 204850,
              caption: 'Visible crushed corner on outer carton',
            },
          ],
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      expect(json.success).toBe(true);
      expect(json.data.incidentNumber).toMatch(/^INC-/);
      expect(json.data.status).toBe('reported');
      expect(json.data.qtyDamagedBase).toBe(10);
      expect(json.data.quarantineLedgerEntryId).toBeDefined();
      expect(json.data.evidence).toHaveLength(1);

      incidentId = json.data.id;
      incidentVersion = json.data.version;

      // Authoritative Ledger Verification in PostgreSQL:
      // Available balance should now be 50 - 10 = 40
      const availBalRes = await pool.query(
        `SELECT on_hand_qty_base FROM inventory_balances
         WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'available'`,
        [warehouseId, productId, sourceLocId],
      );
      expect(Number(availBalRes.rows[0].on_hand_qty_base)).toBe(40);

      // Quarantined balance should now be 10
      const quarBalRes = await pool.query(
        `SELECT on_hand_qty_base FROM inventory_balances
         WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'quarantined'`,
        [warehouseId, productId, sourceLocId],
      );
      expect(Number(quarBalRes.rows[0].on_hand_qty_base)).toBe(10);

      // Ledger entries should have both state_transfer_out and state_transfer_in
      const ledgerRes = await pool.query(
        `SELECT movement_type, qty_delta_base, stock_state, source_module, source_entity_id
         FROM inventory_ledger_entries
         WHERE source_entity_id = $1
         ORDER BY created_at ASC`,
        [incidentId],
      );
      expect(ledgerRes.rows).toHaveLength(2);
      expect(ledgerRes.rows[0].movement_type).toBe('state_transfer_out');
      expect(ledgerRes.rows[0].stock_state).toBe('available');
      expect(Number(ledgerRes.rows[0].qty_delta_base)).toBe(-10);

      expect(ledgerRes.rows[1].movement_type).toBe('state_transfer_in');
      expect(ledgerRes.rows[1].stock_state).toBe('quarantined');
      expect(Number(ledgerRes.rows[1].qty_delta_base)).toBe(10);
    });

    it('3. POST /api/v1/damage/incidents — rejects reporting when available balance is insufficient', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/damage/incidents',
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'inventory_controller',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          warehouseId,
          clientId,
          productId,
          locationId: sourceLocId,
          sourceWorkflow: 'storage',
          damageCategory: 'packaging_crush',
          damageSeverity: 'severe',
          qtyDamagedBase: 100, // Only 40 available!
          reasonDescription: 'Attempting to report more than available stock',
        },
      });

      expect(res.statusCode).toBe(400);
      const json = res.json();
      expect(json.success).toBe(false);
      expect(json.error.message).toContain('Insufficient available inventory balance');
    });

    it('4. POST /api/v1/damage/incidents/:id/inspect — performs quality inspection and grading', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${incidentId}/inspect`,
        headers: {
          'x-actor-id': inspectorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          conditionGrade: 'grade_b_reworkable',
          recommendedDisposition: 'return_to_stock',
          inspectionNotes: 'Inner goods intact. Carton re-taped and inspected. Recommended for restock.',
          version: incidentVersion,
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.success).toBe(true);
      expect(json.data.status).toBe('pending_approval');
      expect(json.data.conditionGrade).toBe('grade_b_reworkable');
      expect(json.data.recommendedDisposition).toBe('return_to_stock');
      expect(json.data.inspectedBy).toBe(inspectorUserId);

      incidentVersion = json.data.version;
    });

    it('5. POST /api/v1/damage/incidents/:id/approve — STRICT NON-SELF APPROVAL ENFORCEMENT rejects reporter', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${incidentId}/approve`,
        headers: {
          'x-actor-id': operatorUserId, // Operator was the reporter!
          'x-actor-role': 'warehouse_manager',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          decision: 'approved',
          approvedDisposition: 'return_to_stock',
          approvalNotes: 'Trying to self-approve my own report',
          version: incidentVersion,
        },
      });

      expect(res.statusCode).toBe(403);
      const json = res.json();
      expect(json.success).toBe(false);
      expect(json.error.code).toBe('PERMISSION_DENIED');
      expect(json.error.message).toContain('Self-approval of damage disposition is not permitted');
    });

    it('6. POST /api/v1/damage/incidents/:id/approve — STRICT NON-SELF APPROVAL ENFORCEMENT rejects inspector', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${incidentId}/approve`,
        headers: {
          'x-actor-id': inspectorUserId, // Inspector performed inspection!
          'x-actor-role': 'warehouse_manager',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          decision: 'approved',
          approvedDisposition: 'return_to_stock',
          approvalNotes: 'Trying to approve what I inspected',
          version: incidentVersion,
        },
      });

      expect(res.statusCode).toBe(403);
      const json = res.json();
      expect(json.success).toBe(false);
      expect(json.error.code).toBe('PERMISSION_DENIED');
      expect(json.error.message).toContain('Self-approval of damage disposition is not permitted');
    });

    it('7. POST /api/v1/damage/incidents/:id/approve — optimistic locking conflict check', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${incidentId}/approve`,
        headers: {
          'x-actor-id': managerUserId,
          'x-actor-role': 'warehouse_manager',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          decision: 'approved',
          approvedDisposition: 'return_to_stock',
          approvalNotes: 'Valid approval with stale version',
          version: incidentVersion - 1, // Stale version
        },
      });

      expect(res.statusCode).toBe(409);
      const json = res.json();
      expect(json.success).toBe(false);
      expect(json.error.code).toBe('CONFLICT');
    });

    it('8. POST /api/v1/damage/incidents/:id/approve — distinct manager approves disposition', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${incidentId}/approve`,
        headers: {
          'x-actor-id': managerUserId, // Independent manager!
          'x-actor-role': 'warehouse_manager',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          decision: 'approved',
          approvedDisposition: 'return_to_stock',
          approvalNotes: 'Verified QA assessment. Restock approved.',
          version: incidentVersion,
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.success).toBe(true);
      expect(json.data.status).toBe('approved');
      expect(json.data.approvedBy).toBe(managerUserId);
      expect(json.data.approvedDisposition).toBe('return_to_stock');

      incidentVersion = json.data.version;
    });

    it('9. POST /api/v1/damage/incidents/:id/execute — executes restock disposition and returns stock to available', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${incidentId}/execute`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'inventory_controller',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          version: incidentVersion,
          dispositionNotes: 'Restocked items returned to primary picking location.',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.success).toBe(true);
      expect(json.data.status).toBe('dispositioned');
      expect(json.data.dispositionedBy).toBe(operatorUserId);
      expect(json.data.qtyDispositionedBase).toBe(10);
      expect(json.data.dispositionLedgerEntryId).toBeDefined();

      // PostgreSQL Balance Verification:
      // Quarantined balance should be reduced from 10 to 0
      const quarBalRes = await pool.query(
        `SELECT on_hand_qty_base FROM inventory_balances
         WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'quarantined'`,
        [warehouseId, productId, sourceLocId],
      );
      expect(Number(quarBalRes.rows[0].on_hand_qty_base)).toBe(0);

      // Available balance should be restored to 40 + 10 = 50
      const availBalRes = await pool.query(
        `SELECT on_hand_qty_base FROM inventory_balances
         WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'available'`,
        [warehouseId, productId, sourceLocId],
      );
      expect(Number(availBalRes.rows[0].on_hand_qty_base)).toBe(50);
    });

    it('10. GET /api/v1/damage/incidents/:id — returns full detail with timeline and evidence', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/damage/incidents/${incidentId}`,
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.success).toBe(true);
      expect(json.data.id).toBe(incidentId);
      expect(json.data.timeline.length).toBeGreaterThanOrEqual(4); // reported, inspected, approved, executed
      expect(json.data.evidence).toHaveLength(1);
    });
  });

  describe('Scrap Disposition Workflow', () => {
    let scrapIncidentId: string;
    let scrapVersion: number;

    it('1. Reports severe damage incident (5 units)', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/damage/incidents',
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'inventory_controller',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          warehouseId,
          clientId,
          productId,
          locationId: sourceLocId,
          sourceWorkflow: 'receiving',
          damageCategory: 'water_environmental',
          damageSeverity: 'total_loss',
          qtyDamagedBase: 5,
          reasonDescription: 'Severe liquid damage, contaminated beyond repair',
          estimatedLossAmount: 75.0,
        },
      });

      expect(res.statusCode).toBe(201);
      const json = res.json();
      scrapIncidentId = json.data.id;
      scrapVersion = json.data.version;
    });

    it('2. Quality inspector recommends scrap/dispose', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${scrapIncidentId}/inspect`,
        headers: {
          'x-actor-id': inspectorUserId,
          'x-actor-role': 'operations_supervisor',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          conditionGrade: 'grade_d_scrap',
          recommendedDisposition: 'scrap_dispose',
          inspectionNotes: 'Total loss due to chemical contamination. Condemned for immediate scrap.',
          version: scrapVersion,
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      scrapVersion = json.data.version;
    });

    it('3. Independent manager approves scrap disposition', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${scrapIncidentId}/approve`,
        headers: {
          'x-actor-id': managerUserId,
          'x-actor-role': 'warehouse_manager',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          decision: 'approved',
          approvedDisposition: 'scrap_dispose',
          approvalNotes: 'Concur with inspection. Write-off and discard.',
          version: scrapVersion,
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      scrapVersion = json.data.version;
    });

    it('4. Executes scrap disposition — permanent decrement via adjustment_out ledger', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${scrapIncidentId}/execute`,
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'inventory_controller',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          version: scrapVersion,
          dispositionNotes: 'Disposed of in designated chemical waste bin.',
        },
      });

      expect(res.statusCode).toBe(200);
      const json = res.json();
      expect(json.data.status).toBe('dispositioned');

      // Verify PostgreSQL ledger recorded adjustment_out with reason damaged_writeoff
      const ledgerRes = await pool.query(
        `SELECT movement_type, qty_delta_base, reason_code, source_module
         FROM inventory_ledger_entries
         WHERE id = $1`,
        [json.data.dispositionLedgerEntryId],
      );
      expect(ledgerRes.rows).toHaveLength(1);
      expect(ledgerRes.rows[0].movement_type).toBe('adjustment_out');
      expect(Number(ledgerRes.rows[0].qty_delta_base)).toBe(-5);
      expect(ledgerRes.rows[0].reason_code).toBe('damaged_writeoff');
      expect(ledgerRes.rows[0].source_module).toBe('WH-DAMAGE');
    });
  });

  describe('Incident Cancellation & Rollback', () => {
    let cancelIncidentId: string;
    let cancelVersion: number;

    it('1. Reports accidental damage incident (4 units) and cancels it to rollback stock', async () => {
      // Available was 45 (50 - 5 scrapped), report 4
      const reportRes = await app.inject({
        method: 'POST',
        url: '/api/v1/damage/incidents',
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'inventory_controller',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          warehouseId,
          clientId,
          productId,
          locationId: sourceLocId,
          sourceWorkflow: 'internal_movement',
          damageCategory: 'packaging_crush',
          damageSeverity: 'minor',
          qtyDamagedBase: 4,
          reasonDescription: 'Reported in error — carton was merely taped incorrectly.',
        },
      });

      expect(reportRes.statusCode).toBe(201);
      cancelIncidentId = reportRes.json().data.id;
      cancelVersion = reportRes.json().data.version;

      // Now cancel the incident
      const cancelRes = await app.inject({
        method: 'POST',
        url: `/api/v1/damage/incidents/${cancelIncidentId}/cancel`,
        headers: {
          'x-actor-id': managerUserId,
          'x-actor-role': 'warehouse_manager',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          notes: 'False alarm. Packaging inspected and confirmed undamaged.',
          version: cancelVersion,
        },
      });

      expect(cancelRes.statusCode).toBe(200);
      const json = cancelRes.json();
      expect(json.data.status).toBe('cancelled');

      // Verify available balance rolled back to 45
      const availBalRes = await pool.query(
        `SELECT on_hand_qty_base FROM inventory_balances
         WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'available'`,
        [warehouseId, productId, sourceLocId],
      );
      expect(Number(availBalRes.rows[0].on_hand_qty_base)).toBe(45);
    });
  });

  describe('Warehouse Scoping and Role Gating', () => {
    it('1. Rejects report from user without access to warehouse', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/damage/incidents',
        headers: {
          'x-actor-id': operatorUserId,
          'x-actor-role': 'inventory_controller',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': otherWarehouseId, // Restricted to other warehouse!
        },
        payload: {
          warehouseId,
          clientId,
          productId,
          locationId: sourceLocId,
          sourceWorkflow: 'storage',
          damageCategory: 'packaging_crush',
          damageSeverity: 'minor',
          qtyDamagedBase: 1,
          reasonDescription: 'Should be denied',
        },
      });

      expect(res.statusCode).toBe(403);
      const json = res.json();
      expect(json.error.code).toBe('PERMISSION_DENIED');
    });

    it('2. Rejects report from viewer role', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/damage/incidents',
        headers: {
          'x-actor-id': viewerUserId,
          'x-actor-role': 'viewer',
          'x-global-warehouse-access': 'false',
          'x-warehouse-ids': warehouseId,
        },
        payload: {
          warehouseId,
          clientId,
          productId,
          locationId: sourceLocId,
          sourceWorkflow: 'storage',
          damageCategory: 'packaging_crush',
          damageSeverity: 'minor',
          qtyDamagedBase: 1,
          reasonDescription: 'Should be denied',
        },
      });

      expect(res.statusCode).toBe(403);
      const json = res.json();
      expect(json.error.code).toBe('PERMISSION_DENIED');
    });
  });
});
