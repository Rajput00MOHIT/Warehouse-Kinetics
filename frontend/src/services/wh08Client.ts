import type {
  AllocateOrderResult,
  ApproveShelfLifeOverrideInput,
  CancelOutboundOrderInput,
  CreateOutboundOrderInput,
  OrderAllocation,
  OrderVersionInput,
  OutboundOrder,
  OutboundOrderLine,
  OutboundOrderListQuery,
  PaginationMeta,
  RequestShelfLifeOverrideInput,
  ReservationEvent,
  ReservationEventListQuery,
  UpdateOutboundOrderInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface OutboundOrderDetail {
  order: OutboundOrder;
  lines: OutboundOrderLine[];
  allocations: OrderAllocation[];
}

export async function listOrders(
  query: Partial<OutboundOrderListQuery> = {},
): Promise<{ items: OutboundOrder[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.status) qs.set('status', query.status);
  if (query.priority) qs.set('priority', query.priority);
  if (query.search) qs.set('search', query.search);
  return apiFetch(`/api/v1/orders?${qs.toString()}`);
}

export async function createOrder(
  input: CreateOutboundOrderInput,
): Promise<{ order: OutboundOrder; lines: OutboundOrderLine[] }> {
  return apiFetch('/api/v1/orders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getOrderDetail(orderId: string): Promise<OutboundOrderDetail> {
  return apiFetch(`/api/v1/orders/${orderId}`);
}

export async function updateOrder(
  orderId: string,
  input: UpdateOutboundOrderInput,
): Promise<{ order: OutboundOrder; lines: OutboundOrderLine[] }> {
  return apiFetch(`/api/v1/orders/${orderId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function confirmOrder(
  orderId: string,
  input: OrderVersionInput,
): Promise<OutboundOrder> {
  return apiFetch(`/api/v1/orders/${orderId}/confirm`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function allocateOrder(
  orderId: string,
  input: OrderVersionInput,
): Promise<AllocateOrderResult> {
  return apiFetch(`/api/v1/orders/${orderId}/allocate`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function unallocateOrder(
  orderId: string,
  input: OrderVersionInput,
): Promise<OutboundOrderDetail> {
  return apiFetch(`/api/v1/orders/${orderId}/unallocate`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function releaseOrderToPicking(
  orderId: string,
  input: OrderVersionInput,
): Promise<OutboundOrderDetail> {
  return apiFetch(`/api/v1/orders/${orderId}/release-to-picking`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelOrder(
  orderId: string,
  input: CancelOutboundOrderInput,
): Promise<OutboundOrder> {
  return apiFetch(`/api/v1/orders/${orderId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function requestShelfLifeOverride(
  orderId: string,
  lineId: string,
  input: RequestShelfLifeOverrideInput,
): Promise<OutboundOrderLine> {
  return apiFetch(`/api/v1/orders/${orderId}/lines/${lineId}/shelf-life-override/request`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function approveShelfLifeOverride(
  orderId: string,
  lineId: string,
  input: ApproveShelfLifeOverrideInput,
): Promise<OutboundOrderLine> {
  return apiFetch(`/api/v1/orders/${orderId}/lines/${lineId}/shelf-life-override/approve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listReservationEvents(
  query: Partial<ReservationEventListQuery> = {},
): Promise<{ items: ReservationEvent[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.orderId) qs.set('orderId', query.orderId);
  if (query.balanceId) qs.set('balanceId', query.balanceId);
  return apiFetch(`/api/v1/orders/reservation-events?${qs.toString()}`);
}
