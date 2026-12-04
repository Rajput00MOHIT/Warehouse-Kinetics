import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../config/env.js';
import { createPool, withTransaction, type DbPool } from './connection.js';
import { hashPassword } from '../modules/auth/password.js';

const QA_IDS = {
  wh1: 'a1000000-0000-4000-8000-000000000001',
  wh2: 'a1000000-0000-4000-8000-000000000002',
  client1: 'c1000000-0000-4000-8000-000000000001',
  client2: 'c1000000-0000-4000-8000-000000000002',
  zoneAmb: 'b1000000-0000-4000-8000-000000000001',
  zoneChl: 'b1000000-0000-4000-8000-000000000002',
  zoneWh2: 'b1000000-0000-4000-8000-000000000003',
  locRecv: 'd1000000-0000-4000-8000-000000000001',
  locPick1: 'd1000000-0000-4000-8000-000000000002',
  locPickChl: 'd1000000-0000-4000-8000-000000000003',
  locStage: 'd1000000-0000-4000-8000-000000000004',
  locQuarantine: 'd1000000-0000-4000-8000-000000000005',
  locDispatch: 'd1000000-0000-4000-8000-000000000006',
  locWh2Pick: 'd1000000-0000-4000-8000-000000000007',
  prodStd: 'e1000000-0000-4000-8000-000000000001',
  prodFragile: 'e1000000-0000-4000-8000-000000000002',
  prodChilled: 'e1000000-0000-4000-8000-000000000003',
  prodSerial: 'e1000000-0000-4000-8000-000000000004',
  prodNoDims: 'e1000000-0000-4000-8000-000000000005',
  inbound1: 'f1000000-0000-4000-8000-000000000001',
  inboundLine1: 'f1000000-0000-4000-8000-000000000002',
  outbound1: 'f2000000-0000-4000-8000-000000000001',
  outboundLine1: 'f2000000-0000-4000-8000-000000000002',
  cartonMedium: 'f3000000-0000-4000-8000-000000000001',
  equipment1: 'f4000000-0000-4000-8000-000000000001',
};

