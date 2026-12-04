import { createHash } from 'node:crypto';
import {
  generateCode128Svg,
  type CarrierRateQuote,
  type CarrierTrackingStatus,
} from '@ops/contracts';
import type {
  CarrierAdapter,
  CarrierBookRequest,
  CarrierBookResponse,
  CarrierCredentials,
  CarrierNormalizedEvent,
  CarrierRateRequest,
  CarrierReversePickupRequest,
} from './carrier.adapter.js';

export function mapShiprocketStatus(rawStatus: string): CarrierTrackingStatus {
  const s = rawStatus.trim().toUpperCase().replace(/\s+/g, '_');
  if (['NEW', 'AWB_ASSIGNED', 'LABEL_GENERATED', 'MANIFESTED', 'PICKUP_SCHEDULED'].includes(s)) {
    return 'shipment_created';
  }
  if (['PICKED_UP', 'SHIPPED'].includes(s)) return 'picked_up';
  if (['IN_TRANSIT', 'DISPATCHED'].includes(s)) return 'in_transit';
  if (['REACHED_AT_DESTINATION_HUB', 'ARRIVED_AT_FACILITY', 'HUB_ARRIVAL'].includes(s)) {
    return 'arrived_at_facility';
  }
  if (['OUT_FOR_DELIVERY'].includes(s)) return 'out_for_delivery';
  if (['DELIVERED'].includes(s)) return 'delivered';
  if (['UNDELIVERED', 'DELIVERY_ATTEMPTED'].includes(s)) return 'delivery_attempted';
  if (['EXCEPTION', 'DAMAGED', 'LOST', 'DELAYED'].includes(s)) return 'delivery_exception';
  if (s.startsWith('RTO') || s === 'RETURNED_TO_ORIGIN') return 'returned_to_origin';
  if (['CANCELED', 'CANCELLED', 'VOID'].includes(s)) return 'cancelled';
  return 'in_transit';
}

