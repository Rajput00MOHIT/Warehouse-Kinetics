import type {
  AssignReplenishmentRequest,
  CancelReplenishmentRequest,
  CreateReplenishmentPolicyRequest,
  EvaluateReplenishmentRequest,
  EvaluateReplenishmentResponse,
  ExecuteReplenishmentRequest,
  ReplenishmentPolicy,
  ReplenishmentRecommendation,
  ReplenishmentSummary,
  UpdateReplenishmentPolicyRequest,
  WaveReplenishmentCheck,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listReplenishmentPolicies(
  warehouseId?: string,
  activeOnly?: boolean,
): Promise<ReplenishmentPolicy[]> {
  const params = new URLSearchParams();
  if (warehouseId) params.set('warehouseId', warehouseId);
  if (activeOnly) params.set('activeOnly', 'true');
  const qs = params.toString();
  return apiFetch<ReplenishmentPolicy[]>(
    `/api/v1/replenishment/policies${qs ? `?${qs}` : ''}`,
  );
}

export async function createReplenishmentPolicy(
  input: CreateReplenishmentPolicyRequest,
): Promise<ReplenishmentPolicy> {
  return apiFetch<ReplenishmentPolicy>('/api/v1/replenishment/policies', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateReplenishmentPolicy(
  id: string,
  input: UpdateReplenishmentPolicyRequest,
): Promise<ReplenishmentPolicy> {
  return apiFetch<ReplenishmentPolicy>(`/api/v1/replenishment/policies/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function getReplenishmentSummary(
  warehouseId: string,
): Promise<ReplenishmentSummary> {
  return apiFetch<ReplenishmentSummary>(
    `/api/v1/replenishment/summary?warehouseId=${encodeURIComponent(warehouseId)}`,
  );
}

export async function listReplenishmentRecommendations(params: {
  warehouseId?: string;
  status?: string;
  waveId?: string;
}): Promise<ReplenishmentRecommendation[]> {
  const qs = new URLSearchParams();
  if (params.warehouseId) qs.set('warehouseId', params.warehouseId);
  if (params.status) qs.set('status', params.status);
  if (params.waveId) qs.set('waveId', params.waveId);
  const str = qs.toString();
  return apiFetch<ReplenishmentRecommendation[]>(
    `/api/v1/replenishment/recommendations${str ? `?${str}` : ''}`,
  );
}

export async function evaluateReplenishment(
  input: EvaluateReplenishmentRequest,
): Promise<EvaluateReplenishmentResponse> {
  return apiFetch<EvaluateReplenishmentResponse>('/api/v1/replenishment/plans/evaluate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function planReplenishmentRecommendation(
  id: string,
): Promise<ReplenishmentRecommendation> {
  return apiFetch<ReplenishmentRecommendation>(
    `/api/v1/replenishment/recommendations/${id}/plan`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export async function assignReplenishmentRecommendation(
  id: string,
  input: AssignReplenishmentRequest = {},
): Promise<ReplenishmentRecommendation> {
  return apiFetch<ReplenishmentRecommendation>(
    `/api/v1/replenishment/recommendations/${id}/assign`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function startReplenishmentRecommendation(
  id: string,
): Promise<ReplenishmentRecommendation> {
  return apiFetch<ReplenishmentRecommendation>(
    `/api/v1/replenishment/recommendations/${id}/start`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export async function executeReplenishmentRecommendation(
  id: string,
  input: ExecuteReplenishmentRequest = {},
): Promise<ReplenishmentRecommendation> {
  return apiFetch<ReplenishmentRecommendation>(
    `/api/v1/replenishment/recommendations/${id}/execute`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function cancelReplenishmentRecommendation(
  id: string,
  input: CancelReplenishmentRequest,
): Promise<ReplenishmentRecommendation> {
  return apiFetch<ReplenishmentRecommendation>(
    `/api/v1/replenishment/recommendations/${id}/cancel`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function checkWaveReplenishment(
  waveId: string,
): Promise<WaveReplenishmentCheck> {
  return apiFetch<WaveReplenishmentCheck>(
    `/api/v1/replenishment/waves/${waveId}/check`,
  );
}
