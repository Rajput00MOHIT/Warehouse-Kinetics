import { randomUUID } from 'node:crypto';
import {
  CreateInboundOrderSchema,
  CreateOutboundOrderSchema,
  type CreateConnectorInput,
  type EnqueueOutboxEventInput,
  type InboundWebhookBody,
  type IntegrationConnector,
  type IntegrationInboundEvent,
  type IntegrationOutboxItem,
  type ListConnectorsQuery,
  type ListInboundEventsQuery,
  type ListOutboxQuery,
  type RotateCredentialInput,
  type UpdateConnectorInput,
} from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh04Service } from '../wh04/wh04.service.js';
import { Wh08Service } from '../wh08/wh08.service.js';
import {
  computeHmacSignature,
  computeRequestFingerprint,
  decryptSecret,
  encryptSecret,
  hashApiKey,
  maskSecretHint,
  sanitizeHeaders,
  validateOutboundEndpointUrl,
  validateOutboundEndpointUrlWithDns,
  verifyHmacSignature,
} from './wh15.crypto.js';
import {
  Wh15Repository,
  type ConnectorRow,
  type CredentialRow,
  type InboundEventRow,
  type OutboxRow,
} from './wh15.repository.js';

const REPLAY_WINDOW_SECONDS = 300; // ±5 minutes
const BACKOFF_SECONDS = [30, 120, 600, 1800, 7200];

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) return;
  if (principal.warehouseIds.length === 0 || !principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have access to this warehouse.',
    });
  }
}

function getEffectiveWarehouseIds(
  principal: RequestPrincipal,
  requestedWarehouseId?: string,
): string[] | undefined {
  if (requestedWarehouseId) {
    assertWarehouseScope(principal, requestedWarehouseId);
    return [requestedWarehouseId];
  }
  if (principal.hasGlobalWarehouseAccess) return undefined;
  if (principal.warehouseIds.length === 0) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'No warehouse access is assigned to this user.',
    });
  }
  return principal.warehouseIds;
}

function mapConnector(row: ConnectorRow, creds: CredentialRow[]): IntegrationConnector {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    connectorCode: row.connector_code,
    name: row.name,
    connectorType: row.connector_type,
    authMode: row.auth_mode,
    endpointUrl: row.endpoint_url,
    subscribedEvents: Array.isArray(row.subscribed_events) ? row.subscribed_events : [],
    status: row.status,
    configMetadata: row.config_metadata ?? {},
    version: row.version,
    credentialHints: creds.map((c) => ({
      credentialKind: c.credential_kind,
      keyVersion: c.key_version,
      maskedHint: c.masked_hint,
      status: c.status,
    })),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapInboundEvent(row: InboundEventRow): IntegrationInboundEvent {
  return {
    id: row.id,
    connectorId: row.connector_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    externalEventId: row.external_event_id,
    eventType: row.event_type,
    signatureStatus: row.signature_status,
    processingStatus: row.processing_status,
    targetModule: row.target_module,
    targetEntityId: row.target_entity_id,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    correlationId: row.correlation_id,
    receivedAt: toIso(row.received_at),
    processedAt: row.processed_at ? toIso(row.processed_at) : null,
    payloadPurgedAt: row.payload_purged_at ? toIso(row.payload_purged_at) : null,
  };
}

function mapOutboxItem(row: OutboxRow): IntegrationOutboxItem {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    connectorId: row.connector_id,
    eventType: row.event_type,
    eventVersion: row.event_version,
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    idempotencyKey: row.idempotency_key,
    status: row.status,
    attemptCount: row.attempt_count,
    maxAttempts: row.max_attempts,
    nextAttemptAt: toIso(row.next_attempt_at),
    lastHttpStatus: row.last_http_status,
    lastError: row.last_error,
    correlationId: row.correlation_id,
    deliveredAt: row.delivered_at ? toIso(row.delivered_at) : null,
    payloadPurgedAt: row.payload_purged_at ? toIso(row.payload_purged_at) : null,
    createdAt: toIso(row.created_at),
  };
}

