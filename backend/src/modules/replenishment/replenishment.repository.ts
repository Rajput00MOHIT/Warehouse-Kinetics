import type { DbPool, SqlQueryable } from '../../db/connection.js';
import type {
  ReplenishmentPolicy,
  ReplenishmentPolicyType,
  ReplenishmentPriority,
  ReplenishmentRecommendation,
  ReplenishmentStatus,
  ReplenishmentSummary,
} from '@ops/contracts';

interface PolicyRow {
  id: string;
  warehouse_id: string;
  warehouse_code: string | null;
  client_id: string;
  client_name: string | null;
  product_id: string;
  sku_code: string | null;
  product_name: string | null;
  pick_location_id: string;
  pick_location_code: string | null;
  policy_type: ReplenishmentPolicyType;
  min_qty_base: string;
  max_qty_base: string;
  fixed_qty_base: string | null;
  lead_time_hours: number;
  is_active: boolean;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface RecommendationRow {
  id: string;
  recommendation_number: string;
  warehouse_id: string;
  client_id: string;
  client_name: string | null;
  product_id: string;
  sku_code: string | null;
  product_name: string | null;
  policy_id: string | null;
  policy_type: ReplenishmentPolicyType | null;
  wave_id: string | null;
  wave_number: string | null;
  destination_location_id: string;
  destination_location_code: string | null;
  suggested_source_location_id: string | null;
  suggested_source_location_code: string | null;
  actual_source_location_id: string | null;
  actual_source_location_code: string | null;
  stock_state: string;
  batch_number: string | null;
  expiry_date: Date | null;
  current_pick_qty_base: string;
  reserved_pick_qty_base: string;
  outstanding_demand_qty_base: string;
  pick_count_30d: number;
  abc_class: string;
  recommended_qty_base: string;
  moved_qty_base: string;
  remaining_qty_base: string;
  priority: ReplenishmentPriority;
  status: ReplenishmentStatus;
  assigned_to: string | null;
  source_distance_m: string | null;
  calculation_summary: Record<string, unknown>;
  explanation: string;
  failure_reason: string | null;
  cancel_reason: string | null;
  movement_execution_id: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapPolicy(row: PolicyRow): ReplenishmentPolicy {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code ?? undefined,
    clientId: row.client_id,
    clientName: row.client_name ?? undefined,
    productId: row.product_id,
    sku: row.sku_code ?? undefined,
    productName: row.product_name ?? undefined,
    pickLocationId: row.pick_location_id,
    pickLocationCode: row.pick_location_code ?? undefined,
    policyType: row.policy_type,
    minQtyBase: Number(row.min_qty_base),
    maxQtyBase: Number(row.max_qty_base),
    fixedQtyBase: row.fixed_qty_base !== null ? Number(row.fixed_qty_base) : null,
    leadTimeHours: row.lead_time_hours,
    isActive: row.is_active,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapRecommendation(row: RecommendationRow): ReplenishmentRecommendation {
  return {
    id: row.id,
    recommendationNumber: row.recommendation_number,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    clientName: row.client_name ?? undefined,
    productId: row.product_id,
    sku: row.sku_code ?? undefined,
    productName: row.product_name ?? undefined,
    policyId: row.policy_id,
    policyType: row.policy_type ?? null,
    waveId: row.wave_id,
    waveNumber: row.wave_number ?? null,
    destinationLocationId: row.destination_location_id,
    destinationLocationCode: row.destination_location_code ?? undefined,
    suggestedSourceLocationId: row.suggested_source_location_id,
    suggestedSourceLocationCode: row.suggested_source_location_code ?? null,
    actualSourceLocationId: row.actual_source_location_id,
    actualSourceLocationCode: row.actual_source_location_code ?? null,
    stockState: row.stock_state,
    batchNumber: row.batch_number,
    expiryDate: row.expiry_date ? row.expiry_date.toISOString().slice(0, 10) : null,
    currentPickQtyBase: Number(row.current_pick_qty_base),
    reservedPickQtyBase: Number(row.reserved_pick_qty_base),
    outstandingDemandQtyBase: Number(row.outstanding_demand_qty_base),
    pickCount30d: row.pick_count_30d,
    abcClass: row.abc_class,
    recommendedQtyBase: Number(row.recommended_qty_base),
    movedQtyBase: Number(row.moved_qty_base),
    remainingQtyBase: Number(row.remaining_qty_base),
    priority: row.priority,
    status: row.status,
    assignedTo: row.assigned_to,
    sourceDistanceM: row.source_distance_m !== null ? Number(row.source_distance_m) : null,
    calculationSummary: row.calculation_summary ?? {},
    explanation: row.explanation,
    failureReason: row.failure_reason,
    cancelReason: row.cancel_reason,
    movementExecutionId: row.movement_execution_id,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const POLICY_SELECT = `
  SELECT p.*,
         w.code AS warehouse_code,
         c.display_name AS client_name,
         pr.sku_code,
         pr.name AS product_name,
         l.location_code AS pick_location_code
  FROM replenishment_policies p
  JOIN warehouses w ON w.id = p.warehouse_id
  JOIN clients c ON c.id = p.client_id
  JOIN products pr ON pr.id = p.product_id
  JOIN locations l ON l.id = p.pick_location_id
`;

const RECOMMENDATION_SELECT = `
  SELECT r.*,
         c.display_name AS client_name,
         pr.sku_code,
         pr.name AS product_name,
         pol.policy_type,
         pw.wave_number,
         dl.location_code AS destination_location_code,
         ssl.location_code AS suggested_source_location_code,
         asl.location_code AS actual_source_location_code
  FROM replenishment_recommendations r
  JOIN clients c ON c.id = r.client_id
  JOIN products pr ON pr.id = r.product_id
  LEFT JOIN replenishment_policies pol ON pol.id = r.policy_id
  LEFT JOIN pick_waves pw ON pw.id = r.wave_id
  JOIN locations dl ON dl.id = r.destination_location_id
  LEFT JOIN locations ssl ON ssl.id = r.suggested_source_location_id
  LEFT JOIN locations asl ON asl.id = r.actual_source_location_id
`;

export class ReplenishmentRepository {
  public async listPolicies(
    pool: DbPool,
    warehouseId?: string,
    activeOnly?: boolean,
  ): Promise<ReplenishmentPolicy[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (warehouseId) {
      params.push(warehouseId);
      conditions.push(`p.warehouse_id = $${params.length}`);
    }
    if (activeOnly) {
      conditions.push(`p.is_active = true`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pool.query<PolicyRow>(
      `${POLICY_SELECT} ${where} ORDER BY p.created_at DESC`,
      params,
    );
    return res.rows.map(mapPolicy);
  }

  public async findPolicyById(pool: DbPool, id: string): Promise<ReplenishmentPolicy | null> {
    const res = await pool.query<PolicyRow>(`${POLICY_SELECT} WHERE p.id = $1`, [id]);
    return res.rows[0] ? mapPolicy(res.rows[0]) : null;
  }

  public async listRecommendations(
    pool: DbPool,
    filters: {
      warehouseId?: string | undefined;
      status?: string | undefined;
      waveId?: string | undefined;
    },
  ): Promise<ReplenishmentRecommendation[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (filters.warehouseId) {
      params.push(filters.warehouseId);
      conditions.push(`r.warehouse_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`r.status = $${params.length}`);
    }
    if (filters.waveId) {
      params.push(filters.waveId);
      conditions.push(`r.wave_id = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pool.query<RecommendationRow>(
      `${RECOMMENDATION_SELECT} ${where}
       ORDER BY
         CASE r.priority
           WHEN 'emergency' THEN 1
           WHEN 'urgent' THEN 2
           WHEN 'high' THEN 3
           WHEN 'normal' THEN 4
           ELSE 5
         END,
         r.created_at DESC`,
      params,
    );
    return res.rows.map(mapRecommendation);
  }

  public async findRecommendationById(
    db: SqlQueryable,
    id: string,
  ): Promise<ReplenishmentRecommendation | null> {
    const res = await db.query<RecommendationRow>(
      `${RECOMMENDATION_SELECT} WHERE r.id = $1`,
      [id],
    );
    return res.rows[0] ? mapRecommendation(res.rows[0]) : null;
  }

  public async findRecommendationByIdForUpdate(
    db: SqlQueryable,
    id: string,
  ): Promise<{ rec: ReplenishmentRecommendation; idempotencyKey: string | null } | null> {
    const lockRes = await db.query<{ id: string; idempotency_key: string | null }>(
      `SELECT id, idempotency_key FROM replenishment_recommendations WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!lockRes.rows[0]) {
      return null;
    }
    const rec = await this.findRecommendationById(db, id);
    if (!rec) return null;
    return { rec, idempotencyKey: lockRes.rows[0].idempotency_key };
  }

  public async getSummary(pool: DbPool, warehouseId: string): Promise<ReplenishmentSummary> {
    const res = await pool.query<{
      suggested_count: string;
      planned_count: string;
      active_count: string;
      completed_count: string;
      partially_completed_count: string;
      urgent_or_emergency_count: string;
      total_recommended_qty_base: string;
      total_moved_qty_base: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'suggested') AS suggested_count,
         COUNT(*) FILTER (WHERE status = 'planned') AS planned_count,
         COUNT(*) FILTER (WHERE status IN ('assigned', 'in_progress')) AS active_count,
         COUNT(*) FILTER (WHERE status = 'completed') AS completed_count,
         COUNT(*) FILTER (WHERE status = 'partially_completed') AS partially_completed_count,
         COUNT(*) FILTER (
           WHERE priority IN ('urgent', 'emergency')
             AND status NOT IN ('completed', 'cancelled', 'failed')
         ) AS urgent_or_emergency_count,
         COALESCE(SUM(recommended_qty_base), 0) AS total_recommended_qty_base,
         COALESCE(SUM(moved_qty_base), 0) AS total_moved_qty_base
       FROM replenishment_recommendations
       WHERE warehouse_id = $1`,
      [warehouseId],
    );

    const polRes = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*) AS cnt FROM replenishment_policies WHERE warehouse_id = $1 AND is_active = true`,
      [warehouseId],
    );

    const row = res.rows[0]!;
    return {
      warehouseId,
      suggestedCount: Number(row.suggested_count),
      plannedCount: Number(row.planned_count),
      activeCount: Number(row.active_count),
      completedCount: Number(row.completed_count),
      partiallyCompletedCount: Number(row.partially_completed_count),
      urgentOrEmergencyCount: Number(row.urgent_or_emergency_count),
      totalRecommendedQtyBase: Number(row.total_recommended_qty_base),
      totalMovedQtyBase: Number(row.total_moved_qty_base),
      activePolicyCount: Number(polRes.rows[0]?.cnt ?? 0),
    };
  }
}
