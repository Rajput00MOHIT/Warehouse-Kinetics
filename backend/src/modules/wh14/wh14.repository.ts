import type {
  Wh14CsvReportType,
  Wh14DailyTrendPoint,
  Wh14FinancialSummary,
  Wh14InventoryHealth,
  Wh14OccupancyPoint,
  Wh14OpenExceptionBucket,
  Wh14OperationalSummary,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';

export interface Wh14FilterParams {
  warehouseIds?: string[] | undefined;
  clientId?: string | undefined;
  dateFromUtc: string;
  dateToExclusiveUtc: string;
  dateFrom: string;
  dateTo: string;
}

export interface Wh14CsvResult {
  headers: string[];
  rows: Array<Array<string | number | null>>;
}

function buildScopeWhere(
  alias: string,
  warehouseIds: string[] | undefined,
  clientId: string | undefined,
  startIndex: number,
  includeClient = true,
): { clauses: string[]; params: unknown[]; nextIndex: number } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  let idx = startIndex;

  if (warehouseIds && warehouseIds.length > 0) {
    clauses.push(`${alias}.warehouse_id = ANY($${idx}::uuid[])`);
    params.push(warehouseIds);
    idx += 1;
  }
  if (includeClient && clientId) {
    clauses.push(`${alias}.client_id = $${idx}::uuid`);
    params.push(clientId);
    idx += 1;
  }
  return { clauses, params, nextIndex: idx };
}