export class Wh15Service {
  private readonly repo: Wh15Repository;
  private readonly wh04Service: Wh04Service;
  private readonly wh08Service: Wh08Service;

  constructor(
    private readonly pool: DbPool,
    private readonly config: Pick<AppConfig, 'NODE_ENV' | 'INTEGRATION_SECRET_KEY'> & {
      OUTBOUND_DELIVERY_TIMEOUT_MS?: number;
    },
  ) {
    this.repo = new Wh15Repository(pool);
    this.wh04Service = new Wh04Service(pool);
    this.wh08Service = new Wh08Service(pool);
  }

  async createConnector(
    principal: RequestPrincipal,
    input: CreateConnectorInput,
    actor: AuditActorContext,
  ): Promise<IntegrationConnector> {
    assertWarehouseScope(principal, input.warehouseId);
    if (input.endpointUrl) {
      validateOutboundEndpointUrl(input.endpointUrl, this.config.NODE_ENV);
    }

    return withTransaction(this.pool, async (tx) => {
      const connectorId = randomUUID();
      const created = await this.repo.createConnector(tx, {
        id: connectorId,
        warehouseId: input.warehouseId,
        clientId: input.clientId ?? null,
        connectorCode: input.connectorCode,
        name: input.name,
        connectorType: input.connectorType,
        authMode: input.authMode,
        endpointUrl: input.endpointUrl ?? null,
        subscribedEvents: input.subscribedEvents,
        configMetadata: input.configMetadata,
        createdBy: principal.userId,
      });

      const creds: CredentialRow[] = [];
      if (input.signingSecret) {
        const enc = encryptSecret(input.signingSecret, this.config.INTEGRATION_SECRET_KEY);
        creds.push(
          await this.repo.insertCredential(tx, {
            id: randomUUID(),
            connectorId,
            warehouseId: input.warehouseId,
            credentialKind: 'signing_secret',
            keyVersion: 1,
            maskedHint: maskSecretHint(input.signingSecret),
            encryptedCiphertext: enc.ciphertextB64,
            ivB64: enc.ivB64,
            authTagB64: enc.authTagB64,
            createdBy: principal.userId,
          }),
        );
      }
      if (input.apiKey) {
        creds.push(
          await this.repo.insertCredential(tx, {
            id: randomUUID(),
            connectorId,
            warehouseId: input.warehouseId,
            credentialKind: 'api_key',
            keyVersion: 1,
            maskedHint: maskSecretHint(input.apiKey),
            apiKeyHash: hashApiKey(input.apiKey),
            createdBy: principal.userId,
          }),
        );
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'integration_connector',
        entityId: connectorId,
        warehouseId: input.warehouseId,
        action: 'wh15_connector_created',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        newValue: { connectorCode: created.connector_code, status: created.status },
      });

      return mapConnector(created, creds);
    });
  }

  async updateConnector(
    principal: RequestPrincipal,
    connectorId: string,
    input: UpdateConnectorInput,
    actor: AuditActorContext,
  ): Promise<IntegrationConnector> {
    if (input.endpointUrl) {
      validateOutboundEndpointUrl(input.endpointUrl, this.config.NODE_ENV);
    }

    return withTransaction(this.pool, async (tx) => {
      const existing = await this.repo.findConnectorById(tx, connectorId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Connector not found.' });
      }
      assertWarehouseScope(principal, existing.warehouse_id);

      const updated = await this.repo.updateConnector(tx, {
        id: connectorId,
        version: input.version,
        name: input.name,
        endpointUrl: input.endpointUrl,
        subscribedEvents: input.subscribedEvents,
        status: input.status,
        configMetadata: input.configMetadata,
        updatedBy: principal.userId,
      });
      if (!updated) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Connector version conflict.',
        });
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'integration_connector',
        entityId: connectorId,
        warehouseId: existing.warehouse_id,
        action: 'wh15_connector_updated',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: existing.status, version: existing.version },
        newValue: { status: updated.status, version: updated.version },
      });

      const creds = await this.repo.listCredentialsForConnector(tx, connectorId);
      return mapConnector(updated, creds);
    });
  }

  async rotateCredential(
    principal: RequestPrincipal,
    connectorId: string,
    input: RotateCredentialInput,
    actor: AuditActorContext,
  ): Promise<IntegrationConnector> {
    return withTransaction(this.pool, async (tx) => {
      const existing = await this.repo.findConnectorById(tx, connectorId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Connector not found.' });
      }
      assertWarehouseScope(principal, existing.warehouse_id);

      let enc: { ciphertextB64: string; ivB64: string; authTagB64: string } | null = null;
      if (input.credentialKind === 'signing_secret') {
        enc = encryptSecret(input.newSecret, this.config.INTEGRATION_SECRET_KEY);
      }

      const nextVer = await this.repo.transitionOldCredentialsOnRotate(
        tx,
        connectorId,
        input.credentialKind,
        input.keepGraceWindow ? 'rotating_grace' : 'revoked',
      );

      await this.repo.insertCredential(tx, {
        id: randomUUID(),
        connectorId,
        warehouseId: existing.warehouse_id,
        credentialKind: input.credentialKind,
        keyVersion: nextVer,
        maskedHint: maskSecretHint(input.newSecret),
        apiKeyHash: input.credentialKind === 'api_key' ? hashApiKey(input.newSecret) : null,
        encryptedCiphertext: enc?.ciphertextB64 ?? null,
        ivB64: enc?.ivB64 ?? null,
        authTagB64: enc?.authTagB64 ?? null,
        createdBy: principal.userId,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'integration_connector',
        entityId: connectorId,
        warehouseId: existing.warehouse_id,
        action: 'wh15_credential_rotated',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        newValue: {
          credentialKind: input.credentialKind,
          keyVersion: nextVer,
          keepGraceWindow: input.keepGraceWindow,
        },
      });

      const creds = await this.repo.listCredentialsForConnector(tx, connectorId);
      return mapConnector(existing, creds);
    });
  }

  async listConnectors(
    principal: RequestPrincipal,
    query: ListConnectorsQuery & { clientIds?: string[] },
  ): Promise<{ items: IntegrationConnector[]; total: number }> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const res = await this.repo.listConnectors({
      warehouseIds,
      clientIds: query.clientIds,
      status: query.status,
      page: query.page,
      pageSize: query.pageSize,
    });
    const items = await Promise.all(
      res.items.map(async (c) => mapConnector(c, await this.repo.listCredentialsForConnector(this.pool, c.id))),
    );
    return { items, total: res.total };
  }

  async listInboundEvents(
    principal: RequestPrincipal,
    query: ListInboundEventsQuery,
  ): Promise<{ items: IntegrationInboundEvent[]; total: number }> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const res = await this.repo.listInboundEvents({
      warehouseIds,
      connectorId: query.connectorId,
      processingStatus: query.processingStatus,
      page: query.page,
      pageSize: query.pageSize,
    });
    return { items: res.items.map(mapInboundEvent), total: res.total };
  }

  async listOutbox(
    principal: RequestPrincipal,
    query: ListOutboxQuery & { clientIds?: string[] },
  ): Promise<{ items: IntegrationOutboxItem[]; total: number }> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const res = await this.repo.listOutbox({
      warehouseIds,
      clientIds: query.clientIds,
      connectorId: query.connectorId,
      status: query.status,
      page: query.page,
      pageSize: query.pageSize,
    });
    return { items: res.items.map(mapOutboxItem), total: res.total };
  }

  /**
   * Machine-to-machine inbound webhook ingestion (separate from ops_session).
   * Routes validated payloads through authoritative WH-04 / WH-08 services.
   */
  async ingestWebhook(input: {
    connectorId: string;
    timestampHeader: string | undefined;
    signatureHeader: string | undefined;
    apiKeyHeader: string | undefined;
    rawBodyText: string;
    headers: Record<string, unknown>;
    body: InboundWebhookBody;
    requestId: string;
  }): Promise<{ status: 'processed' | 'duplicate_ignored'; event: IntegrationInboundEvent }> {
    const connector = await this.repo.findConnectorById(this.pool, input.connectorId);
    if (!connector || connector.status !== 'active') {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Connector not found or inactive.',
      });
    }

    if (connector.client_id && connector.client_id !== input.body.clientId) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Webhook clientId does not match connector allocation.',
      });
    }

    // 1. Timestamp replay-window check (±5 minutes)
    const tsSec = Number(input.timestampHeader);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > REPLAY_WINDOW_SECONDS) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Webhook timestamp is missing or outside the allowed replay window.',
      });
    }

    // 2. Authenticate machine credentials
    const creds = await this.repo.getActiveCredentials(this.pool, connector.id);
    if (connector.auth_mode === 'hmac_sha256' || connector.auth_mode === 'hmac_and_api_key') {
      const signingCreds = creds.filter((c) => c.credential_kind === 'signing_secret');
      if (signingCreds.length === 0 || !input.signatureHeader) {
        throw new AppError({
          statusCode: 401,
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Missing HMAC signature or signing credential.',
        });
      }
      const verified = signingCreds.some((c) => {
        if (!c.encrypted_ciphertext || !c.iv_b64 || !c.auth_tag_b64) return false;
        const secret = decryptSecret(
          {
            ciphertextB64: c.encrypted_ciphertext,
            ivB64: c.iv_b64,
            authTagB64: c.auth_tag_b64,
          },
          this.config.INTEGRATION_SECRET_KEY,
        );
        return verifyHmacSignature(secret, input.timestampHeader!, input.rawBodyText, input.signatureHeader!);
      });
      if (!verified) {
        throw new AppError({
          statusCode: 401,
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Invalid webhook HMAC signature.',
        });
      }
    }

    if (connector.auth_mode === 'api_key' || connector.auth_mode === 'hmac_and_api_key') {
      if (!input.apiKeyHeader) {
        throw new AppError({
          statusCode: 401,
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Missing API key.',
        });
      }
      const providedHash = hashApiKey(input.apiKeyHeader);
      const apiMatched = creds.some(
        (c) => c.credential_kind === 'api_key' && c.api_key_hash === providedHash,
      );
      if (!apiMatched) {
        throw new AppError({
          statusCode: 401,
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Invalid API key.',
        });
      }
    }

    // 3. Idempotency check
    const fingerprint = computeRequestFingerprint(input.body);
    const existing = await this.repo.findInboundByExternalId(
      this.pool,
      connector.id,
      input.body.externalEventId,
    );
    let eventId: string;
    if (existing) {
      if (existing.request_fingerprint !== fingerprint) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Duplicate externalEventId with mismatched payload fingerprint.',
        });
      }
      if (existing.processing_status !== 'dead_letter') {
        return { status: 'duplicate_ignored', event: mapInboundEvent(existing) };
      }
      eventId = existing.id;
      await this.pool.query(
        `UPDATE integration_inbound_events
         SET processing_status = 'accepted',
             error_code = NULL,
             error_message = NULL
         WHERE id = $1`,
        [eventId],
      );
    } else {
      // 4. Persist sanitized inbound event + route to authoritative WH-04 / WH-08 service
      eventId = randomUUID();
      await this.repo.insertInboundEvent(this.pool, {
        id: eventId,
        connectorId: connector.id,
        warehouseId: connector.warehouse_id,
        clientId: input.body.clientId,
        externalEventId: input.body.externalEventId,
        eventType: input.body.eventType,
        requestFingerprint: fingerprint,
        signatureStatus: 'verified',
        processingStatus: 'accepted',
        sanitizedHeaders: sanitizeHeaders(input.headers),
        payload: input.body as unknown as Record<string, unknown>,
        correlationId: input.requestId,
      });
    }

    const machinePrincipal: RequestPrincipal = {
      userId: connector.created_by,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: false,
      warehouseIds: [connector.warehouse_id],
    };
    const machineActor: AuditActorContext = {
      actorId: connector.created_by,
      actorRole: 'integration_machine',
      requestId: input.requestId,
    };

    try {
      let targetModule: string | null = null;
      let targetEntityId: string | null = null;

      if (input.body.eventType === 'outbound_order') {
        const parsedOrder = CreateOutboundOrderSchema.parse({
          ...input.body.payload,
          warehouseId: connector.warehouse_id,
          clientId: input.body.clientId,
          idempotencyKey: `wh15:${connector.id}:${input.body.externalEventId}`,
        });
        const created = await this.wh08Service.createOrder(parsedOrder, machinePrincipal, machineActor);
        targetModule = 'wh08';
        targetEntityId = created.order.id;
      } else if (input.body.eventType === 'inbound_order') {
        const parsedInbound = CreateInboundOrderSchema.parse({
          ...input.body.payload,
          warehouseId: connector.warehouse_id,
          clientId: input.body.clientId,
        });
        const inbound = await this.wh04Service.createInboundOrder(
          parsedInbound,
          machinePrincipal,
          machineActor,
        );
        targetModule = 'wh04';
        targetEntityId = inbound.id;
      } else {
        targetModule = 'wh11';
      }

      await this.repo.updateInboundOutcome(this.pool, {
        id: eventId,
        processingStatus: 'processed',
        targetModule,
        targetEntityId,
      });
      const updated = (await this.repo.findInboundByExternalId(
        this.pool,
        connector.id,
        input.body.externalEventId,
      ))!;
      return { status: 'processed', event: mapInboundEvent(updated) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Downstream validation failed.';
      await this.repo.updateInboundOutcome(this.pool, {
        id: eventId,
        processingStatus: 'dead_letter',
        errorCode: err instanceof AppError ? err.code : 'VALIDATION_ERROR',
        errorMessage: msg,
      });
      throw err;
    }
  }

  async enqueueOutboxEvent(
    principal: RequestPrincipal,
    input: EnqueueOutboxEventInput,
  ): Promise<IntegrationOutboxItem> {
    assertWarehouseScope(principal, input.warehouseId);
    const connector = await this.repo.findConnectorById(this.pool, input.connectorId);
    if (!connector || connector.warehouse_id !== input.warehouseId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Connector not found in warehouse.' });
    }
    const row = await this.repo.enqueueOutbox(this.pool, {
      id: randomUUID(),
      warehouseId: input.warehouseId,
      clientId: input.clientId ?? null,
      connectorId: input.connectorId,
      eventType: input.eventType,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      idempotencyKey: input.idempotencyKey,
      payload: input.payload,
      correlationId: randomUUID(),
    });
    return mapOutboxItem(row);
  }

  /**
   * Claims outbox rows with FOR UPDATE SKIP LOCKED inside a short transaction,
   * closes the DB transaction before HTTP delivery, and records bounded retries/DLQ.
   */
  async processOutboxBatch(workerId = 'wh15-worker', batchSize = 20): Promise<{ processed: number }> {
    const claimed = await withTransaction(this.pool, (tx) =>
      this.repo.claimOutboxBatch(tx, workerId, batchSize),
    );

    for (const item of claimed) {
      const stillOwned = await this.repo.renewOutboxLease(this.pool, item.id, workerId);
      if (!stillOwned) {
        continue;
      }
      const started = Date.now();
      const connector = await this.repo.findConnectorById(this.pool, item.connector_id);
      if (connector?.status === 'paused') {
        await this.pool.query(
          `UPDATE integration_outbound_outbox
           SET status = 'pending',
               locked_by = NULL,
               locked_until = NULL,
               next_attempt_at = CURRENT_TIMESTAMP + INTERVAL '60 seconds',
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND locked_by = $2`,
          [item.id, workerId],
        );
        continue;
      }
      if (!connector || connector.status !== 'active' || !connector.endpoint_url) {
        await withTransaction(this.pool, (tx) =>
          this.repo.recordAttemptAndTransitionOutbox(tx, {
            outboxId: item.id,
            warehouseId: item.warehouse_id,
            workerId,
            attemptNumber: item.attempt_count + 1,
            outcome: 'permanent_failure',
            nextStatus: 'dead_letter',
            errorCode: 'CONNECTOR_INACTIVE',
            errorMessage: 'Connector is inactive or missing endpointUrl.',
            durationMs: Date.now() - started,
          }),
        );
        continue;
      }

      const bodyStr = JSON.stringify({
        eventId: item.id,
        eventType: item.event_type,
        eventVersion: item.event_version,
        warehouseId: item.warehouse_id,
        clientId: item.client_id,
        payload: item.payload,
      });

      const ts = String(Math.floor(Date.now() / 1000));
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Idempotency-Key': item.id,
        'X-WMS-Event-Id': item.id,
        'X-WMS-Timestamp': ts,
      };
      const timeoutMs = this.config.OUTBOUND_DELIVERY_TIMEOUT_MS ?? 10000;

      try {
        try {
          await validateOutboundEndpointUrlWithDns(connector.endpoint_url, this.config.NODE_ENV);
        } catch (ssrfErr) {
          await withTransaction(this.pool, (tx) =>
            this.repo.recordAttemptAndTransitionOutbox(tx, {
              outboxId: item.id,
              warehouseId: item.warehouse_id,
              workerId,
              attemptNumber: item.attempt_count + 1,
              outcome: 'permanent_failure',
              nextStatus: 'dead_letter',
              errorCode: 'SSRF_BLOCKED',
              errorMessage: ssrfErr instanceof Error ? ssrfErr.message : 'Outbound endpointUrl blocked by SSRF policy.',
              durationMs: Date.now() - started,
            }),
          );
          continue;
        }

        const signingCreds = await this.repo.getActiveCredentials(this.pool, connector.id, 'signing_secret');
        if (signingCreds[0]?.encrypted_ciphertext && signingCreds[0].iv_b64 && signingCreds[0].auth_tag_b64) {
          const secret = decryptSecret(
            {
              ciphertextB64: signingCreds[0].encrypted_ciphertext,
              ivB64: signingCreds[0].iv_b64,
              authTagB64: signingCreds[0].auth_tag_b64,
            },
            this.config.INTEGRATION_SECRET_KEY,
          );
          headers['X-WMS-Signature'] = computeHmacSignature(secret, ts, bodyStr);
        }

        const leaseTimer = setInterval(() => {
          void this.repo.renewOutboxLease(this.pool, item.id, workerId).catch(() => {});
        }, 25_000);
        let response: Response;
        try {
          response = await fetch(connector.endpoint_url, {
            method: 'POST',
            headers,
            body: bodyStr,
            redirect: 'manual',
            signal: AbortSignal.timeout(timeoutMs),
          });
        } finally {
          clearInterval(leaseTimer);
        }
        const durationMs = Date.now() - started;

        if (response.ok) {
          await withTransaction(this.pool, (tx) =>
            this.repo.recordAttemptAndTransitionOutbox(tx, {
              outboxId: item.id,
              warehouseId: item.warehouse_id,
              workerId,
              attemptNumber: item.attempt_count + 1,
              outcome: 'success',
              nextStatus: 'delivered',
              httpStatus: response.status,
              durationMs,
            }),
          );
        } else {
          const isRedirect = response.status >= 300 && response.status < 400;
          const isPermanent =
            isRedirect ||
            (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429);
          const nextAttempt = item.attempt_count + 1;
          const exhausted = isPermanent || nextAttempt >= item.max_attempts;
          const backoffSec = BACKOFF_SECONDS[Math.min(nextAttempt - 1, BACKOFF_SECONDS.length - 1)]!;
          const jitterMs = Math.floor(Math.random() * 1000);
          await withTransaction(this.pool, (tx) =>
            this.repo.recordAttemptAndTransitionOutbox(tx, {
              outboxId: item.id,
              warehouseId: item.warehouse_id,
              workerId,
              attemptNumber: nextAttempt,
              outcome: isPermanent ? 'permanent_failure' : 'transient_failure',
              nextStatus: exhausted ? 'dead_letter' : 'failed_retryable',
              nextAttemptAt: exhausted ? null : new Date(Date.now() + backoffSec * 1000 + jitterMs),
              httpStatus: response.status,
              errorCode: isRedirect ? 'HTTP_REDIRECT_BLOCKED' : `HTTP_${response.status}`,
              errorMessage: isRedirect
                ? `Outbound redirect (${response.status}) blocked.`
                : `Target returned HTTP ${response.status}`,
              durationMs,
            }),
          );
        }
      } catch (err) {
        const durationMs = Date.now() - started;
        const isDecryptErr = err instanceof AppError;
        const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        const nextAttempt = item.attempt_count + 1;
        const exhausted = isDecryptErr || nextAttempt >= item.max_attempts;
        const backoffSec = BACKOFF_SECONDS[Math.min(nextAttempt - 1, BACKOFF_SECONDS.length - 1)]!;
        const rawMsg = err instanceof Error ? err.message : 'Outbound delivery failed.';
        const safeMsg = rawMsg.slice(0, 500);
        await withTransaction(this.pool, (tx) =>
          this.repo.recordAttemptAndTransitionOutbox(tx, {
            outboxId: item.id,
            warehouseId: item.warehouse_id,
            workerId,
            attemptNumber: nextAttempt,
            outcome: isDecryptErr ? 'permanent_failure' : 'transient_failure',
            nextStatus: exhausted ? 'dead_letter' : 'failed_retryable',
            nextAttemptAt: exhausted ? null : new Date(Date.now() + backoffSec * 1000),
            errorCode: isDecryptErr
              ? 'SECRET_DECRYPT_FAILED'
              : isTimeout
                ? 'DELIVERY_TIMEOUT'
                : 'NETWORK_ERROR',
            errorMessage: isTimeout ? `Outbound delivery timed out after ${timeoutMs}ms.` : safeMsg,
            durationMs,
          }),
        );
      }
    }

    return { processed: claimed.length };
  }

  async replayOutboxEvent(
    principal: RequestPrincipal,
    outboxId: string,
    actor: AuditActorContext,
  ): Promise<IntegrationOutboxItem> {
    return withTransaction(this.pool, async (tx) => {
      const existing = await this.repo.findOutboxById(tx, outboxId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbox item not found.' });
      }
      assertWarehouseScope(principal, existing.warehouse_id);

      if (existing.payload_purged_at || existing.payload === null) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot replay outbox item after its payload has been purged.',
        });
      }

      const connector = await this.repo.findConnectorById(tx, existing.connector_id);
      if (!connector || connector.status !== 'active') {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Connector must be active before replaying a dead-letter event.',
        });
      }

      const replayed = await this.repo.replayDeadLetterOutbox(tx, outboxId, principal.userId);
      if (!replayed) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Only dead_letter outbox items can be replayed.',
        });
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'integration_outbox',
        entityId: outboxId,
        warehouseId: existing.warehouse_id,
        action: 'wh15_dlq_replayed',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: existing.status, attemptCount: existing.attempt_count },
        newValue: { status: replayed.status, attemptCount: replayed.attempt_count },
      });

      return mapOutboxItem(replayed);
    });
  }

  async purgeExpiredPayloads(): Promise<{ inboundPurged: number; outboxPurged: number }> {
    return withTransaction(this.pool, (tx) => this.repo.purgeExpiredPayloads(tx));
  }
}
