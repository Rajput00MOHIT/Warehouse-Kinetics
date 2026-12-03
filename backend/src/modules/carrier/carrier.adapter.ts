import type {
  CarrierProviderCode,
  CarrierRateQuote,
  CarrierTrackingStatus,
  ReversePickupStatus,
} from '@ops/contracts';

export interface CarrierCredentials {
  apiEmail?: string | undefined;
  apiTokenOrKey?: string | undefined;
}

export interface CarrierBookRequest {
  shipmentId: string;
  shipmentNumber: string;
  serviceCode: string;
  environment: 'sandbox' | 'production';
  credentials: CarrierCredentials;
  consigneeName: string;
  consigneePhone?: string | null;
  consigneeEmail?: string | null;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  packageCount: number;
  weightKg: number;
}

export interface CarrierBookResponse {
  executionMode: 'sandbox_fixture' | 'live_api';
  carrierOrderRef: string;
  carrierShipmentRef: string;
  awbTrackingNumber: string;
  quotedRate: number;
  currency: string;
  labelFormat: 'svg' | 'pdf' | 'zpl';
  labelPayload: string;
  labelUrl?: string | null;
  rawResponse: Record<string, unknown>;
}

export interface CarrierRateRequest {
  environment: 'sandbox' | 'production';
  credentials: CarrierCredentials;
  pickupPostalCode: string;
  deliveryPostalCode: string;
  weightKg: number;
}

export interface CarrierNormalizedEvent {
  providerEventId: string;
  canonicalStatus: CarrierTrackingStatus;
  rawStatus: string;
  locationText: string | null;
  description: string | null;
  eventTimestamp: string;
  rawPayload: Record<string, unknown>;
}

export interface CarrierReversePickupRequest {
  reverseShipmentId: string;
  reverseShipmentNumber: string;
  rmaNumber: string;
  serviceCode: string;
  environment: 'sandbox' | 'production';
  credentials: CarrierCredentials;
  pickupContactName: string;
  pickupContactPhone?: string | null;
  pickupAddressLine1: string;
  pickupCity: string;
  pickupState: string;
  pickupPostalCode: string;
  pickupCountry: string;
  returnWarehouseName: string;
  returnCity: string;
  returnState: string;
  returnPostalCode: string;
  returnCountry: string;
  packageCount: number;
  weightKg: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  scheduledPickupDate?: string | null;
}

export interface CarrierAdapter {
  readonly providerCode: CarrierProviderCode;
  readonly supportsReversePickup: boolean;
  getRates(req: CarrierRateRequest): Promise<CarrierRateQuote[]>;
  createShipment(req: CarrierBookRequest): Promise<CarrierBookResponse>;
  createReversePickup?(req: CarrierReversePickupRequest): Promise<CarrierBookResponse>;
  getTracking(params: {
    awbTrackingNumber: string;
    environment: 'sandbox' | 'production';
    credentials: CarrierCredentials;
  }): Promise<CarrierNormalizedEvent[]>;
  cancelShipment(params: {
    carrierOrderRef: string;
    awbTrackingNumber: string | null;
    environment: 'sandbox' | 'production';
    credentials: CarrierCredentials;
  }): Promise<{ cancelled: boolean; rawResponse: Record<string, unknown> }>;
  parseWebhook(params: {
    rawBody: string;
    payload: Record<string, unknown>;
  }): CarrierNormalizedEvent[];
}

const STATUS_RANK: Record<CarrierTrackingStatus, number> = {
  shipment_created: 1,
  picked_up: 2,
  in_transit: 3,
  arrived_at_facility: 4,
  out_for_delivery: 5,
  delivery_attempted: 6,
  delivery_exception: 6,
  delivered: 10,
  returned_to_origin: 10,
  cancelled: 10,
};

export function isTerminalCarrierStatus(status: CarrierTrackingStatus): boolean {
  return status === 'delivered' || status === 'returned_to_origin' || status === 'cancelled';
}

