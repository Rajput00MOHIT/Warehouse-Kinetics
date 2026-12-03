import type {
  AssignEquipmentInput,
  CreateEquipmentInput,
  CreateInspectionInput,
  CreateMaintenanceLogInput,
  Equipment,
  EquipmentAssignment,
  EquipmentInspection,
  EquipmentMaintenanceLog,
  EquipmentSummary,
  ListEquipmentQuery,
  PaginationMeta,
  ReturnEquipmentInput,
  UpdateEquipmentInput,
  UpdateMaintenanceLogInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listEquipment(
  query: Partial<ListEquipmentQuery> = {},
): Promise<{ items: Equipment[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.category) qs.set('category', query.category);
  if (query.status) qs.set('status', query.status);
  if (query.condition) qs.set('condition', query.condition);
  if (query.assignedUserId) qs.set('assignedUserId', query.assignedUserId);
  if (query.search) qs.set('search', query.search);

  const res = await apiFetch<Equipment[] | { items: Equipment[]; pagination: PaginationMeta }>(
    `/api/v1/equipment?${qs.toString()}`,
  );

  if (Array.isArray(res)) {
    return {
      items: res,
      pagination: {
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
        totalItems: res.length,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    };
  }

  return res;
}

export async function getEquipment(id: string): Promise<Equipment> {
  return apiFetch<Equipment>(`/api/v1/equipment/${encodeURIComponent(id)}`);
}

export async function createEquipment(input: CreateEquipmentInput): Promise<Equipment> {
  return apiFetch<Equipment>('/api/v1/equipment', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateEquipment(id: string, input: UpdateEquipmentInput): Promise<Equipment> {
  return apiFetch<Equipment>(`/api/v1/equipment/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function assignEquipment(
  id: string,
  input: AssignEquipmentInput,
): Promise<EquipmentAssignment> {
  return apiFetch<EquipmentAssignment>(`/api/v1/equipment/${encodeURIComponent(id)}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function returnEquipment(
  id: string,
  input: ReturnEquipmentInput,
): Promise<EquipmentAssignment> {
  return apiFetch<EquipmentAssignment>(`/api/v1/equipment/${encodeURIComponent(id)}/return`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listEquipmentAssignments(id: string): Promise<EquipmentAssignment[]> {
  return apiFetch<EquipmentAssignment[]>(`/api/v1/equipment/${encodeURIComponent(id)}/assignments`);
}

export async function createInspection(
  id: string,
  input: CreateInspectionInput,
): Promise<EquipmentInspection> {
  return apiFetch<EquipmentInspection>(`/api/v1/equipment/${encodeURIComponent(id)}/inspections`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listInspections(id: string): Promise<EquipmentInspection[]> {
  return apiFetch<EquipmentInspection[]>(`/api/v1/equipment/${encodeURIComponent(id)}/inspections`);
}

export async function createMaintenanceLog(
  input: CreateMaintenanceLogInput,
): Promise<EquipmentMaintenanceLog> {
  return apiFetch<EquipmentMaintenanceLog>('/api/v1/equipment/maintenance', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateMaintenanceLog(
  id: string,
  input: UpdateMaintenanceLogInput,
): Promise<EquipmentMaintenanceLog> {
  return apiFetch<EquipmentMaintenanceLog>(`/api/v1/equipment/maintenance/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function listMaintenanceLogs(query: {
  warehouseId?: string;
  equipmentId?: string;
  status?: string;
  priority?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<EquipmentMaintenanceLog[]> {
  const qs = new URLSearchParams();
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.equipmentId) qs.set('equipmentId', query.equipmentId);
  if (query.status) qs.set('status', query.status);
  if (query.priority) qs.set('priority', query.priority);
  if (query.limit) qs.set('limit', String(query.limit));
  if (query.offset) qs.set('offset', String(query.offset));

  const res = await apiFetch<EquipmentMaintenanceLog[] | { items: EquipmentMaintenanceLog[] }>(
    `/api/v1/equipment/maintenance?${qs.toString()}`,
  );

  if (Array.isArray(res)) return res;
  return (res as any).items ?? [];
}

export async function getEquipmentSummary(warehouseId?: string): Promise<EquipmentSummary> {
  const qs = warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : '';
  return apiFetch<EquipmentSummary>(`/api/v1/equipment/summary${qs}`);
}
