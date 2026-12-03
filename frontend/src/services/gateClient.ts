import type {
  AssignDockInput,
  CancelGatePassInput,
  CheckInGatePassInput,
  CheckOutGatePassInput,
  CompleteWorkInput,
  CreateGatePassInput,
  DockArrivedInput,
  DockSlotOverview,
  GatePass,
  GateSummary,
  ListGatePassesQuery,
  PaginationMeta,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listGatePasses(
  query: Partial<ListGatePassesQuery> = {},
): Promise<{ items: GatePass[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  if (query.direction) qs.set('direction', query.direction);
  if (query.search) qs.set('search', query.search);
  if (query.dateFrom) qs.set('dateFrom', query.dateFrom);
  if (query.dateTo) qs.set('dateTo', query.dateTo);

  return apiFetch<{ items: GatePass[]; pagination: PaginationMeta }>(
    `/api/v1/gate/passes?${qs.toString()}`,
  );
}

export async function getGatePass(passId: string): Promise<GatePass> {
  return apiFetch<GatePass>(
    `/api/v1/gate/passes/${encodeURIComponent(passId)}`,
  );
}

export async function createGatePass(input: CreateGatePassInput): Promise<GatePass> {
  return apiFetch<GatePass>('/api/v1/gate/passes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function checkInGatePass(passId: string, input: CheckInGatePassInput = {}): Promise<GatePass> {
  return apiFetch<GatePass>(
    `/api/v1/gate/passes/${encodeURIComponent(passId)}/check-in`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function assignDock(passId: string, input: AssignDockInput): Promise<GatePass> {
  return apiFetch<GatePass>(
    `/api/v1/gate/passes/${encodeURIComponent(passId)}/assign-dock`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function markDockArrived(passId: string, input: DockArrivedInput = {}): Promise<GatePass> {
  return apiFetch<GatePass>(
    `/api/v1/gate/passes/${encodeURIComponent(passId)}/dock-arrived`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function completeWork(passId: string, input: CompleteWorkInput = {}): Promise<GatePass> {
  return apiFetch<GatePass>(
    `/api/v1/gate/passes/${encodeURIComponent(passId)}/complete-work`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function checkOutGatePass(passId: string, input: CheckOutGatePassInput = {}): Promise<GatePass> {
  return apiFetch<GatePass>(
    `/api/v1/gate/passes/${encodeURIComponent(passId)}/check-out`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function cancelGatePass(passId: string, input: CancelGatePassInput): Promise<GatePass> {
  return apiFetch<GatePass>(
    `/api/v1/gate/passes/${encodeURIComponent(passId)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function listDockSlots(warehouseId: string): Promise<DockSlotOverview[]> {
  const qs = new URLSearchParams();
  qs.set('warehouseId', warehouseId);
  return apiFetch<DockSlotOverview[]>(
    `/api/v1/gate/docks?${qs.toString()}`,
  );
}

export async function getGateSummary(warehouseId?: string): Promise<GateSummary> {
  const qs = new URLSearchParams();
  if (warehouseId) qs.set('warehouseId', warehouseId);
  return apiFetch<GateSummary>(
    `/api/v1/gate/summary?${qs.toString()}`,
  );
}
