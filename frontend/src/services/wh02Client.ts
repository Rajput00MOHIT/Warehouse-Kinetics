import type {
  AuditLog,
  Client,
  ClientContact,
  ClientContract,
  ClientListQuery,
  ClientStatusChangeInput,
  ClientWarehouseAllocation,
  ContractReasonInput,
  CreateClientAllocationInput,
  CreateClientContactInput,
  CreateClientContractInput,
  CreateClientInput,
  CreateRateCardRuleInput,
  PaginationMeta,
  RateCardRule,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listClients(
  query: Partial<ClientListQuery> = {},
): Promise<{ items: Client[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.search) qs.set('search', query.search);
  if (query.status) qs.set('status', query.status);
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.allocatedToMyWarehouses !== undefined) {
    qs.set('allocatedToMyWarehouses', String(query.allocatedToMyWarehouses));
  }
  return apiFetch(`/api/v1/clients?${qs.toString()}`);
}

export async function getClient(clientId: string): Promise<Client> {
  return apiFetch(`/api/v1/clients/${clientId}`);
}

export async function createClient(input: CreateClientInput): Promise<Client> {
  return apiFetch('/api/v1/clients', { method: 'POST', body: JSON.stringify(input) });
}

export async function changeClientStatus(
  clientId: string,
  input: ClientStatusChangeInput,
): Promise<Client> {
  return apiFetch(`/api/v1/clients/${clientId}/status`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listClientContacts(
  clientId: string,
): Promise<{ items: ClientContact[]; pagination: PaginationMeta }> {
  return apiFetch(`/api/v1/clients/${clientId}/contacts`);
}

export async function addClientContact(
  clientId: string,
  input: CreateClientContactInput,
): Promise<ClientContact> {
  return apiFetch(`/api/v1/clients/${clientId}/contacts`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listClientAllocations(
  clientId: string,
): Promise<{ items: ClientWarehouseAllocation[]; pagination: PaginationMeta }> {
  return apiFetch(`/api/v1/clients/${clientId}/allocations`);
}

export async function allocateClientWarehouse(
  clientId: string,
  input: CreateClientAllocationInput,
): Promise<ClientWarehouseAllocation> {
  return apiFetch(`/api/v1/clients/${clientId}/allocations`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listClientContracts(
  clientId: string,
): Promise<{ items: ClientContract[]; pagination: PaginationMeta }> {
  return apiFetch(`/api/v1/clients/${clientId}/contracts`);
}

export async function createClientContract(
  clientId: string,
  input: CreateClientContractInput,
): Promise<ClientContract> {
  return apiFetch(`/api/v1/clients/${clientId}/contracts`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function addContractRateRule(
  clientId: string,
  contractId: string,
  input: CreateRateCardRuleInput,
): Promise<RateCardRule> {
  return apiFetch(`/api/v1/clients/${clientId}/contracts/${contractId}/rules`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function submitClientContract(
  clientId: string,
  contractId: string,
): Promise<ClientContract> {
  return apiFetch(`/api/v1/clients/${clientId}/contracts/${contractId}/submit`, {
    method: 'POST',
  });
}

export async function approveClientContract(
  clientId: string,
  contractId: string,
): Promise<ClientContract> {
  return apiFetch(`/api/v1/clients/${clientId}/contracts/${contractId}/approve`, {
    method: 'POST',
  });
}

export async function terminateClientContract(
  clientId: string,
  contractId: string,
  input: ContractReasonInput,
): Promise<ClientContract> {
  return apiFetch(`/api/v1/clients/${clientId}/contracts/${contractId}/terminate`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listClientAuditLogs(
  clientId: string,
): Promise<{ items: AuditLog[]; pagination: PaginationMeta }> {
  return apiFetch(`/api/v1/clients/${clientId}/audit-logs`);
}

export async function getClientReadiness(
  clientId: string,
): Promise<import('@ops/contracts').ClientReadinessReport> {
  return apiFetch(`/api/v1/clients/${clientId}/readiness`);
}

export async function deactivateClientAllocation(
  clientId: string,
  warehouseId: string,
  reason: string,
): Promise<ClientWarehouseAllocation> {
  return apiFetch(`/api/v1/clients/${clientId}/allocations/${warehouseId}/deactivate`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function amendClientContract(
  clientId: string,
  contractId: string,
  input: import('@ops/contracts').AmendContractInput,
): Promise<ClientContract> {
  return apiFetch(`/api/v1/clients/${clientId}/contracts/${contractId}/amend`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
