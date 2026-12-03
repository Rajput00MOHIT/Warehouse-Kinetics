import type {
  CancelRmaInput,
  CreateRmaInput,
  DispositionInspectionInput,
  InspectRmaLineInput,
  ListReturnExceptionsQuery,
  ListRmasQuery,
  PaginationMeta,
  ReceiveRmaLineInput,
  ReportReturnExceptionInput,
  ResolveReturnExceptionInput,
  ReturnException,
  ReturnOperator,
  RmaRequest,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listRmas(
  query: Partial<ListRmasQuery> = {},
): Promise<{ items: RmaRequest[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.status) qs.set('status', query.status);
  if (query.returnType) qs.set('returnType', query.returnType);
  if (query.search) qs.set('search', query.search);
  return apiFetch(`/api/v1/returns/rmas?${qs.toString()}`);
}

export async function getRma(rmaId: string): Promise<RmaRequest> {
  return apiFetch(`/api/v1/returns/rmas/${rmaId}`);
}

export async function createRma(input: CreateRmaInput): Promise<RmaRequest> {
  return apiFetch('/api/v1/returns/rmas', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelRma(rmaId: string, input: CancelRmaInput): Promise<RmaRequest> {
  return apiFetch(`/api/v1/returns/rmas/${rmaId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function receiveRmaLine(
  rmaId: string,
  input: ReceiveRmaLineInput,
): Promise<RmaRequest> {
  return apiFetch(`/api/v1/returns/rmas/${rmaId}/receive`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function inspectRmaLine(
  rmaId: string,
  input: InspectRmaLineInput,
): Promise<RmaRequest> {
  return apiFetch(`/api/v1/returns/rmas/${rmaId}/inspect`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function dispositionInspection(
  inspectionId: string,
  input: DispositionInspectionInput,
): Promise<RmaRequest> {
  return apiFetch(`/api/v1/returns/inspections/${inspectionId}/disposition`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listReturnExceptions(
  query: Partial<ListReturnExceptionsQuery> = {},
): Promise<{ items: ReturnException[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.rmaId) qs.set('rmaId', query.rmaId);
  if (query.resolutionStatus) qs.set('resolutionStatus', query.resolutionStatus);
  return apiFetch(`/api/v1/returns/exceptions?${qs.toString()}`);
}

export async function reportReturnException(
  rmaId: string,
  input: ReportReturnExceptionInput,
): Promise<RmaRequest> {
  return apiFetch(`/api/v1/returns/rmas/${rmaId}/report-exception`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function resolveReturnException(
  exceptionId: string,
  input: ResolveReturnExceptionInput,
): Promise<RmaRequest> {
  return apiFetch(`/api/v1/returns/exceptions/${exceptionId}/resolve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listReturnOperators(warehouseId: string): Promise<ReturnOperator[]> {
  return apiFetch(`/api/v1/returns/operators?warehouseId=${encodeURIComponent(warehouseId)}`);
}
