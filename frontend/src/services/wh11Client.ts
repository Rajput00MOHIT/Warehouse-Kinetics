import type {
  AssignShipmentInput,
  AssignShipmentPackagesInput,
  CancelDispatchLoadInput,
  CancelShipmentInput,
  ConfirmDispatchInput,
  ConfirmDispatchLoadInput,
  CreateDispatchLoadInput,
  CreateShipmentInput,
  DispatchException,
  DispatchExceptionListQuery,
  DispatchLoad,
  DispatchLoadListQuery,
  DispatchSummary,
  PaginationMeta,
  ReportDispatchExceptionInput,
  ResolveDispatchExceptionInput,
  Shipment,
  ShipmentListQuery,
  ShipmentVersionInput,
  UpdateShipmentMetadataInput,
  VerifyShipmentPackageLpnInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface DispatchOperatorOption {
  id: string;
  fullName: string;
  email: string;
}

export async function listShipments(
  query: Partial<ShipmentListQuery> = {},
): Promise<{ items: Shipment[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  if (query.orderId) qs.set('orderId', query.orderId);
  if (query.loadId) qs.set('loadId', query.loadId);
  if (query.assignedTo) qs.set('assignedTo', query.assignedTo);
  return apiFetch(`/api/v1/dispatch/shipments?${qs.toString()}`);
}

export async function getShipment(shipmentId: string): Promise<Shipment> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}`);
}

export async function getDispatchSummary(shipmentId: string): Promise<DispatchSummary> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/summary`);
}

export async function createShipment(input: CreateShipmentInput): Promise<Shipment> {
  return apiFetch('/api/v1/dispatch/shipments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateShipmentMetadata(
  shipmentId: string,
  input: UpdateShipmentMetadataInput,
): Promise<Shipment> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function assignShipment(
  shipmentId: string,
  input: AssignShipmentInput,
): Promise<Shipment> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function startShipmentLoading(
  shipmentId: string,
  input: ShipmentVersionInput,
): Promise<Shipment> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/start-loading`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function assignShipmentPackages(
  shipmentId: string,
  input: AssignShipmentPackagesInput,
): Promise<Shipment> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/packages`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function verifyShipmentPackageLpn(
  shipmentId: string,
  input: VerifyShipmentPackageLpnInput,
): Promise<Shipment> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/verify-lpn`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmDispatch(
  shipmentId: string,
  input: ConfirmDispatchInput,
): Promise<Shipment> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/confirm`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelShipment(
  shipmentId: string,
  input: CancelShipmentInput,
): Promise<Shipment> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listDispatchExceptions(
  query: Partial<DispatchExceptionListQuery> = {},
): Promise<{ items: DispatchException[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.shipmentId) qs.set('shipmentId', query.shipmentId);
  if (query.resolutionStatus) qs.set('resolutionStatus', query.resolutionStatus);
  return apiFetch(`/api/v1/dispatch/exceptions?${qs.toString()}`);
}

export async function reportDispatchException(
  shipmentId: string,
  input: ReportDispatchExceptionInput,
): Promise<DispatchException> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/report-exception`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function resolveDispatchException(
  exceptionId: string,
  input: ResolveDispatchExceptionInput,
): Promise<DispatchException> {
  return apiFetch(`/api/v1/dispatch/exceptions/${exceptionId}/resolve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listDispatchLoads(
  query: Partial<DispatchLoadListQuery> = {},
): Promise<{ items: DispatchLoad[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/dispatch/loads?${qs.toString()}`);
}

export async function getDispatchLoad(loadId: string): Promise<DispatchLoad> {
  return apiFetch(`/api/v1/dispatch/loads/${loadId}`);
}

export async function createDispatchLoad(input: CreateDispatchLoadInput): Promise<DispatchLoad> {
  return apiFetch('/api/v1/dispatch/loads', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmDispatchLoad(
  loadId: string,
  input: ConfirmDispatchLoadInput,
): Promise<DispatchLoad> {
  return apiFetch(`/api/v1/dispatch/loads/${loadId}/confirm`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelDispatchLoad(
  loadId: string,
  input: CancelDispatchLoadInput,
): Promise<DispatchLoad> {
  return apiFetch(`/api/v1/dispatch/loads/${loadId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listDispatchOperators(
  warehouseId: string,
): Promise<{ items: DispatchOperatorOption[] }> {
  const qs = new URLSearchParams({ warehouseId });
  return apiFetch(`/api/v1/dispatch/operators?${qs.toString()}`);
}
