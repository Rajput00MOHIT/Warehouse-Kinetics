import type { DbPool, SqlQueryable } from '../../db/connection.js';

export type DbClient = SqlQueryable;

export interface RmaRequestRow {
  id: string;
  rma_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_name?: string;
  return_type: string;
  is_unplanned: boolean;
  order_id: string | null;
  order_number?: string | null;
  shipment_id: string | null;
  shipment_number?: string | null;
  lpn_code: string | null;
  carrier_name: string | null;
  tracking_number: string | null;
  reason_code: string | null;
  notes: string | null;
  status: string;
  assigned_to: string | null;
  assigned_to_name?: string | null;
  assigned_at: Date | string | null;
  closed_at: Date | string | null;
  cancelled_by: string | null;
  cancelled_at: Date | string | null;
  cancel_reason: string | null;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface RmaLineRow {
  id: string;
  rma_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string | null;
  sku?: string | null;
  product_name?: string | null;
  unknown_sku_description: string | null;
  base_uom: string | null;
  expected_base_qty: string | number;
  received_base_qty: string | number;
  inspected_base_qty: string | number;
  dispositioned_base_qty: string | number;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  status: string;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ReturnReceiptRow {
  id: string;
  receipt_number: string;
  rma_id: string;
  rma_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  sku?: string;
  product_name?: string;
  location_id: string;
  location_code?: string;
  base_uom: string;
  received_qty_base: string | number;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: Date | string | null;
  ledger_entry_id: string;
  idempotency_key: string;
  request_fingerprint: string;
  received_by: string;
  received_by_name?: string;
  received_at: Date | string;
}

export interface ReturnInspectionRow {
  id: string;
  inspection_number: string;
  rma_id: string;
  rma_line_id: string;
  warehouse_id: string;
  client_id: string;
  product_id: string;
  sku?: string;
  product_name?: string;
  inspected_qty_base: string | number;
  grade: string;
  disposition_action: string | null;
  source_location_id: string;
  source_location_code?: string;
  target_location_id: string | null;
  target_location_code?: string | null;
  condition_notes: string | null;
  status: string;
  inspected_by: string;
  inspected_by_name?: string;
  inspected_at: Date | string;
  approved_by: string | null;
  approved_by_name?: string | null;
  approved_at: Date | string | null;
  disposition_ledger_entry_id: string | null;
  idempotency_key: string | null;
  request_fingerprint: string | null;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ReturnExceptionRow {
  id: string;
  rma_id: string;
  rma_number?: string;
  rma_line_id: string | null;
  warehouse_id: string;
  exception_type: string;
  affected_qty_base: string | number;
  reason: string;
  resolution_status: string;
  resolution_action: string | null;
  reported_by: string;
  reported_by_name?: string;
  reported_at: Date | string;
  resolved_by: string | null;
  resolved_by_name?: string | null;
  resolved_at: Date | string | null;
  resolution_notes: string | null;
  created_at: Date | string;
}

export class Wh12Repository {
  constructor(private readonly pool: DbPool) {}

  async listRmas(
    db: DbClient,
    filters: {
      warehouseIds?: string[] | undefined;
      clientId?: string | undefined;
      status?: string | undefined;
      returnType?: string | undefined;
      search?: string | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<{ rows: RmaRequestRow[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      params.push(filters.warehouseIds);
      conditions.push(`r.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.clientId) {
      params.push(filters.clientId);
      conditions.push(`r.client_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`r.status = $${params.length}`);
    }
    if (filters.returnType) {
      params.push(filters.returnType);
      conditions.push(`r.return_type = $${params.length}`);
    }
    if (filters.search) {
      params.push(`%${filters.search}%`);
      conditions.push(
        `(r.rma_number ILIKE $${params.length} OR COALESCE(r.tracking_number, '') ILIKE $${params.length} OR COALESCE(r.lpn_code, '') ILIKE $${params.length})`,
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM rma_requests r ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const offset = (filters.page - 1) * filters.pageSize;
    params.push(filters.pageSize, offset);

    const res = await db.query<RmaRequestRow>(
      `SELECT r.*,
              w.code AS warehouse_code,
              c.display_name AS client_name,
              o.order_number,
              s.shipment_number,
              au.full_name AS assigned_to_name
       FROM rma_requests r
       JOIN warehouses w ON w.id = r.warehouse_id
       JOIN clients c ON c.id = r.client_id
       LEFT JOIN outbound_orders o ON o.id = r.order_id
       LEFT JOIN shipments s ON s.id = r.shipment_id
       LEFT JOIN users au ON au.id = r.assigned_to
       ${whereClause}
       ORDER BY r.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return { rows: res.rows, total };
  }

  async findRmaById(db: DbClient, rmaId: string, forUpdate = false): Promise<RmaRequestRow | null> {
    const lock = forUpdate ? 'FOR UPDATE OF r' : '';
    const res = await db.query<RmaRequestRow>(
      `SELECT r.*,
              w.code AS warehouse_code,
              c.display_name AS client_name,
              o.order_number,
              s.shipment_number,
              au.full_name AS assigned_to_name
       FROM rma_requests r
       JOIN warehouses w ON w.id = r.warehouse_id
       JOIN clients c ON c.id = r.client_id
       LEFT JOIN outbound_orders o ON o.id = r.order_id
       LEFT JOIN shipments s ON s.id = r.shipment_id
       LEFT JOIN users au ON au.id = r.assigned_to
       WHERE r.id = $1
       ${lock}`,
      [rmaId],
    );
    return res.rows[0] ?? null;
  }

  async listRmaLines(db: DbClient, rmaId: string): Promise<RmaLineRow[]> {
    const res = await db.query<RmaLineRow>(
      `SELECT l.*,
              p.sku_code AS sku,
              p.name AS product_name
       FROM rma_lines l
       LEFT JOIN products p ON p.id = l.product_id
       WHERE l.rma_id = $1
       ORDER BY l.created_at ASC, l.id ASC`,
      [rmaId],
    );
    return res.rows;
  }

  async findRmaLineById(db: DbClient, lineId: string, forUpdate = false): Promise<RmaLineRow | null> {
    const lock = forUpdate ? 'FOR UPDATE OF l' : '';
    const res = await db.query<RmaLineRow>(
      `SELECT l.*,
              p.sku_code AS sku,
              p.name AS product_name
       FROM rma_lines l
       LEFT JOIN products p ON p.id = l.product_id
       WHERE l.id = $1
       ${lock}`,
      [lineId],
    );
    return res.rows[0] ?? null;
  }

  async listReceiptsByRma(db: DbClient, rmaId: string): Promise<ReturnReceiptRow[]> {
    const res = await db.query<ReturnReceiptRow>(
      `SELECT rr.*,
              p.sku_code AS sku,
              p.name AS product_name,
              loc.location_code,
              u.full_name AS received_by_name
       FROM return_receipts rr
       JOIN products p ON p.id = rr.product_id
       JOIN locations loc ON loc.id = rr.location_id
       JOIN users u ON u.id = rr.received_by
       WHERE rr.rma_id = $1
       ORDER BY rr.received_at ASC`,
      [rmaId],
    );
    return res.rows;
  }

  async findReceiptByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<ReturnReceiptRow | null> {
    const res = await db.query<ReturnReceiptRow>(
      `SELECT * FROM return_receipts WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  async listInspectionsByRma(db: DbClient, rmaId: string): Promise<ReturnInspectionRow[]> {
    const res = await db.query<ReturnInspectionRow>(
      `SELECT ri.*,
              p.sku_code AS sku,
              p.name AS product_name,
              sloc.location_code AS source_location_code,
              tloc.location_code AS target_location_code,
              iu.full_name AS inspected_by_name,
              au.full_name AS approved_by_name
       FROM return_inspections ri
       JOIN products p ON p.id = ri.product_id
       JOIN locations sloc ON sloc.id = ri.source_location_id
       LEFT JOIN locations tloc ON tloc.id = ri.target_location_id
       JOIN users iu ON iu.id = ri.inspected_by
       LEFT JOIN users au ON au.id = ri.approved_by
       WHERE ri.rma_id = $1
       ORDER BY ri.inspected_at ASC`,
      [rmaId],
    );
    return res.rows;
  }

  async findInspectionById(
    db: DbClient,
    inspectionId: string,
    forUpdate = false,
  ): Promise<ReturnInspectionRow | null> {
    const lock = forUpdate ? 'FOR UPDATE OF ri' : '';
    const res = await db.query<ReturnInspectionRow>(
      `SELECT ri.*,
              p.sku_code AS sku,
              p.name AS product_name,
              sloc.location_code AS source_location_code,
              tloc.location_code AS target_location_code,
              iu.full_name AS inspected_by_name,
              au.full_name AS approved_by_name
       FROM return_inspections ri
       JOIN products p ON p.id = ri.product_id
       JOIN locations sloc ON sloc.id = ri.source_location_id
       LEFT JOIN locations tloc ON tloc.id = ri.target_location_id
       JOIN users iu ON iu.id = ri.inspected_by
       LEFT JOIN users au ON au.id = ri.approved_by
       WHERE ri.id = $1
       ${lock}`,
      [inspectionId],
    );
    return res.rows[0] ?? null;
  }

  async findInspectionByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<ReturnInspectionRow | null> {
    const res = await db.query<ReturnInspectionRow>(
      `SELECT * FROM return_inspections WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  async listExceptionsByRma(db: DbClient, rmaId: string): Promise<ReturnExceptionRow[]> {
    const res = await db.query<ReturnExceptionRow>(
      `SELECT ex.*,
              r.rma_number,
              ru.full_name AS reported_by_name,
              rsu.full_name AS resolved_by_name
       FROM return_exceptions ex
       JOIN rma_requests r ON r.id = ex.rma_id
       JOIN users ru ON ru.id = ex.reported_by
       LEFT JOIN users rsu ON rsu.id = ex.resolved_by
       WHERE ex.rma_id = $1
       ORDER BY ex.created_at ASC`,
      [rmaId],
    );
    return res.rows;
  }

  async listExceptions(
    db: DbClient,
    filters: {
      warehouseIds?: string[] | undefined;
      rmaId?: string | undefined;
      resolutionStatus?: string | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<{ rows: ReturnExceptionRow[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      params.push(filters.warehouseIds);
      conditions.push(`ex.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.rmaId) {
      params.push(filters.rmaId);
      conditions.push(`ex.rma_id = $${params.length}`);
    }
    if (filters.resolutionStatus) {
      params.push(filters.resolutionStatus);
      conditions.push(`ex.resolution_status = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM return_exceptions ex ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const offset = (filters.page - 1) * filters.pageSize;
    params.push(filters.pageSize, offset);

    const res = await db.query<ReturnExceptionRow>(
      `SELECT ex.*,
              r.rma_number,
              ru.full_name AS reported_by_name,
              rsu.full_name AS resolved_by_name
       FROM return_exceptions ex
       JOIN rma_requests r ON r.id = ex.rma_id
       JOIN users ru ON ru.id = ex.reported_by
       LEFT JOIN users rsu ON rsu.id = ex.resolved_by
       ${whereClause}
       ORDER BY ex.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return { rows: res.rows, total };
  }

  async findExceptionById(
    db: DbClient,
    exceptionId: string,
    forUpdate = false,
  ): Promise<ReturnExceptionRow | null> {
    const lock = forUpdate ? 'FOR UPDATE OF ex' : '';
    const res = await db.query<ReturnExceptionRow>(
      `SELECT ex.*,
              r.rma_number,
              ru.full_name AS reported_by_name,
              rsu.full_name AS resolved_by_name
       FROM return_exceptions ex
       JOIN rma_requests r ON r.id = ex.rma_id
       JOIN users ru ON ru.id = ex.reported_by
       LEFT JOIN users rsu ON rsu.id = ex.resolved_by
       WHERE ex.id = $1
       ${lock}`,
      [exceptionId],
    );
    return res.rows[0] ?? null;
  }

  async listOperators(
    db: DbClient,
    warehouseId: string,
    roles: readonly string[],
  ): Promise<Array<{ id: string; fullName: string; email: string; role: string }>> {
    const res = await db.query<{ id: string; full_name: string; email: string; role: string }>(
      `SELECT DISTINCT u.id, u.full_name, u.email, ur.role
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN user_warehouse_scopes uws
         ON uws.user_id = u.id AND uws.warehouse_id = $2
       WHERE u.is_active = true
         AND ur.role = ANY($1::text[])
         AND (u.has_global_warehouse_access = true OR uws.warehouse_id IS NOT NULL)
       ORDER BY u.full_name ASC`,
      [roles, warehouseId],
    );
    return res.rows.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      role: row.role,
    }));
  }
}
