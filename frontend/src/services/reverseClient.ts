import type {
  BookReversePickupInput,
  CancelReverseShipmentInput,
  ListReverseShipmentsQuery,
  PaginationMeta,
  PortalReverseShipment,
  RescheduleReversePickupInput,
  ReverseShipment,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface ReverseLabelResponse {
  format: string;
  payload: string;
  awb: string | null;
  reprintCount?: number;
}

export async function listReverseShipments(
  query: Partial<ListReverseShipmentsQuery> = {},
): Promise<{ items: ReverseShipment[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.pickupStatus) qs.set('pickupStatus', query.pickupStatus);
  if (query.arrivalStatus) qs.set('arrivalStatus', query.arrivalStatus);
  if (query.search) qs.set('search', query.search);
  return apiFetch<{ items: ReverseShipment[]; pagination: PaginationMeta }>(
    `/api/v1/reverse-shipments?${qs.toString()}`,
  );
}

export async function getRmaReverseShipment(
  rmaId: string,
): Promise<ReverseShipment | null> {
  return apiFetch<ReverseShipment | null>(`/api/v1/returns/${rmaId}/reverse-shipment`);
}

export async function bookReversePickup(
  rmaId: string,
  input: BookReversePickupInput,
): Promise<ReverseShipment> {
  return apiFetch<ReverseShipment>(`/api/v1/returns/${rmaId}/reverse-pickup`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getReverseShipmentLabel(
  reverseShipmentId: string,
): Promise<ReverseLabelResponse> {
  return apiFetch<ReverseLabelResponse>(
    `/api/v1/reverse-shipments/${reverseShipmentId}/label`,
  );
}

export async function syncReverseShipmentTracking(
  reverseShipmentId: string,
): Promise<ReverseShipment> {
  return apiFetch<ReverseShipment>(
    `/api/v1/reverse-shipments/${reverseShipmentId}/sync`,
    { method: 'POST' },
  );
}

export async function rescheduleReversePickup(
  reverseShipmentId: string,
  input: RescheduleReversePickupInput,
): Promise<ReverseShipment> {
  return apiFetch<ReverseShipment>(
    `/api/v1/reverse-shipments/${reverseShipmentId}/reschedule`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function linkReverseGatePass(
  reverseShipmentId: string,
  gatePassId: string,
): Promise<ReverseShipment> {
  return apiFetch<ReverseShipment>(
    `/api/v1/reverse-shipments/${reverseShipmentId}/link-gate-pass`,
    { method: 'POST', body: JSON.stringify({ gatePassId }) },
  );
}

export async function cancelReverseShipment(
  reverseShipmentId: string,
  input: CancelReverseShipmentInput,
): Promise<ReverseShipment> {
  return apiFetch<ReverseShipment>(
    `/api/v1/reverse-shipments/${reverseShipmentId}/cancel`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function getPortalReturnReverseShipment(
  rmaId: string,
  clientId?: string,
): Promise<PortalReverseShipment | null> {
  const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
  return apiFetch<PortalReverseShipment | null>(
    `/api/v1/portal/returns/${rmaId}/reverse-shipment${qs}`,
  );
}

export async function getPortalReturnReverseLabel(
  rmaId: string,
  clientId?: string,
): Promise<ReverseLabelResponse> {
  const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
  return apiFetch<ReverseLabelResponse>(
    `/api/v1/portal/returns/${rmaId}/reverse-shipment/label${qs}`,
  );
}