function escapeXml(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildShippingLabelSvg(params: {
  shipmentNumber: string;
  awb: string;
  serviceCode: string;
  consigneeName: string;
  city: string;
  postalCode: string;
}): string {
  const barcode = generateCode128Svg(params.awb, { height: 54, barWidth: 1.5, includeText: false });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="240" viewBox="0 0 384 240">
  <rect width="384" height="240" fill="#ffffff" stroke="#0f172a" stroke-width="2"/>
  <text x="16" y="26" font-family="Helvetica, Arial, sans-serif" font-size="14" font-weight="bold" fill="#0f172a">SHIPROCKET EXPRESS (${escapeXml(params.serviceCode)})</text>
  <line x1="16" y1="36" x2="368" y2="36" stroke="#cbd5e1" stroke-width="1"/>
  <text x="16" y="56" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#475569">SHIP TO: ${escapeXml(params.consigneeName)}</text>
  <text x="16" y="74" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#475569">${escapeXml(params.city)} - ${escapeXml(params.postalCode)}</text>
  <text x="16" y="96" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#0f172a">WMS Ref: ${escapeXml(params.shipmentNumber)}</text>
  <g transform="translate(62, 112)">${barcode}</g>
  <text x="192" y="196" text-anchor="middle" font-family="monospace" font-size="13" font-weight="bold" fill="#0f172a">AWB: ${escapeXml(params.awb)}</text>
</svg>`;
}

function buildReverseLabelSvg(params: {
  reverseShipmentNumber: string;
  rmaNumber: string;
  awb: string;
  serviceCode: string;
  pickupCity: string;
  returnWarehouseName: string;
  returnPostalCode: string;
}): string {
  const barcode = generateCode128Svg(params.awb, { height: 54, barWidth: 1.5, includeText: false });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="250" viewBox="0 0 384 250">
  <rect width="384" height="250" fill="#ffffff" stroke="#0f172a" stroke-width="2"/>
  <rect x="0" y="0" width="384" height="32" fill="#0f172a"/>
  <text x="16" y="21" font-family="Helvetica, Arial, sans-serif" font-size="13" font-weight="bold" fill="#ffffff">REVERSE RETURN · SHIPROCKET (${escapeXml(params.serviceCode)})</text>
  <text x="16" y="52" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#475569">PICKUP FROM: ${escapeXml(params.pickupCity)}</text>
  <text x="16" y="70" font-family="Helvetica, Arial, sans-serif" font-size="11" font-weight="bold" fill="#0f172a">RETURN TO: ${escapeXml(params.returnWarehouseName)} (${escapeXml(params.returnPostalCode)})</text>
  <text x="16" y="90" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#0f172a">RMA: ${escapeXml(params.rmaNumber)}  |  Ref: ${escapeXml(params.reverseShipmentNumber)}</text>
  <g transform="translate(62, 108)">${barcode}</g>
  <text x="192" y="198" text-anchor="middle" font-family="monospace" font-size="13" font-weight="bold" fill="#0f172a">AWB: ${escapeXml(params.awb)}</text>
</svg>`;
}

export class ShiprocketAdapter implements CarrierAdapter {
  public readonly providerCode = 'shiprocket' as const;
  public readonly supportsReversePickup = true;

  public async getRates(req: CarrierRateRequest): Promise<CarrierRateQuote[]> {
    const baseRate = Math.max(45, Math.round(req.weightKg * 42 * 100) / 100);
    return [
      {
        providerCode: 'shiprocket',
        serviceCode: 'SR_SURFACE',
        serviceName: 'Shiprocket Surface Standard',
        estimatedDays: 4,
        quotedRate: baseRate,
        currency: 'INR',
        mode: req.environment === 'production' && req.credentials.apiTokenOrKey ? 'live_api' : 'sandbox_fixture',
      },
      {
        providerCode: 'shiprocket',
        serviceCode: 'SR_AIR_EXP',
        serviceName: 'Shiprocket Air Express',
        estimatedDays: 2,
        quotedRate: Math.round(baseRate * 1.65 * 100) / 100,
        currency: 'INR',
        mode: req.environment === 'production' && req.credentials.apiTokenOrKey ? 'live_api' : 'sandbox_fixture',
      },
    ];
  }

  public async createShipment(req: CarrierBookRequest): Promise<CarrierBookResponse> {
    if (req.environment === 'production' && !req.credentials.apiTokenOrKey) {
      throw new Error(
        'Production Shiprocket environment requires configured API credentials (apiTokenOrKey) and INTEGRATION_SECRET_KEY.',
      );
    }
    if (req.environment === 'production' && req.credentials.apiTokenOrKey) {
      // Official Shiprocket Open API v1 endpoint
      const res = await fetch('https://apiv2.shiprocket.in/v1/external/orders/create/adhoc', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${req.credentials.apiTokenOrKey}`,
        },
        body: JSON.stringify({
          order_id: req.shipmentNumber,
          order_date: new Date().toISOString().slice(0, 10),
          billing_customer_name: req.consigneeName,
          billing_last_name: '',
          billing_address: req.addressLine1,
          billing_city: req.city,
          billing_pincode: req.postalCode,
          billing_state: req.state,
          billing_country: req.country,
          billing_email: req.consigneeEmail ?? 'ops@wms.local',
          billing_phone: req.consigneePhone ?? '9999999999',
          shipping_is_billing: true,
          order_items: [{ name: 'WMS Shipment', sku: req.shipmentNumber, units: Math.max(1, req.packageCount), selling_price: 100 }],
          payment_method: 'Prepaid',
          sub_total: 100,
          length: 20,
          breadth: 15,
          height: 10,
          weight: req.weightKg,
        }),
      });
      if (!res.ok) {
        throw new Error(`Shiprocket API returned ${res.status}`);
      }
      const data = (await res.json()) as Record<string, unknown>;
      const awb = String(data.awb_code ?? `SR-LIVE-${req.shipmentNumber}`);
      return {
        executionMode: 'live_api',
        carrierOrderRef: String(data.order_id ?? req.shipmentNumber),
        carrierShipmentRef: String(data.shipment_id ?? req.shipmentId),
        awbTrackingNumber: awb,
        quotedRate: Math.round(req.weightKg * 45 * 100) / 100,
        currency: 'INR',
        labelFormat: 'svg',
        labelPayload: buildShippingLabelSvg({
          shipmentNumber: req.shipmentNumber,
          awb,
          serviceCode: req.serviceCode,
          consigneeName: req.consigneeName,
          city: req.city,
          postalCode: req.postalCode,
        }),
        rawResponse: data,
      };
    }

    // Deterministic sandbox fixture mode
    const digest = createHash('sha256')
      .update(`${req.shipmentId}:${req.serviceCode}`)
      .digest('hex')
      .slice(0, 10)
      .toUpperCase();
    const awb = `SR${digest}`;
    const quotedRate = req.serviceCode === 'SR_AIR_EXP'
      ? Math.round(req.weightKg * 68 * 100) / 100
      : Math.round(req.weightKg * 42 * 100) / 100;

    return {
      executionMode: 'sandbox_fixture',
      carrierOrderRef: `SR-ORD-${digest}`,
      carrierShipmentRef: `SR-SHP-${digest}`,
      awbTrackingNumber: awb,
      quotedRate,
      currency: 'INR',
      labelFormat: 'svg',
      labelPayload: buildShippingLabelSvg({
        shipmentNumber: req.shipmentNumber,
        awb,
        serviceCode: req.serviceCode,
        consigneeName: req.consigneeName,
        city: req.city,
        postalCode: req.postalCode,
      }),
      rawResponse: {
        mode: 'sandbox_fixture',
        provider: 'shiprocket',
        awb_code: awb,
        service_code: req.serviceCode,
      },
    };
  }

  public async createReversePickup(
    req: CarrierReversePickupRequest,
  ): Promise<CarrierBookResponse> {
    if (req.environment === 'production' && req.credentials.apiTokenOrKey) {
      const res = await fetch('https://apiv2.shiprocket.in/v1/external/orders/create/return', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${req.credentials.apiTokenOrKey}`,
        },
        body: JSON.stringify({
          order_id: req.reverseShipmentNumber,
          order_date: new Date().toISOString().slice(0, 10),
          pickup_customer_name: req.pickupContactName,
          pickup_address: req.pickupAddressLine1,
          pickup_city: req.pickupCity,
          pickup_state: req.pickupState,
          pickup_country: req.pickupCountry,
          pickup_pincode: req.pickupPostalCode,
          pickup_phone: req.pickupContactPhone ?? '9999999999',
          shipping_customer_name: req.returnWarehouseName,
          shipping_city: req.returnCity,
          shipping_state: req.returnState,
          shipping_country: req.returnCountry,
          shipping_pincode: req.returnPostalCode,
          length: req.lengthCm ?? 20,
          breadth: req.widthCm ?? 15,
          height: req.heightCm ?? 10,
          weight: req.weightKg,
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Shiprocket reverse pickup failed (${res.status}): ${text.slice(0, 200)}`);
      }
      const data = (await res.json()) as Record<string, unknown>;
      const awb = String(data.awb_code ?? `REV${req.reverseShipmentId.slice(0, 8).toUpperCase()}`);
      return {
        executionMode: 'live_api',
        carrierOrderRef: String(data.order_id ?? req.reverseShipmentNumber),
        carrierShipmentRef: String(data.shipment_id ?? ''),
        awbTrackingNumber: awb,
        quotedRate: Math.round(req.weightKg * 48 * 100) / 100,
        currency: 'INR',
        labelFormat: data.label_url ? 'pdf' : 'svg',
        labelPayload: data.label_url
          ? String(data.label_url)
          : buildReverseLabelSvg({
              reverseShipmentNumber: req.reverseShipmentNumber,
              rmaNumber: req.rmaNumber,
              awb,
              serviceCode: req.serviceCode,
              pickupCity: req.pickupCity,
              returnWarehouseName: req.returnWarehouseName,
              returnPostalCode: req.returnPostalCode,
            }),
        labelUrl: data.label_url ? String(data.label_url) : null,
        rawResponse: data,
      };
    }

    const digest = createHash('sha256').update(req.reverseShipmentId).digest('hex').slice(0, 10).toUpperCase();
    const awb = `REV${digest}`;
    const labelSvg = buildReverseLabelSvg({
      reverseShipmentNumber: req.reverseShipmentNumber,
      rmaNumber: req.rmaNumber,
      awb,
      serviceCode: req.serviceCode,
      pickupCity: req.pickupCity,
      returnWarehouseName: req.returnWarehouseName,
      returnPostalCode: req.returnPostalCode,
    });
    return {
      executionMode: 'sandbox_fixture',
      carrierOrderRef: `SR-RET-${digest.slice(0, 6)}`,
      carrierShipmentRef: `SR-RSHP-${digest.slice(0, 6)}`,
      awbTrackingNumber: awb,
      quotedRate: Math.max(55, Math.round(req.weightKg * 48 * 100) / 100),
      currency: 'INR',
      labelFormat: 'svg',
      labelPayload: labelSvg,
      labelUrl: null,
      rawResponse: {
        mode: 'sandbox_fixture',
        reverse_pickup: true,
        rma_number: req.rmaNumber,
        awb_code: awb,
        service_code: req.serviceCode,
      },
    };
  }

  public async getTracking(params: {
    awbTrackingNumber: string;
    environment: 'sandbox' | 'production';
    credentials: CarrierCredentials;
  }): Promise<CarrierNormalizedEvent[]> {
    if (params.environment === 'production' && params.credentials.apiTokenOrKey) {
      const res = await fetch(
        `https://apiv2.shiprocket.in/v1/external/courier/track/awb/${encodeURIComponent(params.awbTrackingNumber)}`,
        {
          method: 'GET',
          signal: AbortSignal.timeout(15000),
          headers: {
            Authorization: `Bearer ${params.credentials.apiTokenOrKey}`,
          },
        },
      );
      if (!res.ok) {
        throw new Error(`Shiprocket tracking API returned ${res.status}`);
      }
      const data = (await res.json()) as {
        tracking_data?: {
          shipment_track?: Array<{ current_status?: string; updated_time_stamp?: string; destination?: string }>;
          shipment_track_activities?: Array<{
            activity?: string;
            date?: string;
            location?: string;
            'sr-status-label'?: string;
          }>;
        };
      };
      const activities = data.tracking_data?.shipment_track_activities ?? [];
      return activities.map((act, idx) => {
        const rawStatus = String(act['sr-status-label'] ?? act.activity ?? 'IN_TRANSIT');
        const eventTs = act.date ? new Date(act.date).toISOString() : new Date().toISOString();
        const safeTs = Number.isNaN(Date.parse(eventTs)) ? new Date().toISOString() : eventTs;
        return {
          providerEventId: createHash('sha256')
            .update(`${params.awbTrackingNumber}:${rawStatus}:${safeTs}:${idx}`)
            .digest('hex')
            .slice(0, 24),
          canonicalStatus: mapShiprocketStatus(rawStatus),
          rawStatus,
          locationText: act.location ?? null,
          description: act.activity ?? rawStatus,
          eventTimestamp: safeTs,
          rawPayload: act as Record<string, unknown>,
        };
      });
    }

    const now = new Date().toISOString();
    return [
      {
        providerEventId: `poll-${params.awbTrackingNumber}-transit`,
        canonicalStatus: 'in_transit',
        rawStatus: 'IN_TRANSIT',
        locationText: 'Regional Sort Facility',
        description: `Sandbox tracking sync for AWB ${params.awbTrackingNumber}`,
        eventTimestamp: now,
        rawPayload: { awb: params.awbTrackingNumber, current_status: 'IN_TRANSIT' },
      },
    ];
  }

  public async cancelShipment(params: {
    carrierOrderRef: string;
    awbTrackingNumber: string | null;
    environment: 'sandbox' | 'production';
    credentials: CarrierCredentials;
  }): Promise<{ cancelled: boolean; rawResponse: Record<string, unknown> }> {
    if (params.environment === 'production' && params.credentials.apiTokenOrKey) {
      const res = await fetch('https://apiv2.shiprocket.in/v1/external/orders/cancel', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.credentials.apiTokenOrKey}`,
        },
        body: JSON.stringify({ ids: [params.carrierOrderRef] }),
      });
      if (!res.ok) {
        throw new Error(`Shiprocket cancel API returned ${res.status}`);
      }
      const data = (await res.json()) as Record<string, unknown>;
      return {
        cancelled: true,
        rawResponse: data,
      };
    }

    return {
      cancelled: true,
      rawResponse: {
        mode: 'sandbox_fixture',
        cancelled_order_ref: params.carrierOrderRef,
        awb: params.awbTrackingNumber,
      },
    };
  }

  public parseWebhook(params: {
    rawBody: string;
    payload: Record<string, unknown>;
  }): CarrierNormalizedEvent[] {
    const p = params.payload;
    const rawStatus = String(p.current_status ?? p.status ?? 'IN_TRANSIT');
    const eventTs = String(p.current_timestamp ?? p.timestamp ?? new Date().toISOString());
    const eventId = String(
      p.event_id ??
        createHash('sha256').update(`${p.awb ?? ''}:${rawStatus}:${eventTs}`).digest('hex').slice(0, 24),
    );
    return [
      {
        providerEventId: eventId,
        canonicalStatus: mapShiprocketStatus(rawStatus),
        rawStatus,
        locationText: p.location ? String(p.location) : null,
        description: p.description ? String(p.description) : `Carrier status: ${rawStatus}`,
        eventTimestamp: eventTs,
        rawPayload: p,
      },
    ];
  }
}
