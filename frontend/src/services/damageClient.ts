import type {
  AddDamageEvidenceInput,
  ApproveDispositionInput,
  DamageEvidence,
  DamageIncident,
  DamageSummary,
  ExecuteDispositionInput,
  InspectDamageInput,
  ListDamageIncidentsQuery,
  PaginationMeta,
  ReportDamageInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function getDamageSummary(warehouseId?: string): Promise<DamageSummary> {
  const qs = warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : '';
  return apiFetch<DamageSummary>(`/api/v1/damage/summary${qs}`);
}

export async function listDamageIncidents(
  query: Partial<ListDamageIncidentsQuery> = {},
): Promise<{ items: DamageIncident[]; pagination?: PaginationMeta }> {
  const qs = new URLSearchParams();
  if (query.page) qs.set('page', String(query.page));
  if (query.pageSize) qs.set('pageSize', String(query.pageSize));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.status) qs.set('status', query.status);
  if (query.damageCategory) qs.set('damageCategory', query.damageCategory);
  if (query.damageSeverity) qs.set('damageSeverity', query.damageSeverity);
  if (query.search) qs.set('search', query.search);

  const res = await apiFetch<DamageIncident[] | { items: DamageIncident[]; pagination: PaginationMeta }>(
    `/api/v1/damage/incidents?${qs.toString()}`,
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

export async function getDamageIncident(id: string): Promise<DamageIncident> {
  return apiFetch<DamageIncident>(`/api/v1/damage/incidents/${encodeURIComponent(id)}`);
}

export async function reportDamageIncident(input: ReportDamageInput): Promise<DamageIncident> {
  return apiFetch<DamageIncident>('/api/v1/damage/incidents', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function inspectDamageIncident(
  id: string,
  input: InspectDamageInput,
): Promise<DamageIncident> {
  return apiFetch<DamageIncident>(`/api/v1/damage/incidents/${encodeURIComponent(id)}/inspect`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function approveDamageDisposition(
  id: string,
  input: ApproveDispositionInput,
): Promise<DamageIncident> {
  return apiFetch<DamageIncident>(`/api/v1/damage/incidents/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function executeDamageDisposition(
  id: string,
  input: ExecuteDispositionInput,
): Promise<DamageIncident> {
  return apiFetch<DamageIncident>(`/api/v1/damage/incidents/${encodeURIComponent(id)}/execute`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelDamageIncident(
  id: string,
  notes: string,
  version: number,
): Promise<DamageIncident> {
  return apiFetch<DamageIncident>(`/api/v1/damage/incidents/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ notes, version }),
  });
}

export async function addDamageEvidence(
  id: string,
  input: AddDamageEvidenceInput,
): Promise<DamageEvidence> {
  return apiFetch<DamageEvidence>(`/api/v1/damage/incidents/${encodeURIComponent(id)}/evidence`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
