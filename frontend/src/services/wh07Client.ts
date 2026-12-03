import type {
  AdHocTransferInput,
  AssignMovementTaskInput,
  CancelMovementTaskInput,
  CreateMovementTaskInput,
  CreateSlottingRuleInput,
  EvaluateReplenishmentInput,
  EvaluateReplenishmentResult,
  ExecuteMovementTaskInput,
  InternalMovementException,
  InternalMovementExecution,
  InternalMovementTask,
  MovementExecutionListQuery,
  MovementTaskListQuery,
  PaginationMeta,
  ReplenishmentSlottingRule,
  ReportMovementExceptionInput,
  ResolveMovementExceptionInput,
  SlottingRuleListQuery,
  TaskVersionInput,
  UpdateSlottingRuleInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface MovementTaskDetail {
  task: InternalMovementTask;
  executions: InternalMovementExecution[];
  exceptions: InternalMovementException[];
}

export async function listSlottingRules(
  query: Partial<SlottingRuleListQuery> = {},
): Promise<{ items: ReplenishmentSlottingRule[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.productId) qs.set('productId', query.productId);
  if (query.isActive !== undefined) qs.set('isActive', String(query.isActive));
  return apiFetch(`/api/v1/replenishment/slotting-rules?${qs.toString()}`);
}

export async function createSlottingRule(
  input: CreateSlottingRuleInput,
): Promise<ReplenishmentSlottingRule> {
  return apiFetch('/api/v1/replenishment/slotting-rules', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateSlottingRule(
  ruleId: string,
  input: UpdateSlottingRuleInput,
): Promise<ReplenishmentSlottingRule> {
  return apiFetch(`/api/v1/replenishment/slotting-rules/${ruleId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function evaluateReplenishment(
  input: EvaluateReplenishmentInput,
): Promise<EvaluateReplenishmentResult> {
  return apiFetch('/api/v1/replenishment/evaluate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listMovementTasks(
  query: Partial<MovementTaskListQuery> = {},
): Promise<{ items: InternalMovementTask[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.taskType) qs.set('taskType', query.taskType);
  if (query.status) qs.set('status', query.status);
  if (query.assignedTo) qs.set('assignedTo', query.assignedTo);
  return apiFetch(`/api/v1/movements/tasks?${qs.toString()}`);
}

export async function createMovementTask(
  input: CreateMovementTaskInput,
): Promise<InternalMovementTask> {
  return apiFetch('/api/v1/movements/tasks', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getMovementTaskDetail(taskId: string): Promise<MovementTaskDetail> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}`);
}

export async function assignMovementTask(
  taskId: string,
  input: AssignMovementTaskInput,
): Promise<InternalMovementTask> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function claimMovementTask(
  taskId: string,
  input: TaskVersionInput,
): Promise<InternalMovementTask> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/claim`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function startMovementTask(
  taskId: string,
  input: TaskVersionInput,
): Promise<InternalMovementTask> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/start`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelMovementTask(
  taskId: string,
  input: CancelMovementTaskInput,
): Promise<InternalMovementTask> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function executeMovementTask(
  taskId: string,
  input: ExecuteMovementTaskInput,
): Promise<{ task: InternalMovementTask; execution: InternalMovementExecution }> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/execute`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function reportMovementException(
  taskId: string,
  input: ReportMovementExceptionInput,
): Promise<{ task: InternalMovementTask; exception: InternalMovementException }> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/exceptions`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function resolveMovementException(
  taskId: string,
  exceptionId: string,
  input: ResolveMovementExceptionInput,
): Promise<{ task: InternalMovementTask; exception: InternalMovementException }> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/exceptions/${exceptionId}/resolve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function executeAdHocTransfer(
  input: AdHocTransferInput,
): Promise<InternalMovementExecution> {
  return apiFetch('/api/v1/movements/ad-hoc', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listMovementExecutions(
  query: Partial<MovementExecutionListQuery> = {},
): Promise<{ items: InternalMovementExecution[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.taskId) qs.set('taskId', query.taskId);
  if (query.executionMode) qs.set('executionMode', query.executionMode);
  return apiFetch(`/api/v1/movements/executions?${qs.toString()}`);
}
