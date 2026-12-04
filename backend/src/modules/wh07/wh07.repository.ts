import { randomUUID } from 'node:crypto';
import type {
  InternalMovementException,
  InternalMovementExecution,
  InternalMovementTask,
  InventoryMovementType,
  MovementExecutionListQuery,
  MovementExceptionResolutionStatus,
  MovementExceptionType,
  MovementTaskListQuery,
  MovementTaskPriority,
  MovementTaskStatus,
  MovementTaskType,
  ReplenishmentSlottingRule,
  SlottingRuleListQuery,
  StockState,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

function toIsoReq(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toIsoOpt(v: Date | string | null): string | null {
  return v ? toIsoReq(v) : null;
}

function toDateOpt(v: Date | string | null): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function toNum(v: string | number): number {
  return typeof v === 'number' ? v : parseFloat(v);
}

export interface Wh07ContextRow {
  warehouse_status: string;
  allocation_active: boolean;
  allocation_ownership_rule: string;
  product_status: string;
  base_uom: 'unit' | 'kg' | 'litre';
  picking_rule: 'FIFO' | 'FEFO' | 'LIFO';
  track_batch: boolean;
  track_serial: boolean;
  track_expiry: boolean;
  environment_type: string;
  hazard_class: string;
  weight_kg: string | number | null;
}

export interface Wh07LocationRow {
  id: string;
  warehouse_id: string;
  location_code: string;
  location_type: string;
  status: string;
  is_leaf_storable: boolean;
  is_picking_eligible: boolean;
  is_replenishment_eligible: boolean;
  capacity_enforcement: string;
  max_weight: string | number | null;
  max_units: number | null;
  unit_of_measure: string | null;
  zone_environment_type: string;
  zone_hazard_class: string;
  effective_client_mode: string;
  effective_client_id: string | null;
}

interface SlottingRuleRow {
  id: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  base_uom?: 'unit' | 'kg' | 'litre';
  pick_location_id: string;
  pick_location_code?: string;
  min_qty_base: string | number;
  max_qty_base: string | number;
  preferred_replenish_uom: ReplenishmentSlottingRule['preferredReplenishUom'];
  is_active: boolean;
  version: number;
  created_by: string;
  updated_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface MovementTaskRow {
  id: string;
  task_number: string;
  task_type: MovementTaskType;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  base_uom?: 'unit' | 'kg' | 'litre';
  slotting_rule_id: string | null;
  source_location_id: string | null;
  source_location_code?: string | null;
  suggested_source_location_id: string | null;
  suggested_source_location_code?: string | null;
  source_override_reason: string | null;
  destination_location_id: string;
  destination_location_code?: string;
  stock_state: StockState;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  target_qty_base: string | number;
  moved_qty_base: string | number;
  shortage_qty_base: string | number;
  status: MovementTaskStatus;
  priority: MovementTaskPriority;
  assigned_to: string | null;
  assigned_to_name?: string | null;
  assigned_at: Date | string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  cancelled_at: Date | string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ExecutionRow {
  id: string;
  execution_number: string;
  execution_mode: InternalMovementExecution['executionMode'];
  task_id: string | null;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  sku_code?: string;
  from_location_id: string;
  from_location_code?: string;
  to_location_id: string;
  to_location_code?: string;
  stock_state: StockState;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  moved_uom_code: InternalMovementExecution['movedUomCode'];
  uom_multiplier_snapshot: string | number;
  moved_qty: string | number;
  moved_base_qty: string | number;
  capacity_override_advisory: boolean;
  reason_code: string | null;
  reason_notes: string | null;
  transfer_group_id: string;
  out_ledger_entry_id: string;
  in_ledger_entry_id: string;
  request_fingerprint: string | null;
  executed_by: string;
  executed_at: Date | string;
}

interface ExceptionRow {
  id: string;
  task_id: string;
  warehouse_id: string;
  exception_type: MovementExceptionType;
  affected_qty_base: string | number;
  reason: string;
  resolution_status: MovementExceptionResolutionStatus;
  reported_by: string;
  resolved_by: string | null;
  resolved_at: Date | string | null;
  resolution_notes: string | null;
  created_at: Date | string;
}

function mapSlottingRule(r: SlottingRuleRow): ReplenishmentSlottingRule {
  return {
    id: r.id,
    warehouseId: r.warehouse_id,
    ...(r.warehouse_code !== undefined ? { warehouseCode: r.warehouse_code } : {}),
    clientId: r.client_id,
    ...(r.client_code !== undefined ? { clientCode: r.client_code } : {}),
    productId: r.product_id,
    ...(r.sku_code !== undefined ? { skuCode: r.sku_code } : {}),
    ...(r.product_name !== undefined ? { productName: r.product_name } : {}),
    ...(r.base_uom !== undefined ? { baseUom: r.base_uom } : {}),
    pickLocationId: r.pick_location_id,
    ...(r.pick_location_code !== undefined ? { pickLocationCode: r.pick_location_code } : {}),
    minQtyBase: toNum(r.min_qty_base),
    maxQtyBase: toNum(r.max_qty_base),
    preferredReplenishUom: r.preferred_replenish_uom,
    isActive: r.is_active,
    version: r.version,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    createdAt: toIsoReq(r.created_at),
    updatedAt: toIsoReq(r.updated_at),
  };
}

function mapTask(r: MovementTaskRow): InternalMovementTask {
  const target = toNum(r.target_qty_base);
  const moved = toNum(r.moved_qty_base);
  const shortage = toNum(r.shortage_qty_base);
  return {
    id: r.id,
    taskNumber: r.task_number,
    taskType: r.task_type,
    warehouseId: r.warehouse_id,
    ...(r.warehouse_code !== undefined ? { warehouseCode: r.warehouse_code } : {}),
    clientId: r.client_id,
    ...(r.client_code !== undefined ? { clientCode: r.client_code } : {}),
    productId: r.product_id,
    ...(r.sku_code !== undefined ? { skuCode: r.sku_code } : {}),
    ...(r.product_name !== undefined ? { productName: r.product_name } : {}),
    ...(r.base_uom !== undefined ? { baseUom: r.base_uom } : {}),
    slottingRuleId: r.slotting_rule_id,
    sourceLocationId: r.source_location_id,
    ...(r.source_location_code !== undefined ? { sourceLocationCode: r.source_location_code } : {}),
    suggestedSourceLocationId: r.suggested_source_location_id,
    ...(r.suggested_source_location_code !== undefined
      ? { suggestedSourceLocationCode: r.suggested_source_location_code }
      : {}),
    sourceOverrideReason: r.source_override_reason,
    destinationLocationId: r.destination_location_id,
    ...(r.destination_location_code !== undefined
      ? { destinationLocationCode: r.destination_location_code }
      : {}),
    stockState: r.stock_state,
    batchNumber: r.batch_number,
    serialNumber: r.serial_number,
    expiryDate: toDateOpt(r.expiry_date),
    targetQtyBase: target,
    movedQtyBase: moved,
    shortageQtyBase: shortage,
    remainingQtyBase: Math.max(0, Math.round((target - moved - shortage) * 10000) / 10000),
    status: r.status,
    priority: r.priority,
    assignedTo: r.assigned_to,
    ...(r.assigned_to_name !== undefined ? { assignedToName: r.assigned_to_name } : {}),
    assignedAt: toIsoOpt(r.assigned_at),
    startedAt: toIsoOpt(r.started_at),
    completedAt: toIsoOpt(r.completed_at),
    cancelledAt: toIsoOpt(r.cancelled_at),
    cancelledBy: r.cancelled_by,
    cancelReason: r.cancel_reason,
    version: r.version,
    createdBy: r.created_by,
    createdAt: toIsoReq(r.created_at),
    updatedAt: toIsoReq(r.updated_at),
  };
}

function mapExecution(r: ExecutionRow): InternalMovementExecution {
  return {
    id: r.id,
    executionNumber: r.execution_number,
    executionMode: r.execution_mode,
    taskId: r.task_id,
    warehouseId: r.warehouse_id,
    clientId: r.client_id,
    productId: r.product_id,
    ...(r.sku_code !== undefined ? { skuCode: r.sku_code } : {}),
    fromLocationId: r.from_location_id,
    ...(r.from_location_code !== undefined ? { fromLocationCode: r.from_location_code } : {}),
    toLocationId: r.to_location_id,
    ...(r.to_location_code !== undefined ? { toLocationCode: r.to_location_code } : {}),
    stockState: r.stock_state,
    batchNumber: r.batch_number,
    serialNumber: r.serial_number,
    expiryDate: toDateOpt(r.expiry_date),
    movedUomCode: r.moved_uom_code,
    uomMultiplierSnapshot: toNum(r.uom_multiplier_snapshot),
    movedQty: toNum(r.moved_qty),
    movedBaseQty: toNum(r.moved_base_qty),
    capacityOverrideAdvisory: r.capacity_override_advisory,
    reasonCode: r.reason_code,
    reasonNotes: r.reason_notes,
    transferGroupId: r.transfer_group_id,
    outLedgerEntryId: r.out_ledger_entry_id,
    inLedgerEntryId: r.in_ledger_entry_id,
    executedBy: r.executed_by,
    executedAt: toIsoReq(r.executed_at),
  };
}

function mapException(r: ExceptionRow): InternalMovementException {
  return {
    id: r.id,
    taskId: r.task_id,
    warehouseId: r.warehouse_id,
    exceptionType: r.exception_type,
    affectedQtyBase: toNum(r.affected_qty_base),
    reason: r.reason,
    resolutionStatus: r.resolution_status,
    reportedBy: r.reported_by,
    resolvedBy: r.resolved_by,
    resolvedAt: toIsoOpt(r.resolved_at),
    resolutionNotes: r.resolution_notes,
    createdAt: toIsoReq(r.created_at),
  };
}

function genDocNum(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 6).toUpperCase()}`;
}

export class Wh07Repository {
  async isUserActive(db: SqlQueryable, userId: string): Promise<boolean> {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE id = $1 AND is_active = true`,
      [userId],
    );
    return res.rows.length > 0;
  }

  async getContext(
    db: SqlQueryable,
    warehouseId: string,
    clientId: string,
    productId: string,
  ): Promise<Wh07ContextRow | null> {
    const res = await db.query<Wh07ContextRow>(
      `SELECT w.status AS warehouse_status,
              cwa.is_active AS allocation_active,
              cwa.ownership_rule AS allocation_ownership_rule,
              p.status AS product_status,
              p.base_uom,
              p.picking_rule,
              p.track_batch,
              p.track_serial,
              p.track_expiry,
              p.environment_type,
              p.hazard_class,
              p.weight_kg
       FROM warehouses w
       JOIN client_warehouse_allocations cwa
         ON cwa.warehouse_id = w.id AND cwa.client_id = $2
       JOIN products p
         ON p.id = $3 AND p.client_id = $2
       WHERE w.id = $1`,
      [warehouseId, clientId, productId],
    );
    return res.rows[0] ?? null;
  }

  async getLocation(
    db: SqlQueryable,
    warehouseId: string,
    locationId: string,
  ): Promise<Wh07LocationRow | null> {
    const res = await db.query<Wh07LocationRow>(
      `SELECT l.id,
              l.warehouse_id,
              l.location_code,
              l.location_type,
              l.status,
              l.is_leaf_storable,
              l.is_picking_eligible,
              l.is_replenishment_eligible,
              l.capacity_enforcement,
              l.max_weight,
              l.max_units,
              l.unit_of_measure,
              z.environment_type AS zone_environment_type,
              z.hazard_class AS zone_hazard_class,
              CASE
                WHEN l.client_allocation_override = 'dedicated' THEN 'dedicated'
                WHEN l.client_allocation_override = 'shared' THEN 'shared'
                ELSE z.client_allocation_mode
              END AS effective_client_mode,
              CASE
                WHEN l.client_allocation_override = 'dedicated' THEN l.override_client_id
                WHEN l.client_allocation_override = 'shared' THEN NULL
                ELSE z.default_client_id
              END AS effective_client_id
       FROM locations l
       JOIN zones z ON z.id = l.zone_id AND z.warehouse_id = l.warehouse_id
       WHERE l.warehouse_id = $1 AND l.id = $2`,
      [warehouseId, locationId],
    );
    return res.rows[0] ?? null;
  }

  async getProductUomMultiplier(
    db: SqlQueryable,
    productId: string,
    uomCode: string,
  ): Promise<number | null> {
    const res = await db.query<{ base_quantity_multiplier: string | number }>(
      `SELECT base_quantity_multiplier
       FROM product_uoms
       WHERE product_id = $1 AND uom_code = $2`,
      [productId, uomCode],
    );
    return res.rows[0] ? toNum(res.rows[0].base_quantity_multiplier) : null;
  }

  async listSlottingRules(
    db: SqlQueryable,
    query: SlottingRuleListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: ReplenishmentSlottingRule[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`r.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`r.client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (query.productId) {
      conditions.push(`r.product_id = $${idx++}`);
      params.push(query.productId);
    }
    if (query.isActive !== undefined) {
      conditions.push(`r.is_active = $${idx++}`);
      params.push(query.isActive);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`r.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM replenishment_slotting_rules r ${where}`,
      params,
    );
    const rowsRes = await db.query<SlottingRuleRow>(
      `SELECT r.*,
              w.code AS warehouse_code,
              c.code AS client_code,
              p.sku_code,
              p.name AS product_name,
              p.base_uom,
              l.location_code AS pick_location_code
       FROM replenishment_slotting_rules r
       JOIN warehouses w ON w.id = r.warehouse_id
       JOIN clients c ON c.id = r.client_id
       JOIN products p ON p.id = r.product_id
       JOIN locations l ON l.id = r.pick_location_id
       ${where}
       ORDER BY r.updated_at DESC, r.id ASC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );
    return {
      items: rowsRes.rows.map(mapSlottingRule),
      totalItems: parseInt(countRes.rows[0]!.count, 10),
    };
  }

  async createSlottingRule(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      clientId: string;
      productId: string;
      pickLocationId: string;
      minQtyBase: number;
      maxQtyBase: number;
      preferredReplenishUom: string | null;
      isActive: boolean;
      actorId: string;
    },
  ): Promise<ReplenishmentSlottingRule> {
    const id = randomUUID();
    const res = await db.query<SlottingRuleRow>(
      `INSERT INTO replenishment_slotting_rules (
         id, warehouse_id, client_id, product_id, pick_location_id,
         min_qty_base, max_qty_base, preferred_replenish_uom, is_active,
         version, created_by, updated_by, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,1,$10,$10,NOW(),NOW())
       RETURNING *`,
      [
        id,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.pickLocationId,
        data.minQtyBase,
        data.maxQtyBase,
        data.preferredReplenishUom,
        data.isActive,
        data.actorId,
      ],
    );
    return mapSlottingRule(res.rows[0]!);
  }

  async lockSlottingRuleById(
    db: SqlQueryable,
    ruleId: string,
  ): Promise<ReplenishmentSlottingRule | null> {
    const res = await db.query<SlottingRuleRow>(
      `SELECT * FROM replenishment_slotting_rules WHERE id = $1 FOR UPDATE`,
      [ruleId],
    );
    return res.rows[0] ? mapSlottingRule(res.rows[0]) : null;
  }

  async updateSlottingRule(
    db: SqlQueryable,
    ruleId: string,
    version: number,
    data: {
      minQtyBase: number;
      maxQtyBase: number;
      preferredReplenishUom: string | null;
      isActive: boolean;
      actorId: string;
    },
  ): Promise<ReplenishmentSlottingRule | null> {
    const res = await db.query<SlottingRuleRow>(
      `UPDATE replenishment_slotting_rules
       SET min_qty_base = $3,
           max_qty_base = $4,
           preferred_replenish_uom = $5,
           is_active = $6,
           updated_by = $7,
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1 AND version = $2
       RETURNING *`,
      [
        ruleId,
        version,
        data.minQtyBase,
        data.maxQtyBase,
        data.preferredReplenishUom,
        data.isActive,
        data.actorId,
      ],
    );
    return res.rows[0] ? mapSlottingRule(res.rows[0]) : null;
  }

  async lockActiveSlottingRulesForEvaluation(
    db: SqlQueryable,
    params: {
      warehouseId: string;
      clientId?: string;
      productId?: string;
      pickLocationId?: string;
    },
  ): Promise<ReplenishmentSlottingRule[]> {
    const conditions = [`warehouse_id = $1`, `is_active = true`];
    const args: unknown[] = [params.warehouseId];
    let idx = 2;
    if (params.clientId) {
      conditions.push(`client_id = $${idx++}`);
      args.push(params.clientId);
    }
    if (params.productId) {
      conditions.push(`product_id = $${idx++}`);
      args.push(params.productId);
    }
    if (params.pickLocationId) {
      conditions.push(`pick_location_id = $${idx++}`);
      args.push(params.pickLocationId);
    }
    const res = await db.query<SlottingRuleRow>(
      `SELECT * FROM replenishment_slotting_rules
       WHERE ${conditions.join(' AND ')}
       ORDER BY id ASC
       FOR UPDATE`,
      args,
    );
    return res.rows.map(mapSlottingRule);
  }

  async getPickFaceAvailableQty(
    db: SqlQueryable,
    warehouseId: string,
    clientId: string,
    productId: string,
    locationId: string,
  ): Promise<number> {
    const res = await db.query<{ avail: string | number }>(
      `SELECT COALESCE(SUM(on_hand_qty_base - reserved_qty_base), 0) AS avail
       FROM inventory_balances
       WHERE warehouse_id = $1
         AND client_id = $2
         AND product_id = $3
         AND location_id = $4
         AND stock_state = 'available'`,
      [warehouseId, clientId, productId, locationId],
    );
    return toNum(res.rows[0]!.avail);
  }

  async getOpenReplenishmentInboundQty(
    db: SqlQueryable,
    warehouseId: string,
    clientId: string,
    productId: string,
    destinationLocationId: string,
  ): Promise<number> {
    const res = await db.query<{ open_qty: string | number }>(
      `SELECT COALESCE(SUM(target_qty_base - moved_qty_base - shortage_qty_base), 0) AS open_qty
       FROM internal_movement_tasks
       WHERE warehouse_id = $1
         AND client_id = $2
         AND product_id = $3
         AND destination_location_id = $4
         AND task_type = 'replenishment'
         AND status IN ('pending', 'assigned', 'in_progress', 'exception_hold')`,
      [warehouseId, clientId, productId, destinationLocationId],
    );
    return toNum(res.rows[0]!.open_qty);
  }

  async findReserveBalancesForReplenishment(
    db: SqlQueryable,
    warehouseId: string,
    clientId: string,
    productId: string,
    excludeLocationId: string,
    pickingRule: 'FIFO' | 'FEFO' | 'LIFO',
  ): Promise<
    Array<{
      locationId: string;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      availableQtyBase: number;
    }>
  > {
    const orderBy =
      pickingRule === 'FEFO'
        ? `ib.expiry_date ASC NULLS LAST, ib.first_received_at ASC NULLS LAST, ib.id ASC`
        : pickingRule === 'LIFO'
          ? `ib.first_received_at DESC NULLS LAST, ib.id ASC`
          : `ib.first_received_at ASC NULLS LAST, ib.id ASC`;

    const res = await db.query<{
      location_id: string;
      batch_number: string | null;
      serial_number: string | null;
      expiry_date: Date | string | null;
      available_qty_base: string | number;
    }>(
      `SELECT ib.location_id,
              ib.batch_number,
              ib.serial_number,
              ib.expiry_date,
              (ib.on_hand_qty_base - ib.reserved_qty_base) AS available_qty_base
       FROM inventory_balances ib
       JOIN locations l ON l.id = ib.location_id AND l.warehouse_id = ib.warehouse_id
       WHERE ib.warehouse_id = $1
         AND ib.client_id = $2
         AND ib.product_id = $3
         AND ib.location_id <> $4
         AND ib.stock_state = 'available'
         AND (ib.on_hand_qty_base - ib.reserved_qty_base) > 0
         AND l.status = 'active'
         AND l.is_leaf_storable = true
         AND l.location_type = 'storage'
         AND l.is_picking_eligible = false
       ORDER BY ${orderBy}`,
      [warehouseId, clientId, productId, excludeLocationId],
    );

    return res.rows.map((r) => ({
      locationId: r.location_id,
      batchNumber: r.batch_number,
      serialNumber: r.serial_number,
      expiryDate: toDateOpt(r.expiry_date),
      availableQtyBase: toNum(r.available_qty_base),
    }));
  }

  async findTaskByIdempotency(
    db: SqlQueryable,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<InternalMovementTask | null> {
    const res = await db.query<MovementTaskRow>(
      `SELECT * FROM internal_movement_tasks WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ? mapTask(res.rows[0]) : null;
  }

  async createMovementTask(
    db: SqlQueryable,
    data: {
      taskType: MovementTaskType;
      warehouseId: string;
      clientId: string;
      productId: string;
      slottingRuleId: string | null;
      sourceLocationId: string | null;
      suggestedSourceLocationId: string | null;
      destinationLocationId: string;
      stockState: StockState;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      targetQtyBase: number;
      priority: MovementTaskPriority;
      assignedTo: string | null;
      idempotencyKey: string | null;
      actorId: string;
    },
  ): Promise<InternalMovementTask> {
    const id = randomUUID();
    const taskNumber = genDocNum(data.taskType === 'replenishment' ? 'RPL' : 'MOV');
    const status: MovementTaskStatus = data.assignedTo ? 'assigned' : 'pending';
    const res = await db.query<MovementTaskRow>(
      `INSERT INTO internal_movement_tasks (
         id, task_number, task_type, warehouse_id, client_id, product_id,
         slotting_rule_id, source_location_id, suggested_source_location_id,
         destination_location_id, stock_state, batch_number, serial_number, expiry_date,
         target_qty_base, moved_qty_base, shortage_qty_base, status, priority,
         assigned_to, assigned_at, idempotency_key, version, created_by, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,0,0,$16,$17,$18,$19,$20,1,$21,NOW(),NOW())
       RETURNING *`,
      [
        id,
        taskNumber,
        data.taskType,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.slottingRuleId,
        data.sourceLocationId,
        data.suggestedSourceLocationId,
        data.destinationLocationId,
        data.stockState,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.targetQtyBase,
        status,
        data.priority,
        data.assignedTo,
        data.assignedTo ? new Date().toISOString() : null,
        data.idempotencyKey,
        data.actorId,
      ],
    );
    return mapTask(res.rows[0]!);
  }

  async listMovementTasks(
    db: SqlQueryable,
    query: MovementTaskListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: InternalMovementTask[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`t.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.clientId) {
      conditions.push(`t.client_id = $${idx++}`);
      params.push(query.clientId);
    }
    if (query.taskType) {
      conditions.push(`t.task_type = $${idx++}`);
      params.push(query.taskType);
    }
    if (query.status) {
      conditions.push(`t.status = $${idx++}`);
      params.push(query.status);
    }
    if (query.assignedTo) {
      conditions.push(`t.assigned_to = $${idx++}`);
      params.push(query.assignedTo);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`t.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM internal_movement_tasks t ${where}`,
      params,
    );
    const rowsRes = await db.query<MovementTaskRow>(
      `SELECT t.*,
              w.code AS warehouse_code,
              c.code AS client_code,
              p.sku_code,
              p.name AS product_name,
              p.base_uom,
              sl.location_code AS source_location_code,
              ssl.location_code AS suggested_source_location_code,
              dl.location_code AS destination_location_code,
              u.full_name AS assigned_to_name
       FROM internal_movement_tasks t
       JOIN warehouses w ON w.id = t.warehouse_id
       JOIN clients c ON c.id = t.client_id
       JOIN products p ON p.id = t.product_id
       LEFT JOIN locations sl ON sl.id = t.source_location_id
       LEFT JOIN locations ssl ON ssl.id = t.suggested_source_location_id
       JOIN locations dl ON dl.id = t.destination_location_id
       LEFT JOIN users u ON u.id = t.assigned_to
       ${where}
       ORDER BY t.created_at DESC, t.id ASC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );
    return {
      items: rowsRes.rows.map(mapTask),
      totalItems: parseInt(countRes.rows[0]!.count, 10),
    };
  }

  async getTaskById(db: SqlQueryable, taskId: string): Promise<InternalMovementTask | null> {
    const res = await db.query<MovementTaskRow>(
      `SELECT t.*,
              w.code AS warehouse_code,
              c.code AS client_code,
              p.sku_code,
              p.name AS product_name,
              p.base_uom,
              sl.location_code AS source_location_code,
              ssl.location_code AS suggested_source_location_code,
              dl.location_code AS destination_location_code,
              u.full_name AS assigned_to_name
       FROM internal_movement_tasks t
       JOIN warehouses w ON w.id = t.warehouse_id
       JOIN clients c ON c.id = t.client_id
       JOIN products p ON p.id = t.product_id
       LEFT JOIN locations sl ON sl.id = t.source_location_id
       LEFT JOIN locations ssl ON ssl.id = t.suggested_source_location_id
       JOIN locations dl ON dl.id = t.destination_location_id
       LEFT JOIN users u ON u.id = t.assigned_to
       WHERE t.id = $1`,
      [taskId],
    );
    return res.rows[0] ? mapTask(res.rows[0]) : null;
  }

  async lockTaskById(db: SqlQueryable, taskId: string): Promise<InternalMovementTask | null> {
    const res = await db.query<MovementTaskRow>(
      `SELECT * FROM internal_movement_tasks WHERE id = $1 FOR UPDATE`,
      [taskId],
    );
    return res.rows[0] ? mapTask(res.rows[0]) : null;
  }

  async updateTaskLifecycle(
    db: SqlQueryable,
    taskId: string,
    version: number,
    fields: {
      status?: MovementTaskStatus;
      assignedTo?: string | null;
      assignedAt?: string | null;
      startedAt?: string | null;
      completedAt?: string | null;
      cancelledAt?: string | null;
      cancelledBy?: string | null;
      cancelReason?: string | null;
      sourceLocationId?: string | null;
      sourceOverrideReason?: string | null;
      movedQtyBase?: number;
      shortageQtyBase?: number;
    },
  ): Promise<InternalMovementTask | null> {
    const sets: string[] = [`version = version + 1`, `updated_at = NOW()`];
    const params: unknown[] = [taskId, version];
    let idx = 3;

    const push = (col: string, val: unknown) => {
      if (val !== undefined) {
        sets.push(`${col} = $${idx++}`);
        params.push(val);
      }
    };
    push('status', fields.status);
    push('assigned_to', fields.assignedTo);
    push('assigned_at', fields.assignedAt);
    push('started_at', fields.startedAt);
    push('completed_at', fields.completedAt);
    push('cancelled_at', fields.cancelledAt);
    push('cancelled_by', fields.cancelledBy);
    push('cancel_reason', fields.cancelReason);
    push('source_location_id', fields.sourceLocationId);
    push('source_override_reason', fields.sourceOverrideReason);
    push('moved_qty_base', fields.movedQtyBase);
    push('shortage_qty_base', fields.shortageQtyBase);

    const res = await db.query<MovementTaskRow>(
      `UPDATE internal_movement_tasks
       SET ${sets.join(', ')}
       WHERE id = $1 AND version = $2
       RETURNING *`,
      params,
    );
    return res.rows[0] ? mapTask(res.rows[0]) : null;
  }

  async findExecutionByIdempotency(
    db: SqlQueryable,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<(InternalMovementExecution & { requestFingerprint: string | null }) | null> {
    const res = await db.query<ExecutionRow>(
      `SELECT * FROM internal_movement_executions
       WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    if (!res.rows[0]) return null;
    return {
      ...mapExecution(res.rows[0]),
      requestFingerprint: res.rows[0].request_fingerprint,
    };
  }

  async insertExecution(
    db: SqlQueryable,
    data: {
      id: string;
      executionMode: InternalMovementExecution['executionMode'];
      taskId: string | null;
      warehouseId: string;
      clientId: string;
      productId: string;
      fromLocationId: string;
      toLocationId: string;
      stockState: StockState;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      movedUomCode: InternalMovementExecution['movedUomCode'];
      uomMultiplierSnapshot: number;
      movedQty: number;
      movedBaseQty: number;
      capacityOverrideAdvisory: boolean;
      reasonCode: string | null;
      reasonNotes: string | null;
      transferGroupId: string;
      outLedgerEntryId: string;
      inLedgerEntryId: string;
      idempotencyKey: string | null;
      requestFingerprint: string | null;
      executedBy: string;
    },
  ): Promise<InternalMovementExecution> {
    const executionNumber = genDocNum('MVX');
    const res = await db.query<ExecutionRow>(
      `INSERT INTO internal_movement_executions (
         id, execution_number, execution_mode, task_id, warehouse_id, client_id, product_id,
         from_location_id, to_location_id, stock_state, batch_number, serial_number, expiry_date,
         moved_uom_code, uom_multiplier_snapshot, moved_qty, moved_base_qty,
         capacity_override_advisory, reason_code, reason_notes, transfer_group_id,
         out_ledger_entry_id, in_ledger_entry_id, idempotency_key, request_fingerprint,
         executed_by, executed_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,NOW()
       ) RETURNING *`,
      [
        data.id,
        executionNumber,
        data.executionMode,
        data.taskId,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.fromLocationId,
        data.toLocationId,
        data.stockState,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.movedUomCode,
        data.uomMultiplierSnapshot,
        data.movedQty,
        data.movedBaseQty,
        data.capacityOverrideAdvisory,
        data.reasonCode,
        data.reasonNotes,
        data.transferGroupId,
        data.outLedgerEntryId,
        data.inLedgerEntryId,
        data.idempotencyKey,
        data.requestFingerprint,
        data.executedBy,
      ],
    );
    return mapExecution(res.rows[0]!);
  }

  async insertMovementLedgerPair(
    db: SqlQueryable,
    data: {
      warehouseId: string;
      clientId: string;
      productId: string;
      baseUom: string;
      stockState: StockState;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      fromLocationId: string;
      fromBalanceId: string;
      fromAfter: number;
      toLocationId: string;
      toBalanceId: string;
      toAfter: number;
      qtyBase: number;
      outMovementType: InventoryMovementType;
      inMovementType: InventoryMovementType;
      executionId: string;
      transferGroupId: string;
      reasonCode: string | null;
      reasonNotes: string | null;
      actorId: string;
      actorRole: string;
    },
  ): Promise<{ outId: string; inId: string }> {
    const outId = randomUUID();
    const inId = randomUUID();
    const outNum = genDocNum('LED');
    const inNum = genDocNum('LED');

    await db.query(
      `INSERT INTO inventory_ledger_entries (
         id, entry_number, warehouse_id, client_id, product_id, location_id,
         balance_id, base_uom, stock_state, batch_number, serial_number, expiry_date,
         movement_type, qty_delta_base, balance_after_base,
         source_module, source_entity_type, source_entity_id, transfer_group_id,
         reason_code, reason_notes, idempotency_key, actor_id, actor_role, created_at
       ) VALUES
       ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'wh07','movement_execution',$16,$17,$18,$19,$20,$21,$22,NOW()),
       ($23,$24,$3,$4,$5,$25,$26,$8,$9,$10,$11,$12,$27,$28,$29,'wh07','movement_execution',$16,$17,$18,$19,$30,$21,$22,NOW())`,
      [
        outId,
        outNum,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.fromLocationId,
        data.fromBalanceId,
        data.baseUom,
        data.stockState,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.outMovementType,
        -data.qtyBase,
        data.fromAfter,
        data.executionId,
        data.transferGroupId,
        data.reasonCode,
        data.reasonNotes,
        `wh07-${data.executionId}-out`,
        data.actorId,
        data.actorRole,
        inId,
        inNum,
        data.toLocationId,
        data.toBalanceId,
        data.inMovementType,
        data.qtyBase,
        data.toAfter,
        `wh07-${data.executionId}-in`,
      ],
    );

    return { outId, inId };
  }

  async listExecutions(
    db: SqlQueryable,
    query: MovementExecutionListQuery,
    warehouseIds?: string[],
  ): Promise<{ items: InternalMovementExecution[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.warehouseId) {
      conditions.push(`e.warehouse_id = $${idx++}`);
      params.push(query.warehouseId);
    }
    if (query.taskId) {
      conditions.push(`e.task_id = $${idx++}`);
      params.push(query.taskId);
    }
    if (query.executionMode) {
      conditions.push(`e.execution_mode = $${idx++}`);
      params.push(query.executionMode);
    }
    if (warehouseIds && warehouseIds.length > 0) {
      const pls = warehouseIds.map(() => `$${idx++}`).join(',');
      conditions.push(`e.warehouse_id IN (${pls})`);
      params.push(...warehouseIds);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM internal_movement_executions e ${where}`,
      params,
    );
    const rowsRes = await db.query<ExecutionRow>(
      `SELECT e.*,
              p.sku_code,
              fl.location_code AS from_location_code,
              tl.location_code AS to_location_code
       FROM internal_movement_executions e
       JOIN products p ON p.id = e.product_id
       JOIN locations fl ON fl.id = e.from_location_id
       JOIN locations tl ON tl.id = e.to_location_id
       ${where}
       ORDER BY e.executed_at DESC, e.id ASC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, pageSize, offset],
    );

    return {
      items: rowsRes.rows.map(mapExecution),
      totalItems: parseInt(countRes.rows[0]!.count, 10),
    };
  }

  async listExceptionsForTask(
    db: SqlQueryable,
    taskId: string,
  ): Promise<InternalMovementException[]> {
    const res = await db.query<ExceptionRow>(
      `SELECT * FROM internal_movement_exceptions WHERE task_id = $1 ORDER BY created_at DESC`,
      [taskId],
    );
    return res.rows.map(mapException);
  }

  async insertException(
    db: SqlQueryable,
    data: {
      taskId: string;
      warehouseId: string;
      exceptionType: MovementExceptionType;
      affectedQtyBase: number;
      reason: string;
      reportedBy: string;
    },
  ): Promise<InternalMovementException> {
    const id = randomUUID();
    const res = await db.query<ExceptionRow>(
      `INSERT INTO internal_movement_exceptions (
         id, task_id, warehouse_id, exception_type, affected_qty_base, reason,
         resolution_status, reported_by, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,NOW())
       RETURNING *`,
      [
        id,
        data.taskId,
        data.warehouseId,
        data.exceptionType,
        data.affectedQtyBase,
        data.reason,
        data.reportedBy,
      ],
    );
    return mapException(res.rows[0]!);
  }

  async lockExceptionById(
    db: SqlQueryable,
    exceptionId: string,
    taskId: string,
  ): Promise<InternalMovementException | null> {
    const res = await db.query<ExceptionRow>(
      `SELECT * FROM internal_movement_exceptions
       WHERE id = $1 AND task_id = $2
       FOR UPDATE`,
      [exceptionId, taskId],
    );
    return res.rows[0] ? mapException(res.rows[0]) : null;
  }

  async resolveException(
    db: SqlQueryable,
    exceptionId: string,
    data: {
      resolutionStatus: 'reopened' | 'resourced' | 'cancelled_remainder';
      resolvedBy: string;
      resolutionNotes: string;
    },
  ): Promise<InternalMovementException> {
    const res = await db.query<ExceptionRow>(
      `UPDATE internal_movement_exceptions
       SET resolution_status = $2,
           resolved_by = $3,
           resolved_at = NOW(),
           resolution_notes = $4
       WHERE id = $1
       RETURNING *`,
      [exceptionId, data.resolutionStatus, data.resolvedBy, data.resolutionNotes],
    );
    return mapException(res.rows[0]!);
  }
}
