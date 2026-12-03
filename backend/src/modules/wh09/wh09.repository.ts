import { randomUUID } from 'node:crypto';
import type {
  PickExceptionListQuery,
  PickExceptionResolutionAction,
  PickExceptionResolutionStatus,
  PickExceptionType,
  PickExecutionListQuery,
  PickTaskLineStatus,
  PickTaskListQuery,
  PickTaskPriority,
  PickTaskStatus,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export type DbClient = SqlQueryable;

export interface PickTaskRow {
  id: string;
  task_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  order_id: string;
  order_number?: string;
  status: PickTaskStatus;
  priority: PickTaskPriority;
  staging_location_id: string | null;
  staging_location_code?: string | null;
  assigned_to: string | null;
  assigned_to_name?: string | null;
  assigned_at: Date | string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  cancelled_by: string | null;
  cancelled_at: Date | string | null;
  cancel_reason: string | null;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface PickTaskLineRow {
  id: string;
  task_id: string;
  order_allocation_id: string;
  order_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  location_id: string;
  location_code?: string;
  base_uom: 'unit' | 'kg' | 'litre';
  target_base_qty: string;
  picked_base_qty: string;
  status: PickTaskLineStatus;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface PickExecutionRow {
  id: string;
  execution_number: string;
  task_line_id: string;
  task_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  location_id: string;
  order_allocation_id: string;
  base_uom: 'unit' | 'kg' | 'litre';
  picked_qty_base: string;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  idempotency_key: string;
  request_fingerprint: string;
  wh06_ledger_ref_id: string;
  res_event_ref_id: string;
  picked_by: string;
  picked_at: Date | string;
}

export interface PickExceptionRow {
  id: string;
  task_id: string;
  task_line_id: string | null;
  warehouse_id: string;
  exception_type: PickExceptionType;
  affected_qty_base: string;
  reason: string;
  resolution_status: PickExceptionResolutionStatus;
  resolution_action: PickExceptionResolutionAction | null;
  reported_by: string;
  reported_at: Date | string;
  resolved_by: string | null;
  resolved_at: Date | string | null;
  resolution_notes: string | null;
  created_at: Date | string;
}

export interface EligibleOrderRow {
  id: string;
  order_number: string;
  warehouse_id: string;
  client_id: string;
  status: string;
  priority: PickTaskPriority;
}

export interface EligibleAllocationRow {
  id: string;
  order_id: string;
  order_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  location_id: string;
  location_code: string;
  balance_id: string;
  base_uom: 'unit' | 'kg' | 'litre';
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  allocated_base_qty: string;
  picked_base_qty: string;
  status: string;
}

export interface LockedAllocationRow {
  id: string;
  order_id: string;
  order_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  location_id: string;
  balance_id: string;
  stock_state: 'available' | 'quarantined' | 'blocked' | 'damaged';
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  allocated_base_qty: string;
  picked_base_qty: string;
  status: string;
}

export interface LockedBalanceRow {
  id: string;
  base_uom: 'unit' | 'kg' | 'litre';
  stock_state: 'available' | 'quarantined' | 'blocked' | 'damaged';
  on_hand_qty_base: string;
  reserved_qty_base: string;
}

function genDocNum(prefix: string): string {
  const ts = Date.now().toString().slice(-6);
  const rand = randomUUID().slice(0, 4).toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

export class Wh09Repository {
  async findTaskById(db: DbClient, taskId: string): Promise<PickTaskRow | null> {
    const res = await db.query<PickTaskRow>(
      `
      SELECT pt.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             oo.order_number,
             sl.location_code AS staging_location_code,
             u.full_name AS assigned_to_name
      FROM pick_tasks pt
      JOIN warehouses w ON w.id = pt.warehouse_id
      JOIN clients c ON c.id = pt.client_id
      JOIN outbound_orders oo ON oo.id = pt.order_id
      LEFT JOIN locations sl ON sl.id = pt.staging_location_id
      LEFT JOIN users u ON u.id = pt.assigned_to
      WHERE pt.id = $1
      `,
      [taskId],
    );
    return res.rows[0] ?? null;
  }

  async lockTaskById(db: DbClient, taskId: string): Promise<PickTaskRow | null> {
    const res = await db.query<PickTaskRow>(
      `SELECT * FROM pick_tasks WHERE id = $1 FOR UPDATE`,
      [taskId],
    );
    return res.rows[0] ?? null;
  }

  async findActiveTaskByOrderId(db: DbClient, orderId: string): Promise<PickTaskRow | null> {
    const res = await db.query<PickTaskRow>(
      `
      SELECT pt.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             oo.order_number,
             sl.location_code AS staging_location_code,
             u.full_name AS assigned_to_name
      FROM pick_tasks pt
      JOIN warehouses w ON w.id = pt.warehouse_id
      JOIN clients c ON c.id = pt.client_id
      JOIN outbound_orders oo ON oo.id = pt.order_id
      LEFT JOIN locations sl ON sl.id = pt.staging_location_id
      LEFT JOIN users u ON u.id = pt.assigned_to
      WHERE pt.order_id = $1 AND pt.status <> 'cancelled'
      `,
      [orderId],
    );
    return res.rows[0] ?? null;
  }

  async listTaskLinesOrdered(db: DbClient, taskId: string): Promise<PickTaskLineRow[]> {
    const res = await db.query<PickTaskLineRow>(
      `
      SELECT ptl.*,
             p.sku_code,
             p.name AS product_name,
             l.location_code
      FROM pick_task_lines ptl
      JOIN products p ON p.id = ptl.product_id
      JOIN locations l ON l.id = ptl.location_id
      WHERE ptl.task_id = $1
      ORDER BY l.location_code ASC, ptl.id ASC
      `,
      [taskId],
    );
    return res.rows;
  }

  async lockTaskLineById(db: DbClient, taskLineId: string): Promise<PickTaskLineRow | null> {
    const res = await db.query<PickTaskLineRow>(
      `SELECT * FROM pick_task_lines WHERE id = $1 FOR UPDATE`,
      [taskLineId],
    );
    return res.rows[0] ?? null;
  }

  async listTasks(
    db: DbClient,
    warehouseIds: string[] | undefined,
    query: PickTaskListQuery,
  ): Promise<{ rows: PickTaskRow[]; total: number }> {
    const conds: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (warehouseIds) {
      conds.push(`pt.warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(warehouseIds);
    }
    if (query.status) {
      conds.push(`pt.status = $${idx++}`);
      params.push(query.status);
    }
    if (query.priority) {
      conds.push(`pt.priority = $${idx++}`);
      params.push(query.priority);
    }
    if (query.assignedTo) {
      conds.push(`pt.assigned_to = $${idx++}`);
      params.push(query.assignedTo);
    }
    if (query.orderId) {
      conds.push(`pt.order_id = $${idx++}`);
      params.push(query.orderId);
    }

    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM pick_tasks pt ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const offset = (query.page - 1) * query.pageSize;
    const rowsRes = await db.query<PickTaskRow>(
      `
      SELECT pt.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             oo.order_number,
             sl.location_code AS staging_location_code,
             u.full_name AS assigned_to_name
      FROM pick_tasks pt
      JOIN warehouses w ON w.id = pt.warehouse_id
      JOIN clients c ON c.id = pt.client_id
      JOIN outbound_orders oo ON oo.id = pt.order_id
      LEFT JOIN locations sl ON sl.id = pt.staging_location_id
      LEFT JOIN users u ON u.id = pt.assigned_to
      ${where}
      ORDER BY
        CASE pt.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 ELSE 3 END,
        pt.created_at ASC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, query.pageSize, offset],
    );

    return { rows: rowsRes.rows, total };
  }

  async findOrderForMaterialize(db: DbClient, orderId: string): Promise<EligibleOrderRow | null> {
    const res = await db.query<EligibleOrderRow>(
      `SELECT id, order_number, warehouse_id, client_id, status, priority FROM outbound_orders WHERE id = $1`,
      [orderId],
    );
    return res.rows[0] ?? null;
  }

  async validateStagingLocation(
    db: DbClient,
    locationId: string,
    warehouseId: string,
  ): Promise<boolean> {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM locations WHERE id = $1 AND warehouse_id = $2 AND status = 'active'`,
      [locationId, warehouseId],
    );
    return Boolean(res.rows[0]);
  }

  async listEligibleAllocationsForOrder(
    db: DbClient,
    orderId: string,
  ): Promise<EligibleAllocationRow[]> {
    const res = await db.query<EligibleAllocationRow>(
      `
      SELECT oa.id,
             oa.order_id,
             oa.order_line_id,
             oa.warehouse_id,
             oa.client_id,
             oa.product_id,
             oa.location_id,
             l.location_code,
             oa.balance_id,
             p.base_uom,
             oa.batch_number,
             oa.serial_number,
             oa.expiry_date,
             oa.allocated_base_qty,
             oa.picked_base_qty,
             oa.status
      FROM order_allocations oa
      JOIN locations l ON l.id = oa.location_id
      JOIN products p ON p.id = oa.product_id
      WHERE oa.order_id = $1
        AND oa.status IN ('released_to_picking', 'partially_picked')
      ORDER BY l.location_code ASC, oa.id ASC
      `,
      [orderId],
    );
    return res.rows;
  }

  async insertPickTask(
    db: DbClient,
    data: {
      id: string;
      warehouseId: string;
      clientId: string;
      orderId: string;
      priority: PickTaskPriority;
      stagingLocationId: string | null;
      createdBy: string;
    },
  ): Promise<PickTaskRow> {
    const res = await db.query<PickTaskRow>(
      `
      INSERT INTO pick_tasks (
        id, task_number, warehouse_id, client_id, order_id,
        status, priority, staging_location_id, created_by
      )
      VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)
      RETURNING *
      `,
      [
        data.id,
        genDocNum('PCK'),
        data.warehouseId,
        data.clientId,
        data.orderId,
        data.priority,
        data.stagingLocationId,
        data.createdBy,
      ],
    );
    return res.rows[0]!;
  }

  async insertPickTaskLine(
    db: DbClient,
    data: {
      id: string;
      taskId: string;
      orderAllocationId: string;
      orderLineId: string;
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      baseUom: 'unit' | 'kg' | 'litre';
      targetBaseQty: number;
      pickedBaseQty: number;
      status: PickTaskLineStatus;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
    },
  ): Promise<PickTaskLineRow> {
    const res = await db.query<PickTaskLineRow>(
      `
      INSERT INTO pick_task_lines (
        id, task_id, order_allocation_id, order_line_id, warehouse_id, client_id,
        product_id, location_id, base_uom, target_base_qty, picked_base_qty,
        status, batch_number, serial_number, expiry_date
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      RETURNING *
      `,
      [
        data.id,
        data.taskId,
        data.orderAllocationId,
        data.orderLineId,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.locationId,
        data.baseUom,
        data.targetBaseQty,
        data.pickedBaseQty,
        data.status,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
      ],
    );
    return res.rows[0]!;
  }

  async isUserActiveInWarehouse(
    db: DbClient,
    userId: string,
    warehouseId: string,
  ): Promise<boolean> {
    const res = await db.query<{ id: string }>(
      `
      SELECT u.id
      FROM users u
      LEFT JOIN user_warehouse_scopes uws
        ON uws.user_id = u.id AND uws.warehouse_id = $2
      WHERE u.id = $1
        AND u.is_active = true
        AND (u.has_global_warehouse_access = true OR uws.warehouse_id IS NOT NULL)
      `,
      [userId, warehouseId],
    );
    return Boolean(res.rows[0]);
  }

  async assignTask(
    db: DbClient,
    taskId: string,
    userId: string,
    expectedVersion: number,
  ): Promise<PickTaskRow | null> {
    const res = await db.query<PickTaskRow>(
      `
      UPDATE pick_tasks
      SET assigned_to = $2,
          assigned_at = CURRENT_TIMESTAMP,
          status = 'assigned',
          version = version + 1,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND version = $3
      RETURNING *
      `,
      [taskId, userId, expectedVersion],
    );
    return res.rows[0] ?? null;
  }

  async startTask(
    db: DbClient,
    taskId: string,
    expectedVersion: number,
  ): Promise<PickTaskRow | null> {
    const res = await db.query<PickTaskRow>(
      `
      UPDATE pick_tasks
      SET status = 'in_progress',
          started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
          version = version + 1,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND version = $2
      RETURNING *
      `,
      [taskId, expectedVersion],
    );
    return res.rows[0] ?? null;
  }

  async updateTaskStatus(
    db: DbClient,
    taskId: string,
    status: PickTaskStatus,
    extra?: { completedAt?: boolean },
  ): Promise<PickTaskRow> {
    const res = await db.query<PickTaskRow>(
      `
      UPDATE pick_tasks
      SET status = $2::varchar,
          completed_at = CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE completed_at END,
          version = version + 1,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING *
      `,
      [taskId, status, Boolean(extra?.completedAt)],
    );
    return res.rows[0]!;
  }

  async cancelTask(
    db: DbClient,
    taskId: string,
    actorId: string,
    cancelReason: string,
    expectedVersion: number,
  ): Promise<PickTaskRow | null> {
    const res = await db.query<PickTaskRow>(
      `
      UPDATE pick_tasks
      SET status = 'cancelled',
          cancelled_by = $2,
          cancelled_at = CURRENT_TIMESTAMP,
          cancel_reason = $3,
          version = version + 1,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND version = $4
      RETURNING *
      `,
      [taskId, actorId, cancelReason, expectedVersion],
    );
    return res.rows[0] ?? null;
  }

  async cancelTaskLines(db: DbClient, taskId: string): Promise<void> {
    await db.query(
      `
      UPDATE pick_task_lines
      SET status = 'cancelled',
          version = version + 1,
          updated_at = CURRENT_TIMESTAMP
      WHERE task_id = $1 AND status NOT IN ('picked', 'short_closed', 'cancelled')
      `,
      [taskId],
    );
  }

  async sumPickedQtyForTask(db: DbClient, taskId: string): Promise<number> {
    const res = await db.query<{ total: string }>(
      `SELECT COALESCE(SUM(picked_base_qty), 0)::text AS total FROM pick_task_lines WHERE task_id = $1`,
      [taskId],
    );
    return Number(res.rows[0]?.total ?? 0);
  }

  async findExecutionByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<PickExecutionRow | null> {
    const res = await db.query<PickExecutionRow>(
      `SELECT * FROM pick_executions WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  async lockAllocationById(
    db: DbClient,
    allocationId: string,
  ): Promise<LockedAllocationRow | null> {
    const res = await db.query<LockedAllocationRow>(
      `SELECT * FROM order_allocations WHERE id = $1 FOR UPDATE`,
      [allocationId],
    );
    return res.rows[0] ?? null;
  }

  async lockBalanceById(db: DbClient, balanceId: string): Promise<LockedBalanceRow | null> {
    const res = await db.query<LockedBalanceRow>(
      `SELECT id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base FROM inventory_balances WHERE id = $1 FOR UPDATE`,
      [balanceId],
    );
    return res.rows[0] ?? null;
  }

  async updateAllocationPickProgress(
    db: DbClient,
    allocationId: string,
    newPickedQtyBase: number,
    newStatus: 'partially_picked' | 'picked' | 'short_closed',
  ): Promise<void> {
    await db.query(
      `
      UPDATE order_allocations
      SET picked_base_qty = $2,
          status = $3
      WHERE id = $1
      `,
      [allocationId, newPickedQtyBase, newStatus],
    );
  }

  async updateTaskLinePickProgress(
    db: DbClient,
    taskLineId: string,
    newPickedQtyBase: number,
    newStatus: PickTaskLineStatus,
  ): Promise<void> {
    await db.query(
      `
      UPDATE pick_task_lines
      SET picked_base_qty = $2,
          status = $3,
          version = version + 1,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      `,
      [taskLineId, newPickedQtyBase, newStatus],
    );
  }

  async insertPickExecution(
    db: DbClient,
    data: {
      id: string;
      taskLineId: string;
      taskId: string;
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      orderAllocationId: string;
      baseUom: 'unit' | 'kg' | 'litre';
      pickedQtyBase: number;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      idempotencyKey: string;
      requestFingerprint: string;
      wh06LedgerRefId: string;
      resEventRefId: string;
      pickedBy: string;
    },
  ): Promise<PickExecutionRow> {
    const res = await db.query<PickExecutionRow>(
      `
      INSERT INTO pick_executions (
        id, execution_number, task_line_id, task_id, warehouse_id, client_id,
        product_id, location_id, order_allocation_id, base_uom, picked_qty_base,
        batch_number, serial_number, expiry_date, idempotency_key, request_fingerprint,
        wh06_ledger_ref_id, res_event_ref_id, picked_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      RETURNING *
      `,
      [
        data.id,
        genDocNum('PEX'),
        data.taskLineId,
        data.taskId,
        data.warehouseId,
        data.clientId,
        data.productId,
        data.locationId,
        data.orderAllocationId,
        data.baseUom,
        data.pickedQtyBase,
        data.batchNumber,
        data.serialNumber,
        data.expiryDate,
        data.idempotencyKey,
        data.requestFingerprint,
        data.wh06LedgerRefId,
        data.resEventRefId,
        data.pickedBy,
      ],
    );
    return res.rows[0]!;
  }

  async listTaskLineStatuses(db: DbClient, taskId: string): Promise<PickTaskLineStatus[]> {
    const res = await db.query<{ status: PickTaskLineStatus }>(
      `SELECT status FROM pick_task_lines WHERE task_id = $1`,
      [taskId],
    );
    return res.rows.map((r) => r.status);
  }

  async insertPickException(
    db: DbClient,
    data: {
      id: string;
      taskId: string;
      taskLineId: string | null;
      warehouseId: string;
      exceptionType: PickExceptionType;
      affectedQtyBase: number;
      reason: string;
      reportedBy: string;
    },
  ): Promise<PickExceptionRow> {
    const res = await db.query<PickExceptionRow>(
      `
      INSERT INTO pick_exceptions (
        id, task_id, task_line_id, warehouse_id, exception_type,
        affected_qty_base, reason, resolution_status, reported_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8)
      RETURNING *
      `,
      [
        data.id,
        data.taskId,
        data.taskLineId,
        data.warehouseId,
        data.exceptionType,
        data.affectedQtyBase,
        data.reason,
        data.reportedBy,
      ],
    );
    return res.rows[0]!;
  }

  async lockExceptionById(db: DbClient, exceptionId: string): Promise<PickExceptionRow | null> {
    const res = await db.query<PickExceptionRow>(
      `SELECT * FROM pick_exceptions WHERE id = $1 FOR UPDATE`,
      [exceptionId],
    );
    return res.rows[0] ?? null;
  }

  async resolveExceptionRow(
    db: DbClient,
    data: {
      exceptionId: string;
      resolutionStatus: PickExceptionResolutionStatus;
      resolutionAction: PickExceptionResolutionAction;
      resolvedBy: string;
      resolutionNotes: string;
    },
  ): Promise<PickExceptionRow> {
    const res = await db.query<PickExceptionRow>(
      `
      UPDATE pick_exceptions
      SET resolution_status = $2,
          resolution_action = $3,
          resolved_by = $4,
          resolved_at = CURRENT_TIMESTAMP,
          resolution_notes = $5
      WHERE id = $1
      RETURNING *
      `,
      [
        data.exceptionId,
        data.resolutionStatus,
        data.resolutionAction,
        data.resolvedBy,
        data.resolutionNotes,
      ],
    );
    return res.rows[0]!;
  }

  async countOpenExceptionsForTask(db: DbClient, taskId: string): Promise<number> {
    const res = await db.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM pick_exceptions WHERE task_id = $1 AND resolution_status = 'open'`,
      [taskId],
    );
    return res.rows[0]?.cnt ?? 0;
  }

  async listExecutions(
    db: DbClient,
    warehouseIds: string[] | undefined,
    query: PickExecutionListQuery,
  ): Promise<{ rows: PickExecutionRow[]; total: number }> {
    const conds: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (warehouseIds) {
      conds.push(`pe.warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(warehouseIds);
    }
    if (query.taskId) {
      conds.push(`pe.task_id = $${idx++}`);
      params.push(query.taskId);
    }
    if (query.taskLineId) {
      conds.push(`pe.task_line_id = $${idx++}`);
      params.push(query.taskLineId);
    }

    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM pick_executions pe ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const offset = (query.page - 1) * query.pageSize;
    const rowsRes = await db.query<PickExecutionRow>(
      `
      SELECT pe.*
      FROM pick_executions pe
      ${where}
      ORDER BY pe.picked_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, query.pageSize, offset],
    );
    return { rows: rowsRes.rows, total };
  }

  async listExceptions(
    db: DbClient,
    warehouseIds: string[] | undefined,
    query: PickExceptionListQuery,
  ): Promise<{ rows: PickExceptionRow[]; total: number }> {
    const conds: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (warehouseIds) {
      conds.push(`px.warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(warehouseIds);
    }
    if (query.taskId) {
      conds.push(`px.task_id = $${idx++}`);
      params.push(query.taskId);
    }
    if (query.resolutionStatus) {
      conds.push(`px.resolution_status = $${idx++}`);
      params.push(query.resolutionStatus);
    }

    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM pick_exceptions px ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const offset = (query.page - 1) * query.pageSize;
    const rowsRes = await db.query<PickExceptionRow>(
      `
      SELECT px.*
      FROM pick_exceptions px
      ${where}
      ORDER BY px.created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, query.pageSize, offset],
    );
    return { rows: rowsRes.rows, total };
  }

  async listPickingOperators(
    db: DbClient,
    warehouseId: string,
  ): Promise<Array<{ id: string; fullName: string; email: string }>> {
    const res = await db.query<{ id: string; full_name: string; email: string }>(
      `
      SELECT DISTINCT u.id, u.full_name, u.email
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN user_warehouse_scopes uws
        ON uws.user_id = u.id AND uws.warehouse_id = $1
      WHERE u.is_active = true
        AND ur.role IN ('warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'inventory_controller', 'picking_operator')
        AND (u.has_global_warehouse_access = true OR uws.warehouse_id IS NOT NULL)
      ORDER BY u.full_name ASC
      `,
      [warehouseId],
    );
    return res.rows.map((r) => ({ id: r.id, fullName: r.full_name, email: r.email }));
  }
}