export function shouldAdvanceCarrierStatus(
  currentStatus: CarrierTrackingStatus,
  incomingStatus: CarrierTrackingStatus,
  latestEventTs: string | null,
  incomingEventTs: string,
): boolean {
  if (isTerminalCarrierStatus(currentStatus)) {
    return false;
  }
  if (isTerminalCarrierStatus(incomingStatus)) {
    return true;
  }
  const currentRank = STATUS_RANK[currentStatus] ?? 0;
  const incomingRank = STATUS_RANK[incomingStatus] ?? 0;
  if (incomingRank > currentRank) {
    return true;
  }
  if (incomingRank === currentRank && latestEventTs) {
    return new Date(incomingEventTs).getTime() >= new Date(latestEventTs).getTime();
  }
  return false;
}

const REVERSE_STATUS_RANK: Record<ReversePickupStatus, number> = {
  pending: 0,
  pickup_requested: 1,
  pickup_scheduled: 2,
  pickup_assigned: 3,
  pickup_failed: 3,
  picked_up: 4,
  in_transit: 5,
  arrived_at_facility: 6,
  out_for_delivery: 7,
  delivery_failed: 8,
  delivered_to_warehouse: 10,
  returned_to_origin: 10,
  cancelled: 10,
};

export function isTerminalReverseStatus(status: ReversePickupStatus): boolean {
  return (
    status === 'delivered_to_warehouse' ||
    status === 'returned_to_origin' ||
    status === 'cancelled'
  );
}

export function mapRawToReverseStatus(rawStatus: string): ReversePickupStatus {
  const s = rawStatus.trim().toUpperCase().replace(/\s+/g, '_');
  if (['NEW', 'PICKUP_REQUESTED', 'AWB_ASSIGNED', 'LABEL_GENERATED'].includes(s)) {
    return 'pickup_requested';
  }
  if (['PICKUP_SCHEDULED', 'SCHEDULED'].includes(s)) return 'pickup_scheduled';
  if (['PICKUP_ASSIGNED', 'OUT_FOR_PICKUP'].includes(s)) return 'pickup_assigned';
  if (['PICKUP_FAILED', 'PICKUP_EXCEPTION'].includes(s)) return 'pickup_failed';
  if (['PICKED_UP', 'SHIPPED'].includes(s)) return 'picked_up';
  if (['IN_TRANSIT', 'DISPATCHED'].includes(s)) return 'in_transit';
  if (['REACHED_AT_DESTINATION_HUB', 'ARRIVED_AT_FACILITY', 'HUB_ARRIVAL'].includes(s)) {
    return 'arrived_at_facility';
  }
  if (['OUT_FOR_DELIVERY'].includes(s)) return 'out_for_delivery';
  if (['DELIVERED', 'DELIVERED_TO_WAREHOUSE'].includes(s)) return 'delivered_to_warehouse';
  if (['UNDELIVERED', 'DELIVERY_FAILED', 'DELIVERY_ATTEMPTED'].includes(s)) {
    return 'delivery_failed';
  }
  if (s.startsWith('RTO') || s === 'RETURNED_TO_ORIGIN') return 'returned_to_origin';
  if (['CANCELED', 'CANCELLED', 'VOID'].includes(s)) return 'cancelled';
  return 'in_transit';
}

export function shouldAdvanceReverseStatus(
  currentStatus: ReversePickupStatus,
  incomingStatus: ReversePickupStatus,
  latestEventTs: string | null,
  incomingEventTs: string,
): boolean {
  if (isTerminalReverseStatus(currentStatus)) {
    return false;
  }
  if (isTerminalReverseStatus(incomingStatus)) {
    return true;
  }
  // Allow rescheduling a failed pickup back to pickup_scheduled
  if (currentStatus === 'pickup_failed' && incomingStatus === 'pickup_scheduled') {
    return true;
  }
  const currentRank = REVERSE_STATUS_RANK[currentStatus] ?? 0;
  const incomingRank = REVERSE_STATUS_RANK[incomingStatus] ?? 0;
  if (incomingRank > currentRank) {
    return true;
  }
  if (incomingRank === currentRank && latestEventTs) {
    return new Date(incomingEventTs).getTime() >= new Date(latestEventTs).getTime();
  }
  return false;
}
