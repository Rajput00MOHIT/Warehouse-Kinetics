import type {
  AssignWorkRequest,
  BlockWorkRequest,
  CancelWorkRequest,
  EligibleWorker,
  OverrideWorkPriorityRequest,
  SyncWorkResponse,
  WorkAssignmentHistory,
  WorkItem,
  WorkloadSuggestion,
  WorkSummary,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function getWorkSummary(warehouseId: string): Promise<WorkSummary> {
  return apiFetch<WorkSummary>(
    `/api/v1/work/summary?warehouseId=${encodeURIComponent(warehouseId)}`,
  );
}

export async function listWorkItems(params: {
  warehouseId?: string;
  status?: string;
  workCategory?: string;
  unassignedOnly?: boolean;
}): Promise<WorkItem[]> {
  const qs = new URLSearchParams();
  if (params.warehouseId) qs.set('warehouseId', params.warehouseId);
  if (params.status) qs.set('status', params.status);
  if (params.workCategory) qs.set('workCategory', params.workCategory);
  if (params.unassignedOnly) qs.set('unassignedOnly', 'true');
  const str = qs.toString();
  return apiFetch<WorkItem[]>(`/api/v1/work/items${str ? `?${str}` : ''}`);
}

export async function listMyWorkQueue(warehouseId?: string): Promise<WorkItem[]> {
  const qs = warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : '';
  return apiFetch<WorkItem[]>(`/api/v1/work/my-queue${qs}`);
}

export async function getWorkItemDetail(
  id: string,
): Promise<{ item: WorkItem; history: WorkAssignmentHistory[] }> {
  return apiFetch<{ item: WorkItem; history: WorkAssignmentHistory[] }>(
    `/api/v1/work/items/${id}`,
  );
}

export async function syncWorkItems(warehouseId: string): Promise<SyncWorkResponse> {
  return apiFetch<SyncWorkResponse>('/api/v1/work/sync', {
    method: 'POST',
    body: JSON.stringify({ warehouseId }),
  });
}

export async function listEligibleWorkers(
  warehouseId: string,
  workItemId?: string,
): Promise<EligibleWorker[]> {
  const qs = new URLSearchParams({ warehouseId });
  if (workItemId) qs.set('workItemId', workItemId);
  return apiFetch<EligibleWorker[]>(`/api/v1/work/workers?${qs.toString()}`);
}

export async function getWorkloadSuggestions(
  warehouseId: string,
): Promise<WorkloadSuggestion[]> {
  return apiFetch<WorkloadSuggestion[]>(
    `/api/v1/work/suggestions?warehouseId=${encodeURIComponent(warehouseId)}`,
  );
}

export async function assignWorkItem(
  id: string,
  input: AssignWorkRequest,
): Promise<WorkItem> {
  return apiFetch<WorkItem>(`/api/v1/work/items/${id}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function acceptWorkItem(id: string): Promise<WorkItem> {
  return apiFetch<WorkItem>(`/api/v1/work/items/${id}/accept`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function startWorkItem(id: string): Promise<WorkItem> {
  return apiFetch<WorkItem>(`/api/v1/work/items/${id}/start`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function blockWorkItem(
  id: string,
  input: BlockWorkRequest,
): Promise<WorkItem> {
  return apiFetch<WorkItem>(`/api/v1/work/items/${id}/block`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function resumeWorkItem(id: string): Promise<WorkItem> {
  return apiFetch<WorkItem>(`/api/v1/work/items/${id}/resume`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function cancelWorkItem(
  id: string,
  input: CancelWorkRequest,
): Promise<WorkItem> {
  return apiFetch<WorkItem>(`/api/v1/work/items/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function overrideWorkPriority(
  id: string,
  input: OverrideWorkPriorityRequest,
): Promise<WorkItem> {
  return apiFetch<WorkItem>(`/api/v1/work/items/${id}/priority`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
