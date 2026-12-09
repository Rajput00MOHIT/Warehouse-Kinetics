import type {
  AssignPackTaskInput,
  CancelPackTaskInput,
  CreatePackPackageInput,
  MaterializePackTaskInput,
  PackException,
  PackExceptionListQuery,
  PackItemInput,
  PackPackage,
  PackPackageItem,
  PackPackageListQuery,
  PackTask,
  PackTaskListQuery,
  PackTaskVersionInput,
  PaginationMeta,
  ReportPackExceptionInput,
  ResolvePackExceptionInput,
  SealPackPackageInput,
  VoidPackPackageInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface PackingOperatorOption {
  id: string;
  fullName: string;
  email: string;
}

export async function listPackTasks(
  query: Partial<PackTaskListQuery> = {},
): Promise<{ items: PackTask[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  if (query.priority) qs.set('priority', query.priority);
  if (query.assignedTo) qs.set('assignedTo', query.assignedTo);
  if (query.orderId) qs.set('orderId', query.orderId);
  return apiFetch(`/api/v1/packing/tasks?${qs.toString()}`);
}

export async function getPackTask(taskId: string): Promise<PackTask> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}`);
}

export async function materializePackTask(input: MaterializePackTaskInput): Promise<PackTask> {
  return apiFetch('/api/v1/packing/tasks/materialize', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function assignPackTask(
  taskId: string,
  input: AssignPackTaskInput,
): Promise<PackTask> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function claimPackTask(
  taskId: string,
  input: PackTaskVersionInput,
): Promise<PackTask> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/claim`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function startPackTask(
  taskId: string,
  input: PackTaskVersionInput,
): Promise<PackTask> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/start`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelPackTask(
  taskId: string,
  input: CancelPackTaskInput,
): Promise<PackTask> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function completePackTask(
  taskId: string,
  input: PackTaskVersionInput,
): Promise<PackTask> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/complete`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listPackPackages(
  query: Partial<PackPackageListQuery> = {},
): Promise<{ items: PackPackage[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.taskId) qs.set('taskId', query.taskId);
  if (query.orderId) qs.set('orderId', query.orderId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/packing/packages?${qs.toString()}`);
}

export async function createPackPackage(
  taskId: string,
  input: CreatePackPackageInput,
): Promise<PackPackage> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/packages`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function sealPackPackage(
  packageId: string,
  input: SealPackPackageInput,
): Promise<PackPackage> {
  return apiFetch(`/api/v1/packing/packages/${packageId}/seal`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function voidPackPackage(
  packageId: string,
  input: VoidPackPackageInput,
): Promise<PackPackage> {
  return apiFetch(`/api/v1/packing/packages/${packageId}/void`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function packItem(
  taskId: string,
  input: PackItemInput,
): Promise<PackPackageItem> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/pack-item`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listPackExceptions(
  query: Partial<PackExceptionListQuery> = {},
): Promise<{ items: PackException[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.taskId) qs.set('taskId', query.taskId);
  if (query.resolutionStatus) qs.set('resolutionStatus', query.resolutionStatus);
  return apiFetch(`/api/v1/packing/exceptions?${qs.toString()}`);
}

export async function reportPackException(
  taskId: string,
  input: ReportPackExceptionInput,
): Promise<PackException> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/report-exception`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function resolvePackException(
  exceptionId: string,
  input: ResolvePackExceptionInput,
): Promise<PackException> {
  return apiFetch(`/api/v1/packing/exceptions/${exceptionId}/resolve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listPackingOperators(
  warehouseId: string,
): Promise<{ items: PackingOperatorOption[] }> {
  const qs = new URLSearchParams({ warehouseId });
  return apiFetch(`/api/v1/packing/operators?${qs.toString()}`);
}

export interface CartonizationRecommendation {
  totalItems: number;
  totalVolumeCm3: number;
  totalWeightKg: number;
  missingDimensionsSkus: string[];
  recommendedBoxes: Array<{
    boxIndex: number;
    templateId: string;
    boxName: string;
    cartonTypeCode: string;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    tareWeightKg: number;
    estimatedWeightKg: number;
    volumeUtilizationPct: number;
    items: Array<{ productId: string; sku: string; productName: string; quantity: number }>;
  }>;
}

export async function getCartonRecommendation(taskId: string): Promise<CartonizationRecommendation> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/cartonize`);
}
