import { Readable } from 'node:stream';
import {
  WH14_FIN_READ_ROLES,
  WH14_MAX_CSV_ROWS,
  type Wh14CsvExportQuery,
  type Wh14DailyTrendPoint,
  type Wh14DateRangeQuery,
  type Wh14FinancialSummary,
  type Wh14InventoryHealth,
  type Wh14InventoryHealthQuery,
  type Wh14OccupancyTrend,
  type Wh14OpenExceptionBucket,
  type Wh14OperationalSummary,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { Wh14Repository, type Wh14FilterParams } from './wh14.repository.js';

function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) return;
  if (principal.warehouseIds.length === 0 || !principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have access to this warehouse.',
    });
  }
}

function getEffectiveWarehouseIds(
  principal: RequestPrincipal,
  requestedWarehouseId?: string,
): string[] | undefined {
  if (requestedWarehouseId) {
    assertWarehouseScope(principal, requestedWarehouseId);
    return [requestedWarehouseId];
  }
  if (principal.hasGlobalWarehouseAccess) return undefined;
  if (principal.warehouseIds.length === 0) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'No warehouse access is assigned to this user.',
    });
  }
  return principal.warehouseIds;
}

function toUtcRange(dateFrom: string, dateTo: string): { dateFromUtc: string; dateToExclusiveUtc: string } {
  const toNext = new Date(`${dateTo}T00:00:00.000Z`);
  toNext.setUTCDate(toNext.getUTCDate() + 1);
  return {
    dateFromUtc: `${dateFrom}T00:00:00.000Z`,
    dateToExclusiveUtc: toNext.toISOString(),
  };
}

