import type {
  ExecuteSlottingRecommendationInput,
  ListSlottingRecommendationsQuery,
  PaginationMeta,
  ReviewSlottingRecommendationInput,
  SlottingAnalysisRun,
  SlottingRecommendation,
  SlottingSummary,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function getSlottingSummary(warehouseId?: string): Promise<SlottingSummary> {
  const qs = warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : '';
  return apiFetch<SlottingSummary>(`/api/v1/slotting/summary${qs}`);
}

export async function listSlottingRuns(warehouseId?: string): Promise<SlottingAnalysisRun[]> {
  const qs = warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : '';
  const res = await apiFetch<{ items: SlottingAnalysisRun[] }>(`/api/v1/slotting/runs${qs}`);
  return res.items;
}

export async function runSlottingAnalysis(
  warehouseId: string,
): Promise<{ run: SlottingAnalysisRun; recommendations: SlottingRecommendation[] }> {
  return apiFetch<{ run: SlottingAnalysisRun; recommendations: SlottingRecommendation[] }>(
    '/api/v1/slotting/analyze',
    {
      method: 'POST',
      body: JSON.stringify({ warehouseId }),
    },
  );
}

export async function listSlottingRecommendations(
  query: Partial<ListSlottingRecommendationsQuery> = {},
): Promise<{ items: SlottingRecommendation[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  if (query.reasonCode) qs.set('reasonCode', query.reasonCode);
  if (query.abcClass) qs.set('abcClass', query.abcClass);
  if (query.search) qs.set('search', query.search);
  return apiFetch<{ items: SlottingRecommendation[]; pagination: PaginationMeta }>(
    `/api/v1/slotting/recommendations?${qs.toString()}`,
  );
}

export async function approveSlottingRecommendation(
  id: string,
  input: ReviewSlottingRecommendationInput,
): Promise<SlottingRecommendation> {
  return apiFetch<SlottingRecommendation>(
    `/api/v1/slotting/recommendations/${id}/approve`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function rejectSlottingRecommendation(
  id: string,
  input: ReviewSlottingRecommendationInput,
): Promise<SlottingRecommendation> {
  return apiFetch<SlottingRecommendation>(
    `/api/v1/slotting/recommendations/${id}/reject`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function executeSlottingRecommendation(
  id: string,
  input: ExecuteSlottingRecommendationInput,
): Promise<SlottingRecommendation> {
  return apiFetch<SlottingRecommendation>(
    `/api/v1/slotting/recommendations/${id}/execute`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}
