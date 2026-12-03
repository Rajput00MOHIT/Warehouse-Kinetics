import type {
  AssignPickTaskInput,
  CancelPickTaskInput,
  ConfirmPickInput,
  MaterializePickTaskInput,
  PaginationMeta,
  PickException,
  PickExceptionListQuery,
  PickExecution,
  PickExecutionListQuery,
  PickTask,
  PickTaskListQuery,
  PickTaskVersionInput,
  ReportPickExceptionInput,
  ResolvePickExceptionInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface PickingOperatorOption {
  id: string;
  fullName: string;
  email: string;
}

export async function listPickTasks(
  query: Partial<PickTaskListQuery> = {},
): Promise<{ items: PickTask[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  if (query.priority) qs.set('priority', query.priority);
  if (query.assignedTo) qs.set('assignedTo', query.assignedTo);
  if (query.orderId) qs.set('orderId', query.orderId);
  return apiFetch(`/api/v1/picking/tasks?${qs.toString()}`);
}

export async function getPickTask(taskId: string): Promise<PickTask> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}`);
}

export async function materializePickTask(input: MaterializePickTaskInput): Promise<PickTask> {
  return apiFetch('/api/v1/picking/tasks/materialize', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function assignPickTask(
  taskId: string,
  input: AssignPickTaskInput,
): Promise<PickTask> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function claimPickTask(
  taskId: string,
  input: PickTaskVersionInput,
): Promise<PickTask> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/claim`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function startPickTask(
  taskId: string,
  input: PickTaskVersionInput,
): Promise<PickTask> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/start`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmPick(
  taskId: string,
  input: ConfirmPickInput,
): Promise<{ execution: PickExecution; task: PickTask }> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/confirm-pick`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function reportPickException(
  taskId: string,
  input: ReportPickExceptionInput,
): Promise<PickException> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/report-exception`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function resolvePickException(
  exceptionId: string,
  input: ResolvePickExceptionInput,
): Promise<{ exception: PickException; task: PickTask }> {
  return apiFetch(`/api/v1/picking/exceptions/${exceptionId}/resolve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelPickTask(
  taskId: string,
  input: CancelPickTaskInput,
): Promise<PickTask> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listPickExecutions(
  query: Partial<PickExecutionListQuery> = {},
): Promise<{ items: PickExecution[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.taskId) qs.set('taskId', query.taskId);
  if (query.taskLineId) qs.set('taskLineId', query.taskLineId);
  return apiFetch(`/api/v1/picking/executions?${qs.toString()}`);
}

export async function listPickExceptions(
  query: Partial<PickExceptionListQuery> = {},
): Promise<{ items: PickException[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.taskId) qs.set('taskId', query.taskId);
  if (query.resolutionStatus) qs.set('resolutionStatus', query.resolutionStatus);
  return apiFetch(`/api/v1/picking/exceptions?${qs.toString()}`);
}

export async function listPickingOperators(
  warehouseId: string,
): Promise<{ items: PickingOperatorOption[] }> {
  const qs = new URLSearchParams({ warehouseId });
  return apiFetch(`/api/v1/picking/operators?${qs.toString()}`);
}
