import type {
  AddPalletItemInput,
  ContainerStatus,
  CreateInboundContainerInput,
  CreateInboundPalletInput,
  CreateQcInspectionInput,
  DecideQcInspectionInput,
  InboundContainer,
  InboundOpsOverview,
  InboundPallet,
  InboundQcInspection,
  PalletStatus,
  ReopenPalletInput,
  UpdateContainerStatusInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function getInboundOpsOverview(warehouseId: string): Promise<InboundOpsOverview> {
  return apiFetch(`/api/v1/inbound-ops/overview?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export async function listInboundContainers(
  warehouseId: string,
  status?: ContainerStatus,
): Promise<InboundContainer[]> {
  const qs = new URLSearchParams({ warehouseId });
  if (status) qs.set('status', status);
  return apiFetch(`/api/v1/inbound-ops/containers?${qs.toString()}`);
}

export async function createInboundContainer(
  input: CreateInboundContainerInput,
): Promise<InboundContainer> {
  return apiFetch('/api/v1/inbound-ops/containers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateInboundContainerStatus(
  containerId: string,
  input: UpdateContainerStatusInput,
): Promise<InboundContainer> {
  return apiFetch(`/api/v1/inbound-ops/containers/${containerId}/status`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function listInboundPallets(
  warehouseId: string,
  status?: PalletStatus,
): Promise<InboundPallet[]> {
  const qs = new URLSearchParams({ warehouseId });
  if (status) qs.set('status', status);
  return apiFetch(`/api/v1/inbound-ops/pallets?${qs.toString()}`);
}

export async function createInboundPallet(
  input: CreateInboundPalletInput,
): Promise<InboundPallet> {
  return apiFetch('/api/v1/inbound-ops/pallets', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function addInboundPalletItem(
  palletId: string,
  input: AddPalletItemInput,
): Promise<InboundPallet> {
  return apiFetch(`/api/v1/inbound-ops/pallets/${palletId}/items`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function closeInboundPallet(
  palletId: string,
  expectedVersion?: number,
): Promise<InboundPallet> {
  return apiFetch(`/api/v1/inbound-ops/pallets/${palletId}/close`, {
    method: 'POST',
    body: JSON.stringify({ expectedVersion }),
  });
}

export async function reopenInboundPallet(
  palletId: string,
  input: ReopenPalletInput,
): Promise<InboundPallet> {
  return apiFetch(`/api/v1/inbound-ops/pallets/${palletId}/reopen`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listQcInspections(
  warehouseId: string,
  status?: InboundQcInspection['status'],
): Promise<InboundQcInspection[]> {
  const qs = new URLSearchParams({ warehouseId });
  if (status) qs.set('status', status);
  return apiFetch(`/api/v1/inbound-ops/qc?${qs.toString()}`);
}

export async function createQcInspection(
  input: CreateQcInspectionInput,
): Promise<InboundQcInspection> {
  return apiFetch('/api/v1/inbound-ops/qc', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function decideQcInspection(
  inspectionId: string,
  input: DecideQcInspectionInput,
): Promise<InboundQcInspection> {
  return apiFetch(`/api/v1/inbound-ops/qc/${inspectionId}/decide`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
