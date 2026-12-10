import type { GuidanceQuery, OperationalGuidanceResponse } from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function fetchCurrentGuidance(
  query: GuidanceQuery,
): Promise<OperationalGuidanceResponse> {
  const qs = new URLSearchParams();
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<OperationalGuidanceResponse>(`/api/v1/guidance/current${suffix}`);
}

export async function acknowledgeGuidanceOrientation(): Promise<{
  acknowledged: true;
  acknowledgedAt: string;
}> {
  return apiFetch('/api/v1/guidance/orientation/acknowledge', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
