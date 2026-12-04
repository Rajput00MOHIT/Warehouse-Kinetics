import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type {
  BookReversePickupInput,
  CancelReverseShipmentInput,
  CarrierProviderCode,
  ListReverseShipmentsQuery,
  RescheduleReversePickupInput,
  ReversePickupStatus,
  ReverseShipment,
} from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import { withTransaction, type DbPool } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import {
  mapRawToReverseStatus,
  shouldAdvanceReverseStatus,
  type CarrierAdapter,
  type CarrierCredentials,
  type CarrierNormalizedEvent,
} from '../carrier/carrier.adapter.js';
import { CarrierRepository, type CarrierAccountRow } from '../carrier/carrier.repository.js';
import { ShiprocketAdapter } from '../carrier/shiprocket.adapter.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { decryptSecret } from '../wh15/wh15.crypto.js';
import { mapReverseShipment, ReverseRepository } from './reverse.repository.js';

function resolveEffectiveWarehouseIds(
  principal: RequestPrincipal,
  requestedWarehouseId?: string,
): string[] | null {
  if (requestedWarehouseId) {
    assertWarehouseScope(principal, requestedWarehouseId);
    return [requestedWarehouseId];
  }
  return principal.hasGlobalWarehouseAccess ? null : principal.warehouseIds;
}

export class ReverseLogisticsService {
  private readonly repo = new ReverseRepository();
  private readonly carrierRepo = new CarrierRepository();
  private readonly adapters: Map<CarrierProviderCode, CarrierAdapter>;
  private readonly secretKey: string;