export async function seedQaDatabase(pool: DbPool): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run QA seed in NODE_ENV=production.');
  }
  const qaPassword = process.env.DEV_SEED_PASSWORD ?? 'OpsDev@2026!';
  const adminPasswordHash = await hashPassword(qaPassword);

  await withTransaction(pool, async (tx) => {
    const adminRes = await tx.query<{ id: string }>(
      `SELECT id FROM users WHERE LOWER(email) = LOWER('admin@ops.local') LIMIT 1`,
    );
    let adminId = adminRes.rows[0]?.id;
    if (!adminId) {
      adminId = randomUUID();
      await tx.query(
        `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
         VALUES ($1, 'admin@ops.local', $2, 'Platform Admin', true, true)`,
        [adminId, adminPasswordHash],
      );
    }
    await tx.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_admin') ON CONFLICT (user_id, role) DO NOTHING`,
      [adminId],
    );

    // 1. Warehouses (QA-WH-01 & QA-WH-02)
    await tx.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES
         ($1, 'QA-WH-01', 'QA Primary Fulfillment Center', 'fulfillment', '["mon","tue","wed","thu","fri","sat"]'::jsonb, '100 QA Way', 'Austin', 'TX', '78701', 'UTC', 'active'),
         ($2, 'QA-WH-02', 'QA Secondary Regional Hub', 'distribution', '["mon","tue","wed","thu","fri"]'::jsonb, '200 QA Way', 'Dallas', 'TX', '75201', 'UTC', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [QA_IDS.wh1, QA_IDS.wh2],
    );

    // 2. Clients & Warehouse Allocations
    await tx.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status)
       VALUES
         ($1, 'QA-CLIENT-A', 'QA Alpha Retail LLC', 'QA Alpha Retail', 'billing-alpha@qa.local', '1 Alpha Plaza', 'active'),
         ($2, 'QA-CLIENT-B', 'QA Beta Foods Inc', 'QA Beta Foods', 'billing-beta@qa.local', '2 Beta Blvd', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [QA_IDS.client1, QA_IDS.client2],
    );

    await tx.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id)
       VALUES ($1, $3, $5), ($2, $4, $5), ($6, $3, $7)
       ON CONFLICT DO NOTHING`,
      [randomUUID(), randomUUID(), QA_IDS.client1, QA_IDS.client2, QA_IDS.wh1, randomUUID(), QA_IDS.wh2],
    );

    // 3. Zones with Environmental Profiles
    await tx.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status, env_temp_min_c, env_temp_max_c, env_humidity_min_pct, env_humidity_max_pct, is_food_grade)
       VALUES
         ($1, $4, 'QA-AMB', 'QA Ambient Storage', 'ambient', 'non_hazardous', 'shared', 'active', 15, 28, 30, 65, false),
         ($2, $4, 'QA-CHL', 'QA Chilled Food Zone', 'ambient', 'non_hazardous', 'shared', 'active', 2, 8, 40, 75, true),
         ($3, $5, 'QA-W2-AMB', 'QA WH2 Ambient Zone', 'ambient', 'non_hazardous', 'shared', 'active', 15, 28, 30, 65, false)
       ON CONFLICT (id) DO NOTHING`,
      [QA_IDS.zoneAmb, QA_IDS.zoneChl, QA_IDS.zoneWh2, QA_IDS.wh1, QA_IDS.wh2],
    );

    // 4. Locations with Capacity & Usable Capacity %
    await tx.query(
      `INSERT INTO locations (
         id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type,
         is_leaf_storable, is_receiving_eligible, is_putaway_eligible, is_picking_eligible, is_replenishment_eligible, is_dispatch_eligible,
         capacity_enforcement, usable_capacity_pct, max_volume, volume_unit, max_weight, weight_unit, max_units, unit_of_measure, status
       ) VALUES
         ($1, $8, $10, 'QA-RCV-01', 'BAR-QA-RCV-01', 'QR-QA-RCV-01', 'dock', 'receiving', true, true, false, false, false, false, 'advisory', 90, 10, 'm3', 2000, 'kg', 500, 'unit', 'active'),
         ($2, $8, $10, 'QA-PCK-01', 'BAR-QA-PCK-01', 'QR-QA-PCK-01', 'bin', 'storage', true, false, true, true, true, false, 'strict', 85, 2, 'm3', 300, 'kg', 120, 'unit', 'active'),
         ($3, $8, $11, 'QA-CHL-01', 'BAR-QA-CHL-01', 'QR-QA-CHL-01', 'bin', 'storage', true, false, true, true, true, false, 'strict', 80, 1.5, 'm3', 250, 'kg', 80, 'unit', 'active'),
         ($4, $8, $10, 'QA-STG-01', 'BAR-QA-STG-01', 'QR-QA-STG-01', 'dock', 'staging', true, false, true, true, false, true, 'advisory', 95, 8, 'm3', 1500, 'kg', 400, 'unit', 'active'),
         ($5, $8, $10, 'QA-QRN-01', 'BAR-QA-QRN-01', 'QR-QA-QRN-01', 'bin', 'quarantine', true, false, true, false, false, false, 'advisory', 100, 4, 'm3', 500, 'kg', 200, 'unit', 'active'),
         ($6, $8, $10, 'QA-DSP-01', 'BAR-QA-DSP-01', 'QR-QA-DSP-01', 'dock', 'dispatch', true, false, false, false, false, true, 'none', 100, 12, 'm3', 3000, 'kg', 1000, 'unit', 'active'),
         ($7, $9, $12, 'QA-W2-01', 'BAR-QA-W2-01', 'QR-QA-W2-01', 'bin', 'storage', true, false, true, true, true, false, 'strict', 90, 2, 'm3', 300, 'kg', 100, 'unit', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [
        QA_IDS.locRecv,
        QA_IDS.locPick1,
        QA_IDS.locPickChl,
        QA_IDS.locStage,
        QA_IDS.locQuarantine,
        QA_IDS.locDispatch,
        QA_IDS.locWh2Pick,
        QA_IDS.wh1,
        QA_IDS.wh2,
        QA_IDS.zoneAmb,
        QA_IDS.zoneChl,
        QA_IDS.zoneWh2,
      ],
    );

    // 5. Products (Standard, Fragile, Chilled Food-Grade, Serial-tracked, Missing-dims)
    await tx.query(
      `INSERT INTO products (
         id, client_id, sku_code, name, category, base_uom, status,
         weight_kg, length_cm, width_cm, height_cm,
         is_fragile, is_stackable, allow_rotation, keep_upright, do_not_stack,
         is_temperature_sensitive, storage_temp_min_c, storage_temp_max_c, is_food_grade,
         track_serial, brand
       ) VALUES
         ($1, $6, 'QA-STD-001', 'QA Standard Carton Item', 'General', 'unit', 'active', 2.5, 30, 20, 15, false, true, true, false, false, false, null, null, false, false, 'QA Brand'),
         ($2, $6, 'QA-FRG-002', 'QA Fragile Glassware', 'Fragile', 'unit', 'active', 1.8, 25, 25, 20, true, false, false, true, true, false, null, null, false, false, 'QA Glass'),
         ($3, $7, 'QA-CHL-003', 'QA Chilled Dairy Pack', 'Dairy', 'unit', 'active', 4.0, 40, 30, 20, false, true, true, false, false, true, 2, 8, true, false, 'QA Dairy'),
         ($4, $6, 'QA-SER-004', 'QA High-Value Serial Device', 'Electronics', 'unit', 'active', 1.2, 22, 16, 8, true, true, true, false, false, false, null, null, false, true, 'QA Tech'),
         ($5, $6, 'QA-NODIM-005', 'QA Unmeasured Draft Item', 'Misc', 'unit', 'draft', null, null, null, null, false, true, true, false, false, false, null, null, false, false, null)
       ON CONFLICT (id) DO NOTHING`,
      [
        QA_IDS.prodStd,
        QA_IDS.prodFragile,
        QA_IDS.prodChilled,
        QA_IDS.prodSerial,
        QA_IDS.prodNoDims,
        QA_IDS.client1,
        QA_IDS.client2,
      ],
    );

    // Base UOMs + Barcodes + Packaging Levels
    for (const pid of [
      QA_IDS.prodStd,
      QA_IDS.prodFragile,
      QA_IDS.prodChilled,
      QA_IDS.prodSerial,
      QA_IDS.prodNoDims,
    ]) {
      await tx.query(
        `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
         VALUES ($1, $2, 'unit', 1, true)
         ON CONFLICT DO NOTHING`,
        [randomUUID(), pid],
      );
    }

    await tx.query(
      `INSERT INTO product_barcodes (id, product_id, client_id, uom_code, barcode_value, barcode_type, is_primary)
       VALUES
         ($1, $5, $9, 'unit', '8901000000011', 'EAN13', true),
         ($2, $6, $9, 'unit', '8901000000028', 'EAN13', true),
         ($3, $7, $10, 'unit', '8902000000035', 'EAN13', true),
         ($4, $8, $9, 'unit', '8901000000042', 'EAN13', true)
       ON CONFLICT DO NOTHING`,
      [
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
        QA_IDS.prodStd,
        QA_IDS.prodFragile,
        QA_IDS.prodChilled,
        QA_IDS.prodSerial,
        QA_IDS.client1,
        QA_IDS.client2,
      ],
    );

    await tx.query(
      `INSERT INTO product_packaging_levels (id, product_id, client_id, packaging_level, child_qty, total_base_qty, ti_per_layer, hi_layers, packaging_material, barcode_value)
       VALUES ($1, $2, $3, 'case', 12, 12, 10, 4, 'corrugated', 'CASE-QA-STD-001')
       ON CONFLICT DO NOTHING`,
      [randomUUID(), QA_IDS.prodStd, QA_IDS.client1],
    );

    // 6. Ledger-Backed Inventory Balances (WH-06 inventory_ledger_entries + inventory_balances)
    const invCheck = await tx.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM inventory_balances WHERE warehouse_id = $1`,
      [QA_IDS.wh1],
    );
    if (Number(invCheck.rows[0]?.cnt ?? 0) === 0) {
      const seedStocks = [
        { cid: QA_IDS.client1, pid: QA_IDS.prodStd, lid: QA_IDS.locPick1, qty: 40, state: 'available' },
        { cid: QA_IDS.client1, pid: QA_IDS.prodFragile, lid: QA_IDS.locPick1, qty: 15, state: 'available' },
        { cid: QA_IDS.client2, pid: QA_IDS.prodChilled, lid: QA_IDS.locPickChl, qty: 20, state: 'available' },
        { cid: QA_IDS.client1, pid: QA_IDS.prodStd, lid: QA_IDS.locQuarantine, qty: 5, state: 'quarantined' },
      ];
      for (const s of seedStocks) {
        const balId = randomUUID();
        await tx.query(
          `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, on_hand_qty_base, reserved_qty_base, stock_state)
           VALUES ($1, $2, $3, $4, $5, 'unit', $6, 0, $7)`,
          [balId, QA_IDS.wh1, s.cid, s.pid, s.lid, s.qty, s.state],
        );
        await tx.query(
          `INSERT INTO inventory_ledger_entries (
             id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id, base_uom, stock_state,
             movement_type, qty_delta_base, balance_after_base, source_module, source_entity_type, source_entity_id,
             reason_code, idempotency_key, actor_id, actor_role
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'unit', $8, 'adjustment_in', $9, $9, 'WH-06', 'qa_seed', $10, 'qa_seed_opening', $11, $12, 'warehouse_admin')`,
          [
            randomUUID(),
            `LED-QA-${s.pid.slice(-4)}-${s.lid.slice(-4)}`,
            QA_IDS.wh1,
            s.cid,
            s.pid,
            s.lid,
            balId,
            s.state,
            s.qty,
            QA_IDS.wh1,
            `qa-seed-${s.pid}-${s.lid}-${s.state}`,
            adminId,
          ],
        );
      }
    }

    // 7. Expected Inbound Order + Open Outbound Order + Carton Type + Equipment
    await tx.query(
      `INSERT INTO inbound_orders (id, warehouse_id, client_id, inbound_number, reference_type, reference_number, status, created_by)
       VALUES ($1, $2, $3, 'INB-QA-001', 'PO', 'PO-QA-1001', 'expected', $4)
       ON CONFLICT (id) DO NOTHING`,
      [QA_IDS.inbound1, QA_IDS.wh1, QA_IDS.client1, adminId],
    );
    await tx.query(
      `INSERT INTO inbound_lines (id, inbound_order_id, client_id, line_number, product_id, expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty, line_status)
       VALUES ($1, $2, $3, 1, $4, 'unit', 24, 1, 24, 'open')
       ON CONFLICT (id) DO NOTHING`,
      [QA_IDS.inboundLine1, QA_IDS.inbound1, QA_IDS.client1, QA_IDS.prodStd],
    );

    await tx.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, created_by)
       VALUES ($1, 'OUT-QA-001', 'SO-QA-2001', $2, $3, 'confirmed', 'high', $4)
       ON CONFLICT (id) DO NOTHING`,
      [QA_IDS.outbound1, QA_IDS.wh1, QA_IDS.client1, adminId],
    );
    await tx.query(
      `INSERT INTO outbound_order_lines (id, order_id, line_number, warehouse_id, client_id, product_id, ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty, line_status)
       VALUES ($1, $2, 1, $3, $4, $5, 'unit', 1, 6, 6, 'open')
       ON CONFLICT (id) DO NOTHING`,
      [QA_IDS.outboundLine1, QA_IDS.outbound1, QA_IDS.wh1, QA_IDS.client1, QA_IDS.prodStd],
    );

    await tx.query(
      `INSERT INTO carton_types (id, warehouse_id, carton_code, name, internal_length_cm, internal_width_cm, internal_height_cm, max_weight_kg, tare_weight_kg, buffer_percent, is_active)
       VALUES ($1, $2, 'QA-BOX-M', 'QA Medium Box', 50, 40, 30, 25, 0.3, 5, true)
       ON CONFLICT DO NOTHING`,
      [QA_IDS.cartonMedium, QA_IDS.wh1],
    );

    await tx.query(
      `INSERT INTO equipment (id, warehouse_id, asset_tag, name, category, status)
       VALUES ($1, $2, 'FLT-QA-01', 'QA Reach Forklift', 'forklift', 'available')
       ON CONFLICT DO NOTHING`,
      [QA_IDS.equipment1, QA_IDS.wh1],
    );
  });

  console.log('[seed-qa] Deterministic QA dataset seeded successfully.');
}

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.NODE_ENV === 'production') {
    throw new Error('Refusing to run QA seed in NODE_ENV=production.');
  }
  if (!config.DATABASE_URL) {
    throw new Error('DATABASE_URL must be set to run QA seed.');
  }
  const pool = createPool(config);
  if (!pool) {
    throw new Error('Database pool unavailable.');
  }
  try {
    await seedQaDatabase(pool);
  } finally {
    await pool.end();
  }
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  void main().catch((err) => {
    console.error('[seed-qa] Failed:', err);
    process.exit(1);
  });
}
