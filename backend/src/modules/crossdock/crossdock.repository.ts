import type { DbPool } from '../../db/connection.js';
import type {
  CrossDockMode,
  CrossDockPlan,
  CrossDockStatus,
  CrossDockSummary,
} from '@ops/contracts';

interface CrossDockPlanRow {
  id: string;
  plan_number: string;
  warehouse_id: string;
  client_id: string;
  client_name: string | null;
  product_id: string;
  sku_code: string | null;
  product_name: string | null;
  mode: CrossDockMode;
  inbound_order_id: string;
  inbound_number: string | null;
  inbound_line_id: string;
  receipt_id: string | null;
  receipt_line_id: string | null;
  outbound_order_id: string;
  outbound_order_number: string | null;
  outbound_line_id: string;
  source_location_id: string | null;
  source_location_code: string | null;
  staging_location_id: string | null;
  staging_location_code: string | null;
  planned_qty_base: string;
  received_qty_base: string;
  staged_qty_base: string;
  dispatched_qty_base: string;
  status: CrossDockStatus;
  eligibility_status: 'eligible' | 'partially_eligible' | 'ineligible';
  explanation: string;
  exception_reason: string | null;
  cancel_reason: string | null;
  movement_execution_id: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapPlan(r: CrossDockPlanRow): CrossDockPlan {
  return {
    id: r.id,
    planNumber: r.plan_number,
    warehouseId: r.warehouse_id,
    clientId: r.client_id,
    clientName: r.client_name ?? undefined,
    productId: r.product_id,
    skuCode: r.sku_code ?? undefined,
    productName: r.product_name ?? undefined,
    mode: r.mode,
    inboundOrderId: r.inbound_order_id,
    inboundNumber: r.inbound_number ?? undefined,
    inboundLineId: r.inbound_line_id,
    receiptId: r.receipt_id,
    receiptLineId: r.receipt_line_id,
    outboundOrderId: r.outbound_order_id,
    outboundOrderNumber: r.outbound_order_number ?? undefined,
    outboundLineId: r.outbound_line_id,
    sourceLocationId: r.source_location_id,
    sourceLocationCode: r.source_location_code ?? null,
    stagingLocationId: r.staging_location_id,
    stagingLocationCode: r.staging_location_code ?? null,
    plannedQtyBase: Number(r.planned_qty_base),
    receivedQtyBase: Number(r.received_qty_base),
    stagedQtyBase: Number(r.staged_qty_base),
    dispatchedQtyBase: Number(r.dispatched_qty_base),
    status: r.status,
    eligibilityStatus: r.eligibility_status,
    explanation: r.explanation,
    exceptionReason: r.exception_reason,
    cancelReason: r.cancel_reason,
    movementExecutionId: r.movement_execution_id,
    version: r.version,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

const PLAN_SELECT = `
  SELECT p.*,
         c.display_name AS client_name,
         pr.sku_code,
         pr.name AS product_name,
         io.inbound_number,
         oo.order_number AS outbound_order_number,
         sl.location_code AS source_location_code,
         stl.location_code AS staging_location_code
  FROM cross_dock_plans p
  JOIN clients c ON c.id = p.client_id
  JOIN products pr ON pr.id = p.product_id
  JOIN inbound_orders io ON io.id = p.inbound_order_id
  JOIN outbound_orders oo ON oo.id = p.outbound_order_id
  LEFT JOIN locations sl ON sl.id = p.source_location_id
  LEFT JOIN locations stl ON stl.id = p.staging_location_id
`;

export class CrossDockRepository {
  public async listPlans(
    pool: DbPool,
    filters: { warehouseId?: string | undefined; status?: string | undefined; mode?: string | undefined },
  ): Promise<CrossDockPlan[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (filters.warehouseId) {
      params.push(filters.warehouseId);
      conditions.push(`p.warehouse_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`p.status = $${params.length}`);
    }
    if (filters.mode) {
      params.push(filters.mode);
      conditions.push(`p.mode = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pool.query<CrossDockPlanRow>(
      `${PLAN_SELECT} ${where} ORDER BY p.created_at DESC`,
      params,
    );
    return res.rows.map(mapPlan);
  }

  public async findById(pool: DbPool, id: string): Promise<CrossDockPlan | null> {
    const res = await pool.query<CrossDockPlanRow>(`${PLAN_SELECT} WHERE p.id = $1`, [id]);
    return res.rows[0] ? mapPlan(res.rows[0]) : null;
  }

  public async getSummary(pool: DbPool, warehouseId: string): Promise<CrossDockSummary> {
    const res = await pool.query<{
      proposed_count: string;
      confirmed_count: string;
      staged_count: string;
      ready_count: string;
      completed_count: string;
      exception_count: string;
      total_planned: string;
      total_staged: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'proposed_match') AS proposed_count,
         COUNT(*) FILTER (WHERE status = 'confirmed') AS confirmed_count,
         COUNT(*) FILTER (WHERE status IN ('staged', 'partially_fulfilled')) AS staged_count,
         COUNT(*) FILTER (WHERE status = 'ready_for_dispatch') AS ready_count,
         COUNT(*) FILTER (WHERE status = 'completed') AS completed_count,
         COUNT(*) FILTER (WHERE status = 'exception_hold') AS exception_count,
         COALESCE(SUM(planned_qty_base), 0)::text AS total_planned,
         COALESCE(SUM(staged_qty_base), 0)::text AS total_staged
       FROM cross_dock_plans
       WHERE warehouse_id = $1`,
      [warehouseId],
    );
    const r = res.rows[0]!;
    return {
      warehouseId,
      proposedCount: Number(r.proposed_count),
      confirmedCount: Number(r.confirmed_count),
      stagedCount: Number(r.staged_count),
      readyForDispatchCount: Number(r.ready_count),
      completedCount: Number(r.completed_count),
      exceptionCount: Number(r.exception_count),
      totalPlannedQtyBase: Number(r.total_planned),
      totalStagedQtyBase: Number(r.total_staged),
    };
  }
}
