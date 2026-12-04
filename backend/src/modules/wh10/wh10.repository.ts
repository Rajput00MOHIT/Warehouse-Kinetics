import { randomUUID } from 'node:crypto';
import type {
  PackExceptionListQuery,
  PackExceptionResolutionAction,
  PackExceptionResolutionStatus,
  PackExceptionType,
  PackPackageListQuery,
  PackPackageStatus,
  PackTaskLineStatus,
  PackTaskListQuery,
  PackTaskPriority,
  PackTaskStatus,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export type DbClient = SqlQueryable;

export interface PackTaskRow {
  id: string;
  task_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  order_id: string;
  order_number?: string;
  pick_task_id: string;
  status: PackTaskStatus;
  priority: PackTaskPriority;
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

export interface PackTaskLineRow {
  id: string;
  task_id: string;
  pick_task_line_id: string;
  order_allocation_id: string;
  order_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  base_uom: 'unit' | 'kg' | 'litre';
  picked_base_qty: string | number;
  packed_base_qty: string | number;
  status: PackTaskLineStatus;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface PackPackageRow {
  id: string;
  package_number: string;
  lpn_code: string;
  task_id: string;
  warehouse_id: string;
  client_id: string;
  order_id: string;
  carton_type_code: string | null;
  status: PackPackageStatus;
  weight_kg: string | number | null;
  length_cm: string | number | null;
  width_cm: string | number | null;
  height_cm: string | number | null;
  sealed_by: string | null;
  sealed_at: Date | string | null;
  voided_by: string | null;
  voided_at: Date | string | null;
  void_reason: string | null;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface PackPackageItemRow {
  id: string;
  package_id: string;
  task_id: string;
  task_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  base_uom: 'unit' | 'kg' | 'litre';
  packed_qty_base: string | number;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  is_voided: boolean;
  idempotency_key: string;
  request_fingerprint: string;
  packed_by: string;
  packed_at: Date | string;
}

export interface PackExceptionRow {
  id: string;
  task_id: string;
  task_line_id: string | null;
  package_id: string | null;
  warehouse_id: string;
  exception_type: PackExceptionType;
  affected_qty_base: string | number;
  reason: string;
  resolution_status: PackExceptionResolutionStatus;
  resolution_action: PackExceptionResolutionAction | null;
  reported_by: string;
  reported_at: Date | string;
  resolved_by: string | null;
  resolved_at: Date | string | null;
  resolution_notes: string | null;
  created_at: Date | string;
}

export class Wh10Repository {
  async findOrderForPacking(
    db: DbClient,
    orderId: string,
  ): Promise<{ id: string; warehouse_id: string; client_id: string; status: string; priority: PackTaskPriority } | null> {
    const res = await db.query<{
      id: string;
      warehouse_id: string;
      client_id: string;
      status: string;
      priority: PackTaskPriority;
    }>(
      `SELECT id, warehouse_id, client_id, status, priority FROM outbound_orders WHERE id = $1 FOR UPDATE`,
      [orderId],
    );
    return res.rows[0] ?? null;
  }

  async findActivePackTaskByOrderId(db: DbClient, orderId: string): Promise<PackTaskRow | null> {
    const res = await db.query<PackTaskRow>(
      `
      SELECT pt.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             o.order_number,
             loc.location_code AS staging_location_code,
             u.full_name AS assigned_to_name
      FROM pack_tasks pt
      JOIN warehouses w ON w.id = pt.warehouse_id
      JOIN clients c ON c.id = pt.client_id
      JOIN outbound_orders o ON o.id = pt.order_id
      LEFT JOIN locations loc ON loc.id = pt.staging_location_id
      LEFT JOIN users u ON u.id = pt.assigned_to
      WHERE pt.order_id = $1 AND pt.status <> 'cancelled'
      `,
      [orderId],
    );
    return res.rows[0] ?? null;
  }

  async findLatestPickTaskForOrder(
    db: DbClient,
    orderId: string,
  ): Promise<{ id: string; status: string; priority: PackTaskPriority; staging_location_id: string | null } | null> {
    const res = await db.query<{
      id: string;
      status: string;
      priority: PackTaskPriority;
      staging_location_id: string | null;
    }>(
      `
      SELECT id, status, priority, staging_location_id
      FROM pick_tasks
      WHERE order_id = $1 AND status <> 'cancelled'
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [orderId],
    );
    return res.rows[0] ?? null;
  }

  async findPickedLinesByPickTaskId(
    db: DbClient,
    pickTaskId: string,
  ): Promise<
    Array<{
      id: string;
      order_allocation_id: string;
      order_line_id: string;
      warehouse_id: string;
      client_id: string;
      product_id: string;
      base_uom: 'unit' | 'kg' | 'litre';
      picked_base_qty: string | number;
      batch_number: string | null;
      serial_number: string | null;
      expiry_date: Date | string | null;
    }>
  > {
    const res = await db.query<{
      id: string;
      order_allocation_id: string;
      order_line_id: string;
      warehouse_id: string;
      client_id: string;
      product_id: string;
      base_uom: 'unit' | 'kg' | 'litre';
      picked_base_qty: string | number;
      batch_number: string | null;
      serial_number: string | null;
      expiry_date: Date | string | null;
    }>(
      `
      SELECT id, order_allocation_id, order_line_id, warehouse_id, client_id,
             product_id, base_uom, picked_base_qty, batch_number, serial_number, expiry_date
      FROM pick_task_lines
      WHERE task_id = $1 AND status <> 'cancelled' AND picked_base_qty > 0
      ORDER BY created_at ASC, id ASC
      `,
      [pickTaskId],
    );
    return res.rows;
  }

  async findLocationInWarehouse(
    db: DbClient,
    locationId: string,
    warehouseId: string,
  ): Promise<{ id: string; status: string } | null> {
    const res = await db.query<{ id: string; status: string }>(
      `SELECT id, status FROM locations WHERE id = $1 AND warehouse_id = $2`,
      [locationId, warehouseId],
    );
    return res.rows[0] ?? null;
  }

  async insertPackTask(
    db: DbClient,
    input: {
      id?: string;
      taskNumber: string;
      warehouseId: string;
      clientId: string;
      orderId: string;
      pickTaskId: string;
      priority: PackTaskPriority;
      stagingLocationId: string | null;
      createdBy: string;
    },
  ): Promise<PackTaskRow> {
    const id = input.id ?? randomUUID();
    const res = await db.query<PackTaskRow>(
      `
      INSERT INTO pack_tasks (
        id, task_number, warehouse_id, client_id, order_id, pick_task_id,
        status, priority, staging_location_id, created_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9)
      RETURNING *
      `,
      [
        id,
        input.taskNumber,
        input.warehouseId,
        input.clientId,
        input.orderId,
        input.pickTaskId,
        input.priority,
        input.stagingLocationId,
        input.createdBy,
      ],
    );
    return res.rows[0]!;
  }

  async insertPackTaskLine(
    db: DbClient,
    input: {
      taskId: string;
      pickTaskLineId: string;
      orderAllocationId: string;
      orderLineId: string;
      warehouseId: string;
      clientId: string;
      productId: string;
      baseUom: 'unit' | 'kg' | 'litre';
      pickedBaseQty: number;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: Date | string | null;
    },
  ): Promise<PackTaskLineRow> {
    const id = randomUUID();
    const res = await db.query<PackTaskLineRow>(
      `
      INSERT INTO pack_task_lines (
        id, task_id, pick_task_line_id, order_allocation_id, order_line_id,
        warehouse_id, client_id, product_id, base_uom, picked_base_qty,
        packed_base_qty, status, batch_number, serial_number, expiry_date
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, 'pending', $11, $12, $13)
      RETURNING *
      `,
      [
        id,
        input.taskId,
        input.pickTaskLineId,
        input.orderAllocationId,
        input.orderLineId,
        input.warehouseId,
        input.clientId,
        input.productId,
        input.baseUom,
        input.pickedBaseQty,
        input.batchNumber,
        input.serialNumber,
        input.expiryDate,
      ],
    );
    return res.rows[0]!;
  }

  async findTaskById(db: DbClient, taskId: string): Promise<PackTaskRow | null> {
    const res = await db.query<PackTaskRow>(
      `
      SELECT pt.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             o.order_number,
             loc.location_code AS staging_location_code,
             u.full_name AS assigned_to_name
      FROM pack_tasks pt
      JOIN warehouses w ON w.id = pt.warehouse_id
      JOIN clients c ON c.id = pt.client_id
      JOIN outbound_orders o ON o.id = pt.order_id
      LEFT JOIN locations loc ON loc.id = pt.staging_location_id
      LEFT JOIN users u ON u.id = pt.assigned_to
      WHERE pt.id = $1
      `,
      [taskId],
    );
    return res.rows[0] ?? null;
  }

  async lockTaskById(db: DbClient, taskId: string): Promise<PackTaskRow | null> {
    const res = await db.query<PackTaskRow>(
      `SELECT * FROM pack_tasks WHERE id = $1 FOR UPDATE`,
      [taskId],
    );
    return res.rows[0] ?? null;
  }

  async listTasks(
    db: DbClient,
    warehouseIds: string[] | undefined,
    query: PackTaskListQuery,
  ): Promise<{ rows: PackTaskRow[]; total: number }> {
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
      `SELECT COUNT(*)::int AS total FROM pack_tasks pt ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const rowsRes = await db.query<PackTaskRow>(
      `
      SELECT pt.*,
             w.code AS warehouse_code,
             c.code AS client_code,
             o.order_number,
             loc.location_code AS staging_location_code,
             u.full_name AS assigned_to_name
      FROM pack_tasks pt
      JOIN warehouses w ON w.id = pt.warehouse_id
      JOIN clients c ON c.id = pt.client_id
      JOIN outbound_orders o ON o.id = pt.order_id
      LEFT JOIN locations loc ON loc.id = pt.staging_location_id
      LEFT JOIN users u ON u.id = pt.assigned_to
      ${where}
      ORDER BY
        CASE pt.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 ELSE 3 END ASC,
        pt.created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, pageSize, offset],
    );
    return { rows: rowsRes.rows, total };
  }

  async listTaskLines(db: DbClient, taskId: string): Promise<PackTaskLineRow[]> {
    const res = await db.query<PackTaskLineRow>(
      `
      SELECT ptl.*,
             p.sku_code,
             p.name AS product_name
      FROM pack_task_lines ptl
      JOIN products p ON p.id = ptl.product_id
      WHERE ptl.task_id = $1
      ORDER BY ptl.created_at ASC, ptl.id ASC
      `,
      [taskId],
    );
    return res.rows;
  }

  async lockTaskLineById(db: DbClient, lineId: string): Promise<PackTaskLineRow | null> {
    const res = await db.query<PackTaskLineRow>(
      `SELECT * FROM pack_task_lines WHERE id = $1 FOR UPDATE`,
      [lineId],
    );
    return res.rows[0] ?? null;
  }

  async listPackagesByTaskId(db: DbClient, taskId: string): Promise<PackPackageRow[]> {
    const res = await db.query<PackPackageRow>(
      `
      SELECT *
      FROM pack_packages
      WHERE task_id = $1
      ORDER BY created_at ASC, id ASC
      `,
      [taskId],
    );
    return res.rows;
  }

  async listPackageItemsByTaskId(db: DbClient, taskId: string): Promise<PackPackageItemRow[]> {
    const res = await db.query<PackPackageItemRow>(
      `
      SELECT ppi.*,
             p.sku_code,
             p.name AS product_name
      FROM pack_package_items ppi
      JOIN products p ON p.id = ppi.product_id
      WHERE ppi.task_id = $1
      ORDER BY ppi.packed_at ASC, ppi.id ASC
      `,
      [taskId],
    );
    return res.rows;
  }

  async listPackageItemsByPackageId(db: DbClient, packageId: string): Promise<PackPackageItemRow[]> {
    const res = await db.query<PackPackageItemRow>(
      `
      SELECT ppi.*,
             p.sku_code,
             p.name AS product_name
      FROM pack_package_items ppi
      JOIN products p ON p.id = ppi.product_id
      WHERE ppi.package_id = $1
      ORDER BY ppi.packed_at ASC, ppi.id ASC
      `,
      [packageId],
    );
    return res.rows;
  }

  async findPackageById(db: DbClient, packageId: string): Promise<PackPackageRow | null> {
    const res = await db.query<PackPackageRow>(
      `SELECT * FROM pack_packages WHERE id = $1`,
      [packageId],
    );
    return res.rows[0] ?? null;
  }

  async lockPackageById(db: DbClient, packageId: string): Promise<PackPackageRow | null> {
    const res = await db.query<PackPackageRow>(
      `SELECT * FROM pack_packages WHERE id = $1 FOR UPDATE`,
      [packageId],
    );
    return res.rows[0] ?? null;
  }

  async insertPackage(
    db: DbClient,
    input: {
      packageNumber: string;
      lpnCode: string;
      taskId: string;
      warehouseId: string;
      clientId: string;
      orderId: string;
      cartonTypeCode: string | null;
      weightKg: number | null;
      lengthCm: number | null;
      widthCm: number | null;
      heightCm: number | null;
      createdBy: string;
    },
  ): Promise<PackPackageRow> {
    const id = randomUUID();
    const res = await db.query<PackPackageRow>(
      `
      INSERT INTO pack_packages (
        id, package_number, lpn_code, task_id, warehouse_id, client_id, order_id,
        carton_type_code, status, weight_kg, length_cm, width_cm, height_cm, created_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open', $9, $10, $11, $12, $13)
      RETURNING *
      `,
      [
        id,
        input.packageNumber,
        input.lpnCode,
        input.taskId,
        input.warehouseId,
        input.clientId,
        input.orderId,
        input.cartonTypeCode,
        input.weightKg,
        input.lengthCm,
        input.widthCm,
        input.heightCm,
        input.createdBy,
      ],
    );
    return res.rows[0]!;
  }

  async findPackageItemByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<PackPackageItemRow | null> {
    const res = await db.query<PackPackageItemRow>(
      `
      SELECT ppi.*,
             p.sku_code,
             p.name AS product_name
      FROM pack_package_items ppi
      JOIN products p ON p.id = ppi.product_id
      WHERE ppi.warehouse_id = $1 AND ppi.idempotency_key = $2
      `,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  async insertPackageItem(
    db: DbClient,
    input: {
      packageId: string;
      taskId: string;
      taskLineId: string;
      warehouseId: string;
      clientId: string;
      productId: string;
      baseUom: 'unit' | 'kg' | 'litre';
      packedQtyBase: number;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: Date | string | null;
      idempotencyKey: string;
      requestFingerprint: string;
      packedBy: string;
    },
  ): Promise<PackPackageItemRow> {
    const id = randomUUID();
    const res = await db.query<PackPackageItemRow>(
      `
      INSERT INTO pack_package_items (
        id, package_id, task_id, task_line_id, warehouse_id, client_id, product_id,
        base_uom, packed_qty_base, batch_number, serial_number, expiry_date,
        is_voided, idempotency_key, request_fingerprint, packed_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, false, $13, $14, $15)
      RETURNING *
      `,
      [
        id,
        input.packageId,
        input.taskId,
        input.taskLineId,
        input.warehouseId,
        input.clientId,
        input.productId,
        input.baseUom,
        input.packedQtyBase,
        input.batchNumber,
        input.serialNumber,
        input.expiryDate,
        input.idempotencyKey,
        input.requestFingerprint,
        input.packedBy,
      ],
    );
    return res.rows[0]!;
  }

  async listPackages(
    db: DbClient,
    warehouseIds: string[] | undefined,
    query: PackPackageListQuery,
  ): Promise<{ rows: PackPackageRow[]; total: number }> {
    const conds: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (warehouseIds) {
      conds.push(`pp.warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(warehouseIds);
    }
    if (query.taskId) {
      conds.push(`pp.task_id = $${idx++}`);
      params.push(query.taskId);
    }
    if (query.orderId) {
      conds.push(`pp.order_id = $${idx++}`);
      params.push(query.orderId);
    }
    if (query.status) {
      conds.push(`pp.status = $${idx++}`);
      params.push(query.status);
    }

    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM pack_packages pp ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;
    const rowsRes = await db.query<PackPackageRow>(
      `
      SELECT pp.*
      FROM pack_packages pp
      ${where}
      ORDER BY pp.created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, pageSize, offset],
    );
    return { rows: rowsRes.rows, total };
  }

  async listExceptions(
    db: DbClient,
    warehouseIds: string[] | undefined,
    query: PackExceptionListQuery,
  ): Promise<{ rows: PackExceptionRow[]; total: number }> {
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
      `SELECT COUNT(*)::int AS total FROM pack_exceptions px ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const offset = (page - 1) * pageSize;
    const rowsRes = await db.query<PackExceptionRow>(
      `
      SELECT px.*
      FROM pack_exceptions px
      ${where}
      ORDER BY px.created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, pageSize, offset],
    );
    return { rows: rowsRes.rows, total };
  }

  async lockExceptionById(db: DbClient, exceptionId: string): Promise<PackExceptionRow | null> {
    const res = await db.query<PackExceptionRow>(
      `SELECT * FROM pack_exceptions WHERE id = $1 FOR UPDATE`,
      [exceptionId],
    );
    return res.rows[0] ?? null;
  }

  async insertException(
    db: DbClient,
    input: {
      taskId: string;
      taskLineId: string | null;
      packageId: string | null;
      warehouseId: string;
      exceptionType: PackExceptionType;
      affectedQtyBase: number;
      reason: string;
      reportedBy: string;
    },
  ): Promise<PackExceptionRow> {
    const id = randomUUID();
    const res = await db.query<PackExceptionRow>(
      `
      INSERT INTO pack_exceptions (
        id, task_id, task_line_id, package_id, warehouse_id,
        exception_type, affected_qty_base, reason, resolution_status, reported_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open', $9)
      RETURNING *
      `,
      [
        id,
        input.taskId,
        input.taskLineId,
        input.packageId,
        input.warehouseId,
        input.exceptionType,
        input.affectedQtyBase,
        input.reason,
        input.reportedBy,
      ],
    );
    return res.rows[0]!;
  }

  async isEligiblePackingOperator(
    db: DbClient,
    userId: string,
    warehouseId: string,
  ): Promise<boolean> {
    const res = await db.query<{ ok: number }>(
      `
      SELECT 1 AS ok
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN user_warehouse_scopes uws
        ON uws.user_id = u.id AND uws.warehouse_id = $2
      WHERE u.id = $1
        AND u.is_active = true
        AND ur.role IN ('warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'inventory_controller', 'picking_operator')
        AND (u.has_global_warehouse_access = true OR uws.warehouse_id IS NOT NULL)
      LIMIT 1
      `,
      [userId, warehouseId],
    );
    return res.rows.length > 0;
  }

  async listPackingOperators(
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
