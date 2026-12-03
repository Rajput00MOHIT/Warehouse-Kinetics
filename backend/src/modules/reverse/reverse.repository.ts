import type {
  CarrierProviderCode,
  ReverseArrivalStatus,
  ReverseBookingStatus,
  ReversePickupStatus,
  ReverseShipment,
  ReverseTrackingEvent,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface ReverseShipmentRow {
  id: string;
  reverse_shipment_number: string;
  rma_id: string;
  rma_number?: string;
  rma_status?: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  order_id: string | null;
  carrier_account_id: string | null;
  provider_code: CarrierProviderCode;
  service_code: string;
  execution_mode: 'sandbox_fixture' | 'live_api';
  carrier_order_ref: string | null;
  carrier_shipment_ref: string | null;
  awb_tracking_number: string | null;
  booking_status: ReverseBookingStatus;
  pickup_status: ReversePickupStatus;
  warehouse_arrival_status: ReverseArrivalStatus;
  gate_pass_id: string | null;
  pickup_contact_name: string;
  pickup_contact_phone: string | null;
  pickup_address_line1: string;
  pickup_city: string;
  pickup_state: string;
  pickup_postal_code: string;
  pickup_country: string;
  package_count: number;
  weight_kg: string;
  length_cm: string | null;
  width_cm: string | null;
  height_cm: string | null;
  scheduled_pickup_date: string | Date | null;
  label_format: string | null;
  label_payload: string | null;
  label_url: string | null;
  label_reprint_count: number;
  quoted_rate: string | null;
  currency: string;
  idempotency_key: string;
  error_message: string | null;
  booked_at: string | Date;
  cancelled_at: string | Date | null;
  cancel_reason: string | null;
  last_synced_at: string | Date | null;
}

export interface ReverseEventRow {
  id: string;
  reverse_shipment_id: string;
  rma_id: string;
  warehouse_id: string;
  provider_code: CarrierProviderCode;
  provider_event_id: string;
  canonical_status: ReversePickupStatus;
  raw_status: string;
  location_text: string | null;
  description: string | null;
  event_timestamp: string | Date;
  source: 'booking' | 'webhook' | 'poll' | 'manual';
  created_at: string | Date;
}

function toIso(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function toDateStr(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

export function mapReverseEvent(r: ReverseEventRow): ReverseTrackingEvent {
  return {
    id: r.id,
    reverseShipmentId: r.reverse_shipment_id,
    rmaId: r.rma_id,
    warehouseId: r.warehouse_id,
    providerCode: r.provider_code,
    providerEventId: r.provider_event_id,
    canonicalStatus: r.canonical_status,
    rawStatus: r.raw_status,
    locationText: r.location_text,
    description: r.description,
    eventTimestamp: toIso(r.event_timestamp)!,
    source: r.source,
    createdAt: toIso(r.created_at)!,
  };
}

export function mapReverseShipment(
  r: ReverseShipmentRow,
  events?: ReverseTrackingEvent[],
): ReverseShipment {
  return {
    id: r.id,
    reverseShipmentNumber: r.reverse_shipment_number,
    rmaId: r.rma_id,
    ...(r.rma_number ? { rmaNumber: r.rma_number } : {}),
    ...(r.rma_status ? { rmaStatus: r.rma_status } : {}),
    warehouseId: r.warehouse_id,
    ...(r.warehouse_code ? { warehouseCode: r.warehouse_code } : {}),
    clientId: r.client_id,
    ...(r.client_code ? { clientCode: r.client_code } : {}),
    orderId: r.order_id,
    carrierAccountId: r.carrier_account_id,
    providerCode: r.provider_code,
    serviceCode: r.service_code,
    executionMode: r.execution_mode,
    carrierOrderRef: r.carrier_order_ref,
    carrierShipmentRef: r.carrier_shipment_ref,
    awbTrackingNumber: r.awb_tracking_number,
    bookingStatus: r.booking_status,
    pickupStatus: r.pickup_status,
    warehouseArrivalStatus: r.warehouse_arrival_status,
    gatePassId: r.gate_pass_id,
    pickupContactName: r.pickup_contact_name,
    pickupContactPhone: r.pickup_contact_phone,
    pickupAddressLine1: r.pickup_address_line1,
    pickupCity: r.pickup_city,
    pickupState: r.pickup_state,
    pickupPostalCode: r.pickup_postal_code,
    pickupCountry: r.pickup_country,
    packageCount: r.package_count,
    weightKg: Number(r.weight_kg),
    lengthCm: r.length_cm !== null ? Number(r.length_cm) : null,
    widthCm: r.width_cm !== null ? Number(r.width_cm) : null,
    heightCm: r.height_cm !== null ? Number(r.height_cm) : null,
    scheduledPickupDate: toDateStr(r.scheduled_pickup_date),
    labelFormat: r.label_format,
    labelUrl: r.label_url,
    labelReprintCount: r.label_reprint_count,
    quotedRate: r.quoted_rate !== null ? Number(r.quoted_rate) : null,
    currency: r.currency,
    errorMessage: r.error_message,
    bookedAt: toIso(r.booked_at)!,
    cancelledAt: toIso(r.cancelled_at),
    cancelReason: r.cancel_reason,
    lastSyncedAt: toIso(r.last_synced_at),
    ...(events ? { events } : {}),
  };
}

export class ReverseRepository {
  public async findById(db: SqlQueryable, id: string): Promise<ReverseShipmentRow | null> {
    const res = await db.query<ReverseShipmentRow>(
      `SELECT rs.*, r.rma_number, r.status AS rma_status, w.code AS warehouse_code, c.code AS client_code
       FROM reverse_shipments rs
       JOIN rma_requests r ON r.id = rs.rma_id
       JOIN warehouses w ON w.id = rs.warehouse_id
       JOIN clients c ON c.id = rs.client_id
       WHERE rs.id = $1`,
      [id],
    );
    return res.rows[0] ?? null;
  }

  public async findActiveByRma(db: SqlQueryable, rmaId: string): Promise<ReverseShipmentRow | null> {
    const res = await db.query<ReverseShipmentRow>(
      `SELECT rs.*, r.rma_number, r.status AS rma_status, w.code AS warehouse_code, c.code AS client_code
       FROM reverse_shipments rs
       JOIN rma_requests r ON r.id = rs.rma_id
       JOIN warehouses w ON w.id = rs.warehouse_id
       JOIN clients c ON c.id = rs.client_id
       WHERE rs.rma_id = $1
         AND rs.booking_status IN ('draft', 'booked', 'label_ready')
       ORDER BY rs.created_at DESC
       LIMIT 1`,
      [rmaId],
    );
    return res.rows[0] ?? null;
  }

  public async findLatestByRma(db: SqlQueryable, rmaId: string): Promise<ReverseShipmentRow | null> {
    const res = await db.query<ReverseShipmentRow>(
      `SELECT rs.*, r.rma_number, r.status AS rma_status, w.code AS warehouse_code, c.code AS client_code
       FROM reverse_shipments rs
       JOIN rma_requests r ON r.id = rs.rma_id
       JOIN warehouses w ON w.id = rs.warehouse_id
       JOIN clients c ON c.id = rs.client_id
       WHERE rs.rma_id = $1
       ORDER BY rs.created_at DESC
       LIMIT 1`,
      [rmaId],
    );
    return res.rows[0] ?? null;
  }

  public async findByIdempotency(
    db: SqlQueryable,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<ReverseShipmentRow | null> {
    const res = await db.query<ReverseShipmentRow>(
      `SELECT rs.*, r.rma_number, r.status AS rma_status, w.code AS warehouse_code, c.code AS client_code
       FROM reverse_shipments rs
       JOIN rma_requests r ON r.id = rs.rma_id
       JOIN warehouses w ON w.id = rs.warehouse_id
       JOIN clients c ON c.id = rs.client_id
       WHERE rs.warehouse_id = $1 AND rs.idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  public async findByAwb(db: SqlQueryable, awb: string): Promise<ReverseShipmentRow | null> {
    const res = await db.query<ReverseShipmentRow>(
      `SELECT rs.*, r.rma_number, r.status AS rma_status, w.code AS warehouse_code, c.code AS client_code
       FROM reverse_shipments rs
       JOIN rma_requests r ON r.id = rs.rma_id
       JOIN warehouses w ON w.id = rs.warehouse_id
       JOIN clients c ON c.id = rs.client_id
       WHERE rs.awb_tracking_number = $1
       ORDER BY rs.created_at DESC
       LIMIT 1`,
      [awb],
    );
    return res.rows[0] ?? null;
  }

  public async listReverseShipments(
    db: SqlQueryable,
    warehouseIds: string[] | null,
    filters: {
      pickupStatus?: string;
      arrivalStatus?: string;
      search?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<{ items: ReverseShipment[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (warehouseIds) {
      params.push(warehouseIds);
      conditions.push(`rs.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.pickupStatus) {
      params.push(filters.pickupStatus);
      conditions.push(`rs.pickup_status = $${params.length}`);
    }
    if (filters.arrivalStatus) {
      params.push(filters.arrivalStatus);
      conditions.push(`rs.warehouse_arrival_status = $${params.length}`);
    }
    if (filters.search) {
      params.push(`%${filters.search}%`);
      conditions.push(
        `(rs.reverse_shipment_number ILIKE $${params.length} OR rs.awb_tracking_number ILIKE $${params.length} OR r.rma_number ILIKE $${params.length})`,
      );
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM reverse_shipments rs
       JOIN rma_requests r ON r.id = rs.rma_id
       ${where}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (filters.page - 1) * filters.pageSize;
    params.push(filters.pageSize, offset);
    const rowsRes = await db.query<ReverseShipmentRow>(
      `SELECT rs.*, r.rma_number, r.status AS rma_status, w.code AS warehouse_code, c.code AS client_code
       FROM reverse_shipments rs
       JOIN rma_requests r ON r.id = rs.rma_id
       JOIN warehouses w ON w.id = rs.warehouse_id
       JOIN clients c ON c.id = rs.client_id
       ${where}
       ORDER BY rs.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      items: rowsRes.rows.map((r) => mapReverseShipment(r)),
      totalItems,
    };
  }

  public async listTrackingEvents(
    db: SqlQueryable,
    reverseShipmentId: string,
  ): Promise<ReverseTrackingEvent[]> {
    const res = await db.query<ReverseEventRow>(
      `SELECT * FROM reverse_tracking_events
       WHERE reverse_shipment_id = $1
       ORDER BY event_timestamp DESC, created_at DESC`,
      [reverseShipmentId],
    );
    return res.rows.map(mapReverseEvent);
  }

  public async insertTrackingEventIfNew(
    db: SqlQueryable,
    params: {
      reverseShipmentId: string;
      rmaId: string;
      warehouseId: string;
      providerCode: CarrierProviderCode;
      providerEventId: string;
      canonicalStatus: ReversePickupStatus;
      rawStatus: string;
      locationText: string | null;
      description: string | null;
      eventTimestamp: string;
      source: 'booking' | 'webhook' | 'poll' | 'manual';
      rawPayload: Record<string, unknown>;
    },
  ): Promise<boolean> {
    const res = await db.query(
      `INSERT INTO reverse_tracking_events (
         id, reverse_shipment_id, rma_id, warehouse_id, provider_code,
         provider_event_id, canonical_status, raw_status, location_text,
         description, event_timestamp, source, raw_payload
       ) VALUES (
         gen_random_uuid(), $1, $2, $3, $4,
         $5, $6, $7, $8,
         $9, $10::timestamptz, $11, $12::jsonb
       )
       ON CONFLICT (reverse_shipment_id, provider_event_id) DO NOTHING
       RETURNING id`,
      [
        params.reverseShipmentId,
        params.rmaId,
        params.warehouseId,
        params.providerCode,
        params.providerEventId,
        params.canonicalStatus,
        params.rawStatus,
        params.locationText,
        params.description,
        params.eventTimestamp,
        params.source,
        JSON.stringify(params.rawPayload),
      ],
    );
    return (res.rowCount ?? 0) > 0;
  }
}
