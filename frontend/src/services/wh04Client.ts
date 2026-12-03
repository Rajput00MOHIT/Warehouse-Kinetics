import type {
  CancelInboundInput,
  CancelReceiptInput,
  CheckInInboundInput,
  CloseShortInboundInput,
  CompleteReceiptInput,
  CreateInboundOrderInput,
  InboundLine,
  InboundLineInput,
  InboundListQuery,
  InboundOrder,
  InboundOrderDetail,
  PaginationMeta,
  Receipt,
  ReceiptDetail,
  ReceiptDiscrepancy,
  ReceiptLine,
  ReceiptListQuery,
  RecordReceiptLineInput,
  ResolveDiscrepancyInput,
  StartReceiptInput,
  UpdateInboundOrderInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listInboundOrders(
  query: Partial<InboundListQuery> = {},
): Promise<{ items: InboundOrder[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/inbound?${qs.toString()}`);
}

export async function getInboundOrderDetail(inboundId: string): Promise<InboundOrderDetail> {
  return apiFetch(`/api/v1/inbound/${inboundId}`);
}

export async function createInboundOrder(
  input: CreateInboundOrderInput,
): Promise<InboundOrderDetail> {
  return apiFetch('/api/v1/inbound', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateInboundOrder(
  inboundId: string,
  input: UpdateInboundOrderInput,
): Promise<InboundOrder> {
  return apiFetch(`/api/v1/inbound/${inboundId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function addInboundLine(
  inboundId: string,
  input: InboundLineInput,
): Promise<InboundLine> {
  return apiFetch(`/api/v1/inbound/${inboundId}/lines`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function releaseInboundOrder(
  inboundId: string,
  version: number,
): Promise<InboundOrder> {
  return apiFetch(`/api/v1/inbound/${inboundId}/release`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export async function checkInInbound(
  inboundId: string,
  input: CheckInInboundInput,
): Promise<InboundOrder> {
  return apiFetch(`/api/v1/inbound/${inboundId}/check-in`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function closeShortInbound(
  inboundId: string,
  input: CloseShortInboundInput,
): Promise<InboundOrder> {
  return apiFetch(`/api/v1/inbound/${inboundId}/close-short`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function completeInboundOrder(
  inboundId: string,
  version: number,
): Promise<InboundOrder> {
  return apiFetch(`/api/v1/inbound/${inboundId}/complete`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export async function cancelInbound(
  inboundId: string,
  input: CancelInboundInput,
): Promise<InboundOrder> {
  return apiFetch(`/api/v1/inbound/${inboundId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listReceipts(
  query: Partial<ReceiptListQuery> = {},
): Promise<{ items: Receipt[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.inboundOrderId) qs.set('inboundOrderId', query.inboundOrderId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/receipts?${qs.toString()}`);
}

export async function getReceiptDetail(receiptId: string): Promise<ReceiptDetail> {
  return apiFetch(`/api/v1/receipts/${receiptId}`);
}

export async function startReceivingSession(input: StartReceiptInput): Promise<Receipt> {
  return apiFetch('/api/v1/receipts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function recordReceiptLine(
  receiptId: string,
  input: RecordReceiptLineInput,
): Promise<ReceiptLine> {
  return apiFetch(`/api/v1/receipts/${receiptId}/lines`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function submitReceiptForApproval(
  receiptId: string,
  version: number,
): Promise<Receipt> {
  return apiFetch(`/api/v1/receipts/${receiptId}/submit`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export async function resolveDiscrepancy(
  receiptId: string,
  discrepancyId: string,
  input: ResolveDiscrepancyInput,
): Promise<ReceiptDiscrepancy> {
  return apiFetch(`/api/v1/receipts/${receiptId}/discrepancies/${discrepancyId}/resolve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function completeReceipt(
  receiptId: string,
  input: CompleteReceiptInput,
): Promise<Receipt> {
  return apiFetch(`/api/v1/receipts/${receiptId}/complete`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelReceipt(
  receiptId: string,
  input: CancelReceiptInput,
): Promise<Receipt> {
  return apiFetch(`/api/v1/receipts/${receiptId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
