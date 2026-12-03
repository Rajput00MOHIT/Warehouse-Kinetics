import type {
  ApiErrorEnvelope,
  Wh14CsvExportQuery,
  Wh14DailyTrendPoint,
  Wh14DateRangeQuery,
  Wh14FinancialSummary,
  Wh14InventoryHealth,
  Wh14InventoryHealthQuery,
  Wh14OccupancyTrend,
  Wh14OpenExceptionBucket,
  Wh14OperationalSummary,
} from '@ops/contracts';
import { ApiClientError, apiFetch } from './apiClient.js';

const API_BASE_URL =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ??
  '';

function buildQuery(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) qs.set(key, value);
  }
  return qs.toString();
}

export async function getOperationalSummary(
  query: Wh14DateRangeQuery,
): Promise<Wh14OperationalSummary> {
  const qs = buildQuery({
    warehouseId: query.warehouseId,
    clientId: query.clientId,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
  });
  return apiFetch(`/api/v1/reports/operational/summary?${qs}`);
}

export async function getOperationalDailyTrend(
  query: Wh14DateRangeQuery,
): Promise<Wh14DailyTrendPoint[]> {
  const qs = buildQuery({
    warehouseId: query.warehouseId,
    clientId: query.clientId,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
  });
  return apiFetch(`/api/v1/reports/operational/daily-trend?${qs}`);
}

export async function getInventoryHealth(
  query: Wh14InventoryHealthQuery,
): Promise<Wh14InventoryHealth> {
  const qs = buildQuery({
    warehouseId: query.warehouseId,
    clientId: query.clientId,
  });
  return apiFetch(`/api/v1/reports/inventory/health?${qs}`);
}

export async function getOccupancyTrend(
  query: Wh14DateRangeQuery,
): Promise<Wh14OccupancyTrend> {
  const qs = buildQuery({
    warehouseId: query.warehouseId,
    clientId: query.clientId,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
  });
  return apiFetch(`/api/v1/reports/inventory/occupancy?${qs}`);
}

export async function getOpenExceptions(
  query: Wh14InventoryHealthQuery,
): Promise<Wh14OpenExceptionBucket[]> {
  const qs = buildQuery({
    warehouseId: query.warehouseId,
    clientId: query.clientId,
  });
  return apiFetch(`/api/v1/reports/exceptions/open?${qs}`);
}

export async function getFinancialSummary(
  query: Wh14DateRangeQuery,
): Promise<Wh14FinancialSummary> {
  const qs = buildQuery({
    warehouseId: query.warehouseId,
    clientId: query.clientId,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
  });
  return apiFetch(`/api/v1/reports/financial/summary?${qs}`);
}

export async function downloadReportCsv(query: Wh14CsvExportQuery): Promise<string> {
  const qs = buildQuery({
    reportType: query.reportType,
    warehouseId: query.warehouseId,
    clientId: query.clientId,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
  });

  const response = await fetch(`${API_BASE_URL}/api/v1/reports/export.csv?${qs}`, {
    method: 'GET',
    credentials: 'include',
  });

  if (!response.ok) {
    let errBody: ApiErrorEnvelope | null = null;
    try {
      errBody = (await response.json()) as ApiErrorEnvelope;
    } catch {
      errBody = null;
    }
    throw new ApiClientError(
      errBody?.error?.message ?? `CSV export failed (${response.status})`,
      response.status,
      errBody?.error?.code ?? 'INTERNAL_ERROR',
    );
  }

  const csvText = await response.text();
  const filename = `wh14_${query.reportType}_${query.dateFrom}_to_${query.dateTo}.csv`;
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  if (typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }
  return filename;
}
