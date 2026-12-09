import type { DbPool, SqlQueryable } from '../../db/connection.js';

export type DbClient = SqlQueryable;

export interface BillingActivityCatalogRow {
  activity_type: string;
  source_module: string;
  charge_category: string;
  default_billing_unit: string;
  description: string;
  is_active: boolean;
  created_at: Date | string;
}

export interface BillingStorageSnapshotRow {
  id: string;
  warehouse_id: string;
  client_id: string;
  snapshot_date_utc: Date | string;
  location_id: string;
  product_id: string;
  stock_state: string;
  on_hand_qty_base: string | number;
  first_received_at: Date | string;
  is_billable_state: boolean;
  free_storage_days_applied: number;
  billable_units: string | number;
  billable_bin_days: string | number;
  created_at: Date | string;
}

export interface BillableEventRow {
  id: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_name?: string;
  source_module: string;
  source_entity_type: string;
  source_entity_id: string;
  activity_type: string;
  charge_category: string;
  billing_unit: string;
  environment_filter?: string | null;
  quantity: string | number;
  event_timestamp: Date | string;
  contract_id: string | null;
  contract_version: number | null;
  rate_card_rule_id: string | null;
  rate_amount: string | number | null;
  calculated_amount: string | number | null;
  currency: string;
  status: string;
  hold_reason: string | null;
  billing_run_id: string | null;
  idempotency_key: string;
  request_fingerprint: string;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface BillingRunRow {
  id: string;
  run_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_name?: string;
  period_start_utc: Date | string;
  period_end_utc: Date | string;
  status: string;
  prepared_by: string;
  prepared_by_name?: string;
  approved_by: string | null;
  approved_by_name?: string | null;
  approved_at: Date | string | null;
  finalized_at: Date | string | null;
  failure_reason: string | null;
  idempotency_key: string;
  request_fingerprint: string;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface BillingStatementRow {
  id: string;
  statement_number: string;
  billing_run_id: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_name?: string;
  contract_id: string;
  contract_version: number;
  currency: string;
  period_start_utc: Date | string;
  period_end_utc: Date | string;
  charges_subtotal: string | number;
  minimum_billing_topup: string | number;
  pre_tax_total: string | number;
  tax_rate_percent: string | number | null;
  tax_amount: string | number;
  statement_total: string | number;
  status: string;
  finalized_at: Date | string | null;
  payment_status?: string;
  due_date_utc?: Date | string | null;
  paid_at?: Date | string | null;
  last_reminder_sent_at?: Date | string | null;
  reminder_count?: number;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface BillingStatementLineRow {
  id: string;
  statement_id: string;
  line_type: string;
  billable_event_id: string | null;
  activity_type: string | null;
  charge_category: string;
  billing_unit: string;
  quantity: string | number;
  rate_amount: string | number;
  raw_amount: string | number;
  rounded_amount: string | number;
  created_at: Date | string;
}

export interface BillingAdjustmentRow {
  id: string;
  adjustment_number: string;
  warehouse_id: string;
  client_id: string;
  statement_id: string;
  billable_event_id: string | null;
  adjustment_type: string;
  amount: string | number;
  reason: string;
  status: string;
  created_by: string;
  created_by_name?: string;
  approved_by: string | null;
  approved_by_name?: string | null;
  approved_at: Date | string | null;
  rejection_reason: string | null;
  idempotency_key: string;
  request_fingerprint: string;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export class Wh13Repository {
  constructor(private readonly pool: DbPool) {}

  async listActivityCatalog(db: DbClient): Promise<BillingActivityCatalogRow[]> {
    const res = await db.query<BillingActivityCatalogRow>(
      `SELECT * FROM billing_activity_catalog WHERE is_active = true ORDER BY source_module ASC, activity_type ASC`,
    );
    return res.rows;
  }

  async findActivityCatalogItem(
    db: DbClient,
    activityType: string,
  ): Promise<BillingActivityCatalogRow | null> {
    const res = await db.query<BillingActivityCatalogRow>(
      `SELECT * FROM billing_activity_catalog WHERE activity_type = $1 AND is_active = true`,
      [activityType],
    );
    return res.rows[0] ?? null;
  }

  async listBillableEvents(
    db: DbClient,
    filters: {
      warehouseIds?: string[] | undefined;
      clientId?: string | undefined;
      status?: string | undefined;
      activityType?: string | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<{ rows: BillableEventRow[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      params.push(filters.warehouseIds);
      conditions.push(`be.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.clientId) {
      params.push(filters.clientId);
      conditions.push(`be.client_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`be.status = $${params.length}`);
    }
    if (filters.activityType) {
      params.push(filters.activityType);
      conditions.push(`be.activity_type = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billable_events be ${where}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const offset = (filters.page - 1) * filters.pageSize;
    params.push(filters.pageSize, offset);

    const res = await db.query<BillableEventRow>(
      `SELECT be.*, w.code AS warehouse_code, c.display_name AS client_name
       FROM billable_events be
       JOIN warehouses w ON w.id = be.warehouse_id
       JOIN clients c ON c.id = be.client_id
       ${where}
       ORDER BY be.event_timestamp DESC, be.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { rows: res.rows, total };
  }

  async findBillableEventById(
    db: DbClient,
    eventId: string,
    forUpdate = false,
  ): Promise<BillableEventRow | null> {
    const lock = forUpdate ? 'FOR UPDATE OF be' : '';
    const res = await db.query<BillableEventRow>(
      `SELECT be.*, w.code AS warehouse_code, c.display_name AS client_name
       FROM billable_events be
       JOIN warehouses w ON w.id = be.warehouse_id
       JOIN clients c ON c.id = be.client_id
       WHERE be.id = $1
       ${lock}`,
      [eventId],
    );
    return res.rows[0] ?? null;
  }

  async findBillableEventByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<BillableEventRow | null> {
    const res = await db.query<BillableEventRow>(
      `SELECT be.*, w.code AS warehouse_code, c.display_name AS client_name
       FROM billable_events be
       JOIN warehouses w ON w.id = be.warehouse_id
       JOIN clients c ON c.id = be.client_id
       WHERE be.warehouse_id = $1 AND be.idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  async findBillableEventBySource(
    db: DbClient,
    warehouseId: string,
    clientId: string,
    sourceModule: string,
    sourceEntityType: string,
    sourceEntityId: string,
    activityType: string,
  ): Promise<BillableEventRow | null> {
    const res = await db.query<BillableEventRow>(
      `SELECT be.*, w.code AS warehouse_code, c.display_name AS client_name
       FROM billable_events be
       JOIN warehouses w ON w.id = be.warehouse_id
       JOIN clients c ON c.id = be.client_id
       WHERE be.warehouse_id = $1
         AND be.client_id = $2
         AND be.source_module = $3
         AND be.source_entity_type = $4
         AND be.source_entity_id = $5
         AND be.activity_type = $6`,
      [warehouseId, clientId, sourceModule, sourceEntityType, sourceEntityId, activityType],
    );
    return res.rows[0] ?? null;
  }

  async listBillingRuns(
    db: DbClient,
    filters: {
      warehouseIds?: string[] | undefined;
      clientId?: string | undefined;
      status?: string | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<{ rows: BillingRunRow[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      params.push(filters.warehouseIds);
      conditions.push(`br.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.clientId) {
      params.push(filters.clientId);
      conditions.push(`br.client_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`br.status = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing_runs br ${where}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const offset = (filters.page - 1) * filters.pageSize;
    params.push(filters.pageSize, offset);

    const res = await db.query<BillingRunRow>(
      `SELECT br.*,
              w.code AS warehouse_code,
              c.display_name AS client_name,
              pu.full_name AS prepared_by_name,
              au.full_name AS approved_by_name
       FROM billing_runs br
       JOIN warehouses w ON w.id = br.warehouse_id
       JOIN clients c ON c.id = br.client_id
       JOIN users pu ON pu.id = br.prepared_by
       LEFT JOIN users au ON au.id = br.approved_by
       ${where}
       ORDER BY br.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { rows: res.rows, total };
  }

  async findBillingRunById(
    db: DbClient,
    runId: string,
    forUpdate = false,
  ): Promise<BillingRunRow | null> {
    const lock = forUpdate ? 'FOR UPDATE OF br' : '';
    const res = await db.query<BillingRunRow>(
      `SELECT br.*,
              w.code AS warehouse_code,
              c.display_name AS client_name,
              pu.full_name AS prepared_by_name,
              au.full_name AS approved_by_name
       FROM billing_runs br
       JOIN warehouses w ON w.id = br.warehouse_id
       JOIN clients c ON c.id = br.client_id
       JOIN users pu ON pu.id = br.prepared_by
       LEFT JOIN users au ON au.id = br.approved_by
       WHERE br.id = $1
       ${lock}`,
      [runId],
    );
    return res.rows[0] ?? null;
  }

  async findBillingRunByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<BillingRunRow | null> {
    const res = await db.query<BillingRunRow>(
      `SELECT * FROM billing_runs WHERE warehouse_id = $1 AND idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  async findStatementByRunId(
    db: DbClient,
    runId: string,
    forUpdate = false,
  ): Promise<BillingStatementRow | null> {
    const lock = forUpdate ? 'FOR UPDATE OF bs' : '';
    const res = await db.query<BillingStatementRow>(
      `SELECT bs.*, w.code AS warehouse_code, c.display_name AS client_name
       FROM billing_statements bs
       JOIN warehouses w ON w.id = bs.warehouse_id
       JOIN clients c ON c.id = bs.client_id
       WHERE bs.billing_run_id = $1
       ${lock}`,
      [runId],
    );
    return res.rows[0] ?? null;
  }

  async findStatementById(
    db: DbClient,
    statementId: string,
    forUpdate = false,
  ): Promise<BillingStatementRow | null> {
    const lock = forUpdate ? 'FOR UPDATE OF bs' : '';
    const res = await db.query<BillingStatementRow>(
      `SELECT bs.*, w.code AS warehouse_code, c.display_name AS client_name
       FROM billing_statements bs
       JOIN warehouses w ON w.id = bs.warehouse_id
       JOIN clients c ON c.id = bs.client_id
       WHERE bs.id = $1
       ${lock}`,
      [statementId],
    );
    return res.rows[0] ?? null;
  }

  async listStatements(
    db: DbClient,
    filters: {
      warehouseIds?: string[] | undefined;
      clientId?: string | undefined;
      status?: string | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<{ rows: BillingStatementRow[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      params.push(filters.warehouseIds);
      conditions.push(`bs.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.clientId) {
      params.push(filters.clientId);
      conditions.push(`bs.client_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`bs.status = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing_statements bs ${where}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const offset = (filters.page - 1) * filters.pageSize;
    params.push(filters.pageSize, offset);

    const res = await db.query<BillingStatementRow>(
      `SELECT bs.*, w.code AS warehouse_code, c.display_name AS client_name
       FROM billing_statements bs
       JOIN warehouses w ON w.id = bs.warehouse_id
       JOIN clients c ON c.id = bs.client_id
       ${where}
       ORDER BY bs.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { rows: res.rows, total };
  }

  async listStatementLines(db: DbClient, statementId: string): Promise<BillingStatementLineRow[]> {
    const res = await db.query<BillingStatementLineRow>(
      `SELECT * FROM billing_statement_lines WHERE statement_id = $1 ORDER BY created_at ASC, id ASC`,
      [statementId],
    );
    return res.rows;
  }

  async listAdjustmentsByStatement(
    db: DbClient,
    statementId: string,
  ): Promise<BillingAdjustmentRow[]> {
    const res = await db.query<BillingAdjustmentRow>(
      `SELECT ba.*, cu.full_name AS created_by_name, au.full_name AS approved_by_name
       FROM billing_adjustments ba
       JOIN users cu ON cu.id = ba.created_by
       LEFT JOIN users au ON au.id = ba.approved_by
       WHERE ba.statement_id = $1
       ORDER BY ba.created_at ASC`,
      [statementId],
    );
    return res.rows;
  }

  async listAdjustments(
    db: DbClient,
    filters: {
      warehouseIds?: string[] | undefined;
      statementId?: string | undefined;
      status?: string | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<{ rows: BillingAdjustmentRow[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      params.push(filters.warehouseIds);
      conditions.push(`ba.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.statementId) {
      params.push(filters.statementId);
      conditions.push(`ba.statement_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`ba.status = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM billing_adjustments ba ${where}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const offset = (filters.page - 1) * filters.pageSize;
    params.push(filters.pageSize, offset);

    const res = await db.query<BillingAdjustmentRow>(
      `SELECT ba.*, cu.full_name AS created_by_name, au.full_name AS approved_by_name
       FROM billing_adjustments ba
       JOIN users cu ON cu.id = ba.created_by
       LEFT JOIN users au ON au.id = ba.approved_by
       ${where}
       ORDER BY ba.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { rows: res.rows, total };
  }

  async findAdjustmentById(
    db: DbClient,
    adjustmentId: string,
    forUpdate = false,
  ): Promise<BillingAdjustmentRow | null> {
    const lock = forUpdate ? 'FOR UPDATE OF ba' : '';
    const res = await db.query<BillingAdjustmentRow>(
      `SELECT ba.*, cu.full_name AS created_by_name, au.full_name AS approved_by_name
       FROM billing_adjustments ba
       JOIN users cu ON cu.id = ba.created_by
       LEFT JOIN users au ON au.id = ba.approved_by
       WHERE ba.id = $1
       ${lock}`,
      [adjustmentId],
    );
    return res.rows[0] ?? null;
  }

  async findAdjustmentByIdempotencyKey(
    db: DbClient,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<BillingAdjustmentRow | null> {
    const res = await db.query<BillingAdjustmentRow>(
      `SELECT ba.*, cu.full_name AS created_by_name, au.full_name AS approved_by_name
       FROM billing_adjustments ba
       JOIN users cu ON cu.id = ba.created_by
       LEFT JOIN users au ON au.id = ba.approved_by
       WHERE ba.warehouse_id = $1 AND ba.idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }
}
