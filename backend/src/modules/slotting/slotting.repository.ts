import type {
  SlottingAbcClass,
  SlottingAnalysisRun,
  SlottingReasonCode,
  SlottingRecommendation,
  SlottingRecommendationStatus,
  SlottingSummary,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface SlottingRunRow {
  id: string;
  run_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  status: 'completed' | 'failed';
  skus_analyzed: number;
  locations_analyzed: number;
  recommendations_generated: number;
  over_capacity_count: number;
  incompatible_count: number;
  velocity_mismatch_count: number;
  consolidation_count: number;
  created_at: string | Date;
}

export interface SlottingRecommendationRow {
  id: string;
  recommendation_number: string;
  run_id: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  product_id: string;
  sku_code: string;
  product_name: string;
  from_location_id: string;
  from_location_code: string;
  from_location_type?: string;
  to_location_id: string;
  to_location_code: string;
  to_location_type?: string;
  stock_state: string;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: string | Date | null;
  recommended_qty_base: string;
  reason_code: SlottingReasonCode;
  abc_class: SlottingAbcClass;
  pick_count_30d: number;
  priority: 'high' | 'medium' | 'low';
  explanation: string;
  expected_benefit: string;
  status: SlottingRecommendationStatus;
  reviewed_at: string | Date | null;
  review_notes: string | null;
  executed_at: string | Date | null;
  movement_execution_id: string | null;
  failure_reason: string | null;
  current_distance_m?: string | null;
  proposed_distance_m?: string | null;
  distance_reduction_m?: string | null;
  version: number;
  created_at: string | Date;
}

function toIso(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function toDateStr(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

export function mapSlottingRun(r: SlottingRunRow): SlottingAnalysisRun {
  return {
    id: r.id,
    runNumber: r.run_number,
    warehouseId: r.warehouse_id,
    ...(r.warehouse_code ? { warehouseCode: r.warehouse_code } : {}),
    status: r.status,
    skusAnalyzed: r.skus_analyzed,
    locationsAnalyzed: r.locations_analyzed,
    recommendationsGenerated: r.recommendations_generated,
    overCapacityCount: r.over_capacity_count,
    incompatibleCount: r.incompatible_count,
    velocityMismatchCount: r.velocity_mismatch_count,
    consolidationCount: r.consolidation_count,
    createdAt: toIso(r.created_at)!,
  };
}

export function mapSlottingRecommendation(r: SlottingRecommendationRow): SlottingRecommendation {
  return {
    id: r.id,
    recommendationNumber: r.recommendation_number,
    runId: r.run_id,
    warehouseId: r.warehouse_id,
    ...(r.warehouse_code ? { warehouseCode: r.warehouse_code } : {}),
    clientId: r.client_id,
    ...(r.client_code ? { clientCode: r.client_code } : {}),
    productId: r.product_id,
    skuCode: r.sku_code,
    productName: r.product_name,
    fromLocationId: r.from_location_id,
    fromLocationCode: r.from_location_code,
    ...(r.from_location_type ? { fromLocationType: r.from_location_type } : {}),
    toLocationId: r.to_location_id,
    toLocationCode: r.to_location_code,
    ...(r.to_location_type ? { toLocationType: r.to_location_type } : {}),
    stockState: r.stock_state,
    batchNumber: r.batch_number,
    serialNumber: r.serial_number,
    expiryDate: toDateStr(r.expiry_date),
    recommendedQtyBase: Number(r.recommended_qty_base),
    reasonCode: r.reason_code,
    abcClass: r.abc_class,
    pickCount30d: r.pick_count_30d,
    priority: r.priority,
    explanation: r.explanation,
    expectedBenefit: r.expected_benefit,
    status: r.status,
    reviewedAt: toIso(r.reviewed_at),
    reviewNotes: r.review_notes,
    executedAt: toIso(r.executed_at),
    movementExecutionId: r.movement_execution_id,
    failureReason: r.failure_reason,
    ...(r.current_distance_m !== undefined
      ? { currentDistanceM: r.current_distance_m !== null ? Number(r.current_distance_m) : null }
      : {}),
    ...(r.proposed_distance_m !== undefined
      ? { proposedDistanceM: r.proposed_distance_m !== null ? Number(r.proposed_distance_m) : null }
      : {}),
    ...(r.distance_reduction_m !== undefined
      ? { distanceReductionM: r.distance_reduction_m !== null ? Number(r.distance_reduction_m) : null }
      : {}),
    version: r.version,
    createdAt: toIso(r.created_at)!,
  };
}

const SELECT_REC = `
  SELECT sr.*,
         w.code AS warehouse_code,
         c.code AS client_code,
         p.sku_code,
         p.name AS product_name,
         fl.location_code AS from_location_code,
         fl.location_type AS from_location_type,
         tl.location_code AS to_location_code,
         tl.location_type AS to_location_type
  FROM slotting_recommendations sr
  JOIN warehouses w ON w.id = sr.warehouse_id
  JOIN clients c ON c.id = sr.client_id
  JOIN products p ON p.id = sr.product_id
  JOIN locations fl ON fl.id = sr.from_location_id
  JOIN locations tl ON tl.id = sr.to_location_id
`;

export class SlottingRepository {
  public async getSummary(
    db: SqlQueryable,
    warehouseIds: string[] | null,
  ): Promise<SlottingSummary> {
    const cond = warehouseIds ? `WHERE warehouse_id = ANY($1::uuid[])` : '';
    const params = warehouseIds ? [warehouseIds] : [];
    const res = await db.query<{
      total_active: string;
      draft_cnt: string;
      approved_cnt: string;
      executed_cnt: string;
      stale_failed_cnt: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE status IN ('draft', 'approved'))::text AS total_active,
         COUNT(*) FILTER (WHERE status = 'draft')::text AS draft_cnt,
         COUNT(*) FILTER (WHERE status = 'approved')::text AS approved_cnt,
         COUNT(*) FILTER (WHERE status = 'executed')::text AS executed_cnt,
         COUNT(*) FILTER (WHERE status IN ('stale', 'failed'))::text AS stale_failed_cnt
       FROM slotting_recommendations
       ${cond}`,
      params,
    );
    const runRes = await db.query<{ last_run: string | Date | null }>(
      `SELECT MAX(created_at) AS last_run FROM slotting_analysis_runs ${cond}`,
      params,
    );
    const r = res.rows[0]!;
    return {
      totalActiveRecommendations: Number(r.total_active ?? 0),
      draftCount: Number(r.draft_cnt ?? 0),
      approvedCount: Number(r.approved_cnt ?? 0),
      executedCount: Number(r.executed_cnt ?? 0),
      staleOrFailedCount: Number(r.stale_failed_cnt ?? 0),
      lastRunAt: toIso(runRes.rows[0]?.last_run),
    };
  }

  public async listRuns(
    db: SqlQueryable,
    warehouseIds: string[] | null,
  ): Promise<SlottingAnalysisRun[]> {
    const cond = warehouseIds ? `WHERE sar.warehouse_id = ANY($1::uuid[])` : '';
    const params = warehouseIds ? [warehouseIds] : [];
    const res = await db.query<SlottingRunRow>(
      `SELECT sar.*, w.code AS warehouse_code
       FROM slotting_analysis_runs sar
       JOIN warehouses w ON w.id = sar.warehouse_id
       ${cond}
       ORDER BY sar.created_at DESC
       LIMIT 20`,
      params,
    );
    return res.rows.map(mapSlottingRun);
  }

  public async findRecommendationById(
    db: SqlQueryable,
    id: string,
  ): Promise<SlottingRecommendationRow | null> {
    const res = await db.query<SlottingRecommendationRow>(
      `${SELECT_REC} WHERE sr.id = $1`,
      [id],
    );
    return res.rows[0] ?? null;
  }

  public async listRecommendations(
    db: SqlQueryable,
    warehouseIds: string[] | null,
    filters: {
      status?: string;
      reasonCode?: string;
      abcClass?: string;
      search?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<{ items: SlottingRecommendation[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (warehouseIds) {
      params.push(warehouseIds);
      conditions.push(`sr.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`sr.status = $${params.length}`);
    }
    if (filters.reasonCode) {
      params.push(filters.reasonCode);
      conditions.push(`sr.reason_code = $${params.length}`);
    }
    if (filters.abcClass) {
      params.push(filters.abcClass);
      conditions.push(`sr.abc_class = $${params.length}`);
    }
    if (filters.search) {
      params.push(`%${filters.search}%`);
      conditions.push(
        `(sr.recommendation_number ILIKE $${params.length} OR p.sku_code ILIKE $${params.length} OR p.name ILIKE $${params.length} OR fl.location_code ILIKE $${params.length} OR tl.location_code ILIKE $${params.length})`,
      );
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM slotting_recommendations sr
       JOIN products p ON p.id = sr.product_id
       JOIN locations fl ON fl.id = sr.from_location_id
       JOIN locations tl ON tl.id = sr.to_location_id
       ${where}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (filters.page - 1) * filters.pageSize;
    params.push(filters.pageSize, offset);
    const rowsRes = await db.query<SlottingRecommendationRow>(
      `${SELECT_REC}
       ${where}
       ORDER BY sr.created_at DESC, sr.priority ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      items: rowsRes.rows.map(mapSlottingRecommendation),
      totalItems,
    };
  }
}
