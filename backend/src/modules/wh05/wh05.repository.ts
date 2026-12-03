import { randomUUID } from 'node:crypto';
import type {
  AuditLog,
  AwaitingPutawayLine,
  AwaitingPutawayListQuery,
  PutawayException,
  PutawayExceptionResolutionStatus,
  PutawayExceptionType,
  PutawayOperator,
  PutawayPlacement,
  PutawayPlacementTracking,
  PutawayPriority,
  PutawayTask,
  PutawayTaskDetail,
  PutawayTaskListQuery,
  PutawayTaskStatus,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';

interface PutawayTaskRow {
  id: string;
  task_number: string;
  warehouse_id: string;
  client_id: string;
  receipt_id: string;
  receipt_line_id: string;
  grn_number?: string;
  product_id?: string;
  sku_code?: string;
  product_name?: string;
  base_uom?: string;
  source_location_id: string;
  source_location_code?: string;
  planned_location_id: string | null;
  planned_location_code?: string | null;
  status: PutawayTaskStatus;
  priority: PutawayPriority;
  target_qty_base: string | number;
  placed_qty_base: string | number;
  adjustment_pending_qty_base: string | number;
  reconciled_qty_base: string | number;
  wh06_reconciliation_ref_id: string | null;
  assigned_to: string | null;
  assigned_to_name?: string | null;
  assigned_at: Date | string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  cancelled_at: Date | string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  idempotency_key: string | null;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface PutawayPlacementRow {
  id: string;
  task_id: string;
  receipt_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  source_location_id: string;
  planned_location_id: string | null;
  actual_location_id: string;
  placed_uom_code: string;
  uom_multiplier_snapshot: string | number;
  placed_qty: string | number;
  placed_base_qty: string | number;
  capacity_override_advisory: boolean;
  idempotency_key: string | null;
  wh06_posting_status: 'pending' | 'posted';
  wh06_posted_at: Date | string | null;
  wh06_ledger_ref_id: string | null;
  placed_by: string;
  placed_at: Date | string;
}

interface PutawayPlacementTrackingRow {
  id: string;
  placement_id: string;
  source_tracking_id: string | null;
  product_id: string;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  qty_base: string | number;
}

interface PutawayExceptionRow {
  id: string;
  task_id: string;
  warehouse_id: string;
  exception_type: PutawayExceptionType;
  affected_qty_base: string | number;
  quarantine_location_id: string | null;
  reason: string;
  resolution_status: PutawayExceptionResolutionStatus;
  wh06_reconciliation_ref_id: string | null;
  reported_by: string;
  resolved_by: string | null;
  resolved_at: Date | string | null;
  resolution_notes: string | null;
  created_at: Date | string;
}

export interface ReceiptLineContextRow {
  receipt_line_id: string;
  receipt_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  receiving_location_id: string;
  receipt_status: string;
  putaway_handoff_status: string;
  accepted_base_qty: string | number;
  product_status: string;
  base_uom: string;
  environment_type: string;
  hazard_class: string;
  track_batch: boolean;
  track_serial: boolean;
  track_expiry: boolean;
  weight_kg: string | number | null;
}

export interface DestinationLocationRow {
  id: string;
  warehouse_id: string;
  zone_id: string;
  location_type: string;
  is_leaf_storable: boolean;
  is_putaway_eligible: boolean;
  status: string;
  zone_status: string;
  zone_environment_type: string;
  zone_hazard_class: string;
  warehouse_status: string;
  effective_client_mode: string;
  effective_client_id: string | null;
  capacity_enforcement: string;
  max_weight: string | number | null;
  max_units: number | null;
  unit_of_measure: string | null;
  allocation_ownership_rule: string;
  allocation_active: boolean;
}

function toIso(v: Date | string | null): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toIsoReq(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toNum(v: string | number): number {
  return typeof v === 'string' ? parseFloat(v) : v;
}

function roundQty(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function mapTask(row: PutawayTaskRow): PutawayTask {
  const target = toNum(row.target_qty_base);
  const placed = toNum(row.placed_qty_base);
  const adjPending = toNum(row.adjustment_pending_qty_base);
  const reconciled = toNum(row.reconciled_qty_base);
  return {
    id: row.id,
    taskNumber: row.task_number,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    receiptId: row.receipt_id,
    receiptLineId: row.receipt_line_id,
    ...(row.grn_number !== undefined ? { grnNumber: row.grn_number } : {}),
    ...(row.product_id !== undefined ? { productId: row.product_id } : {}),
    ...(row.sku_code !== undefined ? { skuCode: row.sku_code } : {}),
    ...(row.product_name !== undefined ? { productName: row.product_name } : {}),
    ...(row.base_uom !== undefined ? { baseUom: row.base_uom as PutawayTask['baseUom'] } : {}),
    sourceLocationId: row.source_location_id,
    ...(row.source_location_code !== undefined ? { sourceLocationCode: row.source_location_code } : {}),
    plannedLocationId: row.planned_location_id,
    ...(row.planned_location_code !== undefined ? { plannedLocationCode: row.planned_location_code } : {}),
    status: row.status,
    priority: row.priority,
    targetQtyBase: target,
    placedQtyBase: placed,
    adjustmentPendingQtyBase: adjPending,
    reconciledQtyBase: reconciled,
    outstandingQtyBase: Math.max(0, roundQty(target - placed - adjPending - reconciled)),
    wh06ReconciliationRefId: row.wh06_reconciliation_ref_id,
    assignedTo: row.assigned_to,
    ...(row.assigned_to_name !== undefined ? { assignedToName: row.assigned_to_name } : {}),
    assignedAt: toIso(row.assigned_at),
    startedAt: toIso(row.started_at),
    completedAt: toIso(row.completed_at),
    cancelledAt: toIso(row.cancelled_at),
    cancelledBy: row.cancelled_by,
    cancelReason: row.cancel_reason,
    version: row.version,
    createdBy: row.created_by,
    createdAt: toIsoReq(row.created_at),
    updatedAt: toIsoReq(row.updated_at),
  };
}

function mapPlacement(row: PutawayPlacementRow): PutawayPlacement {
  return {
    id: row.id,
    taskId: row.task_id,
    receiptLineId: row.receipt_line_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    sourceLocationId: row.source_location_id,
    plannedLocationId: row.planned_location_id,
    actualLocationId: row.actual_location_id,
    placedUomCode: row.placed_uom_code as PutawayPlacement['placedUomCode'],
    uomMultiplierSnapshot: toNum(row.uom_multiplier_snapshot),
    placedQty: toNum(row.placed_qty),
    placedBaseQty: toNum(row.placed_base_qty),
    capacityOverrideAdvisory: row.capacity_override_advisory,
    wh06PostingStatus: row.wh06_posting_status,
    wh06PostedAt: toIso(row.wh06_posted_at),
    wh06LedgerRefId: row.wh06_ledger_ref_id,
    placedBy: row.placed_by,
    placedAt: toIsoReq(row.placed_at),
  };
}

function mapTracking(row: PutawayPlacementTrackingRow): PutawayPlacementTracking {
  return {
    id: row.id,
    placementId: row.placement_id,
    sourceTrackingId: row.source_tracking_id,
    productId: row.product_id,
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: row.expiry_date
      ? row.expiry_date instanceof Date
        ? row.expiry_date.toISOString().substring(0, 10)
        : String(row.expiry_date).substring(0, 10)
      : null,
    qtyBase: toNum(row.qty_base),
  };
}

function mapException(row: PutawayExceptionRow): PutawayException {
  return {
    id: row.id,
    taskId: row.task_id,
    warehouseId: row.warehouse_id,
    exceptionType: row.exception_type,
    affectedQtyBase: toNum(row.affected_qty_base),
    quarantineLocationId: row.quarantine_location_id,
    reason: row.reason,
    resolutionStatus: row.resolution_status,
    wh06ReconciliationRefId: row.wh06_reconciliation_ref_id,
    reportedBy: row.reported_by,
    resolvedBy: row.resolved_by,
    resolvedAt: toIso(row.resolved_at),
    resolutionNotes: row.resolution_notes,
    createdAt: toIsoReq(row.created_at),
  };
}

function generateTaskNumber(): string {
  const today = new Date().toISOString().substring(0, 10).replace(/-/g, '');
  const seq = Math.floor(1000 + Math.random() * 9000);
  return `PUT-${today}-${seq}`;
}

export class Wh05Repository {
  async listAwaitingPutawayLines(
    db: SqlQueryable,
    query: AwaitingPutawayListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: AwaitingPutawayLine[]; totalItems: number }> {
    const conditions: string[] = [
      `r.status = 'completed'`,
      `rl.putaway_handoff_status = 'awaiting_putaway'`,
      `rl.accepted_base_qty > 0`,
    ];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`r.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`rl.client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`r.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM receipt_lines rl
       JOIN receipts r ON r.id = rl.receipt_id
       ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);

    const rowsRes = await db.query<{
      receipt_line_id: string;
      receipt_id: string;
      grn_number: string;
      warehouse_id: string;
      warehouse_code: string;
      warehouse_name: string;
      client_id: string;
      client_code: string;
      client_name: string;
      product_id: string;
      sku_code: string;
      product_name: string;
      base_uom: string;
      track_batch: boolean;
      track_serial: boolean;
      track_expiry: boolean;
      source_location_id: string;
      source_location_code: string;
      accepted_base_qty: string | number;
      allocated_qty: string | number;
      completed_at: Date | string;
    }>(
      `SELECT rl.id AS receipt_line_id,
              r.id AS receipt_id,
              r.grn_number,
              r.warehouse_id,
              w.code AS warehouse_code,
              w.name AS warehouse_name,
              rl.client_id,
              c.code AS client_code,
              c.display_name AS client_name,
              rl.product_id,
              p.sku_code,
              p.name AS product_name,
              p.base_uom,
              p.track_batch,
              p.track_serial,
              p.track_expiry,
              r.receiving_location_id AS source_location_id,
              sl.location_code AS source_location_code,
              rl.accepted_base_qty,
              COALESCE((
                SELECT SUM(CASE WHEN pt.status = 'cancelled' THEN 0 ELSE pt.target_qty_base END)
                FROM putaway_tasks pt
                WHERE pt.receipt_line_id = rl.id
              ), 0) AS allocated_qty,
              r.completed_at
       FROM receipt_lines rl
       JOIN receipts r ON r.id = rl.receipt_id
       JOIN warehouses w ON w.id = r.warehouse_id
       JOIN clients c ON c.id = rl.client_id
       JOIN products p ON p.id = rl.product_id
       JOIN locations sl ON sl.id = r.receiving_location_id
       ${where}
       ORDER BY r.completed_at ASC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );

    const items: AwaitingPutawayLine[] = rowsRes.rows.map((r) => {
      const accepted = toNum(r.accepted_base_qty);
      const allocated = toNum(r.allocated_qty);
      return {
        receiptLineId: r.receipt_line_id,
        receiptId: r.receipt_id,
        grnNumber: r.grn_number,
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        warehouseName: r.warehouse_name,
        clientId: r.client_id,
        clientCode: r.client_code,
        clientName: r.client_name,
        productId: r.product_id,
        skuCode: r.sku_code,
        productName: r.product_name,
        baseUom: r.base_uom as AwaitingPutawayLine['baseUom'],
        trackBatch: r.track_batch,
        trackSerial: r.track_serial,
        trackExpiry: r.track_expiry,
        sourceLocationId: r.source_location_id,
        sourceLocationCode: r.source_location_code,
        acceptedBaseQty: accepted,
        allocatedTaskQtyBase: allocated,
        remainingUnassignedBaseQty: Math.max(0, roundQty(accepted - allocated)),
        completedAt: toIsoReq(r.completed_at),
      };
    });

    return { items, totalItems };
  }

  async lockReceiptLineContext(
    db: SqlQueryable,
    receiptLineId: string,
  ): Promise<ReceiptLineContextRow | null> {
    const res = await db.query<ReceiptLineContextRow>(
      `SELECT rl.id AS receipt_line_id,
              r.id AS receipt_id,
              r.warehouse_id,
              rl.client_id,
              rl.product_id,
              r.receiving_location_id,
              r.status AS receipt_status,
              rl.putaway_handoff_status,
              rl.accepted_base_qty,
              p.status AS product_status,
              p.base_uom,
              p.environment_type,
              p.hazard_class,
              p.track_batch,
              p.track_serial,
              p.track_expiry,
              p.weight_kg
       FROM receipt_lines rl
       JOIN receipts r ON r.id = rl.receipt_id
       JOIN products p ON p.id = rl.product_id
       WHERE rl.id = $1
       FOR UPDATE`,
      [receiptLineId],
    );
    return res.rows[0] ?? null;
  }

  async findTaskByIdempotencyKey(
    db: SqlQueryable,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<PutawayTask | null> {
    const res = await db.query<PutawayTaskRow>(
      `SELECT * FROM putaway_tasks WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ? mapTask(res.rows[0]) : null;
  }

  async findActiveTaskByReceiptLine(
    db: SqlQueryable,
    receiptLineId: string,
  ): Promise<PutawayTask | null> {
    const res = await db.query<PutawayTaskRow>(
      `SELECT * FROM putaway_tasks
       WHERE receipt_line_id = $1 AND status NOT IN ('completed', 'cancelled')`,
      [receiptLineId],
    );
    return res.rows[0] ? mapTask(res.rows[0]) : null;
  }

  async sumCompletedOrReconciledForLine(
    db: SqlQueryable,
    receiptLineId: string,
  ): Promise<{ placed: number; reconciled: number }> {
    const res = await db.query<{ placed: string | number; reconciled: string | number }>(
      `SELECT COALESCE(SUM(placed_qty_base), 0) AS placed,
              COALESCE(SUM(reconciled_qty_base), 0) AS reconciled
       FROM putaway_tasks
       WHERE receipt_line_id = $1 AND status <> 'cancelled'`,
      [receiptLineId],
    );
    return {
      placed: toNum(res.rows[0]!.placed),
      reconciled: toNum(res.rows[0]!.reconciled),
    };
  }

  async insertTask(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      clientId: string;
      receiptId: string;
      receiptLineId: string;
      sourceLocationId: string;
      plannedLocationId: string | null;
      priority: PutawayPriority;
      targetQtyBase: number;
      idempotencyKey: string | null;
      createdBy: string;
    },
  ): Promise<PutawayTask> {
    const id = randomUUID();
    const taskNumber = generateTaskNumber();
    const res = await db.query<PutawayTaskRow>(
      `INSERT INTO putaway_tasks (
         id, task_number, warehouse_id, client_id, receipt_id, receipt_line_id,
         source_location_id, planned_location_id, status, priority,
         target_qty_base, placed_qty_base, adjustment_pending_qty_base, reconciled_qty_base,
         idempotency_key, version, created_by, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10,0,0,0,$11,1,$12,NOW(),NOW())
       RETURNING *`,
      [
        id,
        taskNumber,
        data.warehouseId,
        data.clientId,
        data.receiptId,
        data.receiptLineId,
        data.sourceLocationId,
        data.plannedLocationId,
        data.priority,
        data.targetQtyBase,
        data.idempotencyKey,
        data.createdBy,
      ],
    );
    return mapTask(res.rows[0]!);
  }

  async lockTaskForUpdate(db: SqlQueryable, taskId: string): Promise<PutawayTask | null> {
    const res = await db.query<PutawayTaskRow>(
      `SELECT * FROM putaway_tasks WHERE id = $1 FOR UPDATE`,
      [taskId],
    );
    return res.rows[0] ? mapTask(res.rows[0]) : null;
  }

  async getTaskById(
    db: SqlQueryable,
    taskId: string,
    warehouseIds?: string[],
  ): Promise<PutawayTaskDetail | null> {
    let whereClause = 'WHERE pt.id = $1';
    const params: unknown[] = [taskId];
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map((_, i) => `$${i + 2}`).join(',');
      whereClause += ` AND pt.warehouse_id IN (${pls})`;
      params.push(...warehouseIds);
    }

    const taskRes = await db.query<PutawayTaskRow>(
      `SELECT pt.*,
              r.grn_number,
              rl.product_id,
              p.sku_code,
              p.name AS product_name,
              p.base_uom,
              sl.location_code AS source_location_code,
              pl.location_code AS planned_location_code,
              au.full_name AS assigned_to_name
       FROM putaway_tasks pt
       JOIN receipts r ON r.id = pt.receipt_id
       JOIN receipt_lines rl ON rl.id = pt.receipt_line_id
       JOIN products p ON p.id = rl.product_id
       JOIN locations sl ON sl.id = pt.source_location_id
       LEFT JOIN locations pl ON pl.id = pt.planned_location_id
       LEFT JOIN users au ON au.id = pt.assigned_to
       ${whereClause}`,
      params,
    );
    if (taskRes.rows.length === 0) return null;
    const task = mapTask(taskRes.rows[0]!);

    const placementsRes = await db.query<PutawayPlacementRow>(
      `SELECT * FROM putaway_placements WHERE task_id = $1 ORDER BY placed_at ASC`,
      [taskId],
    );
    const placementIds = placementsRes.rows.map((p) => p.id);
    const trackingByPlacement = new Map<string, PutawayPlacementTracking[]>();
    if (placementIds.length > 0) {
      const pls = placementIds.map((_, i) => `$${i + 1}`).join(',');
      const trRes = await db.query<PutawayPlacementTrackingRow>(
        `SELECT * FROM putaway_placement_tracking WHERE placement_id IN (${pls})`,
        placementIds,
      );
      for (const tr of trRes.rows) {
        const list = trackingByPlacement.get(tr.placement_id) ?? [];
        list.push(mapTracking(tr));
        trackingByPlacement.set(tr.placement_id, list);
      }
    }

    const placements = placementsRes.rows.map((p) => ({
      ...mapPlacement(p),
      tracking: trackingByPlacement.get(p.id) ?? [],
    }));

    const exceptionsRes = await db.query<PutawayExceptionRow>(
      `SELECT * FROM putaway_exceptions WHERE task_id = $1 ORDER BY created_at ASC`,
      [taskId],
    );

    return {
      ...task,
      placements,
      exceptions: exceptionsRes.rows.map(mapException),
    };
  }

  async listTasks(
    db: SqlQueryable,
    query: PutawayTaskListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: PutawayTask[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`pt.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`pt.client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (query.status) {
      conditions.push(`pt.status = $${idx++}`);
      params.push(query.status);
    }
    if (query.priority) {
      conditions.push(`pt.priority = $${idx++}`);
      params.push(query.priority);
    }
    if (query.assignedTo) {
      conditions.push(`pt.assigned_to = $${idx++}`);
      params.push(query.assignedTo);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`pt.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM putaway_tasks pt ${where}`,
      params,
    );
    const totalItems = parseInt(countRes.rows[0]!.count, 10);

    const rowsRes = await db.query<PutawayTaskRow>(
      `SELECT pt.*,
              r.grn_number,
              rl.product_id,
              p.sku_code,
              p.name AS product_name,
              p.base_uom,
              sl.location_code AS source_location_code,
              pl.location_code AS planned_location_code,
              au.full_name AS assigned_to_name
       FROM putaway_tasks pt
       JOIN receipts r ON r.id = pt.receipt_id
       JOIN receipt_lines rl ON rl.id = pt.receipt_line_id
       JOIN products p ON p.id = rl.product_id
       JOIN locations sl ON sl.id = pt.source_location_id
       LEFT JOIN locations pl ON pl.id = pt.planned_location_id
       LEFT JOIN users au ON au.id = pt.assigned_to
       ${where}
       ORDER BY pt.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );

    return { items: rowsRes.rows.map(mapTask), totalItems };
  }

  async listEligibleOperators(
    db: SqlQueryable,
    warehouseId: string,
    executeRoles: readonly string[],
  ): Promise<PutawayOperator[]> {
    const rolePls = executeRoles.map((_, i) => `$${i + 2}`).join(',');
    const res = await db.query<{ id: string; full_name: string; role: string }>(
      `SELECT u.id, u.full_name, ur.role
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       WHERE u.is_active = true
         AND ur.role IN (${rolePls})
         AND (
           u.has_global_warehouse_access = true
           OR EXISTS (
             SELECT 1 FROM user_warehouse_scopes uws
             WHERE uws.user_id = u.id AND uws.warehouse_id = $1
           )
         )
       ORDER BY u.full_name ASC, ur.role ASC`,
      [warehouseId, ...executeRoles],
    );

    const grouped = new Map<string, PutawayOperator>();
    for (const row of res.rows) {
      const existing = grouped.get(row.id);
      if (existing) {
        if (!existing.roles.includes(row.role)) existing.roles.push(row.role);
      } else {
        grouped.set(row.id, { id: row.id, fullName: row.full_name, roles: [row.role] });
      }
    }
    return Array.from(grouped.values());
  }

  async updateTask(
    db: SqlQueryable,
    taskId: string,
    expectedVersion: number,
    patch: {
      status?: PutawayTaskStatus | undefined;
      assignedTo?: string | null | undefined;
      assignedAt?: string | null | undefined;
      plannedLocationId?: string | null | undefined;
      priority?: PutawayPriority | undefined;
      startedAt?: string | undefined;
      completedAt?: string | undefined;
      cancelledAt?: string | undefined;
      cancelledBy?: string | undefined;
      cancelReason?: string | undefined;
      placedQtyBase?: number | undefined;
      adjustmentPendingQtyBase?: number | undefined;
    },
  ): Promise<PutawayTask> {
    const sets: string[] = [`version = version + 1`, `updated_at = NOW()`];
    const params: unknown[] = [];
    let idx = 1;

    if (patch.status !== undefined) { sets.push(`status = $${idx++}`); params.push(patch.status); }
    if (patch.assignedTo !== undefined) { sets.push(`assigned_to = $${idx++}`); params.push(patch.assignedTo); }
    if (patch.assignedAt !== undefined) { sets.push(`assigned_at = $${idx++}`); params.push(patch.assignedAt); }
    if (patch.plannedLocationId !== undefined) { sets.push(`planned_location_id = $${idx++}`); params.push(patch.plannedLocationId); }
    if (patch.priority !== undefined) { sets.push(`priority = $${idx++}`); params.push(patch.priority); }
    if (patch.startedAt !== undefined) { sets.push(`started_at = $${idx++}`); params.push(patch.startedAt); }
    if (patch.completedAt !== undefined) { sets.push(`completed_at = $${idx++}`); params.push(patch.completedAt); }
    if (patch.cancelledAt !== undefined) { sets.push(`cancelled_at = $${idx++}`); params.push(patch.cancelledAt); }
    if (patch.cancelledBy !== undefined) { sets.push(`cancelled_by = $${idx++}`); params.push(patch.cancelledBy); }
    if (patch.cancelReason !== undefined) { sets.push(`cancel_reason = $${idx++}`); params.push(patch.cancelReason); }
    if (patch.placedQtyBase !== undefined) { sets.push(`placed_qty_base = $${idx++}`); params.push(patch.placedQtyBase); }
    if (patch.adjustmentPendingQtyBase !== undefined) { sets.push(`adjustment_pending_qty_base = $${idx++}`); params.push(patch.adjustmentPendingQtyBase); }

    const res = await db.query<PutawayTaskRow>(
      `UPDATE putaway_tasks SET ${sets.join(', ')}
       WHERE id = $${idx++} AND version = $${idx++}
       RETURNING *`,
      [...params, taskId, expectedVersion],
    );
    if (res.rows.length === 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Putaway task was modified concurrently. Refresh and retry.',
      });
    }
    return mapTask(res.rows[0]!);
  }

  async getDestinationLocation(
    db: SqlQueryable,
    locationId: string,
    warehouseId: string,
    clientId: string,
  ): Promise<DestinationLocationRow | null> {
    const res = await db.query<DestinationLocationRow>(
      `SELECT l.id,
              l.warehouse_id,
              l.zone_id,
              l.location_type,
              l.is_leaf_storable,
              l.is_putaway_eligible,
              l.status,
              z.status AS zone_status,
              z.environment_type AS zone_environment_type,
              z.hazard_class AS zone_hazard_class,
              w.status AS warehouse_status,
              CASE
                WHEN l.client_allocation_override = 'inherit' THEN z.client_allocation_mode
                ELSE l.client_allocation_override
              END AS effective_client_mode,
              CASE
                WHEN l.client_allocation_override = 'inherit' THEN z.default_client_id
                ELSE l.override_client_id
              END AS effective_client_id,
              l.capacity_enforcement,
              l.max_weight,
              l.max_units,
              l.unit_of_measure,
              cwa.ownership_rule AS allocation_ownership_rule,
              cwa.is_active AS allocation_active
       FROM locations l
       JOIN zones z ON z.id = l.zone_id
       JOIN warehouses w ON w.id = l.warehouse_id
       JOIN client_warehouse_allocations cwa
         ON cwa.warehouse_id = l.warehouse_id AND cwa.client_id = $3
       WHERE l.id = $1 AND l.warehouse_id = $2`,
      [locationId, warehouseId, clientId],
    );
    return res.rows[0] ?? null;
  }

  async getProductUom(
    db: SqlQueryable,
    productId: string,
    uomCode: string,
  ): Promise<{ uom_code: string; base_quantity_multiplier: string | number } | null> {
    const res = await db.query<{ uom_code: string; base_quantity_multiplier: string | number }>(
      `SELECT uom_code, base_quantity_multiplier FROM product_uoms WHERE product_id = $1 AND uom_code = $2`,
      [productId, uomCode],
    );
    return res.rows[0] ?? null;
  }

  async findPlacementByIdempotencyKey(
    db: SqlQueryable,
    taskId: string,
    idempotencyKey: string,
  ): Promise<PutawayPlacement | null> {
    const res = await db.query<PutawayPlacementRow>(
      `SELECT * FROM putaway_placements WHERE task_id = $1 AND idempotency_key = $2`,
      [taskId, idempotencyKey],
    );
    return res.rows[0] ? mapPlacement(res.rows[0]) : null;
  }

  async insertPlacement(
    db: SqlQueryable,
    data: {
      taskId: string;
      receiptLineId: string;
      warehouseId: string;
      clientId: string;
      productId: string;
      sourceLocationId: string;
      plannedLocationId: string | null;
      actualLocationId: string;
      placedUomCode: string;
      uomMultiplierSnapshot: number;
      placedQty: number;
      placedBaseQty: number;
      capacityOverrideAdvisory: boolean;
      idempotencyKey: string | null;
      placedBy: string;
    },
  ): Promise<PutawayPlacement> {
    const id = randomUUID();
    const res = await db.query<PutawayPlacementRow>(
      `INSERT INTO putaway_placements (
         id, task_id, receipt_line_id, warehouse_id, client_id, product_id,
         source_location_id, planned_location_id, actual_location_id,
         placed_uom_code, uom_multiplier_snapshot, placed_qty, placed_base_qty,
         capacity_override_advisory, idempotency_key, wh06_posting_status,
         placed_by, placed_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'pending',$16,NOW())
       RETURNING *`,
      [
        id,
        data.taskId,
        data.receiptLineId,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.sourceLocationId,
        data.plannedLocationId,
        data.actualLocationId,
        data.placedUomCode,
        data.uomMultiplierSnapshot,
        data.placedQty,
        data.placedBaseQty,
        data.capacityOverrideAdvisory,
        data.idempotencyKey,
        data.placedBy,
      ],
    );
    return mapPlacement(res.rows[0]!);
  }

  async insertPlacementTracking(
    db: SqlQueryable,
    data: {
      placementId: string;
      sourceTrackingId: string | null;
      productId: string;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      qtyBase: number;
    },
  ): Promise<PutawayPlacementTracking> {
    const id = randomUUID();
    const res = await db.query<PutawayPlacementTrackingRow>(
      `INSERT INTO putaway_placement_tracking (
         id, placement_id, source_tracking_id, product_id,
         batch_number, serial_number, expiry_date, qty_base
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [
        id,
        data.placementId,
        data.sourceTrackingId,
        data.productId,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.qtyBase,
      ],
    );
    return mapTracking(res.rows[0]!);
  }

  async markReceiptLinePutawayCompleted(db: SqlQueryable, receiptLineId: string): Promise<void> {
    await db.query(
      `UPDATE receipt_lines SET putaway_handoff_status = 'putaway_completed', updated_at = NOW()
       WHERE id = $1`,
      [receiptLineId],
    );
  }

  async insertException(
    db: SqlQueryable,
    data: {
      taskId: string;
      warehouseId: string;
      exceptionType: PutawayExceptionType;
      affectedQtyBase: number;
      quarantineLocationId: string | null;
      reason: string;
      reportedBy: string;
    },
  ): Promise<PutawayException> {
    const id = randomUUID();
    const res = await db.query<PutawayExceptionRow>(
      `INSERT INTO putaway_exceptions (
         id, task_id, warehouse_id, exception_type, affected_qty_base,
         quarantine_location_id, reason, resolution_status, reported_by, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,NOW())
       RETURNING *`,
      [
        id,
        data.taskId,
        data.warehouseId,
        data.exceptionType,
        data.affectedQtyBase,
        data.quarantineLocationId,
        data.reason,
        data.reportedBy,
      ],
    );
    return mapException(res.rows[0]!);
  }

  async getExceptionById(
    db: SqlQueryable,
    exceptionId: string,
    taskId: string,
  ): Promise<PutawayException | null> {
    const res = await db.query<PutawayExceptionRow>(
      `SELECT * FROM putaway_exceptions WHERE id = $1 AND task_id = $2`,
      [exceptionId, taskId],
    );
    return res.rows[0] ? mapException(res.rows[0]) : null;
  }

  async resolveException(
    db: SqlQueryable,
    exceptionId: string,
    data: {
      resolutionStatus: PutawayExceptionResolutionStatus;
      resolvedBy: string;
      resolutionNotes: string;
      quarantineLocationId?: string | null | undefined;
    },
  ): Promise<PutawayException> {
    const res = await db.query<PutawayExceptionRow>(
      `UPDATE putaway_exceptions
       SET resolution_status = $1,
           resolved_by = $2,
           resolved_at = NOW(),
           resolution_notes = $3,
           quarantine_location_id = COALESCE($4, quarantine_location_id)
       WHERE id = $5
       RETURNING *`,
      [
        data.resolutionStatus,
        data.resolvedBy,
        data.resolutionNotes,
        data.quarantineLocationId ?? null,
        exceptionId,
      ],
    );
    return mapException(res.rows[0]!);
  }

  async insertAuditLog(
    db: SqlQueryable,
    entry: Omit<AuditLog, 'id' | 'createdAt'>,
  ): Promise<void> {
    await db.query(
      `INSERT INTO audit_logs (
         id, entity_type, entity_id, warehouse_id, action,
         actor_id, actor_role, source_system, request_id,
         previous_value, new_value, reason
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12)`,
      [
        randomUUID(),
        entry.entityType,
        entry.entityId,
        entry.warehouseId,
        entry.action,
        entry.actorId,
        entry.actorRole,
        entry.sourceSystem,
        entry.requestId,
        entry.previousValue ? JSON.stringify(entry.previousValue) : null,
        entry.newValue ? JSON.stringify(entry.newValue) : null,
        entry.reason,
      ],
    );
  }
}