  constructor(
    private readonly pool: DbPool | null,
    config?: Pick<AppConfig, 'INTEGRATION_SECRET_KEY'>,
  ) {
    this.secretKey = config?.INTEGRATION_SECRET_KEY ?? process.env.INTEGRATION_SECRET_KEY ?? '';
    const shiprocket = new ShiprocketAdapter();
    this.adapters = new Map<CarrierProviderCode, CarrierAdapter>([
      [shiprocket.providerCode, shiprocket],
    ]);
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  private getAdapter(providerCode: CarrierProviderCode): CarrierAdapter {
    const adapter = this.adapters.get(providerCode);
    if (!adapter) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Carrier provider '${providerCode}' adapter is not registered yet.`,
      });
    }
    return adapter;
  }

  private decryptCredentials(row: CarrierAccountRow): CarrierCredentials {
    if (!row.encrypted_credentials || !row.iv_b64 || !row.auth_tag_b64) {
      return {};
    }
    if (!this.secretKey) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'INTEGRATION_SECRET_KEY is required to decrypt carrier credentials.',
      });
    }
    const json = decryptSecret(
      {
        ciphertextB64: row.encrypted_credentials,
        ivB64: row.iv_b64,
        authTagB64: row.auth_tag_b64,
      },
      this.secretKey,
    );
    return JSON.parse(json) as CarrierCredentials;
  }

  public async listReverseShipments(
    principal: RequestPrincipal,
    query: ListReverseShipmentsQuery,
  ) {
    const pool = this.requirePool();
    const warehouseIds = resolveEffectiveWarehouseIds(principal, query.warehouseId);
    return this.repo.listReverseShipments(pool, warehouseIds, {
      ...(query.pickupStatus ? { pickupStatus: query.pickupStatus } : {}),
      ...(query.arrivalStatus ? { arrivalStatus: query.arrivalStatus } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async getRmaReverseShipment(
    principal: RequestPrincipal,
    rmaId: string,
  ): Promise<ReverseShipment | null> {
    const pool = this.requirePool();
    const rmaRes = await pool.query<{ warehouse_id: string }>(
      `SELECT warehouse_id FROM rma_requests WHERE id = $1`,
      [rmaId],
    );
    const rma = rmaRes.rows[0];
    if (!rma) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'RMA not found.' });
    }
    assertWarehouseScope(principal, rma.warehouse_id);

    const row = await this.repo.findLatestByRma(pool, rmaId);
    if (!row) return null;
    const events = await this.repo.listTrackingEvents(pool, row.id);
    return mapReverseShipment(row, events);
  }

  public async bookReversePickup(
    principal: RequestPrincipal,
    rmaId: string,
    input: BookReversePickupInput,
    actor: AuditActorContext,
  ): Promise<ReverseShipment> {
    const pool = this.requirePool();
    const rmaRes = await pool.query<{
      id: string;
      rma_number: string;
      warehouse_id: string;
      client_id: string;
      order_id: string | null;
      status: string;
    }>(
      `SELECT id, rma_number, warehouse_id, client_id, order_id, status
       FROM rma_requests WHERE id = $1`,
      [rmaId],
    );
    const rma = rmaRes.rows[0];
    if (!rma) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'RMA not found.' });
    }
    assertWarehouseScope(principal, rma.warehouse_id);

    if (rma.status !== 'expected' && rma.status !== 'partially_received') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `RMA ${rma.rma_number} in status '${rma.status}' is not eligible for reverse pickup booking.`,
      });
    }

    const existingIdem = await this.repo.findByIdempotency(
      pool,
      rma.warehouse_id,
      input.idempotencyKey,
    );
    if (existingIdem) {
      const events = await this.repo.listTrackingEvents(pool, existingIdem.id);
      return mapReverseShipment(existingIdem, events);
    }

    const existingActive = await this.repo.findActiveByRma(pool, rmaId);
    if (existingActive) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `RMA ${rma.rma_number} already has an active reverse shipment (${existingActive.reverse_shipment_number}).`,
      });
    }

    const acct = await this.carrierRepo.findAccountById(pool, input.carrierAccountId);
    if (!acct || acct.warehouse_id !== rma.warehouse_id) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Carrier account not found for this return warehouse.',
      });
    }
    if (!acct.is_active) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Carrier account is inactive.',
      });
    }

    const adapter = this.getAdapter(acct.provider_code);
    if (!adapter.supportsReversePickup || !adapter.createReversePickup) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Carrier provider '${acct.provider_code}' does not support reverse pickup booking.`,
      });
    }

    const whRes = await pool.query<{
      name: string;
      city: string;
      state: string;
      postal_code: string;
      country: string;
    }>(
      `SELECT name, city, state, postal_code, country FROM warehouses WHERE id = $1`,
      [rma.warehouse_id],
    );
    const wh = whRes.rows[0]!;

    const revId = randomUUID();
    const revNum = `RSHP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${revId.slice(0, 6).toUpperCase()}`;
    const creds = this.decryptCredentials(acct);

    let bookResp;
    try {
      bookResp = await adapter.createReversePickup({
        reverseShipmentId: revId,
        reverseShipmentNumber: revNum,
        rmaNumber: rma.rma_number,
        serviceCode: input.serviceCode,
        environment: acct.environment,
        credentials: creds,
        pickupContactName: input.pickupContactName,
        pickupContactPhone: input.pickupContactPhone ?? null,
        pickupAddressLine1: input.pickupAddressLine1,
        pickupCity: input.pickupCity,
        pickupState: input.pickupState,
        pickupPostalCode: input.pickupPostalCode,
        pickupCountry: input.pickupCountry,
        returnWarehouseName: wh.name,
        returnCity: wh.city,
        returnState: wh.state,
        returnPostalCode: wh.postal_code,
        returnCountry: wh.country,
        packageCount: input.packageCount,
        weightKg: input.weightKg,
        lengthCm: input.lengthCm ?? null,
        widthCm: input.widthCm ?? null,
        heightCm: input.heightCm ?? null,
        scheduledPickupDate: input.scheduledPickupDate ?? null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reverse pickup booking failed';
      throw new AppError({ statusCode: 502, code: 'SERVICE_UNAVAILABLE', message: msg });
    }

    const initialPickupStatus: ReversePickupStatus = input.scheduledPickupDate
      ? 'pickup_scheduled'
      : 'pickup_requested';

    return withTransaction(pool, async (tx) => {
      await tx.query(
        `INSERT INTO reverse_shipments (
           id, reverse_shipment_number, rma_id, warehouse_id, client_id, order_id,
           carrier_account_id, provider_code, service_code, execution_mode,
           carrier_order_ref, carrier_shipment_ref, awb_tracking_number,
           booking_status, pickup_status, warehouse_arrival_status,
           pickup_contact_name, pickup_contact_phone, pickup_address_line1,
           pickup_city, pickup_state, pickup_postal_code, pickup_country,
           package_count, weight_kg, length_cm, width_cm, height_cm,
           scheduled_pickup_date, label_format, label_payload, label_url,
           quoted_rate, currency, idempotency_key, raw_response, booked_by, last_synced_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10,
           $11, $12, $13,
           $14, $15, 'not_arrived',
           $16, $17, $18,
           $19, $20, $21, $22,
           $23, $24, $25, $26, $27,
           $28::date, $29, $30, $31,
           $32, $33, $34, $35::jsonb, $36, CURRENT_TIMESTAMP
         )`,
        [
          revId,
          revNum,
          rma.id,
          rma.warehouse_id,
          rma.client_id,
          rma.order_id,
          acct.id,
          acct.provider_code,
          input.serviceCode,
          bookResp.executionMode,
          bookResp.carrierOrderRef,
          bookResp.carrierShipmentRef,
          bookResp.awbTrackingNumber,
          bookResp.labelPayload || bookResp.labelUrl ? 'label_ready' : 'booked',
          initialPickupStatus,
          input.pickupContactName,
          input.pickupContactPhone ?? null,
          input.pickupAddressLine1,
          input.pickupCity,
          input.pickupState,
          input.pickupPostalCode,
          input.pickupCountry,
          input.packageCount,
          input.weightKg,
          input.lengthCm ?? null,
          input.widthCm ?? null,
          input.heightCm ?? null,
          input.scheduledPickupDate ?? null,
          bookResp.labelFormat,
          bookResp.labelPayload,
          bookResp.labelUrl ?? null,
          bookResp.quotedRate,
          bookResp.currency,
          input.idempotencyKey,
          JSON.stringify(bookResp.rawResponse),
          principal.userId,
        ],
      );

      // Update RMA reference metadata only (NEVER alter rma_requests.status)
      await tx.query(
        `UPDATE rma_requests
         SET carrier_name = $2,
             tracking_number = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [rma.id, acct.account_name, bookResp.awbTrackingNumber],
      );

      await this.repo.insertTrackingEventIfNew(tx, {
        reverseShipmentId: revId,
        rmaId: rma.id,
        warehouseId: rma.warehouse_id,
        providerCode: acct.provider_code,
        providerEventId: `rev-book-${revId}`,
        canonicalStatus: initialPickupStatus,
        rawStatus: initialPickupStatus.toUpperCase(),
        locationText: `${input.pickupCity}, ${input.pickupState}`,
        description: `Reverse pickup booked (${acct.account_name}) · AWB ${bookResp.awbTrackingNumber}`,
        eventTimestamp: new Date().toISOString(),
        source: 'booking',
        rawPayload: bookResp.rawResponse,
      });

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id, new_value)
         VALUES ($1, 'reverse_shipment', $2, $3, 'reverse_pickup_booked', $4, $5, $6, $7::jsonb)`,
        [
          randomUUID(),
          revId,
          rma.warehouse_id,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify({
            rmaId: rma.id,
            rmaNumber: rma.rma_number,
            awb: bookResp.awbTrackingNumber,
            mode: bookResp.executionMode,
          }),
        ],
      );

      const saved = (await this.repo.findById(tx, revId))!;
      const events = await this.repo.listTrackingEvents(tx, revId);
      return mapReverseShipment(saved, events);
    });
  }

  public async getReverseLabel(
    principal: RequestPrincipal,
    reverseShipmentId: string,
    incrementReprint = true,
  ): Promise<{ format: string; payload: string; awb: string | null; reprintCount: number }> {
    const pool = this.requirePool();
    const row = await this.repo.findById(pool, reverseShipmentId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Reverse shipment not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);
    if (!row.label_payload) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Return label is not available.' });
    }

    let reprintCount = row.label_reprint_count;
    if (incrementReprint) {
      const upRes = await pool.query<{ label_reprint_count: number }>(
        `UPDATE reverse_shipments
         SET label_reprint_count = label_reprint_count + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING label_reprint_count`,
        [reverseShipmentId],
      );
      reprintCount = upRes.rows[0]?.label_reprint_count ?? reprintCount + 1;
    }

    return {
      format: row.label_format ?? 'svg',
      payload: row.label_payload,
      awb: row.awb_tracking_number,
      reprintCount,
    };
  }

  public async syncReverseTracking(
    principal: RequestPrincipal,
    reverseShipmentId: string,
  ): Promise<ReverseShipment> {
    const pool = this.requirePool();
    const row = await this.repo.findById(pool, reverseShipmentId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Reverse shipment not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);
    if (!row.awb_tracking_number || !row.carrier_account_id) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Reverse shipment has no AWB.' });
    }

    const acct = (await this.carrierRepo.findAccountById(pool, row.carrier_account_id))!;
    const adapter = this.getAdapter(acct.provider_code);
    const rawEvents = await adapter.getTracking({
      awbTrackingNumber: row.awb_tracking_number,
      environment: acct.environment,
      credentials: this.decryptCredentials(acct),
    });

    await this.applyNormalizedReverseEvents(row.id, rawEvents, 'poll');
    const refreshed = (await this.repo.findById(pool, row.id))!;
    const events = await this.repo.listTrackingEvents(pool, row.id);
    return mapReverseShipment(refreshed, events);
  }

  public async ingestReverseWebhook(params: {
    accountId: string;
    signatureHeader?: string;
    rawBody: string;
    payload: Record<string, unknown>;
  }): Promise<{ processed: number; deduplicated: number }> {
    const pool = this.requirePool();
    const acct = await this.carrierRepo.findAccountById(pool, params.accountId);
    if (!acct || !acct.is_active) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Active carrier account not found.' });
    }

    if (!acct.webhook_secret_ciphertext || !acct.webhook_secret_iv || !acct.webhook_secret_tag) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Carrier account does not have a webhook secret configured.',
      });
    }

    if (!params.signatureHeader) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Missing webhook signature header.',
      });
    }
    const secret = decryptSecret(
      {
        ciphertextB64: acct.webhook_secret_ciphertext,
        ivB64: acct.webhook_secret_iv,
        authTagB64: acct.webhook_secret_tag,
      },
      this.secretKey,
    );
    const expected = createHmac('sha256', secret).update(params.rawBody).digest('hex');
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(params.signatureHeader.trim(), 'hex');
    if (a.length === 0 || a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Invalid webhook HMAC signature.',
      });
    }

    const awb = String(params.payload.awb ?? params.payload.awb_code ?? '').trim();
    if (!awb) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Webhook payload missing AWB.' });
    }

    const rev = await this.repo.findByAwb(pool, awb);
    if (!rev || rev.carrier_account_id !== acct.id || rev.warehouse_id !== acct.warehouse_id) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: `No reverse shipment found for AWB ${awb}.` });
    }

    const adapter = this.getAdapter(acct.provider_code);
    const rawEvents = adapter.parseWebhook({ rawBody: params.rawBody, payload: params.payload });
    return this.applyNormalizedReverseEvents(rev.id, rawEvents, 'webhook');
  }

  private async applyNormalizedReverseEvents(
    reverseShipmentId: string,
    rawEvents: CarrierNormalizedEvent[],
    source: 'webhook' | 'poll',
  ): Promise<{ processed: number; deduplicated: number }> {
    const pool = this.requirePool();
    let processed = 0;
    let deduplicated = 0;

    await withTransaction(pool, async (tx) => {
      const row = (await this.repo.findById(tx, reverseShipmentId))!;
      const existingEvents = await this.repo.listTrackingEvents(tx, reverseShipmentId);
      let currentStatus = row.pickup_status;
      let latestTs = existingEvents[0]?.eventTimestamp ?? null;

      for (const ev of rawEvents) {
        const canonical = mapRawToReverseStatus(ev.rawStatus);
        const inserted = await this.repo.insertTrackingEventIfNew(tx, {
          reverseShipmentId: row.id,
          rmaId: row.rma_id,
          warehouseId: row.warehouse_id,
          providerCode: row.provider_code,
          providerEventId: ev.providerEventId,
          canonicalStatus: canonical,
          rawStatus: ev.rawStatus,
          locationText: ev.locationText,
          description: ev.description,
          eventTimestamp: ev.eventTimestamp,
          source,
          rawPayload: ev.rawPayload,
        });

        if (!inserted) {
          deduplicated += 1;
          continue;
        }
        processed += 1;

        if (shouldAdvanceReverseStatus(currentStatus, canonical, latestTs, ev.eventTimestamp)) {
          currentStatus = canonical;
          latestTs = ev.eventTimestamp;
        }
      }

      // Carrier delivery updates warehouse_arrival_status ONLY to 'carrier_delivered'
      // NEVER sets rma_requests.status = 'received' or touches inventory_ledger_entries
      const nextArrival =
        currentStatus === 'delivered_to_warehouse' && row.warehouse_arrival_status === 'not_arrived'
          ? 'carrier_delivered'
          : row.warehouse_arrival_status;

      await tx.query(
        `UPDATE reverse_shipments
         SET pickup_status = $2,
             warehouse_arrival_status = $3,
             last_synced_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [reverseShipmentId, currentStatus, nextArrival],
      );
    });

    return { processed, deduplicated };
  }

  public async reschedulePickup(
    principal: RequestPrincipal,
    reverseShipmentId: string,
    input: RescheduleReversePickupInput,
    actor: AuditActorContext,
  ): Promise<ReverseShipment> {
    const pool = this.requirePool();
    const row = await this.repo.findById(pool, reverseShipmentId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Reverse shipment not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);

    if (
      row.booking_status === 'cancelled' ||
      row.pickup_status === 'delivered_to_warehouse' ||
      row.pickup_status === 'picked_up'
    ) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot reschedule pickup when status is '${row.pickup_status}'.`,
      });
    }

    return withTransaction(pool, async (tx) => {
      await tx.query(
        `UPDATE reverse_shipments
         SET scheduled_pickup_date = $2::date,
             pickup_status = 'pickup_scheduled',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [reverseShipmentId, input.scheduledPickupDate],
      );

      await this.repo.insertTrackingEventIfNew(tx, {
        reverseShipmentId,
        rmaId: row.rma_id,
        warehouseId: row.warehouse_id,
        providerCode: row.provider_code,
        providerEventId: `resched-${reverseShipmentId}-${Date.now()}`,
        canonicalStatus: 'pickup_scheduled',
        rawStatus: 'PICKUP_RESCHEDULED',
        locationText: `${row.pickup_city}, ${row.pickup_state}`,
        description:
          input.notes ?? `Pickup rescheduled for ${input.scheduledPickupDate}`,
        eventTimestamp: new Date().toISOString(),
        source: 'manual',
        rawPayload: { scheduledPickupDate: input.scheduledPickupDate, actorId: actor.actorId },
      });

      const refreshed = (await this.repo.findById(tx, reverseShipmentId))!;
      const events = await this.repo.listTrackingEvents(tx, reverseShipmentId);
      return mapReverseShipment(refreshed, events);
    });
  }

  public async linkGatePass(
    principal: RequestPrincipal,
    reverseShipmentId: string,
    gatePassId: string,
    actor: AuditActorContext,
  ): Promise<ReverseShipment> {
    const pool = this.requirePool();
    const row = await this.repo.findById(pool, reverseShipmentId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Reverse shipment not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);

    const gpRes = await pool.query<{ id: string; warehouse_id: string; pass_number: string }>(
      `SELECT id, warehouse_id, pass_number FROM gate_passes WHERE id = $1`,
      [gatePassId],
    );
    const gp = gpRes.rows[0];
    if (!gp || gp.warehouse_id !== row.warehouse_id) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Gate pass not found in this warehouse.',
      });
    }

    return withTransaction(pool, async (tx) => {
      await tx.query(
        `UPDATE gate_passes SET rma_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [gatePassId, row.rma_id],
      );

      const nextArrival =
        row.warehouse_arrival_status === 'not_arrived' ||
        row.warehouse_arrival_status === 'carrier_delivered'
          ? 'gate_checked_in'
          : row.warehouse_arrival_status;

      await tx.query(
        `UPDATE reverse_shipments
         SET gate_pass_id = $2,
             warehouse_arrival_status = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [reverseShipmentId, gatePassId, nextArrival],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id, new_value)
         VALUES ($1, 'reverse_shipment', $2, $3, 'reverse_gate_linked', $4, $5, $6, $7::jsonb)`,
        [
          randomUUID(),
          reverseShipmentId,
          row.warehouse_id,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify({ gatePassId, passNumber: gp.pass_number, rmaId: row.rma_id }),
        ],
      );

      const refreshed = (await this.repo.findById(tx, reverseShipmentId))!;
      const events = await this.repo.listTrackingEvents(tx, reverseShipmentId);
      return mapReverseShipment(refreshed, events);
    });
  }

  public async cancelReverseShipment(
    principal: RequestPrincipal,
    reverseShipmentId: string,
    input: CancelReverseShipmentInput,
    actor: AuditActorContext,
  ): Promise<ReverseShipment> {
    const pool = this.requirePool();
    const row = await this.repo.findById(pool, reverseShipmentId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Reverse shipment not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);

    if (row.booking_status === 'cancelled') {
      const events = await this.repo.listTrackingEvents(pool, reverseShipmentId);
      return mapReverseShipment(row, events);
    }
    if (row.pickup_status === 'delivered_to_warehouse') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot cancel a reverse shipment already delivered to warehouse.',
      });
    }

    if (row.carrier_account_id) {
      const acct = await this.carrierRepo.findAccountById(pool, row.carrier_account_id);
      if (acct) {
        const adapter = this.getAdapter(acct.provider_code);
        await adapter.cancelShipment({
          carrierOrderRef: row.carrier_order_ref ?? row.reverse_shipment_number,
          awbTrackingNumber: row.awb_tracking_number,
          environment: acct.environment,
          credentials: this.decryptCredentials(acct),
        });
      }
    }

    return withTransaction(pool, async (tx) => {
      await tx.query(
        `UPDATE reverse_shipments
         SET booking_status = 'cancelled',
             pickup_status = 'cancelled',
             cancelled_by = $2,
             cancelled_at = CURRENT_TIMESTAMP,
             cancel_reason = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [reverseShipmentId, principal.userId, input.reason],
      );

      await this.repo.insertTrackingEventIfNew(tx, {
        reverseShipmentId,
        rmaId: row.rma_id,
        warehouseId: row.warehouse_id,
        providerCode: row.provider_code,
        providerEventId: `rev-cancel-${reverseShipmentId}`,
        canonicalStatus: 'cancelled',
        rawStatus: 'CANCELLED',
        locationText: null,
        description: `Reverse pickup cancelled: ${input.reason}`,
        eventTimestamp: new Date().toISOString(),
        source: 'manual',
        rawPayload: { reason: input.reason, actorId: actor.actorId },
      });

      const refreshed = (await this.repo.findById(tx, reverseShipmentId))!;
      const events = await this.repo.listTrackingEvents(tx, reverseShipmentId);
      return mapReverseShipment(refreshed, events);
    });
  }
}
