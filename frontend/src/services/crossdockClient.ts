import type {
  CancelCrossDockRequest,
  CrossDockMode,
  CrossDockPlan,
  CrossDockStatus,
  CrossDockSummary,
  ExecuteCrossDockStageRequest,
  MatchCrossDockRequest,
  MatchCrossDockResponse,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function getCrossDockSummary(warehouseId: string): Promise<CrossDockSummary> {
  return apiFetch<CrossDockSummary>(
    `/api/v1/cross-dock/summary?warehouseId=${encodeURIComponent(warehouseId)}`,
  );
}

export async function listCrossDockPlans(
  warehouseId: string,
  filters?: { status?: CrossDockStatus; mode?: CrossDockMode },
): Promise<CrossDockPlan[]> {
  const params = new URLSearchParams({ warehouseId });
  if (filters?.status) params.set('status', filters.status);
  if (filters?.mode) params.set('mode', filters.mode);
  return apiFetch<CrossDockPlan[]>(`/api/v1/cross-dock/plans?${params.toString()}`);
}

export async function runCrossDockMatch(
  input: MatchCrossDockRequest,
): Promise<MatchCrossDockResponse> {
  return apiFetch<MatchCrossDockResponse>('/api/v1/cross-dock/match', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmCrossDockPlan(
  planId: string,
  version: number,
): Promise<CrossDockPlan> {
  return apiFetch<CrossDockPlan>(`/api/v1/cross-dock/plans/${planId}/confirm`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export async function stageCrossDockPlan(
  planId: string,
  input: ExecuteCrossDockStageRequest,
): Promise<CrossDockPlan> {
  return apiFetch<CrossDockPlan>(`/api/v1/cross-dock/plans/${planId}/stage`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelCrossDockPlan(
  planId: string,
  input: CancelCrossDockRequest,
): Promise<CrossDockPlan> {
  return apiFetch<CrossDockPlan>(`/api/v1/cross-dock/plans/${planId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
