import { randomUUID } from 'node:crypto';
import type {
  AdjustmentListQuery,
  AdjustmentStatus,
  CycleCountLine,
  CycleCountLineStatus,
  CycleCountListQuery,
  CycleCountSession,
  CycleCountSessionDetail,
  CycleCountStatus,
  InventoryAdjustment,
  ReconciliationListQuery,
  ReconciliationType,
  StockState,
  Wh06Reconciliation,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

interface AdjustmentRow {
  id: string;
  adjustment_number: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  location_id: string;
  stock_state: StockState;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  direction: 'increase' | 'decrease';
  qty_base: string | number;
  reason_code: string;
  reason_notes: string;
  source_cycle_count_line_id: string | null;
  source_putaway_exception_id: string | null;
  status: AdjustmentStatus;
  ledger_entry_id: string | null;
  requested_by: string;
  requested_at: Date | string;
  approved_by: string | null;
  approved_at: Date | string | null;
  rejection_reason: string | null;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface CycleCountSessionRow {
  id: string;
  count_number: string;
  warehouse_id: string;
  client_id: string | null;
  scope_type: 'location' | 'product' | 'mixed';
  is_blind: boolean;
  status: CycleCountStatus;
  assigned_to: string | null;
  created_by: string;
  approved_by: string | null;
  approved_at: Date | string | null;
  cancel_reason: string | null;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface CycleCountLineRow {
  id: string;
  session_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  location_id: string;
  stock_state: StockState;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  system_qty_snapshot: string | number;
  counted_qty_base: string | number | null;
  recount_qty_base: string | number | null;
  final_counted_qty_base: string | number | null;
  variance_qty_base: string | number | null;
  line_status: CycleCountLineStatus;
  adjustment_id: string | null;
  counted_by: string | null;
  counted_at: Date | string | null;
  reviewed_by: string | null;
  reviewed_at: Date | string | null;
}

interface ReconciliationRow {
  id: string;
  warehouse_id: string;
  putaway_task_id: string | null;
  putaway_exception_id: string | null;
  putaway_placement_id: string | null;
  receipt_line_id: string | null;
  reconciliation_type: ReconciliationType;
  status: 'pending' | 'posted' | 'failed';
  affected_qty_base: string | number;
  ledger_entry_id: string | null;
  resolution_notes: string;
  reconciled_by: string;
  reconciled_at: Date | string | null;
  created_at: Date | string;
}

function toNum(v: string | number): number {
  return typeof v === 'string' ? parseFloat(v) : v;
}

function toNumOpt(v: string | number | null): number | null {
  return v === null ? null : toNum(v);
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

function mapAdjustment(r: AdjustmentRow): InventoryAdjustment {
  return {
    id: r.id,
    adjustmentNumber: r.adjustment_number,
    warehouseId: r.warehouse_id,
    clientId: r.client_id,
    productId: r.product_id,
    locationId: r.location_id,
    stockState: r.stock_state,
    batchNumber: r.batch_number,
    serialNumber: r.serial_number,
    expiryDate: toDateStr(r.expiry_date),
    direction: r.direction,
    qtyBase: toNum(r.qty_base),
    reasonCode: r.reason_code,
    reasonNotes: r.reason_notes,
    sourceCycleCountLineId: r.source_cycle_count_line_id,
    sourcePutawayExceptionId: r.source_putaway_exception_id,
    status: r.status,
    ledgerEntryId: r.ledger_entry_id,
    requestedBy: r.requested_by,
    requestedAt: toIsoReq(r.requested_at),
    approvedBy: r.approved_by,
    approvedAt: toIso(r.approved_at),
    rejectionReason: r.rejection_reason,
    version: r.version,
    createdAt: toIsoReq(r.created_at),
    updatedAt: toIsoReq(r.updated_at),
  };
}

function mapSession(r: CycleCountSessionRow): CycleCountSession {
  return {
    id: r.id,
    countNumber: r.count_number,
    warehouseId: r.warehouse_id,
    clientId: r.client_id,
    scopeType: r.scope_type,
    isBlind: r.is_blind,
    status: r.status,
    assignedTo: r.assigned_to,
    createdBy: r.created_by,
    approvedBy: r.approved_by,
    approvedAt: toIso(r.approved_at),
    cancelReason: r.cancel_reason,
    version: r.version,
    createdAt: toIsoReq(r.created_at),
    updatedAt: toIsoReq(r.updated_at),
  };
}

function mapLine(r: CycleCountLineRow): CycleCountLine {
  return {
    id: r.id,
    sessionId: r.session_id,
    warehouseId: r.warehouse_id,
    clientId: r.client_id,
    productId: r.product_id,
    locationId: r.location_id,
    stockState: r.stock_state,
    batchNumber: r.batch_number,
    serialNumber: r.serial_number,
    expiryDate: toDateStr(r.expiry_date),
    systemQtySnapshot: toNum(r.system_qty_snapshot),
    countedQtyBase: toNumOpt(r.counted_qty_base),
    recountQtyBase: toNumOpt(r.recount_qty_base),
    finalCountedQtyBase: toNumOpt(r.final_counted_qty_base),
    varianceQtyBase: toNumOpt(r.variance_qty_base),
    lineStatus: r.line_status,
    adjustmentId: r.adjustment_id,
    countedBy: r.counted_by,
    countedAt: toIso(r.counted_at),
    reviewedBy: r.reviewed_by,
    reviewedAt: toIso(r.reviewed_at),
  };
}

function mapReconciliation(r: ReconciliationRow): Wh06Reconciliation {
  return {
    id: r.id,
    warehouseId: r.warehouse_id,
    putawayTaskId: r.putaway_task_id,
    putawayExceptionId: r.putaway_exception_id,
    putawayPlacementId: r.putaway_placement_id,
    receiptLineId: r.receipt_line_id,
    reconciliationType: r.reconciliation_type,
    status: r.status,
    affectedQtyBase: toNum(r.affected_qty_base),
    ledgerEntryId: r.ledger_entry_id,
    resolutionNotes: r.resolution_notes,
    reconciledBy: r.reconciled_by,
    reconciledAt: toIso(r.reconciled_at),
    createdAt: toIsoReq(r.created_at),
  };
}

export class Wh06OperationsRepository {
  async getContext(
    db: SqlQueryable,
    warehouseId: string,
    clientId: string,
    productId: string,
    locationId: string,
  ): Promise<{
    base_uom: string;
    product_status: string;
    track_batch: boolean;
    track_serial: boolean;
    track_expiry: boolean;
    location_status: string;
    is_leaf_storable: boolean;
    allocation_active: boolean;
  } | null> {
    const res = await db.query<{
      base_uom: string;
      product_status: string;
      track_batch: boolean;
      track_serial: boolean;
      track_expiry: boolean;
      location_status: string;
      is_leaf_storable: boolean;
      allocation_active: boolean;
    }>(
      `SELECT p.base_uom,
              p.status AS product_status,
              p.track_batch,
              p.track_serial,
              p.track_expiry,
              l.status AS location_status,
              l.is_leaf_storable,
              cwa.is_active AS allocation_active
       FROM products p
       JOIN locations l ON l.id = $4 AND l.warehouse_id = $1
       JOIN client_warehouse_allocations cwa
         ON cwa.client_id = $2 AND cwa.warehouse_id = $1
       WHERE p.id = $3 AND p.client_id = $2`,
      [warehouseId, clientId, productId, locationId],
    );
    return res.rows[0] ?? null;
  }

  async findTransferByIdempotency(
    db: SqlQueryable,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<{
    transferGroupId: string;
    outLedgerEntryId: string;
    inLedgerEntryId: string;
    clientId: string;
    productId: string;
    locationId: string;
    batchNumber: string | null;
    serialNumber: string | null;
    fromState: StockState;
    toState: StockState;
    qtyBase: number;
  } | null> {
    const res = await db.query<{
      id: string;
      transfer_group_id: string | null;
      movement_type: string;
      client_id: string;
      product_id: string;
      location_id: string;
      batch_number: string | null;
      serial_number: string | null;
      stock_state: StockState;
      qty_delta_base: string | number;
    }>(
      `SELECT id, transfer_group_id, movement_type, client_id, product_id, location_id,
              batch_number, serial_number, stock_state, qty_delta_base
       FROM inventory_ledger_entries
       WHERE warehouse_id = $1 AND idempotency_key IN ($2, $3)`,
      [warehouseId, `${idempotencyKey}:out`, `${idempotencyKey}:in`],
    );
    if (res.rows.length < 2) return null;
    const outRow = res.rows.find((r) => r.movement_type === 'state_transfer_out');
    const inRow = res.rows.find((r) => r.movement_type === 'state_transfer_in');
    if (!outRow || !inRow || !outRow.transfer_group_id) return null;
    return {
      transferGroupId: outRow.transfer_group_id,
      outLedgerEntryId: outRow.id,
      inLedgerEntryId: inRow.id,
      clientId: outRow.client_id,
      productId: outRow.product_id,
      locationId: outRow.location_id,
      batchNumber: outRow.batch_number,
      serialNumber: outRow.serial_number,
      fromState: outRow.stock_state,
      toState: inRow.stock_state,
      qtyBase: Math.abs(toNum(outRow.qty_delta_base)),
    };
  }

  async insertStateTransferLedgerPair(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      baseUom: string;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      fromBalanceId: string;
      fromState: StockState;
      fromAfter: number;
      toBalanceId: string;
      toState: StockState;
      toAfter: number;
      qtyBase: number;
      reasonCode: string;
      reasonNotes: string;
      idempotencyKey: string | null;
      actorId: string;
      actorRole: string;
    },
  ): Promise<{ transferGroupId: string; outId: string; inId: string }> {
    const transferGroupId = randomUUID();
    const outId = randomUUID();
    const inId = randomUUID();
    const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const outNum = `LED-${ymd}-${outId.slice(0, 8).toUpperCase()}`;
    const inNum = `LED-${ymd}-${inId.slice(0, 8).toUpperCase()}`;

    await db.query(
      `INSERT INTO inventory_ledger_entries (
         id, entry_number, warehouse_id, client_id, product_id, location_id,
         balance_id, base_uom, stock_state, batch_number, serial_number, expiry_date,
         movement_type, qty_delta_base, balance_after_base,
         source_module, source_entity_type, source_entity_id, transfer_group_id,
         reason_code, reason_notes, idempotency_key, actor_id, actor_role, created_at
       ) VALUES
       ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'state_transfer_out',$13,$14,'wh06','state_transfer',$15,$15,$16,$17,$18,$19,$20,NOW()),
       ($21,$22,$3,$4,$5,$6,$23,$8,$24,$10,$11,$12,'state_transfer_in',$25,$26,'wh06','state_transfer',$15,$15,$16,$17,$27,$19,$20,NOW())`,
      [
        outId,
        outNum,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.locationId,
        data.fromBalanceId,
        data.baseUom,
        data.fromState,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        -data.qtyBase,
        data.fromAfter,
        transferGroupId,
        data.reasonCode,
        data.reasonNotes,
        data.idempotencyKey ? `${data.idempotencyKey}:out` : null,
        data.actorId,
        data.actorRole,
        inId,
        inNum,
        data.toBalanceId,
        data.toState,
        data.qtyBase,
        data.toAfter,
        data.idempotencyKey ? `${data.idempotencyKey}:in` : null,
      ],
    );

    return { transferGroupId, outId, inId };
  }

  async findAdjustmentByIdempotency(
    db: SqlQueryable,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<InventoryAdjustment | null> {
    const res = await db.query<AdjustmentRow>(
      `SELECT * FROM inventory_adjustments WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ? mapAdjustment(res.rows[0]) : null;
  }

  async insertAdjustment(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      stockState: StockState;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      direction: 'increase' | 'decrease';
      qtyBase: number;
      reasonCode: string;
      reasonNotes: string;
      sourceCycleCountLineId?: string | null;
      sourcePutawayExceptionId?: string | null;
      status?: AdjustmentStatus;
      ledgerEntryId?: string | null;
      requestedBy: string;
      approvedBy?: string | null;
      approvedAt?: string | null;
      idempotencyKey?: string | null;
    },
  ): Promise<InventoryAdjustment> {
    const id = randomUUID();
    const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const num = `ADJ-${ymd}-${id.slice(0, 8).toUpperCase()}`;
    const res = await db.query<AdjustmentRow>(
      `INSERT INTO inventory_adjustments (
         id, adjustment_number, warehouse_id, client_id, product_id, location_id,
         stock_state, batch_number, serial_number, expiry_date,
         direction, qty_base, reason_code, reason_notes,
         source_cycle_count_line_id, source_putaway_exception_id,
         status, ledger_entry_id, requested_by, requested_at,
         approved_by, approved_at, idempotency_key, version, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,NOW(),$20,$21,$22,1,NOW(),NOW())
       RETURNING *`,
      [
        id,
        num,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.locationId,
        data.stockState,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.direction,
        data.qtyBase,
        data.reasonCode,
        data.reasonNotes,
        data.sourceCycleCountLineId ?? null,
        data.sourcePutawayExceptionId ?? null,
        data.status ?? 'pending_approval',
        data.ledgerEntryId ?? null,
        data.requestedBy,
        data.approvedBy ?? null,
        data.approvedAt ?? null,
        data.idempotencyKey ?? null,
      ],
    );
    return mapAdjustment(res.rows[0]!);
  }

  async lockAdjustmentForUpdate(
    db: SqlQueryable,
    adjustmentId: string,
  ): Promise<InventoryAdjustment | null> {
    const res = await db.query<AdjustmentRow>(
      `SELECT * FROM inventory_adjustments WHERE id = $1 FOR UPDATE`,
      [adjustmentId],
    );
    return res.rows[0] ? mapAdjustment(res.rows[0]) : null;
  }

  async getAdjustmentById(
    db: SqlQueryable,
    adjustmentId: string,
  ): Promise<InventoryAdjustment | null> {
    const res = await db.query<AdjustmentRow>(
      `SELECT * FROM inventory_adjustments WHERE id = $1`,
      [adjustmentId],
    );
    return res.rows[0] ? mapAdjustment(res.rows[0]) : null;
  }

  async listAdjustments(
    db: SqlQueryable,
    query: AdjustmentListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: InventoryAdjustment[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (query.warehouseId) {
      conditions.push(`warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (query.status) {
      conditions.push(`status = $${idx++}`);
      params.push(query.status);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM inventory_adjustments ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);
    const rowsRes = await db.query<AdjustmentRow>(
      `SELECT * FROM inventory_adjustments ${where} ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );
    return { items: rowsRes.rows.map(mapAdjustment), totalItems };
  }

  async updateAdjustment(
    db: SqlQueryable,
    adjustmentId: string,
    expectedVersion: number,
    patch: {
      status: AdjustmentStatus;
      approvedBy?: string | null;
      approvedAt?: string | null;
      ledgerEntryId?: string | null;
      rejectionReason?: string | null;
    },
  ): Promise<InventoryAdjustment | null> {
    const res = await db.query<AdjustmentRow>(
      `UPDATE inventory_adjustments
       SET status = $3,
           approved_by = COALESCE($4, approved_by),
           approved_at = COALESCE($5::timestamptz, approved_at),
           ledger_entry_id = COALESCE($6, ledger_entry_id),
           rejection_reason = COALESCE($7, rejection_reason),
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1 AND version = $2
       RETURNING *`,
      [
        adjustmentId,
        expectedVersion,
        patch.status,
        patch.approvedBy ?? null,
        patch.approvedAt ?? null,
        patch.ledgerEntryId ?? null,
        patch.rejectionReason ?? null,
      ],
    );
    return res.rows[0] ? mapAdjustment(res.rows[0]) : null;
  }

  async insertCycleCountSession(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      clientId: string | null;
      scopeType: 'location' | 'product' | 'mixed';
      isBlind: boolean;
      assignedTo: string | null;
      createdBy: string;
    },
  ): Promise<CycleCountSession> {
    const id = randomUUID();
    const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const countNumber = `CC-${ymd}-${id.slice(0, 8).toUpperCase()}`;
    const res = await db.query<CycleCountSessionRow>(
      `INSERT INTO cycle_count_sessions (
         id, count_number, warehouse_id, client_id, scope_type, is_blind,
         status, assigned_to, created_by, version, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,'draft',$7,$8,1,NOW(),NOW())
       RETURNING *`,
      [
        id,
        countNumber,
        data.warehouseId,
        data.clientId,
        data.scopeType,
        data.isBlind,
        data.assignedTo,
        data.createdBy,
      ],
    );
    return mapSession(res.rows[0]!);
  }

  async snapshotBalancesForCycleCount(
    db: SqlQueryable,
    params: {
      warehouseId: string;
      clientId: string | null;
      locationIds?: string[] | undefined;
      productIds?: string[] | undefined;
    },
  ): Promise<
    Array<{
      client_id: string;
      product_id: string;
      location_id: string;
      stock_state: StockState;
      batch_number: string | null;
      serial_number: string | null;
      expiry_date: Date | string | null;
      on_hand_qty_base: string | number;
    }>
  > {
    const conditions: string[] = [`warehouse_id = $1`, `on_hand_qty_base > 0`];
    const values: unknown[] = [params.warehouseId];
    let idx = 2;
    if (params.clientId) {
      conditions.push(`client_id = $${idx++}`);
      values.push(params.clientId);
    }
    if (params.locationIds && params.locationIds.length > 0) {
      const pls = params.locationIds.map(() => `$${idx++}`).join(',');
      conditions.push(`location_id IN (${pls})`);
      values.push(...params.locationIds);
    }
    if (params.productIds && params.productIds.length > 0) {
      const pls = params.productIds.map(() => `$${idx++}`).join(',');
      conditions.push(`product_id IN (${pls})`);
      values.push(...params.productIds);
    }
    const res = await db.query<{
      client_id: string;
      product_id: string;
      location_id: string;
      stock_state: StockState;
      batch_number: string | null;
      serial_number: string | null;
      expiry_date: Date | string | null;
      on_hand_qty_base: string | number;
    }>(
      `SELECT client_id, product_id, location_id, stock_state, batch_number, serial_number, expiry_date, on_hand_qty_base
       FROM inventory_balances
       WHERE ${conditions.join(' AND ')}
       ORDER BY location_id ASC, product_id ASC`,
      values,
    );
    return res.rows;
  }

  async insertCycleCountLine(
    db: SqlQueryable,
    data: {
      sessionId: string;
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      stockState: StockState;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      systemQtySnapshot: number;
    },
  ): Promise<CycleCountLine> {
    const id = randomUUID();
    const res = await db.query<CycleCountLineRow>(
      `INSERT INTO cycle_count_lines (
         id, session_id, warehouse_id, client_id, product_id, location_id,
         stock_state, batch_number, serial_number, expiry_date,
         system_qty_snapshot, line_status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending')
       RETURNING *`,
      [
        id,
        data.sessionId,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.locationId,
        data.stockState,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.systemQtySnapshot,
      ],
    );
    return mapLine(res.rows[0]!);
  }

  async lockCycleCountSessionForUpdate(
    db: SqlQueryable,
    sessionId: string,
  ): Promise<CycleCountSession | null> {
    const res = await db.query<CycleCountSessionRow>(
      `SELECT * FROM cycle_count_sessions WHERE id = $1 FOR UPDATE`,
      [sessionId],
    );
    return res.rows[0] ? mapSession(res.rows[0]) : null;
  }

  async getCycleCountSessionById(
    db: SqlQueryable,
    sessionId: string,
  ): Promise<CycleCountSessionDetail | null> {
    const sRes = await db.query<CycleCountSessionRow>(
      `SELECT * FROM cycle_count_sessions WHERE id = $1`,
      [sessionId],
    );
    if (sRes.rows.length === 0) return null;
    const lRes = await db.query<CycleCountLineRow>(
      `SELECT * FROM cycle_count_lines WHERE session_id = $1 ORDER BY id ASC`,
      [sessionId],
    );
    return {
      ...mapSession(sRes.rows[0]!),
      lines: lRes.rows.map(mapLine),
    };
  }

  async listCycleCountSessions(
    db: SqlQueryable,
    query: CycleCountListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: CycleCountSession[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (query.warehouseId) {
      conditions.push(`warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.status) {
      conditions.push(`status = $${idx++}`);
      params.push(query.status);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM cycle_count_sessions ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);
    const rowsRes = await db.query<CycleCountSessionRow>(
      `SELECT * FROM cycle_count_sessions ${where} ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );
    return { items: rowsRes.rows.map(mapSession), totalItems };
  }

  async lockCycleCountLineForUpdate(
    db: SqlQueryable,
    sessionId: string,
    lineId: string,
  ): Promise<CycleCountLine | null> {
    const res = await db.query<CycleCountLineRow>(
      `SELECT * FROM cycle_count_lines WHERE id = $1 AND session_id = $2 FOR UPDATE`,
      [lineId, sessionId],
    );
    return res.rows[0] ? mapLine(res.rows[0]) : null;
  }

  async updateCycleCountLine(
    db: SqlQueryable,
    lineId: string,
    patch: {
      countedQtyBase?: number;
      recountQtyBase?: number;
      finalCountedQtyBase?: number;
      varianceQtyBase?: number;
      lineStatus: CycleCountLineStatus;
      adjustmentId?: string | null;
      countedBy?: string;
      countedAt?: string;
      reviewedBy?: string;
      reviewedAt?: string;
    },
  ): Promise<CycleCountLine> {
    const res = await db.query<CycleCountLineRow>(
      `UPDATE cycle_count_lines
       SET counted_qty_base = COALESCE($2, counted_qty_base),
           recount_qty_base = COALESCE($3, recount_qty_base),
           final_counted_qty_base = COALESCE($4, final_counted_qty_base),
           variance_qty_base = COALESCE($5, variance_qty_base),
           line_status = $6,
           adjustment_id = COALESCE($7, adjustment_id),
           counted_by = COALESCE($8, counted_by),
           counted_at = COALESCE($9::timestamptz, counted_at),
           reviewed_by = COALESCE($10, reviewed_by),
           reviewed_at = COALESCE($11::timestamptz, reviewed_at)
       WHERE id = $1
       RETURNING *`,
      [
        lineId,
        patch.countedQtyBase ?? null,
        patch.recountQtyBase ?? null,
        patch.finalCountedQtyBase ?? null,
        patch.varianceQtyBase ?? null,
        patch.lineStatus,
        patch.adjustmentId ?? null,
        patch.countedBy ?? null,
        patch.countedAt ?? null,
        patch.reviewedBy ?? null,
        patch.reviewedAt ?? null,
      ],
    );
    return mapLine(res.rows[0]!);
  }

  async updateCycleCountSession(
    db: SqlQueryable,
    sessionId: string,
    expectedVersion: number,
    patch: {
      status: CycleCountStatus;
      approvedBy?: string | null;
      approvedAt?: string | null;
      cancelReason?: string | null;
    },
  ): Promise<CycleCountSession | null> {
    const res = await db.query<CycleCountSessionRow>(
      `UPDATE cycle_count_sessions
       SET status = $3,
           approved_by = COALESCE($4, approved_by),
           approved_at = COALESCE($5::timestamptz, approved_at),
           cancel_reason = COALESCE($6, cancel_reason),
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1 AND version = $2
       RETURNING *`,
      [
        sessionId,
        expectedVersion,
        patch.status,
        patch.approvedBy ?? null,
        patch.approvedAt ?? null,
        patch.cancelReason ?? null,
      ],
    );
    return res.rows[0] ? mapSession(res.rows[0]) : null;
  }

  async listSessionLineStatuses(db: SqlQueryable, sessionId: string): Promise<CycleCountLineStatus[]> {
    const res = await db.query<{ line_status: CycleCountLineStatus }>(
      `SELECT line_status FROM cycle_count_lines WHERE session_id = $1`,
      [sessionId],
    );
    return res.rows.map((r) => r.line_status);
  }

  async lockExceptionForReconciliation(
    db: SqlQueryable,
    exceptionId: string,
  ): Promise<{
    id: string;
    task_id: string;
    warehouse_id: string;
    exception_type: string;
    affected_qty_base: string | number;
    quarantine_location_id: string | null;
    resolution_status: string;
    client_id: string;
    receipt_line_id: string;
    product_id: string;
    source_location_id: string;
    base_uom: string;
  } | null> {
    const res = await db.query<{
      id: string;
      task_id: string;
      warehouse_id: string;
      exception_type: string;
      affected_qty_base: string | number;
      quarantine_location_id: string | null;
      resolution_status: string;
      client_id: string;
      receipt_line_id: string;
      product_id: string;
      source_location_id: string;
      base_uom: string;
    }>(
      `SELECT pe.id,
              pe.task_id,
              pe.warehouse_id,
              pe.exception_type,
              pe.affected_qty_base,
              pe.quarantine_location_id,
              pe.resolution_status,
              pt.client_id,
              pt.receipt_line_id,
              rl.product_id,
              pt.source_location_id,
              p.base_uom
       FROM putaway_exceptions pe
       JOIN putaway_tasks pt ON pt.id = pe.task_id
       JOIN receipt_lines rl ON rl.id = pt.receipt_line_id
       JOIN products p ON p.id = rl.product_id
       WHERE pe.id = $1
       FOR UPDATE OF pe`,
      [exceptionId],
    );
    return res.rows[0] ?? null;
  }

  async findPostedReconciliationByException(
    db: SqlQueryable,
    exceptionId: string,
  ): Promise<Wh06Reconciliation | null> {
    const res = await db.query<ReconciliationRow>(
      `SELECT * FROM wh06_reconciliations
       WHERE putaway_exception_id = $1 AND status = 'posted'`,
      [exceptionId],
    );
    return res.rows[0] ? mapReconciliation(res.rows[0]) : null;
  }

  async insertReconciliation(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      putawayTaskId: string;
      putawayExceptionId: string;
      receiptLineId: string;
      reconciliationType: ReconciliationType;
      affectedQtyBase: number;
      ledgerEntryId: string;
      resolutionNotes: string;
      idempotencyKey: string | null;
      reconciledBy: string;
    },
  ): Promise<Wh06Reconciliation> {
    const id = randomUUID();
    const res = await db.query<ReconciliationRow>(
      `INSERT INTO wh06_reconciliations (
         id, warehouse_id, putaway_task_id, putaway_exception_id, receipt_line_id,
         reconciliation_type, status, affected_qty_base, ledger_entry_id,
         resolution_notes, idempotency_key, reconciled_by, reconciled_at, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,'posted',$7,$8,$9,$10,$11,NOW(),NOW())
       RETURNING *`,
      [
        id,
        data.warehouseId,
        data.putawayTaskId,
        data.putawayExceptionId,
        data.receiptLineId,
        data.reconciliationType,
        data.affectedQtyBase,
        data.ledgerEntryId,
        data.resolutionNotes,
        data.idempotencyKey,
        data.reconciledBy,
      ],
    );
    return mapReconciliation(res.rows[0]!);
  }

  async listReconciliations(
    db: SqlQueryable,
    query: ReconciliationListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: Wh06Reconciliation[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (query.warehouseId) {
      conditions.push(`warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.status) {
      conditions.push(`status = $${idx++}`);
      params.push(query.status);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM wh06_reconciliations ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);
    const rowsRes = await db.query<ReconciliationRow>(
      `SELECT * FROM wh06_reconciliations ${where} ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );
    return { items: rowsRes.rows.map(mapReconciliation), totalItems };
  }
}