/** Neutralizes spreadsheet formula injection and escapes commas/quotes/newlines per RFC 4180. */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class Wh14Service {
  private readonly repo: Wh14Repository;

  constructor(private readonly pool: DbPool) {
    this.repo = new Wh14Repository(pool);
  }

  private buildFilters(principal: RequestPrincipal, query: Wh14DateRangeQuery): Wh14FilterParams {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { dateFromUtc, dateToExclusiveUtc } = toUtcRange(query.dateFrom, query.dateTo);
    return {
      warehouseIds,
      clientId: query.clientId,
      dateFromUtc,
      dateToExclusiveUtc,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
    };
  }

  async getOperationalSummary(
    principal: RequestPrincipal,
    query: Wh14DateRangeQuery,
  ): Promise<Wh14OperationalSummary> {
    return this.repo.getOperationalSummary(this.buildFilters(principal, query));
  }

  async getOperationalDailyTrend(
    principal: RequestPrincipal,
    query: Wh14DateRangeQuery,
  ): Promise<Wh14DailyTrendPoint[]> {
    return this.repo.getOperationalDailyTrend(this.buildFilters(principal, query));
  }

  async getInventoryHealth(
    principal: RequestPrincipal,
    query: Wh14InventoryHealthQuery,
  ): Promise<Wh14InventoryHealth> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    return this.repo.getInventoryHealth({ warehouseIds, clientId: query.clientId });
  }

  async getOccupancyTrend(
    principal: RequestPrincipal,
    query: Wh14DateRangeQuery,
  ): Promise<Wh14OccupancyTrend> {
    const points = await this.repo.getOccupancyTrend(this.buildFilters(principal, query));
    return {
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      sourceNotice: 'WH13_SNAPSHOT_ACTIVATION_FORWARD_ONLY',
      points,
    };
  }

  async getOpenExceptions(
    principal: RequestPrincipal,
    query: Wh14InventoryHealthQuery,
  ): Promise<Wh14OpenExceptionBucket[]> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    return this.repo.getOpenExceptions({ warehouseIds, clientId: query.clientId });
  }

  async getFinancialSummary(
    principal: RequestPrincipal,
    query: Wh14DateRangeQuery,
  ): Promise<Wh14FinancialSummary> {
    if (!principal.roles.some((r) => WH14_FIN_READ_ROLES.includes(r))) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Financial reporting is restricted to authorized finance/owner/admin roles.',
      });
    }
    return this.repo.getFinancialSummary(this.buildFilters(principal, query));
  }

  async exportCsvStream(
    principal: RequestPrincipal,
    query: Wh14CsvExportQuery,
  ): Promise<{ filename: string; stream: Readable }> {
    if (
      query.reportType === 'financial_statements' &&
      !principal.roles.some((r) => WH14_FIN_READ_ROLES.includes(r))
    ) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Financial CSV export is restricted to authorized finance/owner/admin roles.',
      });
    }

    const filters = this.buildFilters(principal, query);
    const result = await this.repo.fetchCsvExportRows(
      query.reportType,
      filters,
      WH14_MAX_CSV_ROWS + 1,
    );

    if (result.rows.length > WH14_MAX_CSV_ROWS) {
      throw new AppError({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: `Export exceeds the ${WH14_MAX_CSV_ROWS}-row synchronous CSV limit. Narrow your filters.`,
      });
    }

    async function* generateCsvLines() {
      yield `${result.headers.map((h) => escapeCsvCell(h)).join(',')}\n`;
      for (const row of result.rows) {
        yield `${row.map((cell) => escapeCsvCell(cell)).join(',')}\n`;
      }
    }

    return {
      filename: `wh14_${query.reportType}_${query.dateFrom}_to_${query.dateTo}.csv`,
      stream: Readable.from(generateCsvLines()),
    };
  }

  async getAdvancedKpis(principal: RequestPrincipal, warehouseId: string) {
    assertWarehouseScope(principal, warehouseId);

    const [otifRes, dtsRes, valRes] = await Promise.all([
      this.pool.query<{ total_dispatched: string; on_time_count: string }>(
        `SELECT COUNT(*)::text AS total_dispatched,
                COUNT(*) FILTER (
                  WHERE s.dispatched_at::date <= COALESCE(o.promised_delivery_date, o.requested_delivery_date, s.dispatched_at::date)
                )::text AS on_time_count
         FROM shipments s
         JOIN outbound_orders o ON o.id = s.order_id
         WHERE s.warehouse_id = $1 AND s.status = 'dispatched'`,
        [warehouseId],
      ),
      this.pool.query<{ avg_hours: string | null; sample_size: string }>(
        `SELECT ROUND(AVG(EXTRACT(EPOCH FROM (pt.completed_at - io.arrived_at)) / 3600.0)::numeric, 2)::text AS avg_hours,
                COUNT(*)::text AS sample_size
         FROM putaway_tasks pt
         JOIN receipt_lines rl ON rl.id = pt.receipt_line_id
         JOIN receipts r ON r.id = rl.receipt_id
         JOIN inbound_orders io ON io.id = r.inbound_order_id
         WHERE pt.warehouse_id = $1
           AND pt.status = 'completed'
           AND pt.completed_at IS NOT NULL
           AND io.arrived_at IS NOT NULL`,
        [warehouseId],
      ),
      this.pool.query<{ total_units: string; valuation: string }>(
        `SELECT COALESCE(SUM(ib.on_hand_qty_base), 0)::text AS total_units,
                COALESCE(SUM(ib.on_hand_qty_base * COALESCE(cost.unit_cost, 0)), 0)::text AS valuation
         FROM inventory_balances ib
         LEFT JOIN LATERAL (
           SELECT srl.unit_cost
           FROM supplier_return_lines srl
           WHERE srl.product_id = ib.product_id AND srl.warehouse_id = ib.warehouse_id AND srl.unit_cost > 0
           ORDER BY srl.created_at DESC
           LIMIT 1
         ) cost ON true
         WHERE ib.warehouse_id = $1`,
        [warehouseId],
      ),
    ]);

    const totalDispatched = Number(otifRes.rows[0]?.total_dispatched ?? 0);
    const onTimeCount = Number(otifRes.rows[0]?.on_time_count ?? 0);
    const otifPct = totalDispatched > 0 ? Math.round((onTimeCount / totalDispatched) * 10000) / 100 : null;

    return {
      warehouseId,
      otifPct,
      totalDispatchedOrders: totalDispatched,
      onTimeOrders: onTimeCount,
      dockToStockAvgHours: dtsRes.rows[0]?.avg_hours !== null ? Number(dtsRes.rows[0]!.avg_hours) : null,
      dockToStockSampleSize: Number(dtsRes.rows[0]?.sample_size ?? 0),
      totalOnHandUnits: Number(valRes.rows[0]?.total_units ?? 0),
      estimatedInventoryValuation: Number(valRes.rows[0]?.valuation ?? 0),
    };
  }

  async getControlTower(principal: RequestPrincipal, warehouseId: string) {
    assertWarehouseScope(principal, warehouseId);
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }

    const safeCount = async (sql: string, params: unknown[]): Promise<number> => {
      try {
        const res = await this.pool!.query<{ cnt: string }>(sql, params);
        return Number(res.rows[0]?.cnt ?? 0);
      } catch (err) {
        const pgCode = (err as { code?: string })?.code;
        if (pgCode === '42P01' || pgCode === '42703') return 0;
        throw err;
      }
    };

    const [
      pendingAdjustments,
      pendingDiscrepancies,
      pendingCycleCounts,
      pendingContracts,
      activeShifts,
      pendingWorkItems,
      under4h,
      hours4to24,
      over24h,
    ] = await Promise.all([
      safeCount(
        `SELECT COUNT(*)::text AS cnt FROM inventory_adjustments WHERE warehouse_id = $1 AND status = 'pending_approval'`,
        [warehouseId],
      ),
      safeCount(
        `SELECT COUNT(*)::text AS cnt
         FROM receipt_discrepancies rd
         JOIN receipts r ON r.id = rd.receipt_id
         WHERE r.warehouse_id = $1 AND rd.resolution_status = 'pending'`,
        [warehouseId],
      ),
      safeCount(
        `SELECT COUNT(*)::text AS cnt FROM cycle_count_sessions WHERE warehouse_id = $1 AND status = 'pending_approval'`,
        [warehouseId],
      ),
      safeCount(
        `SELECT COUNT(*)::text AS cnt
         FROM client_contracts cc
         JOIN client_warehouse_allocations cwa ON cwa.client_id = cc.client_id
         WHERE cwa.warehouse_id = $1 AND cc.status = 'pending_approval'`,
        [warehouseId],
      ),
      safeCount(
        `SELECT COUNT(*)::text AS cnt FROM labour_schedules WHERE warehouse_id = $1 AND status IN ('scheduled', 'active')`,
        [warehouseId],
      ),
      safeCount(
        `SELECT COUNT(*)::text AS cnt FROM work_items WHERE warehouse_id = $1 AND status IN ('pending', 'assigned', 'in_progress')`,
        [warehouseId],
      ),
      safeCount(
        `SELECT COUNT(*)::text AS cnt FROM damage_incidents WHERE warehouse_id = $1 AND status = 'open' AND created_at >= NOW() - INTERVAL '4 hours'`,
        [warehouseId],
      ),
      safeCount(
        `SELECT COUNT(*)::text AS cnt FROM damage_incidents WHERE warehouse_id = $1 AND status = 'open' AND created_at < NOW() - INTERVAL '4 hours' AND created_at >= NOW() - INTERVAL '24 hours'`,
        [warehouseId],
      ),
      safeCount(
        `SELECT COUNT(*)::text AS cnt FROM damage_incidents WHERE warehouse_id = $1 AND status = 'open' AND created_at < NOW() - INTERVAL '24 hours'`,
        [warehouseId],
      ),
    ]);

    return {
      warehouseId,
      roles: principal.roles,
      approvalInbox: {
        pendingAdjustments,
        pendingDiscrepancies,
        pendingCycleCounts,
        pendingContracts,
        totalPending: pendingAdjustments + pendingDiscrepancies + pendingCycleCounts + pendingContracts,
      },
      exceptionAgeing: {
        under4h,
        hours4to24,
        over24h,
        totalOpen: under4h + hours4to24 + over24h,
      },
      shiftHandover: {
        activeShifts,
        pendingWorkItems,
      },
    };
  }
}
