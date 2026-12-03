import type {
  AssignPickWaveInput,
  CancelPickWaveInput,
  ConfirmWaveBatchPickInput,
  CreatePickWaveInput,
  ListPickWavesQuery,
  PaginationMeta,
  PickWave,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listPickWaves(
  query: Partial<ListPickWavesQuery> = {},
): Promise<{ items: PickWave[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  if (query.waveType) qs.set('waveType', query.waveType);
  if (query.search) qs.set('search', query.search);
  return apiFetch<{ items: PickWave[]; pagination: PaginationMeta }>(
    `/api/v1/waves?${qs.toString()}`,
  );
}

export async function getPickWave(waveId: string): Promise<PickWave> {
  return apiFetch<PickWave>(`/api/v1/waves/${waveId}`);
}

export async function createPickWave(input: CreatePickWaveInput): Promise<PickWave> {
  return apiFetch<PickWave>('/api/v1/waves', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function releasePickWave(waveId: string): Promise<PickWave> {
  return apiFetch<PickWave>(`/api/v1/waves/${waveId}/release`, {
    method: 'POST',
  });
}

export async function assignPickWave(
  waveId: string,
  input: AssignPickWaveInput,
): Promise<PickWave> {
  return apiFetch<PickWave>(`/api/v1/waves/${waveId}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmWaveBatchPick(
  waveId: string,
  input: ConfirmWaveBatchPickInput,
): Promise<PickWave> {
  return apiFetch<PickWave>(`/api/v1/waves/${waveId}/confirm-pick`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelPickWave(
  waveId: string,
  input: CancelPickWaveInput,
): Promise<PickWave> {
  return apiFetch<PickWave>(`/api/v1/waves/${waveId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
