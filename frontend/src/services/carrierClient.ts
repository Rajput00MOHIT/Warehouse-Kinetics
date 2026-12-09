import type {
  BookCarrierShipmentInput,
  CarrierAccount,
  CarrierBooking,
  CarrierRateQuote,
  CreateCarrierAccountInput,
  ListCarrierBookingsQuery,
  PaginationMeta,
  UpdateCarrierAccountInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface CarrierLabelResponse {
  format: string;
  payload: string;
  awb: string | null;
}

export async function listCarrierAccounts(warehouseId?: string): Promise<CarrierAccount[]> {
  const qs = new URLSearchParams();
  if (warehouseId) qs.set('warehouseId', warehouseId);
  const query = qs.toString();
  const res = await apiFetch<{ items: CarrierAccount[] }>(
    `/api/v1/carriers/accounts${query ? `?${query}` : ''}`,
  );
  return res.items;
}

export async function createCarrierAccount(
  input: CreateCarrierAccountInput,
): Promise<CarrierAccount> {
  return apiFetch<CarrierAccount>('/api/v1/carriers/accounts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateCarrierAccount(
  accountId: string,
  input: UpdateCarrierAccountInput,
): Promise<CarrierAccount> {
  return apiFetch<CarrierAccount>(`/api/v1/carriers/accounts/${accountId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function listCarrierBookings(
  query: Partial<ListCarrierBookingsQuery> = {},
): Promise<{ items: CarrierBooking[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.bookingStatus) qs.set('bookingStatus', query.bookingStatus);
  if (query.trackingStatus) qs.set('trackingStatus', query.trackingStatus);
  if (query.search) qs.set('search', query.search);
  return apiFetch<{ items: CarrierBooking[]; pagination: PaginationMeta }>(
    `/api/v1/carriers/bookings?${qs.toString()}`,
  );
}

export async function getShipmentCarrierBooking(
  shipmentId: string,
): Promise<CarrierBooking | null> {
  return apiFetch<CarrierBooking | null>(`/api/v1/carriers/shipments/${shipmentId}/booking`);
}

export async function getCarrierRateQuotes(
  shipmentId: string,
  carrierAccountId: string,
  weightKg = 1.5,
): Promise<CarrierRateQuote[]> {
  const qs = new URLSearchParams({
    carrierAccountId,
    weightKg: String(weightKg),
  });
  const res = await apiFetch<{ items: CarrierRateQuote[] }>(
    `/api/v1/carriers/shipments/${shipmentId}/rates?${qs.toString()}`,
  );
  return res.items;
}

export async function rateShopCarrierShipment(
  shipmentId: string,
  weightKg = 1.5,
): Promise<Array<CarrierRateQuote & { carrierAccountId: string; accountLabel: string }>> {
  const res = await apiFetch<{
    items: Array<CarrierRateQuote & { carrierAccountId: string; accountLabel: string }>;
  }>(`/api/v1/carriers/shipments/${shipmentId}/rate-shop`, {
    method: 'POST',
    body: JSON.stringify({ weightKg }),
  });
  return res.items;
}

export async function bookCarrierShipment(
  shipmentId: string,
  input: BookCarrierShipmentInput,
): Promise<CarrierBooking> {
  return apiFetch<CarrierBooking>(`/api/v1/carriers/shipments/${shipmentId}/book`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getCarrierBookingLabel(
  bookingId: string,
): Promise<CarrierLabelResponse> {
  return apiFetch<CarrierLabelResponse>(`/api/v1/carriers/bookings/${bookingId}/label`);
}

export async function syncCarrierBookingTracking(
  bookingId: string,
): Promise<CarrierBooking> {
  return apiFetch<CarrierBooking>(
    `/api/v1/carriers/bookings/${bookingId}/sync`,
    { method: 'POST' },
  );
}

export async function cancelCarrierBooking(bookingId: string): Promise<CarrierBooking> {
  return apiFetch<CarrierBooking>(`/api/v1/carriers/bookings/${bookingId}/cancel`, {
    method: 'POST',
  });
}
