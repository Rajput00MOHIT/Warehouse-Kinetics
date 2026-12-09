import type { CarrierProviderCode, CarrierRateQuote } from '@ops/contracts';
import type {
  CarrierAdapter,
  CarrierBookRequest,
  CarrierBookResponse,
  CarrierCredentials,
  CarrierNormalizedEvent,
  CarrierRateRequest,
} from './carrier.adapter.js';

const PROVIDER_META: Record<
  Exclude<CarrierProviderCode, 'shiprocket'>,
  { label: string; baseRate: number; perKg: number; currency: string; etaDays: number }
> = {
  delhivery: { label: 'Delhivery Surface/Air', baseRate: 48, perKg: 24, currency: 'INR', etaDays: 3 },
  bluedart: { label: 'BlueDart Express Apex', baseRate: 75, perKg: 35, currency: 'INR', etaDays: 2 },
  dhl: { label: 'DHL Express Worldwide', baseRate: 120, perKg: 48, currency: 'INR', etaDays: 2 },
  fedex: { label: 'FedEx Priority Overnight', baseRate: 110, perKg: 42, currency: 'INR', etaDays: 1 },
};

export class SandboxCarrierAdapter implements CarrierAdapter {
  public readonly supportsReversePickup = false;

  constructor(public readonly providerCode: Exclude<CarrierProviderCode, 'shiprocket'>) {}

  public async getRates(req: CarrierRateRequest): Promise<CarrierRateQuote[]> {
    const meta = PROVIDER_META[this.providerCode];
    const weight = Math.max(0.5, req.weightKg);
    const stdRate = Math.round((meta.baseRate + weight * meta.perKg) * 100) / 100;
    const expRate = Math.round(stdRate * 1.35 * 100) / 100;

    return [
      {
        providerCode: this.providerCode,
        serviceCode: `${this.providerCode.toUpperCase()}-STD`,
        serviceName: `${meta.label} Standard`,
        estimatedDays: meta.etaDays + 1,
        quotedRate: stdRate,
        currency: meta.currency,
        mode: 'sandbox_fixture',
      },
      {
        providerCode: this.providerCode,
        serviceCode: `${this.providerCode.toUpperCase()}-EXP`,
        serviceName: `${meta.label} Express`,
        estimatedDays: meta.etaDays,
        quotedRate: expRate,
        currency: meta.currency,
        mode: 'sandbox_fixture',
      },
    ];
  }

  public async createShipment(req: CarrierBookRequest): Promise<CarrierBookResponse> {
    const meta = PROVIDER_META[this.providerCode];
    const weight = Math.max(0.5, req.weightKg);
    const isExpress = req.serviceCode.endsWith('-EXP');
    const quotedRate = Math.round((meta.baseRate + weight * meta.perKg) * (isExpress ? 1.35 : 1) * 100) / 100;
    const prefix = this.providerCode.slice(0, 3).toUpperCase();
    const awb = `${prefix}${Date.now().toString().slice(-8)}${req.shipmentId.slice(0, 4).toUpperCase()}`;

    const svgLabel = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240" style="font-family:monospace;background:#fff">`,
      `<rect x="6" y="6" width="408" height="228" fill="none" stroke="#111" stroke-width="2"/>`,
      `<text x="18" y="34" font-size="16" font-weight="bold">${meta.label} (${req.serviceCode})</text>`,
      `<text x="18" y="60" font-size="13">AWB: ${awb}</text>`,
      `<text x="18" y="82" font-size="12">Shipment: ${req.shipmentNumber} | Pkgs: ${req.packageCount} | Wt: ${weight} kg</text>`,
      `<text x="18" y="108" font-size="12">To: ${req.consigneeName}</text>`,
      `<text x="18" y="126" font-size="11">${req.addressLine1}, ${req.city}, ${req.state} ${req.postalCode}</text>`,
      `<text x="18" y="154" font-size="11">Mode: SANDBOX FIXTURE | Quoted: ${meta.currency} ${quotedRate.toFixed(2)}</text>`,
      `<rect x="18" y="172" width="384" height="44" fill="#111" opacity="0.1"/>`,
      `<text x="30" y="200" font-size="18" letter-spacing="4">*${awb}*</text>`,
      `</svg>`,
    ].join('');

    return {
      executionMode: 'sandbox_fixture',
      carrierOrderRef: `ORD-${awb}`,
      carrierShipmentRef: `SHP-${awb}`,
      awbTrackingNumber: awb,
      quotedRate,
      currency: meta.currency,
      labelFormat: 'svg',
      labelPayload: svgLabel,
      labelUrl: null,
      rawResponse: { provider: this.providerCode, sandbox: true, awb },
    };
  }

  public async getTracking(params: {
    awbTrackingNumber: string;
    environment: 'sandbox' | 'production';
    credentials: CarrierCredentials;
  }): Promise<CarrierNormalizedEvent[]> {
    const now = new Date();
    return [
      {
        providerEventId: `${params.awbTrackingNumber}:picked_up`,
        canonicalStatus: 'picked_up',
        rawStatus: 'PICKED_UP',
        locationText: 'Origin Warehouse Dock',
        description: `Sandbox tracking: package ${params.awbTrackingNumber} picked up by ${this.providerCode}.`,
        eventTimestamp: new Date(now.getTime() - 3600_000).toISOString(),
        rawPayload: { awb: params.awbTrackingNumber, provider: this.providerCode },
      },
      {
        providerEventId: `${params.awbTrackingNumber}:in_transit`,
        canonicalStatus: 'in_transit',
        rawStatus: 'IN_TRANSIT',
        locationText: 'Regional Sortation Hub',
        description: `Sandbox tracking: shipment ${params.awbTrackingNumber} is in transit.`,
        eventTimestamp: now.toISOString(),
        rawPayload: { awb: params.awbTrackingNumber, provider: this.providerCode },
      },
    ];
  }

  public async cancelShipment(params: {
    carrierOrderRef: string;
    awbTrackingNumber: string | null;
    environment: 'sandbox' | 'production';
    credentials: CarrierCredentials;
  }): Promise<{ cancelled: boolean; rawResponse: Record<string, unknown> }> {
    return {
      cancelled: true,
      rawResponse: {
        provider: this.providerCode,
        carrierOrderRef: params.carrierOrderRef,
        awb: params.awbTrackingNumber,
        cancelled: true,
      },
    };
  }

  public parseWebhook(params: {
    rawBody: string;
    payload: Record<string, unknown>;
  }): CarrierNormalizedEvent[] {
    const awb = String(params.payload.awb ?? params.payload.tracking_number ?? 'SANDBOX');
    const rawStatus = String(params.payload.status ?? 'IN_TRANSIT');
    return [
      {
        providerEventId: `${awb}:${rawStatus}:${Date.now()}`,
        canonicalStatus: 'in_transit',
        rawStatus,
        locationText: params.payload.location ? String(params.payload.location) : null,
        description: params.payload.description ? String(params.payload.description) : null,
        eventTimestamp: new Date().toISOString(),
        rawPayload: params.payload,
      },
    ];
  }
}