function num(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNum(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export class Wh14Repository {
  constructor(private readonly pool: DbPool) {}

  async getOperationalSummary(filters: Wh14FilterParams): Promise<Wh14OperationalSummary> {
    const { warehouseIds, clientId, dateFromUtc, dateToExclusiveUtc, dateFrom, dateTo } = filters;

    // 1. Receiving (KPI-REC-01, KPI-REC-02)
    const recScope = buildScopeWhere('r', warehouseIds, clientId, 3);
    const recSql = `
      SELECT
        COUNT(DISTINCT r.id)::int AS completed_receipts,
        COALESCE(SUM(rl.accepted_base_qty), 0)::float8 AS accepted_qty_base,
        COALESCE(SUM(rl.damaged_base_qty), 0)::float8 AS damaged_qty_base
      FROM receipts r
      LEFT JOIN receipt_lines rl ON rl.receipt_id = r.id
      WHERE r.status = 'completed'
        AND r.completed_at >= $1::timestamptz
        AND r.completed_at < $2::timestamptz
        ${recScope.clauses.length ? `AND ${recScope.clauses.join(' AND ')}` : ''}
    `;
    const recRes = await this.pool.query(recSql, [dateFromUtc, dateToExclusiveUtc, ...recScope.params]);
    const recRow = recRes.rows[0] ?? {};
    const acceptedQty = num(recRow.accepted_qty_base);
    const damagedQty = num(recRow.damaged_qty_base);
    const recTotal = acceptedQty + damagedQty;

    // 2. Putaway (KPI-PUT-01, KPI-PUT-02)
    const putPlaceScope = buildScopeWhere('pp', warehouseIds, clientId, 3);
    const putPlaceSql = `
      SELECT COALESCE(SUM(pp.placed_base_qty), 0)::float8 AS placed_qty_base
      FROM putaway_placements pp
      JOIN putaway_tasks pt ON pt.id = pp.task_id
      WHERE pt.status <> 'cancelled'
        AND pp.placed_at >= $1::timestamptz
        AND pp.placed_at < $2::timestamptz
        ${putPlaceScope.clauses.length ? `AND ${putPlaceScope.clauses.join(' AND ')}` : ''}
    `;
    const putPlaceRes = await this.pool.query(putPlaceSql, [
      dateFromUtc,
      dateToExclusiveUtc,
      ...putPlaceScope.params,
    ]);

    const putTaskScope = buildScopeWhere('pt', warehouseIds, clientId, 3);
    const putTaskSql = `
      SELECT
        COUNT(*)::int AS completed_tasks,
        AVG(EXTRACT(EPOCH FROM (pt.completed_at - r.completed_at)) / 3600.0)::float8 AS avg_dock_to_stock_hours
      FROM putaway_tasks pt
      JOIN receipts r ON r.id = pt.receipt_id
      WHERE pt.status = 'completed'
        AND r.status = 'completed'
        AND pt.completed_at >= $1::timestamptz
        AND pt.completed_at < $2::timestamptz
        ${putTaskScope.clauses.length ? `AND ${putTaskScope.clauses.join(' AND ')}` : ''}
    `;
    const putTaskRes = await this.pool.query(putTaskSql, [
      dateFromUtc,
      dateToExclusiveUtc,
      ...putTaskScope.params,
    ]);
    const putTaskRow = putTaskRes.rows[0] ?? {};

    // 3. Cycle-Count Accuracy (KPI-INV-03)
    const ccScope = buildScopeWhere('ccs', warehouseIds, undefined, 3, false);
    const ccClientClause = clientId ? `AND ccl.client_id = $${ccScope.nextIndex}::uuid` : '';
    const ccParams = clientId
      ? [dateFromUtc, dateToExclusiveUtc, ...ccScope.params, clientId]
      : [dateFromUtc, dateToExclusiveUtc, ...ccScope.params];
    const ccSql = `
      SELECT
        COUNT(DISTINCT ccs.id)::int AS completed_sessions,
        COUNT(ccl.id)::int AS approved_lines,
        COUNT(ccl.id) FILTER (WHERE COALESCE(ccl.variance_qty_base, 0) = 0)::int AS exact_match_lines
      FROM cycle_count_sessions ccs
      JOIN cycle_count_lines ccl ON ccl.session_id = ccs.id
      WHERE ccs.status = 'completed'
        AND ccl.line_status = 'approved'
        AND ccs.updated_at >= $1::timestamptz
        AND ccs.updated_at < $2::timestamptz
        ${ccScope.clauses.length ? `AND ${ccScope.clauses.join(' AND ')}` : ''}
        ${ccClientClause}
    `;
    const ccRes = await this.pool.query(ccSql, ccParams);
    const ccRow = ccRes.rows[0] ?? {};
    const approvedLines = num(ccRow.approved_lines);
    const exactMatchLines = num(ccRow.exact_match_lines);

    // 4. Internal Movement (KPI-MOV-01)
    const movScope = buildScopeWhere('imt', warehouseIds, clientId, 3);
    const movSql = `
      SELECT
        COUNT(*)::int AS completed_tasks,
        COALESCE(SUM(imt.moved_qty_base), 0)::float8 AS moved_qty_base
      FROM internal_movement_tasks imt
      WHERE imt.status = 'completed'
        AND imt.completed_at >= $1::timestamptz
        AND imt.completed_at < $2::timestamptz
        ${movScope.clauses.length ? `AND ${movScope.clauses.join(' AND ')}` : ''}
    `;
    const movRes = await this.pool.query(movSql, [dateFromUtc, dateToExclusiveUtc, ...movScope.params]);
    const movRow = movRes.rows[0] ?? {};

    // 5. Outbound Allocation Fill (KPI-ORD-01) & Dispatch (KPI-DSP-01, KPI-ORD-02)
    const ordScope = buildScopeWhere('oo', warehouseIds, clientId, 3);
    const ordSql = `
      SELECT
        COALESCE(SUM(ool.ordered_base_qty), 0)::float8 AS total_ordered_base_qty,
        COALESCE(SUM(ool.allocated_base_qty), 0)::float8 AS total_allocated_base_qty
      FROM outbound_orders oo
      JOIN outbound_order_lines ool ON ool.order_id = oo.id
      WHERE oo.status <> 'cancelled'
        AND ool.line_status <> 'cancelled'
        AND oo.created_at >= $1::timestamptz
        AND oo.created_at < $2::timestamptz
        ${ordScope.clauses.length ? `AND ${ordScope.clauses.join(' AND ')}` : ''}
    `;
    const ordRes = await this.pool.query(ordSql, [dateFromUtc, dateToExclusiveUtc, ...ordScope.params]);
    const ordRow = ordRes.rows[0] ?? {};
    const totalOrdered = num(ordRow.total_ordered_base_qty);
    const totalAllocated = num(ordRow.total_allocated_base_qty);

    const dspScope = buildScopeWhere('s', warehouseIds, clientId, 3);
    const dspSql = `
      SELECT
        COUNT(DISTINCT s.id)::int AS dispatched_shipments,
        COUNT(sp.id)::int AS dispatched_packages
      FROM shipments s
      LEFT JOIN shipment_packages sp ON sp.shipment_id = s.id
      WHERE s.status = 'dispatched'
        AND s.dispatched_at >= $1::timestamptz
        AND s.dispatched_at < $2::timestamptz
        ${dspScope.clauses.length ? `AND ${dspScope.clauses.join(' AND ')}` : ''}
    `;
    const dspRes = await this.pool.query(dspSql, [dateFromUtc, dateToExclusiveUtc, ...dspScope.params]);
    const dspRow = dspRes.rows[0] ?? {};

    const prioSql = `
      SELECT
        oo.priority,
        COUNT(*)::int AS shipped_orders,
        AVG(EXTRACT(EPOCH FROM (s.dispatched_at - oo.created_at)) / 3600.0)::float8 AS avg_hours
      FROM shipments s
      JOIN outbound_orders oo ON oo.id = s.order_id
      WHERE s.status = 'dispatched'
        AND s.dispatched_at >= $1::timestamptz
        AND s.dispatched_at < $2::timestamptz
        ${dspScope.clauses.length ? `AND ${dspScope.clauses.join(' AND ')}` : ''}
      GROUP BY oo.priority
    `;
    const prioRes = await this.pool.query(prioSql, [dateFromUtc, dateToExclusiveUtc, ...dspScope.params]);
    const prioMap = new Map<string, { shippedOrders: number; avgHours: number | null }>();
    for (const row of prioRes.rows) {
      prioMap.set(String(row.priority), {
        shippedOrders: num(row.shipped_orders),
        avgHours: nullableNum(row.avg_hours),
      });
    }

    // 6. Picking (KPI-PCK-01)
    const pckExecScope = buildScopeWhere('pe', warehouseIds, clientId, 3);
    const pckExecSql = `
      SELECT COALESCE(SUM(pe.picked_qty_base), 0)::float8 AS picked_qty_base
      FROM pick_executions pe
      WHERE pe.picked_at >= $1::timestamptz
        AND pe.picked_at < $2::timestamptz
        ${pckExecScope.clauses.length ? `AND ${pckExecScope.clauses.join(' AND ')}` : ''}
    `;
    const pckExecRes = await this.pool.query(pckExecSql, [
      dateFromUtc,
      dateToExclusiveUtc,
      ...pckExecScope.params,
    ]);

    const pckTaskScope = buildScopeWhere('pt', warehouseIds, clientId, 3);
    const pckTaskSql = `
      SELECT
        COUNT(*) FILTER (WHERE pt.status = 'completed')::int AS completed_tasks,
        COUNT(*) FILTER (WHERE pt.status = 'short_closed')::int AS short_closed_tasks
      FROM pick_tasks pt
      WHERE pt.status IN ('completed', 'short_closed')
        AND pt.updated_at >= $1::timestamptz
        AND pt.updated_at < $2::timestamptz
        ${pckTaskScope.clauses.length ? `AND ${pckTaskScope.clauses.join(' AND ')}` : ''}
    `;
    const pckTaskRes = await this.pool.query(pckTaskSql, [
      dateFromUtc,
      dateToExclusiveUtc,
      ...pckTaskScope.params,
    ]);
    const pckTaskRow = pckTaskRes.rows[0] ?? {};
    const pckCompleted = num(pckTaskRow.completed_tasks);
    const pckShortClosed = num(pckTaskRow.short_closed_tasks);
    const pckTotal = pckCompleted + pckShortClosed;

    // 7. Packing (KPI-PAK-01)
    const pakScope = buildScopeWhere('pp', warehouseIds, undefined, 3, false);
    const pakClientClause = clientId ? `AND pt.client_id = $${pakScope.nextIndex}::uuid` : '';
    const pakParams = clientId
      ? [dateFromUtc, dateToExclusiveUtc, ...pakScope.params, clientId]
      : [dateFromUtc, dateToExclusiveUtc, ...pakScope.params];
    const pakSql = `
      SELECT
        COUNT(DISTINCT pp.id)::int AS sealed_packages,
        COALESCE(SUM(ppi.packed_qty_base), 0)::float8 AS packed_qty_base
      FROM pack_packages pp
      JOIN pack_tasks pt ON pt.id = pp.task_id
      LEFT JOIN pack_package_items ppi ON ppi.package_id = pp.id
      WHERE pp.status = 'sealed'
        AND pp.sealed_at >= $1::timestamptz
        AND pp.sealed_at < $2::timestamptz
        ${pakScope.clauses.length ? `AND ${pakScope.clauses.join(' AND ')}` : ''}
        ${pakClientClause}
    `;
    const pakRes = await this.pool.query(pakSql, pakParams);
    const pakRow = pakRes.rows[0] ?? {};

    // 8. Returns (KPI-RET-01)
    const retRecScope = buildScopeWhere('rr', warehouseIds, undefined, 3, false);
    const retClientClause = clientId ? `AND rma.client_id = $${retRecScope.nextIndex}::uuid` : '';
    const retParams = clientId
      ? [dateFromUtc, dateToExclusiveUtc, ...retRecScope.params, clientId]
      : [dateFromUtc, dateToExclusiveUtc, ...retRecScope.params];
    const retRecSql = `
      SELECT COUNT(*)::int AS return_receipts
      FROM return_receipts rr
      JOIN rma_requests rma ON rma.id = rr.rma_id
      WHERE rma.status <> 'cancelled'
        AND rr.received_at >= $1::timestamptz
        AND rr.received_at < $2::timestamptz
        ${retRecScope.clauses.length ? `AND ${retRecScope.clauses.join(' AND ')}` : ''}
        ${retClientClause}
    `;
    const retRecRes = await this.pool.query(retRecSql, retParams);

    const retInspScope = buildScopeWhere('ri', warehouseIds, undefined, 3, false);
    const retInspClientClause = clientId ? `AND rma.client_id = $${retInspScope.nextIndex}::uuid` : '';
    const retInspParams = clientId
      ? [dateFromUtc, dateToExclusiveUtc, ...retInspScope.params, clientId]
      : [dateFromUtc, dateToExclusiveUtc, ...retInspScope.params];
    const retInspSql = `
      SELECT
        ri.grade,
        ri.disposition_action,
        COUNT(*)::int AS cnt
      FROM return_inspections ri
      JOIN rma_requests rma ON rma.id = ri.rma_id
      WHERE rma.status <> 'cancelled'
        AND COALESCE(ri.approved_at, ri.created_at) >= $1::timestamptz
        AND COALESCE(ri.approved_at, ri.created_at) < $2::timestamptz
        ${retInspScope.clauses.length ? `AND ${retInspScope.clauses.join(' AND ')}` : ''}
        ${retInspClientClause}
      GROUP BY ri.grade, ri.disposition_action
    `;
    const retInspRes = await this.pool.query(retInspSql, retInspParams);
    const inspectionsByGrade: Record<string, number> = {};
    const inspectionsByDisposition: Record<string, number> = {};
    for (const row of retInspRes.rows) {
      const grade = String(row.grade);
      const count = num(row.cnt);
      inspectionsByGrade[grade] = (inspectionsByGrade[grade] ?? 0) + count;
      if (row.disposition_action) {
        const disp = String(row.disposition_action);
        inspectionsByDisposition[disp] = (inspectionsByDisposition[disp] ?? 0) + count;
      }
    }

    return {
      dateFrom,
      dateTo,
      timezone: 'UTC',
      receiving: {
        completedReceipts: num(recRow.completed_receipts),
        acceptedQtyBase: acceptedQty,
        damagedQtyBase: damagedQty,
        damageRatePercent: recTotal > 0 ? Number(((damagedQty / recTotal) * 100).toFixed(2)) : null,
      },
      putaway: {
        placedQtyBase: num(putPlaceRes.rows[0]?.placed_qty_base),
        completedTasks: num(putTaskRow.completed_tasks),
        avgDockToStockHours: nullableNum(putTaskRow.avg_dock_to_stock_hours),
      },
      inventoryControl: {
        completedCycleCountSessions: num(ccRow.completed_sessions),
        approvedCycleCountLines: approvedLines,
        exactMatchLines,
        lineAccuracyPercent:
          approvedLines > 0 ? Number(((exactMatchLines / approvedLines) * 100).toFixed(2)) : null,
      },
      movement: {
        completedTasks: num(movRow.completed_tasks),
        movedQtyBase: num(movRow.moved_qty_base),
      },
      outbound: {
        totalOrderedBaseQty: totalOrdered,
        totalAllocatedBaseQty: totalAllocated,
        allocationFillRatePercent:
          totalOrdered > 0 ? Number(((totalAllocated / totalOrdered) * 100).toFixed(2)) : null,
        dispatchedShipments: num(dspRow.dispatched_shipments),
        dispatchedPackages: num(dspRow.dispatched_packages),
        orderToShipByPriority: (['normal', 'high', 'urgent'] as const).map((priority) => {
          const item = prioMap.get(priority);
          return {
            priority,
            shippedOrders: item?.shippedOrders ?? 0,
            avgHours: item?.avgHours ?? null,
          };
        }),
      },
      picking: {
        pickedQtyBase: num(pckExecRes.rows[0]?.picked_qty_base),
        completedTasks: pckCompleted,
        shortClosedTasks: pckShortClosed,
        shortCloseRatePercent:
          pckTotal > 0 ? Number(((pckShortClosed / pckTotal) * 100).toFixed(2)) : null,
      },
      packing: {
        sealedPackages: num(pakRow.sealed_packages),
        packedQtyBase: num(pakRow.packed_qty_base),
      },
      returns: {
        returnReceipts: num(retRecRes.rows[0]?.return_receipts),
        inspectionsByGrade,
        inspectionsByDisposition,
      },
      limitations: {
        trueSlaOnTimeAvailable: false,
        inventoryValuationAvailable: false,
      },
    };
  }

  async getOperationalDailyTrend(filters: Wh14FilterParams): Promise<Wh14DailyTrendPoint[]> {
    const { warehouseIds, clientId, dateFromUtc, dateToExclusiveUtc } = filters;

    const recScope = buildScopeWhere('r', warehouseIds, clientId, 3);
    const putScope = buildScopeWhere('pp', warehouseIds, clientId, 3);
    const pckScope = buildScopeWhere('pe', warehouseIds, clientId, 3);
    const pakScope = buildScopeWhere('pp', warehouseIds, undefined, 3, false);
    const pakClientClause = clientId ? `AND pt.client_id = $${pakScope.nextIndex}::uuid` : '';
    const dspScope = buildScopeWhere('s', warehouseIds, clientId, 3);
    const retScope = buildScopeWhere('rr', warehouseIds, undefined, 3, false);
    const retClientClause = clientId ? `AND rma.client_id = $${retScope.nextIndex}::uuid` : '';

    const [recRes, putRes, pckRes, pakRes, dspRes, retRes] = await Promise.all([
      this.pool.query(
        `SELECT TO_CHAR(DATE_TRUNC('day', r.completed_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS d,
                COALESCE(SUM(rl.accepted_base_qty + rl.damaged_base_qty), 0)::float8 AS val
         FROM receipts r
         LEFT JOIN receipt_lines rl ON rl.receipt_id = r.id
         WHERE r.status = 'completed' AND r.completed_at >= $1::timestamptz AND r.completed_at < $2::timestamptz
         ${recScope.clauses.length ? `AND ${recScope.clauses.join(' AND ')}` : ''}
         GROUP BY 1`,
        [dateFromUtc, dateToExclusiveUtc, ...recScope.params],
      ),
      this.pool.query(
        `SELECT TO_CHAR(DATE_TRUNC('day', pp.placed_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS d,
                COALESCE(SUM(pp.placed_base_qty), 0)::float8 AS val
         FROM putaway_placements pp
         JOIN putaway_tasks pt ON pt.id = pp.task_id
         WHERE pt.status <> 'cancelled' AND pp.placed_at >= $1::timestamptz AND pp.placed_at < $2::timestamptz
         ${putScope.clauses.length ? `AND ${putScope.clauses.join(' AND ')}` : ''}
         GROUP BY 1`,
        [dateFromUtc, dateToExclusiveUtc, ...putScope.params],
      ),
      this.pool.query(
        `SELECT TO_CHAR(DATE_TRUNC('day', pe.picked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS d,
                COALESCE(SUM(pe.picked_qty_base), 0)::float8 AS val
         FROM pick_executions pe
         WHERE pe.picked_at >= $1::timestamptz AND pe.picked_at < $2::timestamptz
         ${pckScope.clauses.length ? `AND ${pckScope.clauses.join(' AND ')}` : ''}
         GROUP BY 1`,
        [dateFromUtc, dateToExclusiveUtc, ...pckScope.params],
      ),
      this.pool.query(
        `SELECT TO_CHAR(DATE_TRUNC('day', pp.sealed_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS d,
                COUNT(*)::int AS val
         FROM pack_packages pp
         JOIN pack_tasks pt ON pt.id = pp.task_id
         WHERE pp.status = 'sealed' AND pp.sealed_at >= $1::timestamptz AND pp.sealed_at < $2::timestamptz
         ${pakScope.clauses.length ? `AND ${pakScope.clauses.join(' AND ')}` : ''} ${pakClientClause}
         GROUP BY 1`,
        clientId
          ? [dateFromUtc, dateToExclusiveUtc, ...pakScope.params, clientId]
          : [dateFromUtc, dateToExclusiveUtc, ...pakScope.params],
      ),
      this.pool.query(
        `SELECT TO_CHAR(DATE_TRUNC('day', s.dispatched_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS d,
                COUNT(*)::int AS val
         FROM shipments s
         WHERE s.status = 'dispatched' AND s.dispatched_at >= $1::timestamptz AND s.dispatched_at < $2::timestamptz
         ${dspScope.clauses.length ? `AND ${dspScope.clauses.join(' AND ')}` : ''}
         GROUP BY 1`,
        [dateFromUtc, dateToExclusiveUtc, ...dspScope.params],
      ),
      this.pool.query(
        `SELECT TO_CHAR(DATE_TRUNC('day', rr.received_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS d,
                COUNT(*)::int AS val
         FROM return_receipts rr
         JOIN rma_requests rma ON rma.id = rr.rma_id
         WHERE rma.status <> 'cancelled' AND rr.received_at >= $1::timestamptz AND rr.received_at < $2::timestamptz
         ${retScope.clauses.length ? `AND ${retScope.clauses.join(' AND ')}` : ''} ${retClientClause}
         GROUP BY 1`,
        clientId
          ? [dateFromUtc, dateToExclusiveUtc, ...retScope.params, clientId]
          : [dateFromUtc, dateToExclusiveUtc, ...retScope.params],
      ),
    ]);

    const byDate = new Map<string, Wh14DailyTrendPoint>();
    const ensure = (d: string): Wh14DailyTrendPoint => {
      let entry = byDate.get(d);
      if (!entry) {
        entry = {
          dateUtc: d,
          receivedQtyBase: 0,
          putawayQtyBase: 0,
          pickedQtyBase: 0,
          packedPackages: 0,
          dispatchedShipments: 0,
          returnReceipts: 0,
        };
        byDate.set(d, entry);
      }
      return entry;
    };

    for (const r of recRes.rows) ensure(String(r.d)).receivedQtyBase = num(r.val);
    for (const r of putRes.rows) ensure(String(r.d)).putawayQtyBase = num(r.val);
    for (const r of pckRes.rows) ensure(String(r.d)).pickedQtyBase = num(r.val);
    for (const r of pakRes.rows) ensure(String(r.d)).packedPackages = num(r.val);
    for (const r of dspRes.rows) ensure(String(r.d)).dispatchedShipments = num(r.val);
    for (const r of retRes.rows) ensure(String(r.d)).returnReceipts = num(r.val);

    return Array.from(byDate.values()).sort((a, b) => a.dateUtc.localeCompare(b.dateUtc));
  }

  async getInventoryHealth(filters: {
    warehouseIds?: string[] | undefined;
    clientId?: string | undefined;
  }): Promise<Wh14InventoryHealth> {
    const scope = buildScopeWhere('ib', filters.warehouseIds, filters.clientId, 1);
    const whereClause = scope.clauses.length ? `AND ${scope.clauses.join(' AND ')}` : '';

    const stateSql = `
      SELECT
        ib.stock_state,
        COALESCE(SUM(ib.on_hand_qty_base), 0)::float8 AS on_hand_qty_base,
        COALESCE(SUM(ib.reserved_qty_base), 0)::float8 AS reserved_qty_base
      FROM inventory_balances ib
      WHERE ib.on_hand_qty_base > 0 ${whereClause}
      GROUP BY ib.stock_state
    `;
    const stateRes = await this.pool.query(stateSql, scope.params);

    const ageSql = `
      SELECT
        COALESCE(SUM(ib.on_hand_qty_base) FILTER (WHERE (CURRENT_DATE - (ib.first_received_at AT TIME ZONE 'UTC')::date) <= 30), 0)::float8 AS b_0_30,
        COALESCE(SUM(ib.on_hand_qty_base) FILTER (WHERE (CURRENT_DATE - (ib.first_received_at AT TIME ZONE 'UTC')::date) BETWEEN 31 AND 60), 0)::float8 AS b_31_60,
        COALESCE(SUM(ib.on_hand_qty_base) FILTER (WHERE (CURRENT_DATE - (ib.first_received_at AT TIME ZONE 'UTC')::date) BETWEEN 61 AND 90), 0)::float8 AS b_61_90,
        COALESCE(SUM(ib.on_hand_qty_base) FILTER (WHERE (CURRENT_DATE - (ib.first_received_at AT TIME ZONE 'UTC')::date) > 90), 0)::float8 AS b_90_plus,
        COALESCE(SUM(ib.on_hand_qty_base) FILTER (WHERE ib.expiry_date IS NOT NULL AND ib.expiry_date < CURRENT_DATE), 0)::float8 AS exp_past,
        COALESCE(SUM(ib.on_hand_qty_base) FILTER (WHERE ib.expiry_date IS NOT NULL AND ib.expiry_date >= CURRENT_DATE AND ib.expiry_date <= CURRENT_DATE + 30), 0)::float8 AS exp_30,
        COALESCE(SUM(ib.on_hand_qty_base) FILTER (WHERE ib.expiry_date IS NOT NULL AND ib.expiry_date > CURRENT_DATE + 30 AND ib.expiry_date <= CURRENT_DATE + 90), 0)::float8 AS exp_31_90,
        COALESCE(SUM(ib.on_hand_qty_base) FILTER (WHERE ib.expiry_date IS NOT NULL AND ib.expiry_date > CURRENT_DATE + 90), 0)::float8 AS exp_90_plus
      FROM inventory_balances ib
      WHERE ib.on_hand_qty_base > 0 ${whereClause}
    `;
    const ageRes = await this.pool.query(ageSql, scope.params);
    const ageRow = ageRes.rows[0] ?? {};

    const utilWeightSql = `
      SELECT COALESCE(SUM(ib.on_hand_qty_base * COALESCE(p.weight_kg, 0)), 0)::float8 AS occupied_weight_kg
      FROM inventory_balances ib
      JOIN products p ON p.id = ib.product_id
      WHERE ib.on_hand_qty_base > 0 ${whereClause}
    `;
    const utilWeightRes = await this.pool.query(utilWeightSql, scope.params);

    const locScope = buildScopeWhere('l', filters.warehouseIds, undefined, 1, false);
    const locSql = `
      SELECT
        COUNT(*)::int AS total_leaf,
        COUNT(*) FILTER (WHERE l.max_weight IS NOT NULL)::int AS with_max_weight,
        COALESCE(SUM(l.max_weight), 0)::float8 AS configured_max_weight
      FROM locations l
      WHERE l.is_leaf_storable = TRUE AND l.status = 'active'
      ${locScope.clauses.length ? `AND ${locScope.clauses.join(' AND ')}` : ''}
    `;
    const locRes = await this.pool.query(locSql, locScope.params);
    const locRow = locRes.rows[0] ?? {};

    let totalOnHand = 0;
    let totalReserved = 0;
    const byStockState = stateRes.rows.map((r) => {
      const onHand = num(r.on_hand_qty_base);
      const reserved = num(r.reserved_qty_base);
      totalOnHand += onHand;
      totalReserved += reserved;
      return {
        stockState: r.stock_state as 'available' | 'blocked' | 'damaged' | 'quarantined',
        onHandQtyBase: onHand,
        reservedQtyBase: reserved,
      };
    });

    const occupiedWeightKg = num(utilWeightRes.rows[0]?.occupied_weight_kg);
    const configuredMaxWeightKg = num(locRow.configured_max_weight);

    return {
      asOfUtc: new Date().toISOString(),
      totalOnHandQtyBase: totalOnHand,
      totalReservedQtyBase: totalReserved,
      byStockState,
      ageingBuckets: [
        { bucket: '0_30_days', onHandQtyBase: num(ageRow.b_0_30) },
        { bucket: '31_60_days', onHandQtyBase: num(ageRow.b_31_60) },
        { bucket: '61_90_days', onHandQtyBase: num(ageRow.b_61_90) },
        { bucket: 'over_90_days', onHandQtyBase: num(ageRow.b_90_plus) },
      ],
      expiryBuckets: [
        { bucket: 'expired', onHandQtyBase: num(ageRow.exp_past) },
        { bucket: 'within_30_days', onHandQtyBase: num(ageRow.exp_30) },
        { bucket: 'days_31_90', onHandQtyBase: num(ageRow.exp_31_90) },
        { bucket: 'over_90_days', onHandQtyBase: num(ageRow.exp_90_plus) },
      ],
      physicalUtilization: {
        occupiedWeightKg,
        configuredMaxWeightKg,
        weightUtilizationPercent:
          configuredMaxWeightKg > 0
            ? Number(((occupiedWeightKg / configuredMaxWeightKg) * 100).toFixed(2))
            : null,
        locationsWithMaxWeight: num(locRow.with_max_weight),
        totalActiveLeafLocations: num(locRow.total_leaf),
      },
    };
  }

  async getOccupancyTrend(filters: Wh14FilterParams): Promise<Wh14OccupancyPoint[]> {
    const scope = buildScopeWhere('bss', filters.warehouseIds, filters.clientId, 3);
    const sql = `
      SELECT
        TO_CHAR(bss.snapshot_date_utc, 'YYYY-MM-DD') AS snapshot_date_utc,
        COALESCE(SUM(bss.billable_units), 0)::float8 AS billable_units,
        COALESCE(SUM(bss.billable_bin_days), 0)::int AS billable_bin_days
      FROM billing_storage_snapshots bss
      WHERE bss.snapshot_date_utc >= $1::date
        AND bss.snapshot_date_utc <= $2::date
        ${scope.clauses.length ? `AND ${scope.clauses.join(' AND ')}` : ''}
      GROUP BY bss.snapshot_date_utc
      ORDER BY bss.snapshot_date_utc ASC
    `;
    const res = await this.pool.query(sql, [filters.dateFrom, filters.dateTo, ...scope.params]);
    return res.rows.map((r) => ({
      snapshotDateUtc: String(r.snapshot_date_utc),
      billableUnits: num(r.billable_units),
      billableBinDays: num(r.billable_bin_days),
    }));
  }

  async getOpenExceptions(filters: {
    warehouseIds?: string[] | undefined;
    clientId?: string | undefined;
  }): Promise<Wh14OpenExceptionBucket[]> {
    const whClause = (alias: string) =>
      filters.warehouseIds && filters.warehouseIds.length > 0
        ? `AND ${alias}.warehouse_id = ANY($1::uuid[])`
        : '';
    const clientClause = (alias: string, idx: number) =>
      filters.clientId ? `AND ${alias}.client_id = $${idx}::uuid` : '';

    const params: unknown[] = [];
    let clientIdx = 1;
    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      params.push(filters.warehouseIds);
      clientIdx = 2;
    }
    if (filters.clientId) {
      params.push(filters.clientId);
    }

    const sql = `
      WITH all_exc AS (
        SELECT 'wh04_receiving' AS module_stage, rd.created_at
        FROM receipt_discrepancies rd
        JOIN receipts r ON r.id = rd.receipt_id
        WHERE rd.resolution_status = 'pending' ${whClause('r')} ${clientClause('r', clientIdx)}
        UNION ALL
        SELECT 'wh05_putaway' AS module_stage, pe.created_at
        FROM putaway_exceptions pe
        JOIN putaway_tasks pt ON pt.id = pe.task_id
        WHERE pe.resolution_status = 'pending' ${whClause('pe')} ${clientClause('pt', clientIdx)}
        UNION ALL
        SELECT 'wh09_picking' AS module_stage, pke.created_at
        FROM pick_exceptions pke
        JOIN pick_tasks pt ON pt.id = pke.task_id
        WHERE pke.resolution_status = 'open' ${whClause('pke')} ${clientClause('pt', clientIdx)}
        UNION ALL
        SELECT 'wh10_packing' AS module_stage, pae.created_at
        FROM pack_exceptions pae
        JOIN pack_tasks pt ON pt.id = pae.task_id
        WHERE pae.resolution_status = 'open' ${whClause('pae')} ${clientClause('pt', clientIdx)}
        UNION ALL
        SELECT 'wh11_dispatch' AS module_stage, de.created_at
        FROM dispatch_exceptions de
        JOIN shipments s ON s.id = de.shipment_id
        WHERE de.resolution_status = 'open' ${whClause('de')} ${clientClause('s', clientIdx)}
        UNION ALL
        SELECT 'wh12_returns' AS module_stage, re.created_at
        FROM return_exceptions re
        JOIN rma_requests rma ON rma.id = re.rma_id
        WHERE re.resolution_status = 'open' ${whClause('re')} ${clientClause('rma', clientIdx)}
      )
      SELECT
        module_stage,
        COUNT(*)::int AS open_count,
        COUNT(*) FILTER (WHERE NOW() - created_at < INTERVAL '4 hours')::int AS under_4h,
        COUNT(*) FILTER (WHERE NOW() - created_at >= INTERVAL '4 hours' AND NOW() - created_at < INTERVAL '24 hours')::int AS h_4_24,
        COUNT(*) FILTER (WHERE NOW() - created_at >= INTERVAL '24 hours' AND NOW() - created_at < INTERVAL '72 hours')::int AS d_1_3,
        COUNT(*) FILTER (WHERE NOW() - created_at >= INTERVAL '72 hours')::int AS over_3d
      FROM all_exc
      GROUP BY module_stage
      ORDER BY module_stage ASC
    `;

    const res = await this.pool.query(sql, params);
    return res.rows.map((r) => ({
      moduleStage: r.module_stage as Wh14OpenExceptionBucket['moduleStage'],
      openCount: num(r.open_count),
      under4Hours: num(r.under_4h),
      hours4To24: num(r.h_4_24),
      days1To3: num(r.d_1_3),
      over3Days: num(r.over_3d),
    }));
  }

  async getFinancialSummary(filters: Wh14FilterParams): Promise<Wh14FinancialSummary> {
    const { warehouseIds, clientId, dateFromUtc, dateToExclusiveUtc, dateFrom, dateTo } = filters;

    const stmtScope = buildScopeWhere('bs', warehouseIds, clientId, 3);
    const stmtSql = `
      SELECT
        COUNT(*)::int AS total_statements,
        COUNT(*) FILTER (WHERE bs.status = 'finalized')::int AS finalized_count,
        COUNT(*) FILTER (WHERE bs.status = 'draft')::int AS draft_count,
        COALESCE(SUM(bs.statement_total) FILTER (WHERE bs.status = 'finalized'), 0)::float8 AS finalized_total,
        COALESCE(SUM(bs.statement_total) FILTER (WHERE bs.status = 'draft'), 0)::float8 AS draft_total,
        COALESCE(SUM(bs.tax_amount), 0)::float8 AS tax_total
      FROM billing_statements bs
      WHERE bs.period_start_utc >= $1::timestamptz
        AND bs.period_end_utc < $2::timestamptz
        ${stmtScope.clauses.length ? `AND ${stmtScope.clauses.join(' AND ')}` : ''}
    `;
    const stmtRes = await this.pool.query(stmtSql, [dateFromUtc, dateToExclusiveUtc, ...stmtScope.params]);
    const stmtRow = stmtRes.rows[0] ?? {};

    const catSql = `
      SELECT
        bsl.charge_category,
        COALESCE(SUM(bsl.rounded_amount), 0)::float8 AS line_amount
      FROM billing_statement_lines bsl
      JOIN billing_statements bs ON bs.id = bsl.statement_id
      WHERE bs.period_start_utc >= $1::timestamptz
        AND bs.period_end_utc < $2::timestamptz
        ${stmtScope.clauses.length ? `AND ${stmtScope.clauses.join(' AND ')}` : ''}
      GROUP BY bsl.charge_category
      ORDER BY bsl.charge_category ASC
    `;
    const catRes = await this.pool.query(catSql, [dateFromUtc, dateToExclusiveUtc, ...stmtScope.params]);

    const evtScope = buildScopeWhere('be', warehouseIds, clientId, 3);
    const evtSql = `
      SELECT
        COUNT(*) FILTER (WHERE be.status IN ('detected', 'validated'))::int AS pending_count,
        COUNT(*) FILTER (WHERE be.status = 'held_missing_rate')::int AS held_missing_rate_count,
        COUNT(*) FILTER (WHERE be.status = 'held_exception')::int AS held_exception_count,
        COALESCE(SUM(be.quantity) FILTER (WHERE be.status IN ('detected', 'validated')), 0)::float8 AS pending_qty,
        COALESCE(SUM(be.quantity) FILTER (WHERE be.status = 'held_missing_rate'), 0)::float8 AS held_missing_rate_qty
      FROM billable_events be
      WHERE be.event_timestamp >= $1::timestamptz
        AND be.event_timestamp < $2::timestamptz
        ${evtScope.clauses.length ? `AND ${evtScope.clauses.join(' AND ')}` : ''}
    `;
    const evtRes = await this.pool.query(evtSql, [dateFromUtc, dateToExclusiveUtc, ...evtScope.params]);
    const evtRow = evtRes.rows[0] ?? {};

    return {
      dateFrom,
      dateTo,
      timezone: 'UTC',
      statements: {
        totalStatements: num(stmtRow.total_statements),
        finalizedCount: num(stmtRow.finalized_count),
        draftCount: num(stmtRow.draft_count),
        finalizedTotalAmount: num(stmtRow.finalized_total),
        draftTotalAmount: num(stmtRow.draft_total),
        taxTotalAmount: num(stmtRow.tax_total),
        byChargeCategory: catRes.rows.map((r) => ({
          chargeCategory: String(r.charge_category),
          lineAmount: num(r.line_amount),
        })),
      },
      billableEvents: {
        pendingCount: num(evtRow.pending_count),
        heldMissingRateCount: num(evtRow.held_missing_rate_count),
        heldExceptionCount: num(evtRow.held_exception_count),
        pendingQty: num(evtRow.pending_qty),
        heldMissingRateQty: num(evtRow.held_missing_rate_qty),
      },
    };
  }

  async fetchCsvExportRows(
    reportType: Wh14CsvReportType,
    filters: Wh14FilterParams,
    limitPlusOne: number,
  ): Promise<Wh14CsvResult> {
    if (reportType === 'operational_daily') {
      const points = await this.getOperationalDailyTrend(filters);
      return {
        headers: [
          'date_utc',
          'received_qty_base',
          'putaway_qty_base',
          'picked_qty_base',
          'packed_packages',
          'dispatched_shipments',
          'return_receipts',
        ],
        rows: points
          .slice(0, limitPlusOne)
          .map((p) => [
            p.dateUtc,
            p.receivedQtyBase,
            p.putawayQtyBase,
            p.pickedQtyBase,
            p.packedPackages,
            p.dispatchedShipments,
            p.returnReceipts,
          ]),
      };
    }

    if (reportType === 'inventory_balances') {
      const scope = buildScopeWhere('ib', filters.warehouseIds, filters.clientId, 1);
      const sql = `
        SELECT
          w.code AS warehouse_code,
          c.code AS client_code,
          p.sku_code AS product_sku,
          p.name AS product_name,
          l.location_code,
          ib.stock_state,
          ib.on_hand_qty_base::float8 AS on_hand_qty_base,
          ib.reserved_qty_base::float8 AS reserved_qty_base,
          TO_CHAR(ib.first_received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS first_received_utc,
          TO_CHAR(ib.expiry_date, 'YYYY-MM-DD') AS expiry_date
        FROM inventory_balances ib
        JOIN warehouses w ON w.id = ib.warehouse_id
        JOIN clients c ON c.id = ib.client_id
        JOIN products p ON p.id = ib.product_id
        JOIN locations l ON l.id = ib.location_id
        WHERE ib.on_hand_qty_base > 0
        ${scope.clauses.length ? `AND ${scope.clauses.join(' AND ')}` : ''}
        ORDER BY w.code, c.code, p.sku_code, l.location_code
        LIMIT $${scope.nextIndex}
      `;
      const res = await this.pool.query(sql, [...scope.params, limitPlusOne]);
      return {
        headers: [
          'warehouse_code',
          'client_code',
          'product_sku',
          'product_name',
          'location_code',
          'stock_state',
          'on_hand_qty_base',
          'reserved_qty_base',
          'first_received_utc',
          'expiry_date',
        ],
        rows: res.rows.map((r) => [
          r.warehouse_code,
          r.client_code,
          r.product_sku,
          r.product_name,
          r.location_code,
          r.stock_state,
          num(r.on_hand_qty_base),
          num(r.reserved_qty_base),
          r.first_received_utc ?? null,
          r.expiry_date ?? null,
        ]),
      };
    }

    if (reportType === 'exceptions') {
      const buckets = await this.getOpenExceptions(filters);
      return {
        headers: ['module_stage', 'open_count', 'under_4_hours', 'hours_4_to_24', 'days_1_to_3', 'over_3_days'],
        rows: buckets
          .slice(0, limitPlusOne)
          .map((b) => [b.moduleStage, b.openCount, b.under4Hours, b.hours4To24, b.days1To3, b.over3Days]),
      };
    }

    // financial_statements
    const scope = buildScopeWhere('bs', filters.warehouseIds, filters.clientId, 3);
    const sql = `
      SELECT
        bs.statement_number,
        w.code AS warehouse_code,
        c.code AS client_code,
        bs.status,
        bs.currency,
        TO_CHAR(bs.period_start_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS period_start_utc,
        TO_CHAR(bs.period_end_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS period_end_utc,
        bs.charges_subtotal::float8 AS charges_subtotal,
        bs.minimum_billing_topup::float8 AS minimum_billing_topup,
        bs.pre_tax_total::float8 AS pre_tax_total,
        bs.tax_amount::float8 AS tax_amount,
        bs.statement_total::float8 AS statement_total
      FROM billing_statements bs
      JOIN warehouses w ON w.id = bs.warehouse_id
      JOIN clients c ON c.id = bs.client_id
      WHERE bs.period_start_utc >= $1::timestamptz
        AND bs.period_end_utc < $2::timestamptz
        ${scope.clauses.length ? `AND ${scope.clauses.join(' AND ')}` : ''}
      ORDER BY bs.period_start_utc DESC, bs.statement_number ASC
      LIMIT $${scope.nextIndex}
    `;
    const res = await this.pool.query(sql, [
      filters.dateFromUtc,
      filters.dateToExclusiveUtc,
      ...scope.params,
      limitPlusOne,
    ]);
    return {
      headers: [
        'statement_number',
        'warehouse_code',
        'client_code',
        'status',
        'currency',
        'period_start_utc',
        'period_end_utc',
        'charges_subtotal',
        'minimum_billing_topup',
        'pre_tax_total',
        'tax_amount',
        'statement_total',
      ],
      rows: res.rows.map((r) => [
        r.statement_number,
        r.warehouse_code,
        r.client_code,
        r.status,
        r.currency,
        r.period_start_utc,
        r.period_end_utc,
        num(r.charges_subtotal),
        num(r.minimum_billing_topup),
        num(r.pre_tax_total),
        num(r.tax_amount),
        num(r.statement_total),
      ]),
    };
  }
}
