import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type {
  BookCarrierShipmentInput,
  CarrierAccount,
  CarrierBooking,
  CarrierProviderCode,
  CarrierRateQuote,
  CreateCarrierAccountInput,
  ListCarrierBookingsQuery,
  UpdateCarrierAccountInput,
} from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import { withTransaction, type DbPool } from '../../db/connection.js';
import {
  assertWarehouseScope,
  type RequestPrincipal,
} from '../../middleware/auth.js';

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
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { decryptSecret, encryptSecret } from '../wh15/wh15.crypto.js';
import {
  shouldAdvanceCarrierStatus,
  type CarrierAdapter,
  type CarrierCredentials,
  type CarrierNormalizedEvent,
} from './carrier.adapter.js';
import {
  CarrierRepository,
  mapCarrierAccount,
  mapCarrierBooking,
  type CarrierAccountRow,
} from './carrier.repository.js';
import { ShiprocketAdapter } from './shiprocket.adapter.js';
import { SandboxCarrierAdapter } from './sandbox.adapter.js';

export class CarrierService {
  private readonly repo = new CarrierRepository();
  private readonly adapters = new Map<CarrierProviderCode, CarrierAdapter>();
  private readonly secretKey: string;

  constructor(
    private readonly pool: DbPool | null,
    config?: Pick<AppConfig, 'INTEGRATION_SECRET_KEY'>,
  ) {
    this.secretKey =
      config?.INTEGRATION_SECRET_KEY ??
      process.env.INTEGRATION_SECRET_KEY ??
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const shiprocket = new ShiprocketAdapter();
    this.adapters.set(shiprocket.providerCode, shiprocket);
    for (const code of ['delhivery', 'bluedart', 'dhl', 'fedex'] as const) {
      this.adapters.set(code, new SandboxCarrierAdapter(code));
    }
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
        message: `Carrier provider '${providerCode}' adapter is not yet registered.`,
      });
    }
    return adapter;
  }

  private decryptAccountCredentials(row: CarrierAccountRow): CarrierCredentials {
    if (!row.encrypted_credentials || !row.iv_b64 || !row.auth_tag_b64) {
      return {};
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

  public async listAccounts(
    principal: RequestPrincipal,
    warehouseId?: string,
  ): Promise<CarrierAccount[]> {
    const pool = this.requirePool();
    const warehouseIds = resolveEffectiveWarehouseIds(principal, warehouseId);
    return this.repo.listAccounts(pool, warehouseIds);
  }

  public async createAccount(
    principal: RequestPrincipal,
    input: CreateCarrierAccountInput,
    actor: AuditActorContext,
  ): Promise<CarrierAccount> {
    const pool = this.requirePool();
    assertWarehouseScope(principal, input.warehouseId);
    this.getAdapter(input.providerCode);

    const credsPayload: CarrierCredentials = {
      ...(input.apiEmail ? { apiEmail: input.apiEmail } : {}),
      ...(input.apiTokenOrKey ? { apiTokenOrKey: input.apiTokenOrKey } : {}),
    };

    let encCreds: { ciphertextB64: string; ivB64: string; authTagB64: string } | null = null;
    let maskedHint: string | null = null;
    if (input.apiEmail || input.apiTokenOrKey) {
      encCreds = encryptSecret(JSON.stringify(credsPayload), this.secretKey);
      const token = input.apiTokenOrKey ?? input.apiEmail ?? '';
      maskedHint = token.length > 6 ? `${token.slice(0, 3)}***${token.slice(-3)}` : '***';
    }

    let encWebhook: { ciphertextB64: string; ivB64: string; authTagB64: string } | null = null;
    if (input.webhookSecret) {
      encWebhook = encryptSecret(input.webhookSecret, this.secretKey);
    }

    const defaultServices =
      input.supportedServices.length > 0
        ? input.supportedServices
        : [
            { serviceCode: 'SR_SURFACE', serviceName: 'Shiprocket Surface Standard', estimatedDays: 4 },
            { serviceCode: 'SR_AIR_EXP', serviceName: 'Shiprocket Air Express', estimatedDays: 2 },
          ];

    return withTransaction(pool, async (tx) => {
      const id = randomUUID();
      const created = await this.repo.insertAccount(tx, {
        id,
        warehouseId: input.warehouseId,
        providerCode: input.providerCode,
        accountName: input.accountName,
        accountCode: input.accountCode,
        environment: input.environment,
        encryptedCredentials: encCreds?.ciphertextB64 ?? null,
        ivB64: encCreds?.ivB64 ?? null,
        authTagB64: encCreds?.authTagB64 ?? null,
        maskedHint,
        webhookSecretCiphertext: encWebhook?.ciphertextB64 ?? null,
        webhookSecretIv: encWebhook?.ivB64 ?? null,
        webhookSecretTag: encWebhook?.authTagB64 ?? null,
        defaultServiceCode: input.defaultServiceCode ?? defaultServices[0]?.serviceCode ?? null,
        supportedServices: defaultServices,
        createdBy: principal.userId,
      });

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id, new_value)
         VALUES ($1, 'carrier_account', $2, $3, 'carrier_account_created', $4, $5, $6, $7::jsonb)`,
        [
          randomUUID(),
          id,
          input.warehouseId,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify(mapCarrierAccount(created)),
        ],
      );

      return mapCarrierAccount(created);
    });
  }

  public async updateAccount(
    principal: RequestPrincipal,
    accountId: string,
    input: UpdateCarrierAccountInput,
    actor: AuditActorContext,
  ): Promise<CarrierAccount> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.findAccountById(tx, accountId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Carrier account not found.' });
      }
      assertWarehouseScope(principal, existing.warehouse_id);
      if (existing.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Carrier account version conflict.' });
      }

      const sets: string[] = ['version = version + 1', 'updated_at = CURRENT_TIMESTAMP'];
      const params: unknown[] = [accountId];

      if (input.accountName !== undefined) {
        params.push(input.accountName);
        sets.push(`account_name = $${params.length}`);
      }
      if (input.isActive !== undefined) {
        params.push(input.isActive);
        sets.push(`is_active = $${params.length}`);
      }
      if (input.defaultServiceCode !== undefined) {
        params.push(input.defaultServiceCode);
        sets.push(`default_service_code = $${params.length}`);
      }
      if (input.supportedServices !== undefined) {
        params.push(JSON.stringify(input.supportedServices));
        sets.push(`supported_services = $${params.length}::jsonb`);
      }

      await tx.query(`UPDATE carrier_accounts SET ${sets.join(', ')} WHERE id = $1`, params);
      const updated = (await this.repo.findAccountById(tx, accountId))!;
      const mapped = mapCarrierAccount(updated);

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id, new_value)
         VALUES ($1, 'carrier_account', $2, $3, 'carrier_account_updated', $4, $5, $6, $7::jsonb)`,
        [
          randomUUID(),
          accountId,
          existing.warehouse_id,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify(mapped),
        ],
      );

      return mapped;
    });
  }

  public async getRatesForShipment(
    principal: RequestPrincipal,
    shipmentId: string,
    carrierAccountId: string,
    weightKg = 1,
  ): Promise<CarrierRateQuote[]> {
    const pool = this.requirePool();
    const shpRes = await pool.query<{
      id: string;
      warehouse_id: string;
      delivery_postal_code: string | null;
    }>(`SELECT id, warehouse_id, delivery_postal_code FROM shipments WHERE id = $1`, [shipmentId]);
    const shp = shpRes.rows[0];
    if (!shp) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
    }
    assertWarehouseScope(principal, shp.warehouse_id);

    const acct = await this.repo.findAccountById(pool, carrierAccountId);
    if (!acct || acct.warehouse_id !== shp.warehouse_id) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Carrier account not found for this warehouse.' });
    }
    const adapter = this.getAdapter(acct.provider_code);
    return adapter.getRates({
      environment: acct.environment,
      credentials: this.decryptAccountCredentials(acct),
      pickupPostalCode: '400001',
      deliveryPostalCode: shp.delivery_postal_code ?? '110001',
      weightKg,
    });
  }

  public async bookShipment(
    principal: RequestPrincipal,
    shipmentId: string,
    input: BookCarrierShipmentInput,
    actor: AuditActorContext,
  ): Promise<CarrierBooking> {
    const pool = this.requirePool();

    const shpRes = await pool.query<{
      id: string;
      shipment_number: string;
      warehouse_id: string;
      client_id: string;
      pack_task_id: string;
      status: string;
      consignee_name: string | null;
      consignee_phone: string | null;
      consignee_email: string | null;
      delivery_address_line1: string | null;
      delivery_city: string | null;
      delivery_state: string | null;
      delivery_postal_code: string | null;
      delivery_country: string | null;
    }>(`SELECT * FROM shipments WHERE id = $1`, [shipmentId]);
    const shp = shpRes.rows[0];
    if (!shp) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
    }
    assertWarehouseScope(principal, shp.warehouse_id);

    if (['dispatched', 'cancelled'].includes(shp.status)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot book carrier for a ${shp.status} shipment.`,
      });
    }

    // Idempotency replay check
    const existingByIdem = await this.repo.findBookingByIdempotency(
      pool,
      shp.warehouse_id,
      input.idempotencyKey,
    );
    if (existingByIdem) {
      if (
        existingByIdem.shipment_id !== shipmentId ||
        existingByIdem.carrier_account_id !== input.carrierAccountId
      ) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Idempotency key already used for a different shipment or carrier account.',
        });
      }
      if (existingByIdem.booking_status === 'failed') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Idempotency key belongs to a failed carrier booking.',
        });
      }
      const events = await this.repo.listTrackingEvents(pool, existingByIdem.id);
      return mapCarrierBooking(existingByIdem, events);
    }

    // Prevent duplicate active booking on same shipment
    const existingActive = await this.repo.findActiveBookingByShipment(pool, shipmentId);
    if (existingActive) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Shipment ${shp.shipment_number} already has an active carrier booking (${existingActive.awb_tracking_number}).`,
      });
    }

    const acct = await this.repo.findAccountById(pool, input.carrierAccountId);
    if (!acct || acct.warehouse_id !== shp.warehouse_id) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Carrier account not found for this warehouse.' });
    }
    if (!acct.is_active) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Carrier account is inactive.' });
    }

    const pkgCountRes = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM pack_packages WHERE task_id = $1`,
      [shp.pack_task_id],
    );
    const pkgCount = Math.max(1, Number(pkgCountRes.rows[0]?.cnt ?? 1));

    const adapter = this.getAdapter(acct.provider_code);
    const creds = this.decryptAccountCredentials(acct);
    const bookingId = randomUUID();

    let bookResp;
    try {
      bookResp = await adapter.createShipment({
        shipmentId: shp.id,
        shipmentNumber: shp.shipment_number,
        serviceCode: input.serviceCode,
        environment: acct.environment,
        credentials: creds,
        consigneeName: shp.consignee_name ?? 'Warehouse Customer',
        consigneePhone: shp.consignee_phone,
        consigneeEmail: shp.consignee_email,
        addressLine1: shp.delivery_address_line1 ?? 'Warehouse Dispatch',
        city: shp.delivery_city ?? 'Mumbai',
        state: shp.delivery_state ?? 'MH',
        postalCode: shp.delivery_postal_code ?? '400001',
        country: shp.delivery_country ?? 'IN',
        packageCount: pkgCount,
        weightKg: input.packageWeightKg ?? 1.5,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Carrier booking request failed';
      await pool.query(
        `INSERT INTO carrier_bookings (
           id, shipment_id, warehouse_id, client_id, carrier_account_id,
           provider_code, service_code, execution_mode, booking_status,
           carrier_tracking_status, idempotency_key, error_message, booked_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'failed','shipment_created',$9,$10,$11)`,
        [
          bookingId,
          shp.id,
          shp.warehouse_id,
          shp.client_id,
          acct.id,
          acct.provider_code,
          input.serviceCode,
          acct.environment === 'production' ? 'live_api' : 'sandbox_fixture',
          input.idempotencyKey,
          msg,
          principal.userId,
        ],
      );
      throw new AppError({ statusCode: 502, code: 'SERVICE_UNAVAILABLE', message: msg });
    }

    return withTransaction(pool, async (tx) => {
      await tx.query(
        `INSERT INTO carrier_bookings (
           id, shipment_id, warehouse_id, client_id, carrier_account_id,
           provider_code, service_code, execution_mode,
           carrier_order_ref, carrier_shipment_ref, awb_tracking_number,
           booking_status, carrier_tracking_status,
           label_url, label_format, label_payload,
           quoted_rate, currency, idempotency_key, raw_response, booked_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'label_ready','shipment_created',$12,$13,$14,$15,$16,$17,$18::jsonb,$19)`,
        [
          bookingId,
          shp.id,
          shp.warehouse_id,
          shp.client_id,
          acct.id,
          acct.provider_code,
          input.serviceCode,
          bookResp.executionMode,
          bookResp.carrierOrderRef,
          bookResp.carrierShipmentRef,
          bookResp.awbTrackingNumber,
          bookResp.labelUrl ?? null,
          bookResp.labelFormat,
          bookResp.labelPayload,
          bookResp.quotedRate,
          bookResp.currency,
          input.idempotencyKey,
          JSON.stringify(bookResp.rawResponse),
          principal.userId,
        ],
      );

      // Update WH-11 shipment carrier metadata & tracking number WITHOUT altering operational status
      await tx.query(
        `UPDATE shipments
         SET carrier_name = $2,
             service_level = $3,
             tracking_number = $4,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [shp.id, acct.account_name, input.serviceCode, bookResp.awbTrackingNumber],
      );

      await this.repo.insertTrackingEventIfNew(tx, {
        bookingId,
        shipmentId: shp.id,
        warehouseId: shp.warehouse_id,
        providerCode: acct.provider_code,
        providerEventId: `book-${bookResp.awbTrackingNumber}`,
        canonicalStatus: 'shipment_created',
        rawStatus: 'AWB_ASSIGNED',
        locationText: null,
        description: `Booked with ${acct.account_name} (${input.serviceCode}) · AWB ${bookResp.awbTrackingNumber}`,
        eventTimestamp: new Date().toISOString(),
        source: 'booking',
        rawPayload: bookResp.rawResponse,
      });

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id, new_value)
         VALUES ($1, 'carrier_booking', $2, $3, 'carrier_shipment_booked', $4, $5, $6, $7::jsonb)`,
        [
          randomUUID(),
          bookingId,
          shp.warehouse_id,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify({
            shipmentId: shp.id,
            awb: bookResp.awbTrackingNumber,
            provider: acct.provider_code,
            mode: bookResp.executionMode,
          }),
        ],
      );

      const saved = (await this.repo.findBookingById(tx, bookingId))!;
      const events = await this.repo.listTrackingEvents(tx, bookingId);
      return mapCarrierBooking(saved, events);
    });
  }

  public async listBookings(
    principal: RequestPrincipal,
    query: ListCarrierBookingsQuery,
  ) {
    const pool = this.requirePool();
    const warehouseIds = resolveEffectiveWarehouseIds(principal, query.warehouseId);
    return this.repo.listBookings(pool, warehouseIds, {
      ...(query.bookingStatus ? { bookingStatus: query.bookingStatus } : {}),
      ...(query.trackingStatus ? { trackingStatus: query.trackingStatus } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async getShipmentCarrierDetail(
    principal: RequestPrincipal,
    shipmentId: string,
  ): Promise<CarrierBooking | null> {
    const pool = this.requirePool();
    const shpRes = await pool.query<{ warehouse_id: string }>(
      `SELECT warehouse_id FROM shipments WHERE id = $1`,
      [shipmentId],
    );
    const shp = shpRes.rows[0];
    if (!shp) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
    }
    assertWarehouseScope(principal, shp.warehouse_id);

    const booking = await this.repo.findActiveBookingByShipment(pool, shipmentId);
    if (!booking) return null;
    const events = await this.repo.listTrackingEvents(pool, booking.id);
    return mapCarrierBooking(booking, events);
  }

  public async getBookingLabel(
    principal: RequestPrincipal,
    bookingId: string,
  ): Promise<{ format: string; payload: string; awb: string | null }> {
    const pool = this.requirePool();
    const booking = await this.repo.findBookingById(pool, bookingId);
    if (!booking) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Carrier booking not found.' });
    }
    assertWarehouseScope(principal, booking.warehouse_id);
    if (!booking.label_payload) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Label payload not available for this booking.' });
    }
    return {
      format: booking.label_format ?? 'svg',
      payload: booking.label_payload,
      awb: booking.awb_tracking_number,
    };
  }

  public async syncBookingTracking(
    principal: RequestPrincipal,
    bookingId: string,
  ): Promise<CarrierBooking> {
    const pool = this.requirePool();
    const booking = await this.repo.findBookingById(pool, bookingId);
    if (!booking) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Carrier booking not found.' });
    }
    assertWarehouseScope(principal, booking.warehouse_id);
    if (!booking.awb_tracking_number) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Booking has no AWB tracking number.' });
    }

    const acct = (await this.repo.findAccountById(pool, booking.carrier_account_id))!;
    const adapter = this.getAdapter(acct.provider_code);
    const events = await adapter.getTracking({
      awbTrackingNumber: booking.awb_tracking_number,
      environment: acct.environment,
      credentials: this.decryptAccountCredentials(acct),
    });

    await this.applyNormalizedEvents(booking.id, events, 'poll');
    const refreshed = (await this.repo.findBookingById(pool, booking.id))!;
    const allEvents = await this.repo.listTrackingEvents(pool, booking.id);
    return mapCarrierBooking(refreshed, allEvents);
  }

  public async cancelBooking(
    principal: RequestPrincipal,
    bookingId: string,
    actor: AuditActorContext,
  ): Promise<CarrierBooking> {
    const pool = this.requirePool();
    const booking = await this.repo.findBookingById(pool, bookingId);
    if (!booking) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Carrier booking not found.' });
    }
    assertWarehouseScope(principal, booking.warehouse_id);
    if (booking.booking_status === 'cancelled') {
      const events = await this.repo.listTrackingEvents(pool, booking.id);
      return mapCarrierBooking(booking, events);
    }

    const acct = (await this.repo.findAccountById(pool, booking.carrier_account_id))!;
    const adapter = this.getAdapter(acct.provider_code);
    await adapter.cancelShipment({
      carrierOrderRef: booking.carrier_order_ref ?? booking.shipment_id,
      awbTrackingNumber: booking.awb_tracking_number,
      environment: acct.environment,
      credentials: this.decryptAccountCredentials(acct),
    });

    return withTransaction(pool, async (tx) => {
      await tx.query(
        `UPDATE carrier_bookings
         SET booking_status = 'cancelled',
             carrier_tracking_status = 'cancelled',
             cancelled_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [bookingId],
      );

      await this.repo.insertTrackingEventIfNew(tx, {
        bookingId,
        shipmentId: booking.shipment_id,
        warehouseId: booking.warehouse_id,
        providerCode: booking.provider_code,
        providerEventId: `cancel-${bookingId}`,
        canonicalStatus: 'cancelled',
        rawStatus: 'CANCELLED',
        locationText: null,
        description: 'Carrier booking cancelled by warehouse operator.',
        eventTimestamp: new Date().toISOString(),
        source: 'manual',
        rawPayload: {},
      });

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id)
         VALUES ($1, 'carrier_booking', $2, $3, 'carrier_booking_cancelled', $4, $5, $6)`,
        [randomUUID(), bookingId, booking.warehouse_id, actor.actorId, actor.actorRole, actor.requestId],
      );

      const updated = (await this.repo.findBookingById(tx, bookingId))!;
      const events = await this.repo.listTrackingEvents(tx, bookingId);
      return mapCarrierBooking(updated, events);
    });
  }

  public async ingestWebhook(params: {
    accountId: string;
    signatureHeader?: string;
    rawBody: string;
    payload: Record<string, unknown>;
  }): Promise<{ processed: number; deduplicated: number }> {
    const pool = this.requirePool();
    const acct = await this.repo.findAccountById(pool, params.accountId);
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

    const secret = decryptSecret(
      {
        ciphertextB64: acct.webhook_secret_ciphertext,
        ivB64: acct.webhook_secret_iv,
        authTagB64: acct.webhook_secret_tag,
      },
      this.secretKey,
    );
    if (!params.signatureHeader) {
      throw new AppError({ statusCode: 401, code: 'AUTHENTICATION_REQUIRED', message: 'Missing webhook signature.' });
    }
    const expected = createHmac('sha256', secret).update(params.rawBody).digest('hex');
    const a = Buffer.from(params.signatureHeader.trim(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new AppError({ statusCode: 401, code: 'AUTHENTICATION_REQUIRED', message: 'Invalid webhook signature.' });
    }

    const awb = String(params.payload.awb ?? params.payload.awb_code ?? '');
    if (!awb) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Webhook payload missing AWB tracking number.' });
    }

    const booking = await this.repo.findBookingByAwb(pool, awb);
    if (!booking || booking.carrier_account_id !== acct.id || booking.warehouse_id !== acct.warehouse_id) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: `No carrier booking found for AWB ${awb}.` });
    }

    const adapter = this.getAdapter(acct.provider_code);
    const events = adapter.parseWebhook({ rawBody: params.rawBody, payload: params.payload });
    return this.applyNormalizedEvents(booking.id, events, 'webhook');
  }

  private async applyNormalizedEvents(
    bookingId: string,
    events: CarrierNormalizedEvent[],
    source: 'webhook' | 'poll',
  ): Promise<{ processed: number; deduplicated: number }> {
    const pool = this.requirePool();
    let processed = 0;
    let deduplicated = 0;

    await withTransaction(pool, async (tx) => {
      const booking = (await this.repo.findBookingById(tx, bookingId))!;
      const existingEvents = await this.repo.listTrackingEvents(tx, bookingId);
      let currentStatus = booking.carrier_tracking_status;
      let latestTs = existingEvents[0]?.eventTimestamp ?? null;

      for (const ev of events) {
        const inserted = await this.repo.insertTrackingEventIfNew(tx, {
          bookingId: booking.id,
          shipmentId: booking.shipment_id,
          warehouseId: booking.warehouse_id,
          providerCode: booking.provider_code,
          providerEventId: ev.providerEventId,
          canonicalStatus: ev.canonicalStatus,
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

        if (shouldAdvanceCarrierStatus(currentStatus, ev.canonicalStatus, latestTs, ev.eventTimestamp)) {
          currentStatus = ev.canonicalStatus;
          latestTs = ev.eventTimestamp;
        }
      }

      await tx.query(
        `UPDATE carrier_bookings
         SET carrier_tracking_status = $2,
             last_synced_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [bookingId, currentStatus],
      );
    });

    return { processed, deduplicated };
  }

  public async rateShopShipment(
    principal: RequestPrincipal,
    shipmentId: string,
    weightKg = 1.5,
  ): Promise<Array<CarrierRateQuote & { carrierAccountId: string; accountLabel: string }>> {
    const pool = this.requirePool();
    const shpRes = await pool.query<{
      id: string;
      warehouse_id: string;
      delivery_postal_code: string | null;
    }>(`SELECT id, warehouse_id, delivery_postal_code FROM shipments WHERE id = $1`, [shipmentId]);
    const shp = shpRes.rows[0];
    if (!shp) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
    }
    assertWarehouseScope(principal, shp.warehouse_id);

    const accounts = await this.repo.listAccounts(pool, [shp.warehouse_id]);
    const activeAccounts = accounts.filter((a) => a.isActive);
    const quotes: Array<CarrierRateQuote & { carrierAccountId: string; accountLabel: string }> = [];

    for (const acct of activeAccounts) {
      const adapter = this.adapters.get(acct.providerCode);
      if (!adapter) continue;
      const acctRow = await this.repo.findAccountById(pool, acct.id);
      if (!acctRow) continue;
      try {
        const res = await adapter.getRates({
          environment: acct.environment,
          credentials: this.decryptAccountCredentials(acctRow),
          pickupPostalCode: '400001',
          deliveryPostalCode: shp.delivery_postal_code ?? '110001',
          weightKg,
        });
        for (const q of res) {
          quotes.push({
            ...q,
            carrierAccountId: acct.id,
            accountLabel: acct.accountName,
          });
        }
      } catch {
        // Skip accounts that fail rate lookup
      }
    }

    return quotes.sort((a, b) => a.quotedRate - b.quotedRate);
  }

  public async syncAllActiveTracking(): Promise<{ bookingsChecked: number; syncedCount: number }> {
    const pool = this.requirePool();
    const res = await pool.query<{ id: string }>(
      `SELECT id
       FROM carrier_bookings
       WHERE booking_status IN ('booked', 'label_ready')
         AND awb_tracking_number IS NOT NULL
         AND carrier_tracking_status NOT IN ('delivered', 'returned_to_origin', 'cancelled')
       ORDER BY COALESCE(last_synced_at, created_at) ASC
       LIMIT 30`,
    );

    const systemPrincipal: RequestPrincipal = {
      userId: '00000000-0000-0000-0000-000000000000',
      email: 'scheduler@ops.local',
      fullName: 'System Scheduler',
      roles: ['warehouse_admin'],
      warehouseIds: [],
      hasGlobalWarehouseAccess: true,
    };

    let syncedCount = 0;
    for (const row of res.rows) {
      try {
        await this.syncBookingTracking(systemPrincipal, row.id);
        syncedCount += 1;
      } catch {
        // Continue remaining bookings
      }
    }
    return { bookingsChecked: res.rows.length, syncedCount };
  }
}
