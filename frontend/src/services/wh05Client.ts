import type {
  AssignPutawayTaskInput,
  AwaitingPutawayLine,
  AwaitingPutawayListQuery,
  CancelPutawayTaskInput,
  MaterializePutawayTaskInput,
  PaginationMeta,
  PutawayException,
  PutawayOperator,
  PutawayPlacement,
  PutawayTask,
  PutawayTaskDetail,
  PutawayTaskListQuery,
  RecordPutawayPlacementInput,
  ReportPutawayExceptionInput,
  ResolvePutawayExceptionInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listPutawayOperators(
  warehouseId: string,
): Promise<{ items: PutawayOperator[] }> {
  const qs = new URLSearchParams({ warehouseId });
  return apiFetch(`/api/v1/putaway/operators?${qs.toString()}`);
}

export async function listAwaitingPutaway(
  query: Partial<AwaitingPutawayListQuery> = {},
): Promise<{ items: AwaitingPutawayLine[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  return apiFetch(`/api/v1/putaway/awaiting?${qs.toString()}`);
}

export async function listPutawayTasks(
  query: Partial<PutawayTaskListQuery> = {},
): Promise<{ items: PutawayTask[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.status) qs.set('status', query.status);
  if (query.priority) qs.set('priority', query.priority);
  if (query.assignedTo) qs.set('assignedTo', query.assignedTo);
  return apiFetch(`/api/v1/putaway/tasks?${qs.toString()}`);
}

export async function materializePutawayTask(
  input: MaterializePutawayTaskInput,
): Promise<PutawayTask> {
  return apiFetch('/api/v1/putaway/tasks', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getPutawayTaskDetail(taskId: string): Promise<PutawayTaskDetail> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}`);
}

export async function assignPutawayTask(
  taskId: string,
  input: AssignPutawayTaskInput,
): Promise<PutawayTask> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function claimPutawayTask(taskId: string, version: number): Promise<PutawayTask> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}/claim`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export async function startPutawayTask(taskId: string, version: number): Promise<PutawayTask> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}/start`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export async function recordPutawayPlacement(
  taskId: string,
  input: RecordPutawayPlacementInput,
): Promise<PutawayPlacement> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}/placements`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function reportPutawayException(
  taskId: string,
  input: ReportPutawayExceptionInput,
): Promise<PutawayException> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}/exceptions`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function resolvePutawayException(
  taskId: string,
  exceptionId: string,
  input: ResolvePutawayExceptionInput,
): Promise<PutawayException> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}/exceptions/${exceptionId}/resolve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelPutawayTask(
  taskId: string,
  input: CancelPutawayTaskInput,
): Promise<PutawayTask> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
