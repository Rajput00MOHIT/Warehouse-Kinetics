import { randomUUID } from 'node:crypto';
import type {
  CarrierAccount,
  CarrierBooking,
  CarrierProviderCode,
  CarrierServiceOption,
  CarrierTrackingEvent,
  CarrierTrackingStatus,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function toIsoNullable(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  return toIso(val);
}

export interface CarrierAccountRow {
  id: string;
  warehouse_id: string;
  warehouse_code?: string;
  connector_id: string | null;
  provider_code: CarrierProviderCode;
  account_name: string;
  account_code: string;
  environment: 'sandbox' | 'production';
  encrypted_credentials: string | null;
  iv_b64: string | null;
  auth_tag_b64: string | null;
  masked_hint: string | null;
  webhook_secret_ciphertext: string | null;
  webhook_secret_iv: string | null;
  webhook_secret_tag: string | null;
  default_service_code: string | null;
  supported_services: CarrierServiceOption[];
  is_active: boolean;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface CarrierBookingRow {
  id: string;
  shipment_id: string;
  shipment_number?: string;
  warehouse_id: string;
  client_id: string;
  carrier_account_id: string;
  provider_code: CarrierProviderCode;
  service_code: string;
  execution_mode: 'sandbox_fixture' | 'live_api';
  carrier_order_ref: string | null;
  carrier_shipment_ref: string | null;
  awb_tracking_number: string | null;
  booking_status: 'booked' | 'label_ready' | 'cancelled' | 'failed';
  carrier_tracking_status: CarrierTrackingStatus;
  label_url: string | null;
  label_format: string | null;
  label_payload: string | null;
  quoted_rate: string | null;
  currency: string;
  error_message: string | null;
  booked_at: Date | string;
  cancelled_at: Date | string | null;
  last_synced_at: Date | string | null;
}

export function mapCarrierAccount(row: CarrierAccountRow): CarrierAccount {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    ...(row.warehouse_code ? { warehouseCode: row.warehouse_code } : {}),
    connectorId: row.connector_id,
    providerCode: row.provider_code,
    accountName: row.account_name,
    accountCode: row.account_code,
    environment: row.environment,
    maskedHint: row.masked_hint,
    defaultServiceCode: row.default_service_code,
    supportedServices: Array.isArray(row.supported_services) ? row.supported_services : [],
    isActive: row.is_active,
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapCarrierBooking(
  row: CarrierBookingRow,
  events?: CarrierTrackingEvent[],
): CarrierBooking {
  return {
    id: row.id,
    shipmentId: row.shipment_id,
    ...(row.shipment_number ? { shipmentNumber: row.shipment_number } : {}),
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    carrierAccountId: row.carrier_account_id,
    providerCode: row.provider_code,
    serviceCode: row.service_code,
    executionMode: row.execution_mode,
    carrierOrderRef: row.carrier_order_ref,
    carrierShipmentRef: row.carrier_shipment_ref,
    awbTrackingNumber: row.awb_tracking_number,
    bookingStatus: row.booking_status,
    carrierTrackingStatus: row.carrier_tracking_status,
    labelUrl: row.label_url,
    labelFormat: row.label_format,
    quotedRate: row.quoted_rate !== null ? Number(row.quoted_rate) : null,
    currency: row.currency,
    errorMessage: row.error_message,
    bookedAt: toIso(row.booked_at),
    cancelledAt: toIsoNullable(row.cancelled_at),
    lastSyncedAt: toIsoNullable(row.last_synced_at),
    ...(events ? { events } : {}),
  };
}

export class CarrierRepository {
  public async listAccounts(
    db: SqlQueryable,
    warehouseIds: string[] | null,
  ): Promise<CarrierAccount[]> {
    const params: unknown[] = [];
    let where = '';
    if (warehouseIds !== null) {
      if (warehouseIds.length === 0) return [];
      params.push(warehouseIds);
      where = `WHERE ca.warehouse_id = ANY($1::uuid[])`;
    }
    const res = await db.query<CarrierAccountRow>(
      `SELECT ca.*, w.code AS warehouse_code
       FROM carrier_accounts ca
       JOIN warehouses w ON w.id = ca.warehouse_id
       ${where}
       ORDER BY ca.created_at DESC`,
      params,
    );
    return res.rows.map(mapCarrierAccount);
  }

  public async findAccountById(
    db: SqlQueryable,
    accountId: string,
  ): Promise<CarrierAccountRow | null> {
    const res = await db.query<CarrierAccountRow>(
      `SELECT ca.*, w.code AS warehouse_code
       FROM carrier_accounts ca
       JOIN warehouses w ON w.id = ca.warehouse_id
       WHERE ca.id = $1`,
      [accountId],
    );
    return res.rows[0] ?? null;
  }

  public async insertAccount(
    db: SqlQueryable,
    params: {
      id: string;
      warehouseId: string;
      providerCode: CarrierProviderCode;
      accountName: string;
      accountCode: string;
      environment: 'sandbox' | 'production';
      encryptedCredentials: string | null;
      ivB64: string | null;
      authTagB64: string | null;
      maskedHint: string | null;
      webhookSecretCiphertext: string | null;
      webhookSecretIv: string | null;
      webhookSecretTag: string | null;
      defaultServiceCode: string | null;
      supportedServices: CarrierServiceOption[];
      createdBy: string;
    },
  ): Promise<CarrierAccountRow> {
    await db.query(
      `INSERT INTO carrier_accounts (
         id, warehouse_id, provider_code, account_name, account_code, environment,
         encrypted_credentials, iv_b64, auth_tag_b64, masked_hint,
         webhook_secret_ciphertext, webhook_secret_iv, webhook_secret_tag,
         default_service_code, supported_services, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16)`,
      [
        params.id,
        params.warehouseId,
        params.providerCode,
        params.accountName,
        params.accountCode,
        params.environment,
        params.encryptedCredentials,
        params.ivB64,
        params.authTagB64,
        params.maskedHint,
        params.webhookSecretCiphertext,
        params.webhookSecretIv,
        params.webhookSecretTag,
        params.defaultServiceCode,
        JSON.stringify(params.supportedServices),
        params.createdBy,
      ],
    );
    return (await this.findAccountById(db, params.id))!;
  }

  public async findBookingByIdempotency(
    db: SqlQueryable,
    warehouseId: string,
    idempotencyKey: string,
  ): Promise<CarrierBookingRow | null> {
    const res = await db.query<CarrierBookingRow>(
      `SELECT cb.*, s.shipment_number
       FROM carrier_bookings cb
       JOIN shipments s ON s.id = cb.shipment_id
       WHERE cb.warehouse_id = $1 AND cb.idempotency_key = $2`,
      [warehouseId, idempotencyKey],
    );
    return res.rows[0] ?? null;
  }

  public async findActiveBookingByShipment(
    db: SqlQueryable,
    shipmentId: string,
  ): Promise<CarrierBookingRow | null> {
    const res = await db.query<CarrierBookingRow>(
      `SELECT cb.*, s.shipment_number
       FROM carrier_bookings cb
       JOIN shipments s ON s.id = cb.shipment_id
       WHERE cb.shipment_id = $1 AND cb.booking_status IN ('booked', 'label_ready')`,
      [shipmentId],
    );
    return res.rows[0] ?? null;
  }

  public async findBookingById(
    db: SqlQueryable,
    bookingId: string,
  ): Promise<CarrierBookingRow | null> {
    const res = await db.query<CarrierBookingRow>(
      `SELECT cb.*, s.shipment_number
       FROM carrier_bookings cb
       JOIN shipments s ON s.id = cb.shipment_id
       WHERE cb.id = $1`,
      [bookingId],
    );
    return res.rows[0] ?? null;
  }

  public async findBookingByAwb(
    db: SqlQueryable,
    awb: string,
  ): Promise<CarrierBookingRow | null> {
    const res = await db.query<CarrierBookingRow>(
      `SELECT cb.*, s.shipment_number
       FROM carrier_bookings cb
       JOIN shipments s ON s.id = cb.shipment_id
       WHERE cb.awb_tracking_number = $1
       ORDER BY cb.created_at DESC
       LIMIT 1`,
      [awb],
    );
    return res.rows[0] ?? null;
  }

  public async listBookings(
    db: SqlQueryable,
    warehouseIds: string[] | null,
    opts: {
      bookingStatus?: string;
      trackingStatus?: string;
      search?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<{ items: CarrierBooking[]; totalItems: number }> {
    const params: unknown[] = [];
    const conds: string[] = [];

    if (warehouseIds !== null) {
      if (warehouseIds.length === 0) return { items: [], totalItems: 0 };
      params.push(warehouseIds);
      conds.push(`cb.warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (opts.bookingStatus) {
      params.push(opts.bookingStatus);
      conds.push(`cb.booking_status = $${params.length}`);
    }
    if (opts.trackingStatus) {
      params.push(opts.trackingStatus);
      conds.push(`cb.carrier_tracking_status = $${params.length}`);
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      conds.push(`(s.shipment_number ILIKE $${idx} OR cb.awb_tracking_number ILIKE $${idx})`);
    }

    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM carrier_bookings cb
       JOIN shipments s ON s.id = cb.shipment_id
       ${where}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);

    const offset = (opts.page - 1) * opts.pageSize;
    params.push(opts.pageSize, offset);
    const res = await db.query<CarrierBookingRow>(
      `SELECT cb.*, s.shipment_number
       FROM carrier_bookings cb
       JOIN shipments s ON s.id = cb.shipment_id
       ${where}
       ORDER BY cb.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      totalItems,
      items: res.rows.map((r) => mapCarrierBooking(r)),
    };
  }

  public async listTrackingEvents(
    db: SqlQueryable,
    bookingId: string,
  ): Promise<CarrierTrackingEvent[]> {
    const res = await db.query<{
      id: string;
      booking_id: string;
      shipment_id: string;
      warehouse_id: string;
      provider_code: CarrierProviderCode;
      provider_event_id: string;
      canonical_status: CarrierTrackingStatus;
      raw_status: string;
      location_text: string | null;
      description: string | null;
      event_timestamp: Date | string;
      source: CarrierTrackingEvent['source'];
      created_at: Date | string;
    }>(
      `SELECT id, booking_id, shipment_id, warehouse_id, provider_code, provider_event_id,
              canonical_status, raw_status, location_text, description, event_timestamp,
              source, created_at
       FROM carrier_tracking_events
       WHERE booking_id = $1
       ORDER BY event_timestamp DESC, created_at DESC`,
      [bookingId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      bookingId: r.booking_id,
      shipmentId: r.shipment_id,
      warehouseId: r.warehouse_id,
      providerCode: r.provider_code,
      providerEventId: r.provider_event_id,
      canonicalStatus: r.canonical_status,
      rawStatus: r.raw_status,
      locationText: r.location_text,
      description: r.description,
      eventTimestamp: toIso(r.event_timestamp),
      source: r.source,
      createdAt: toIso(r.created_at),
    }));
  }

  public async insertTrackingEventIfNew(
    db: SqlQueryable,
    params: {
      bookingId: string;
      shipmentId: string;
      warehouseId: string;
      providerCode: CarrierProviderCode;
      providerEventId: string;
      canonicalStatus: CarrierTrackingStatus;
      rawStatus: string;
      locationText: string | null;
      description: string | null;
      eventTimestamp: string;
      source: CarrierTrackingEvent['source'];
      rawPayload: Record<string, unknown>;
    },
  ): Promise<boolean> {
    const res = await db.query(
      `INSERT INTO carrier_tracking_events (
         id, booking_id, shipment_id, warehouse_id, provider_code, provider_event_id,
         canonical_status, raw_status, location_text, description, event_timestamp,
         source, raw_payload
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::timestamptz,$12,$13::jsonb)
       ON CONFLICT (booking_id, provider_event_id) DO NOTHING`,
      [
        randomUUID(),
        params.bookingId,
        params.shipmentId,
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
