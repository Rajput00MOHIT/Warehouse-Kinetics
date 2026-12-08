import { randomUUID } from 'node:crypto';
import type {
  GlobalAvailabilityItem,
  GlobalAvailabilityQuery,
  InventoryBalance,
  InventoryBalanceListQuery,
  InventoryLedgerEntry,
  InventoryLedgerListQuery,
  InventoryMovementType,
  PendingPostingListQuery,
  PendingPutawayPlacement,
  PostingFailure,
  StockState,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

interface BalanceRow {
  id: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  client_name?: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  location_id: string;
  location_code?: string;
  base_uom: string;
  stock_state: StockState;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  on_hand_qty_base: string | number;
  reserved_qty_base: string | number;
  first_received_at: Date | string | null;
  last_movement_at: Date | string;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface LedgerRow {
  id: string;
  entry_number: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  location_id: string;
  location_code?: string;
  balance_id: string;
  base_uom: string;
  stock_state: StockState;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  movement_type: InventoryMovementType;
  qty_delta_base: string | number;
  balance_after_base: string | number;
  source_module: string;
  source_entity_type: string;
  source_entity_id: string;
  reverses_entry_id: string | null;
  transfer_group_id: string | null;
  reason_code: string | null;
  reason_notes: string | null;
  actor_id: string;
  actor_role: string;
  created_at: Date | string;
}

export interface PlacementPostingContextRow {
  placement_id: string;
  task_id: string;
  receipt_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  actual_location_id: string;
  placed_base_qty: string | number;
  wh06_posting_status: 'pending' | 'posted';
  wh06_posted_at: Date | string | null;
  wh06_ledger_ref_id: string | null;
  placed_at: Date | string;
  base_uom: string;
  product_status: string;
  track_batch: boolean;
  track_serial: boolean;
  track_expiry: boolean;
  location_type: string;
  location_status: string;
  is_leaf_storable: boolean;
  allocation_active: boolean;
}

export interface PlacementTrackingRow {
  id: string;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  qty_base: string | number;
}

function toNum(v: string | number): number {
  return typeof v === 'string' ? parseFloat(v) : v;
}

function toIso(v: Date | string | null): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toIsoReq(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toDateStr(v: Date | string | null): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function roundQty(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function generateEntryNumber(): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const suffix = randomUUID().slice(0, 8).toUpperCase();
  return `LED-${ymd}-${suffix}`;
}

function mapBalance(r: BalanceRow): InventoryBalance {
  const onHand = toNum(r.on_hand_qty_base);
  const reserved = toNum(r.reserved_qty_base);
  return {
    id: r.id,
    warehouseId: r.warehouse_id,
    ...(r.warehouse_code !== undefined ? { warehouseCode: r.warehouse_code } : {}),
    clientId: r.client_id,
    ...(r.client_code !== undefined ? { clientCode: r.client_code } : {}),
    ...(r.client_name !== undefined ? { clientName: r.client_name } : {}),
    productId: r.product_id,
    ...(r.sku_code !== undefined ? { skuCode: r.sku_code } : {}),
    ...(r.product_name !== undefined ? { productName: r.product_name } : {}),
    locationId: r.location_id,
    ...(r.location_code !== undefined ? { locationCode: r.location_code } : {}),
    baseUom: r.base_uom as InventoryBalance['baseUom'],
    stockState: r.stock_state,
    batchNumber: r.batch_number,
    serialNumber: r.serial_number,
    expiryDate: toDateStr(r.expiry_date),
    onHandQtyBase: onHand,
    reservedQtyBase: reserved,
    availableQtyBase: Math.max(0, roundQty(onHand - reserved)),
    firstReceivedAt: toIso(r.first_received_at),
    lastMovementAt: toIsoReq(r.last_movement_at),
    version: r.version,
    createdAt: toIsoReq(r.created_at),
    updatedAt: toIsoReq(r.updated_at),
  };
}

function mapLedger(r: LedgerRow): InventoryLedgerEntry {
  return {
    id: r.id,
    entryNumber: r.entry_number,
    warehouseId: r.warehouse_id,
    clientId: r.client_id,
    productId: r.product_id,
    ...(r.sku_code !== undefined ? { skuCode: r.sku_code } : {}),
    ...(r.product_name !== undefined ? { productName: r.product_name } : {}),
    locationId: r.location_id,
    ...(r.location_code !== undefined ? { locationCode: r.location_code } : {}),
    balanceId: r.balance_id,
    baseUom: r.base_uom as InventoryLedgerEntry['baseUom'],
    stockState: r.stock_state,
    batchNumber: r.batch_number,
    serialNumber: r.serial_number,
    expiryDate: toDateStr(r.expiry_date),
    movementType: r.movement_type,
    qtyDeltaBase: toNum(r.qty_delta_base),
    balanceAfterBase: toNum(r.balance_after_base),
    sourceModule: r.source_module,
    sourceEntityType: r.source_entity_type,
    sourceEntityId: r.source_entity_id,
    reversesEntryId: r.reverses_entry_id,
    transferGroupId: r.transfer_group_id,
    reasonCode: r.reason_code,
    reasonNotes: r.reason_notes,
    actorId: r.actor_id,
    actorRole: r.actor_role,
    createdAt: toIsoReq(r.created_at),
  };
}

export class Wh06Repository {
  async listBalances(
    db: SqlQueryable,
    query: InventoryBalanceListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: InventoryBalance[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`ib.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`ib.client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (query.productId) {
      conditions.push(`ib.product_id = $${idx++}`);
      params.push(query.productId);
    }
    if (query.locationId) {
      conditions.push(`ib.location_id = $${idx++}`);
      params.push(query.locationId);
    }
    if (query.stockState) {
      conditions.push(`ib.stock_state = $${idx++}`);
      params.push(query.stockState);
    }
    if (query.batchNumber) {
      conditions.push(`ib.batch_number = $${idx++}`);
      params.push(query.batchNumber);
    }
    if (query.serialNumber) {
      conditions.push(`ib.serial_number = $${idx++}`);
      params.push(query.serialNumber);
    }
    if (query.positiveOnly) {
      conditions.push(`ib.on_hand_qty_base > 0`);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`ib.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM inventory_balances ib ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);

    const rowsRes = await db.query<BalanceRow>(
      `SELECT ib.*,
              w.code AS warehouse_code,
              c.code AS client_code,
              c.display_name AS client_name,
              p.sku_code,
              p.name AS product_name,
              l.location_code
       FROM inventory_balances ib
       JOIN warehouses w ON w.id = ib.warehouse_id
       JOIN clients c ON c.id = ib.client_id
       JOIN products p ON p.id = ib.product_id
       JOIN locations l ON l.id = ib.location_id
       ${where}
       ORDER BY ib.updated_at DESC, ib.id ASC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );

    return { items: rowsRes.rows.map(mapBalance), totalItems };
  }

  async listGlobalAvailability(
    db: SqlQueryable,
    query: GlobalAvailabilityQuery,
    warehouseIds?: string[],
  ): Promise<{ items: GlobalAvailabilityItem[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (warehouseIds !== undefined) {
      if (warehouseIds.length === 0) return { items: [], totalItems: 0 };
      conditions.push(`ib.warehouse_id = ANY($${idx++})`);
      params.push(warehouseIds);
    }
    if (query.warehouseId) {
      conditions.push(`ib.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`ib.client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (query.productId) {
      conditions.push(`ib.product_id = $${idx++}`);
      params.push(query.productId);
    }
    if (query.locationId) {
      conditions.push(`ib.location_id = $${idx++}`);
      params.push(query.locationId);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const balRes = await db.query<{
      warehouse_id: string;
      client_id: string;
      product_id: string;
      sku_code: string;
      product_name: string;
      base_uom: string;
      on_hand_qty_base: string | number;
      available_qty_base: string | number;
      reserved_qty_base: string | number;
      blocked_qty_base: string | number;
      damaged_qty_base: string | number;
      expired_qty_base: string | number;
      qc_qty_base: string | number;
    }>(
      `SELECT ib.warehouse_id,
              ib.client_id,
              ib.product_id,
              p.sku_code,
              p.name AS product_name,
              p.base_uom,
              COALESCE(SUM(ib.on_hand_qty_base), 0) AS on_hand_qty_base,
              COALESCE(SUM(CASE
                WHEN ib.stock_state = 'available' AND (ib.expiry_date IS NULL OR ib.expiry_date > CURRENT_DATE)
                THEN GREATEST(0, ib.on_hand_qty_base - ib.reserved_qty_base)
                ELSE 0
              END), 0) AS available_qty_base,
              COALESCE(SUM(ib.reserved_qty_base), 0) AS reserved_qty_base,
              COALESCE(SUM(CASE WHEN ib.stock_state = 'blocked' THEN ib.on_hand_qty_base ELSE 0 END), 0) AS blocked_qty_base,
              COALESCE(SUM(CASE WHEN ib.stock_state = 'damaged' THEN ib.on_hand_qty_base ELSE 0 END), 0) AS damaged_qty_base,
              COALESCE(SUM(CASE WHEN ib.stock_state = 'available' AND ib.expiry_date IS NOT NULL AND ib.expiry_date <= CURRENT_DATE THEN ib.on_hand_qty_base ELSE 0 END), 0) AS expired_qty_base,
              COALESCE(SUM(CASE WHEN ib.stock_state = 'quarantined' THEN ib.on_hand_qty_base ELSE 0 END), 0) AS qc_qty_base
       FROM inventory_balances ib
       JOIN products p ON p.id = ib.product_id
       ${where}
       GROUP BY ib.warehouse_id, ib.client_id, ib.product_id, p.sku_code, p.name, p.base_uom
       ORDER BY p.sku_code ASC`,
      params,
    );

    const ledgerWhere = where.replaceAll('ib.', 'ile.');
    const ledgerRes = await db.query<{
      warehouse_id: string;
      client_id: string;
      product_id: string;
      ledger_on_hand: string | number;
    }>(
      `SELECT ile.warehouse_id, ile.client_id, ile.product_id,
              COALESCE(SUM(ile.qty_delta_base), 0) AS ledger_on_hand
       FROM inventory_ledger_entries ile
       ${ledgerWhere}
       GROUP BY ile.warehouse_id, ile.client_id, ile.product_id`,
      params,
    );
    const ledgerMap = new Map(
      ledgerRes.rows.map((r) => [`${r.warehouse_id}:${r.client_id}:${r.product_id}`, toNum(r.ledger_on_hand)]),
    );

    const pickedMap = new Map<string, number>();
    if (!query.locationId) {
      try {
        const pickRes = await db.query<{
          warehouse_id: string;
          client_id: string;
          product_id: string;
          picked_qty: string | number;
        }>(
          `SELECT ptl.warehouse_id, ptl.client_id, ptl.product_id,
                  COALESCE(SUM(ptl.picked_base_qty), 0) AS picked_qty
           FROM pick_task_lines ptl
           WHERE ptl.status IN ('in_progress', 'picked', 'completed')
           GROUP BY ptl.warehouse_id, ptl.client_id, ptl.product_id`,
        );
        for (const r of pickRes.rows) {
          pickedMap.set(`${r.warehouse_id}:${r.client_id}:${r.product_id}`, toNum(r.picked_qty));
        }
      } catch (err) {
        const pgCode = (err as { code?: string })?.code;
        if (pgCode !== '42P01') throw err;
      }
    }

    const stagedMap = new Map<string, number>();
    if (!query.locationId) {
      try {
        const stageRes = await db.query<{
          warehouse_id: string;
          client_id: string;
          product_id: string;
          staged_qty: string | number;
        }>(
          `SELECT pp.warehouse_id, ppi.client_id, ppi.product_id,
                  COALESCE(SUM(ppi.packed_qty_base), 0) AS staged_qty
           FROM pack_package_items ppi
           JOIN pack_packages pp ON pp.id = ppi.package_id
           WHERE pp.status = 'sealed' AND ppi.is_voided = false
           GROUP BY pp.warehouse_id, ppi.client_id, ppi.product_id`,
        );
        for (const r of stageRes.rows) {
          stagedMap.set(`${r.warehouse_id}:${r.client_id}:${r.product_id}`, toNum(r.staged_qty));
        }
      } catch (err) {
        const pgCode = (err as { code?: string })?.code;
        if (pgCode !== '42P01') throw err;
      }
    }

    let allItems: GlobalAvailabilityItem[] = balRes.rows.map((r) => {
      const key = `${r.warehouse_id}:${r.client_id}:${r.product_id}`;
      const onHandQtyBase = roundQty(toNum(r.on_hand_qty_base));
      const ledgerOnHandQtyBase = roundQty(ledgerMap.get(key) ?? 0);
      const ledgerVarianceBase = roundQty(onHandQtyBase - ledgerOnHandQtyBase);
      return {
        warehouseId: r.warehouse_id,
        clientId: r.client_id,
        productId: r.product_id,
        skuCode: r.sku_code,
        productName: r.product_name,
        baseUom: r.base_uom,
        onHandQtyBase,
        availableQtyBase: roundQty(toNum(r.available_qty_base)),
        reservedQtyBase: roundQty(toNum(r.reserved_qty_base)),
        blockedQtyBase: roundQty(toNum(r.blocked_qty_base)),
        damagedQtyBase: roundQty(toNum(r.damaged_qty_base)),
        expiredQtyBase: roundQty(toNum(r.expired_qty_base)),
        qcQtyBase: roundQty(toNum(r.qc_qty_base)),
        pickedQtyBase: roundQty(pickedMap.get(key) ?? 0),
        stagedQtyBase: roundQty(stagedMap.get(key) ?? 0),
        ledgerOnHandQtyBase,
        ledgerVarianceBase,
        isLedgerReconciled: Math.abs(ledgerVarianceBase) <= 0.0001,
      };
    });

    if (query.onlyDiscrepancies) {
      allItems = allItems.filter((item) => !item.isLedgerReconciled);
    }

    const totalItems = allItems.length;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;
    return { items: allItems.slice(offset, offset + pageSize), totalItems };
  }

  async listLedgerEntries(
    db: SqlQueryable,
    query: InventoryLedgerListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: InventoryLedgerEntry[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`ile.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`ile.client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (query.productId) {
      conditions.push(`ile.product_id = $${idx++}`);
      params.push(query.productId);
    }
    if (query.locationId) {
      conditions.push(`ile.location_id = $${idx++}`);
      params.push(query.locationId);
    }
    if (query.stockState) {
      conditions.push(`ile.stock_state = $${idx++}`);
      params.push(query.stockState);
    }
    if (query.movementType) {
      conditions.push(`ile.movement_type = $${idx++}`);
      params.push(query.movementType);
    }
    if (query.sourceEntityId) {
      conditions.push(`ile.source_entity_id = $${idx++}`);
      params.push(query.sourceEntityId);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`ile.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM inventory_ledger_entries ile ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);

    const rowsRes = await db.query<LedgerRow>(
      `SELECT ile.*,
              p.sku_code,
              p.name AS product_name,
              l.location_code
       FROM inventory_ledger_entries ile
       JOIN products p ON p.id = ile.product_id
       JOIN locations l ON l.id = ile.location_id
       ${where}
       ORDER BY ile.created_at DESC, ile.id ASC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );

    return { items: rowsRes.rows.map(mapLedger), totalItems };
  }

  async listPendingPlacements(
    db: SqlQueryable,
    query: PendingPostingListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: PendingPutawayPlacement[]; totalItems: number }> {
    const conditions: string[] = [`pp.wh06_posting_status = 'pending'`];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`pp.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`pp.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM putaway_placements pp ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);

    const rowsRes = await db.query<{
      placement_id: string;
      task_id: string;
      task_number: string;
      receipt_line_id: string;
      warehouse_id: string;
      client_id: string;
      product_id: string;
      sku_code: string;
      actual_location_id: string;
      location_code: string;
      placed_base_qty: string | number;
      wh06_posting_status: 'pending' | 'posted';
      placed_at: Date | string;
    }>(
      `SELECT pp.id AS placement_id,
              pp.task_id,
              pt.task_number,
              pp.receipt_line_id,
              pp.warehouse_id,
              pp.client_id,
              pp.product_id,
              p.sku_code,
              pp.actual_location_id,
              l.location_code,
              pp.placed_base_qty,
              pp.wh06_posting_status,
              pp.placed_at
       FROM putaway_placements pp
       JOIN putaway_tasks pt ON pt.id = pp.task_id
       JOIN products p ON p.id = pp.product_id
       JOIN locations l ON l.id = pp.actual_location_id
       ${where}
       ORDER BY pp.placed_at ASC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );

    const items: PendingPutawayPlacement[] = rowsRes.rows.map((r) => ({
      placementId: r.placement_id,
      taskId: r.task_id,
      taskNumber: r.task_number,
      receiptLineId: r.receipt_line_id,
      warehouseId: r.warehouse_id,
      clientId: r.client_id,
      productId: r.product_id,
      skuCode: r.sku_code,
      actualLocationId: r.actual_location_id,
      locationCode: r.location_code,
      placedBaseQty: toNum(r.placed_base_qty),
      wh06PostingStatus: r.wh06_posting_status,
      placedAt: toIsoReq(r.placed_at),
    }));

    return { items, totalItems };
  }

  async listPostingFailures(
    db: SqlQueryable,
    warehouseId?: string,
    warehouseIds?: string[],
  ): Promise<PostingFailure[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (warehouseId) {
      conditions.push(`warehouse_id = $${idx++}`);
      params.push(warehouseId);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await db.query<{
      id: string;
      placement_id: string;
      warehouse_id: string;
      attempt_count: number;
      last_error: string;
      status: 'pending_retry' | 'resolved';
      last_attempt_at: Date | string;
      resolved_at: Date | string | null;
    }>(
      `SELECT * FROM wh06_posting_failures ${where} ORDER BY last_attempt_at DESC LIMIT 100`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      placementId: r.placement_id,
      warehouseId: r.warehouse_id,
      attemptCount: r.attempt_count,
      lastError: r.last_error,
      status: r.status,
      lastAttemptAt: toIsoReq(r.last_attempt_at),
      resolvedAt: toIso(r.resolved_at),
    }));
  }

  async lockPlacementForPosting(
    db: SqlQueryable,
    placementId: string,
  ): Promise<PlacementPostingContextRow | null> {
    const res = await db.query<PlacementPostingContextRow>(
      `SELECT pp.id AS placement_id,
              pp.task_id,
              pp.receipt_line_id,
              pp.warehouse_id,
              pp.client_id,
              pp.product_id,
              pp.actual_location_id,
              pp.placed_base_qty,
              pp.wh06_posting_status,
              pp.wh06_posted_at,
              pp.wh06_ledger_ref_id,
              pp.placed_at,
              p.base_uom,
              p.status AS product_status,
              p.track_batch,
              p.track_serial,
              p.track_expiry,
              l.location_type,
              l.status AS location_status,
              l.is_leaf_storable,
              cwa.is_active AS allocation_active
       FROM putaway_placements pp
       JOIN products p ON p.id = pp.product_id
       JOIN locations l ON l.id = pp.actual_location_id
       JOIN client_warehouse_allocations cwa
         ON cwa.client_id = pp.client_id AND cwa.warehouse_id = pp.warehouse_id
       WHERE pp.id = $1
       FOR UPDATE OF pp`,
      [placementId],
    );
    return res.rows[0] ?? null;
  }

  async getPlacementTracking(
    db: SqlQueryable,
    placementId: string,
  ): Promise<PlacementTrackingRow[]> {
    const res = await db.query<PlacementTrackingRow>(
      `SELECT id, batch_number, serial_number, expiry_date, qty_base
       FROM putaway_placement_tracking
       WHERE placement_id = $1
       ORDER BY id ASC`,
      [placementId],
    );
    return res.rows;
  }

  async upsertAndLockBalance(
    db: SqlQueryable,
    identity: {
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      baseUom: string;
      stockState: StockState;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      firstReceivedAt: string;
    },
  ): Promise<InventoryBalance> {
    const newId = randomUUID();
    await db.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id,
         base_uom, stock_state, batch_number, serial_number, expiry_date,
         on_hand_qty_base, reserved_qty_base, first_received_at, last_movement_at,
         version, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,0,$11,NOW(),1,NOW(),NOW())
       ON CONFLICT DO NOTHING`,
      [
        newId,
        identity.warehouseId,
        identity.clientId,
        identity.productId,
        identity.locationId,
        identity.baseUom,
        identity.stockState,
        identity.batchNumber,
        identity.serialNumber,
        identity.expiryDate,
        identity.firstReceivedAt,
      ],
    );

    const locked = await db.query<BalanceRow>(
      `SELECT * FROM inventory_balances
       WHERE warehouse_id = $1
         AND client_id = $2
         AND product_id = $3
         AND location_id = $4
         AND stock_state = $5
         AND COALESCE(batch_number, '') = COALESCE($6, '')
         AND COALESCE(serial_number, '') = COALESCE($7, '')
         AND COALESCE(expiry_date, DATE '9999-12-31') = COALESCE($8::date, DATE '9999-12-31')
       FOR UPDATE`,
      [
        identity.warehouseId,
        identity.clientId,
        identity.productId,
        identity.locationId,
        identity.stockState,
        identity.batchNumber,
        identity.serialNumber,
        identity.expiryDate,
      ],
    );
    return mapBalance(locked.rows[0]!);
  }

  async insertLedgerEntry(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      balanceId: string;
      baseUom: string;
      stockState: StockState;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      movementType: InventoryMovementType;
      qtyDeltaBase: number;
      balanceAfterBase: number;
      sourceModule: string;
      sourceEntityType: string;
      sourceEntityId: string;
      reasonCode: string | null;
      reasonNotes: string | null;
      idempotencyKey: string | null;
      actorId: string;
      actorRole: string;
    },
  ): Promise<InventoryLedgerEntry> {
    const id = randomUUID();
    const entryNumber = generateEntryNumber();
    const res = await db.query<LedgerRow>(
      `INSERT INTO inventory_ledger_entries (
         id, entry_number, warehouse_id, client_id, product_id, location_id,
         balance_id, base_uom, stock_state, batch_number, serial_number, expiry_date,
         movement_type, qty_delta_base, balance_after_base,
         source_module, source_entity_type, source_entity_id,
         reason_code, reason_notes, idempotency_key, actor_id, actor_role, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,NOW())
       RETURNING *`,
      [
        id,
        entryNumber,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.locationId,
        data.balanceId,
        data.baseUom,
        data.stockState,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.movementType,
        data.qtyDeltaBase,
        data.balanceAfterBase,
        data.sourceModule,
        data.sourceEntityType,
        data.sourceEntityId,
        data.reasonCode,
        data.reasonNotes,
        data.idempotencyKey,
        data.actorId,
        data.actorRole,
      ],
    );
    return mapLedger(res.rows[0]!);
  }

  async updateBalanceAfterMovement(
    db: SqlQueryable,
    balanceId: string,
    newOnHandQtyBase: number,
  ): Promise<void> {
    await db.query(
      `UPDATE inventory_balances
       SET on_hand_qty_base = $2,
           last_movement_at = NOW(),
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1`,
      [balanceId, newOnHandQtyBase],
    );
  }

  async markPlacementPosted(
    db: SqlQueryable,
    placementId: string,
    ledgerEntryId: string,
  ): Promise<{ wh06PostedAt: string }> {
    const res = await db.query<{ wh06_posted_at: Date | string }>(
      `UPDATE putaway_placements
       SET wh06_posting_status = 'posted',
           wh06_posted_at = NOW(),
           wh06_ledger_ref_id = $2
       WHERE id = $1 AND wh06_posting_status = 'pending'
       RETURNING wh06_posted_at`,
      [placementId, ledgerEntryId],
    );
    return { wh06PostedAt: toIsoReq(res.rows[0]!.wh06_posted_at) };
  }

  async recordPostingFailure(
    db: SqlQueryable,
    placementId: string,
    warehouseId: string,
    errorMessage: string,
  ): Promise<void> {
    const id = randomUUID();
    await db.query(
      `INSERT INTO wh06_posting_failures (
         id, placement_id, warehouse_id, attempt_count, last_error, status, last_attempt_at
       ) VALUES ($1, $2, $3, 1, $4, 'pending_retry', NOW())
       ON CONFLICT (placement_id) DO UPDATE SET
         attempt_count = wh06_posting_failures.attempt_count + 1,
         last_error = EXCLUDED.last_error,
         status = 'pending_retry',
         last_attempt_at = NOW(),
         resolved_at = NULL`,
      [id, placementId, warehouseId, errorMessage.slice(0, 1000)],
    );
  }

  async resolvePostingFailure(db: SqlQueryable, placementId: string): Promise<void> {
    await db.query(
      `UPDATE wh06_posting_failures
       SET status = 'resolved',
           resolved_at = NOW()
       WHERE placement_id = $1 AND status = 'pending_retry'`,
      [placementId],
    );
  }

  async listPendingPlacementIds(
    db: SqlQueryable,
    warehouseId: string | undefined,
    warehouseIds: string[] | undefined,
    limit: number,
  ): Promise<string[]> {
    const conditions: string[] = [`wh06_posting_status = 'pending'`];
    const params: unknown[] = [];
    let idx = 1;
    if (warehouseId) {
      conditions.push(`warehouse_id = $${idx++}`);
      params.push(warehouseId);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }
    const res = await db.query<{ id: string }>(
      `SELECT id FROM putaway_placements
       WHERE ${conditions.join(' AND ')}
       ORDER BY placed_at ASC
       LIMIT $${idx}`,
      [...params, limit],
    );
    return res.rows.map((r) => r.id);
  }

  async insertAuditLog(
    db: SqlQueryable,
    data: {
      entityType: string;
      entityId: string;
      warehouseId: string;
      action: string;
      actorId: string;
      actorRole: string;
      sourceSystem: string;
      requestId: string;
      previousValue: Record<string, unknown> | null;
      newValue: Record<string, unknown> | null;
      reason: string | null;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO audit_logs (
         id, entity_type, entity_id, warehouse_id, action,
         actor_id, actor_role, source_system, request_id,
         previous_value, new_value, reason, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())`,
      [
        randomUUID(),
        data.entityType,
        data.entityId,
        data.warehouseId,
        data.action,
        data.actorId,
        data.actorRole,
        data.sourceSystem,
        data.requestId,
        data.previousValue ? JSON.stringify(data.previousValue) : null,
        data.newValue ? JSON.stringify(data.newValue) : null,
        data.reason,
      ],
    );
  }
}
