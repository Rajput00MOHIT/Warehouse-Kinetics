import { randomUUID } from 'node:crypto';
import type { DbPool, TransactionContext } from '../../db/connection.js';

export type DbClient = DbPool | TransactionContext;

export interface ConnectorRow {
  id: string;
  warehouse_id: string;
  client_id: string | null;
  connector_code: string;
  name: string;
  connector_type: 'inbound_webhook' | 'outbound_webhook' | 'bidirectional';
  auth_mode: 'hmac_sha256' | 'api_key' | 'hmac_and_api_key';
  endpoint_url: string | null;
  subscribed_events: string[];
  status: 'draft' | 'active' | 'paused' | 'disabled' | 'retired';
  config_metadata: Record<string, unknown>;
  version: number;
  created_by: string;
  updated_by: string | null;
  disabled_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface CredentialRow {
  id: string;
  connector_id: string;
  warehouse_id: string;
  credential_kind: 'signing_secret' | 'api_key';
  key_version: number;
  masked_hint: string;
  api_key_hash: string | null;
  encrypted_ciphertext: string | null;
  iv_b64: string | null;
  auth_tag_b64: string | null;
  master_key_id: string;
  status: 'active' | 'rotating_grace' | 'revoked';
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
  created_by: string;
  created_at: Date | string;
}

export interface InboundEventRow {
  id: string;
  connector_id: string;
  warehouse_id: string;
  client_id: string | null;
  external_event_id: string;
  event_type: string;
  request_fingerprint: string;
  signature_status: 'verified' | 'failed_auth' | 'failed_replay';
  processing_status:
    | 'received'
    | 'accepted'
    | 'processed'
    | 'failed_retryable'
    | 'dead_letter'
    | 'duplicate_ignored';
  sanitized_headers: Record<string, unknown>;
  payload: Record<string, unknown> | null;
  payload_purged_at: Date | string | null;
  purge_after_at: Date | string;
  attempt_count: number;
  next_retry_at: Date | string | null;
  target_module: string | null;
  target_entity_id: string | null;
  error_code: string | null;
  error_message: string | null;
  correlation_id: string;
  received_at: Date | string;
  processed_at: Date | string | null;
  replayed_at: Date | string | null;
  replayed_by: string | null;
}

export interface OutboxRow {
  id: string;
  warehouse_id: string;
  client_id: string | null;
  connector_id: string;
  event_type: string;
  event_version: number;
  aggregate_type: string;
  aggregate_id: string;
  idempotency_key: string;
  payload: Record<string, unknown> | null;
  payload_purged_at: Date | string | null;
  purge_after_at: Date | string;
  status: 'pending' | 'processing' | 'delivered' | 'failed_retryable' | 'dead_letter';
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: Date | string;
  locked_by: string | null;
  locked_until: Date | string | null;
  last_http_status: number | null;
  last_error: string | null;
  correlation_id: string;
  delivered_at: Date | string | null;
  replayed_at: Date | string | null;
  replayed_by: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export class Wh15Repository {
  constructor(private readonly pool: DbPool) {}

  async insertAuditLog(
    client: DbClient,
    input: {
      entityType: string;
      entityId: string;
      warehouseId: string;
      action: string;
      actorId: string;
      actorRole: string;
      sourceSystem: string;
      requestId: string;
      previousValue?: unknown;
      newValue?: unknown;
      reason?: string;
    },
  ): Promise<void> {
    await client.query(
      `INSERT INTO audit_logs (
        id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role,
        source_system, request_id, previous_value, new_value, reason
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12)`,
      [
        randomUUID(),
        input.entityType,
        input.entityId,
        input.warehouseId,
        input.action,
        input.actorId,
        input.actorRole,
        input.sourceSystem,
        input.requestId,
        input.previousValue ? JSON.stringify(input.previousValue) : null,
        input.newValue ? JSON.stringify(input.newValue) : null,
        input.reason ?? null,
      ],
    );
  }

  async createConnector(
    client: DbClient,
    input: {
      id: string;
      warehouseId: string;
      clientId?: string | null;
      connectorCode: string;
      name: string;
      connectorType: string;
      authMode: string;
      endpointUrl?: string | null;
      subscribedEvents: string[];
      configMetadata: Record<string, unknown>;
      createdBy: string;
    },
  ): Promise<ConnectorRow> {
    const res = await client.query<ConnectorRow>(
      `INSERT INTO integration_connectors (
        id, warehouse_id, client_id, connector_code, name, connector_type,
        auth_mode, endpoint_url, subscribed_events, status, config_metadata, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, 'draft', $10::jsonb, $11)
      RETURNING *`,
      [
        input.id,
        input.warehouseId,
        input.clientId ?? null,
        input.connectorCode,
        input.name,
        input.connectorType,
        input.authMode,
        input.endpointUrl ?? null,
        JSON.stringify(input.subscribedEvents),
        JSON.stringify(input.configMetadata),
        input.createdBy,
      ],
    );
    return res.rows[0]!;
  }

  async findConnectorById(client: DbClient, id: string): Promise<ConnectorRow | null> {
    const res = await client.query<ConnectorRow>(
      `SELECT * FROM integration_connectors WHERE id = $1`,
      [id],
    );
    return res.rows[0] ?? null;
  }

  async updateConnector(
    client: DbClient,
    input: {
      id: string;
      version: number;
      name?: string | undefined;
      endpointUrl?: string | undefined;
      subscribedEvents?: string[] | undefined;
      status?: string | undefined;
      configMetadata?: Record<string, unknown> | undefined;
      updatedBy: string;
    },
  ): Promise<ConnectorRow | null> {
    const sets: string[] = ['version = version + 1', 'updated_at = CURRENT_TIMESTAMP', 'updated_by = $3'];
    const params: unknown[] = [input.id, input.version, input.updatedBy];
    let idx = 4;

    if (input.name !== undefined) {
      sets.push(`name = $${idx++}`);
      params.push(input.name);
    }
    if (input.endpointUrl !== undefined) {
      sets.push(`endpoint_url = $${idx++}`);
      params.push(input.endpointUrl);
    }
    if (input.subscribedEvents !== undefined) {
      sets.push(`subscribed_events = $${idx++}::jsonb`);
      params.push(JSON.stringify(input.subscribedEvents));
    }
    if (input.status !== undefined) {
      sets.push(`status = $${idx++}`);
      params.push(input.status);
      if (input.status === 'disabled' || input.status === 'retired') {
        sets.push('disabled_at = CURRENT_TIMESTAMP');
      }
    }
    if (input.configMetadata !== undefined) {
      sets.push(`config_metadata = $${idx++}::jsonb`);
      params.push(JSON.stringify(input.configMetadata));
    }

    const res = await client.query<ConnectorRow>(
      `UPDATE integration_connectors SET ${sets.join(', ')} WHERE id = $1 AND version = $2 RETURNING *`,
      params,
    );
    return res.rows[0] ?? null;
  }

  async listConnectors(filters: {
    warehouseIds?: string[] | undefined;
    clientIds?: string[] | undefined;
    status?: string | undefined;
    page: number;
    pageSize: number;
  }): Promise<{ items: ConnectorRow[]; total: number }> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      clauses.push(`warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(filters.warehouseIds);
    }
    if (filters.clientIds !== undefined) {
      clauses.push(`client_id = ANY($${idx++}::uuid[])`);
      params.push(filters.clientIds);
    }
    if (filters.status) {
      clauses.push(`status = $${idx++}`);
      params.push(filters.status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRes = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM integration_connectors ${where}`,
      params,
    );
    const offset = (filters.page - 1) * filters.pageSize;
    const rowsRes = await this.pool.query<ConnectorRow>(
      `SELECT * FROM integration_connectors ${where} ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx}`,
      [...params, filters.pageSize, offset],
    );
    return { items: rowsRes.rows, total: countRes.rows[0]?.total ?? 0 };
  }

  async insertCredential(
    client: DbClient,
    input: {
      id: string;
      connectorId: string;
      warehouseId: string;
      credentialKind: 'signing_secret' | 'api_key';
      keyVersion: number;
      maskedHint: string;
      apiKeyHash?: string | null;
      encryptedCiphertext?: string | null;
      ivB64?: string | null;
      authTagB64?: string | null;
      createdBy: string;
    },
  ): Promise<CredentialRow> {
    const res = await client.query<CredentialRow>(
      `INSERT INTO integration_credentials (
        id, connector_id, warehouse_id, credential_kind, key_version, masked_hint,
        api_key_hash, encrypted_ciphertext, iv_b64, auth_tag_b64, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *`,
      [
        input.id,
        input.connectorId,
        input.warehouseId,
        input.credentialKind,
        input.keyVersion,
        input.maskedHint,
        input.apiKeyHash ?? null,
        input.encryptedCiphertext ?? null,
        input.ivB64 ?? null,
        input.authTagB64 ?? null,
        input.createdBy,
      ],
    );
    return res.rows[0]!;
  }

  async listCredentialsForConnector(client: DbClient, connectorId: string): Promise<CredentialRow[]> {
    const res = await client.query<CredentialRow>(
      `SELECT * FROM integration_credentials WHERE connector_id = $1 ORDER BY key_version DESC`,
      [connectorId],
    );
    return res.rows;
  }

  async getActiveCredentials(
    client: DbClient,
    connectorId: string,
    kind?: 'signing_secret' | 'api_key',
  ): Promise<CredentialRow[]> {
    const params: unknown[] = [connectorId];
    const kindClause = kind ? `AND credential_kind = $2` : '';
    if (kind) params.push(kind);
    const res = await client.query<CredentialRow>(
      `SELECT * FROM integration_credentials
       WHERE connector_id = $1 ${kindClause} AND status IN ('active', 'rotating_grace')
       ORDER BY key_version DESC`,
      params,
    );
    return res.rows;
  }

  async transitionOldCredentialsOnRotate(
    client: DbClient,
    connectorId: string,
    kind: 'signing_secret' | 'api_key',
    newStatus: 'rotating_grace' | 'revoked',
  ): Promise<number> {
    const maxRes = await client.query<{ max_ver: number }>(
      `SELECT COALESCE(MAX(key_version), 0)::int AS max_ver
       FROM integration_credentials WHERE connector_id = $1 AND credential_kind = $2`,
      [connectorId, kind],
    );
    await client.query(
      `UPDATE integration_credentials
       SET status = 'revoked',
           revoked_at = CURRENT_TIMESTAMP
       WHERE connector_id = $1 AND credential_kind = $2 AND status = 'rotating_grace'`,
      [connectorId, kind],
    );
    await client.query(
      `UPDATE integration_credentials
       SET status = $3::varchar,
           revoked_at = CASE WHEN $3::varchar = 'revoked' THEN CURRENT_TIMESTAMP ELSE revoked_at END
       WHERE connector_id = $1 AND credential_kind = $2 AND status = 'active'`,
      [connectorId, kind, newStatus],
    );
    return (maxRes.rows[0]?.max_ver ?? 0) + 1;
  }

  async findInboundByExternalId(
    client: DbClient,
    connectorId: string,
    externalEventId: string,
  ): Promise<InboundEventRow | null> {
    const res = await client.query<InboundEventRow>(
      `SELECT * FROM integration_inbound_events WHERE connector_id = $1 AND external_event_id = $2`,
      [connectorId, externalEventId],
    );
    return res.rows[0] ?? null;
  }

  async insertInboundEvent(
    client: DbClient,
    input: {
      id: string;
      connectorId: string;
      warehouseId: string;
      clientId: string | null;
      externalEventId: string;
      eventType: string;
      requestFingerprint: string;
      signatureStatus: 'verified' | 'failed_auth' | 'failed_replay';
      processingStatus: InboundEventRow['processing_status'];
      sanitizedHeaders: Record<string, unknown>;
      payload: Record<string, unknown>;
      correlationId: string;
    },
  ): Promise<InboundEventRow> {
    const res = await client.query<InboundEventRow>(
      `INSERT INTO integration_inbound_events (
        id, connector_id, warehouse_id, client_id, external_event_id, event_type,
        request_fingerprint, signature_status, processing_status, sanitized_headers,
        payload, purge_after_at, correlation_id
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10::jsonb,
        $11::jsonb, CURRENT_TIMESTAMP + INTERVAL '90 days', $12
      ) RETURNING *`,
      [
        input.id,
        input.connectorId,
        input.warehouseId,
        input.clientId,
        input.externalEventId,
        input.eventType,
        input.requestFingerprint,
        input.signatureStatus,
        input.processingStatus,
        JSON.stringify(input.sanitizedHeaders),
        JSON.stringify(input.payload),
        input.correlationId,
      ],
    );
    return res.rows[0]!;
  }

  async updateInboundOutcome(
    client: DbClient,
    input: {
      id: string;
      processingStatus: InboundEventRow['processing_status'];
      targetModule?: string | null;
      targetEntityId?: string | null;
      errorCode?: string | null;
      errorMessage?: string | null;
    },
  ): Promise<void> {
    await client.query(
      `UPDATE integration_inbound_events
       SET processing_status = $2::varchar,
           target_module = COALESCE($3, target_module),
           target_entity_id = COALESCE($4, target_entity_id),
           error_code = $5,
           error_message = $6,
           processed_at = CASE WHEN $2::varchar = 'processed' THEN CURRENT_TIMESTAMP ELSE processed_at END
       WHERE id = $1`,
      [
        input.id,
        input.processingStatus,
        input.targetModule ?? null,
        input.targetEntityId ?? null,
        input.errorCode ?? null,
        input.errorMessage ?? null,
      ],
    );
  }

  async listInboundEvents(filters: {
    warehouseIds?: string[] | undefined;
    connectorId?: string | undefined;
    processingStatus?: string | undefined;
    page: number;
    pageSize: number;
  }): Promise<{ items: InboundEventRow[]; total: number }> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      clauses.push(`warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(filters.warehouseIds);
    }
    if (filters.connectorId) {
      clauses.push(`connector_id = $${idx++}::uuid`);
      params.push(filters.connectorId);
    }
    if (filters.processingStatus) {
      clauses.push(`processing_status = $${idx++}`);
      params.push(filters.processingStatus);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRes = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM integration_inbound_events ${where}`,
      params,
    );
    const offset = (filters.page - 1) * filters.pageSize;
    const rowsRes = await this.pool.query<InboundEventRow>(
      `SELECT * FROM integration_inbound_events ${where} ORDER BY received_at DESC LIMIT $${idx++} OFFSET $${idx}`,
      [...params, filters.pageSize, offset],
    );
    return { items: rowsRes.rows, total: countRes.rows[0]?.total ?? 0 };
  }

  async enqueueOutbox(
    client: DbClient,
    input: {
      id: string;
      warehouseId: string;
      clientId?: string | null;
      connectorId: string;
      eventType: string;
      aggregateType: string;
      aggregateId: string;
      idempotencyKey: string;
      payload: Record<string, unknown>;
      correlationId: string;
    },
  ): Promise<OutboxRow> {
    const res = await client.query<OutboxRow>(
      `INSERT INTO integration_outbound_outbox (
        id, warehouse_id, client_id, connector_id, event_type, aggregate_type,
        aggregate_id, idempotency_key, payload, purge_after_at, correlation_id
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9::jsonb, CURRENT_TIMESTAMP + INTERVAL '90 days', $10
      ) ON CONFLICT (connector_id, idempotency_key) DO UPDATE SET updated_at = integration_outbound_outbox.updated_at
      RETURNING *`,
      [
        input.id,
        input.warehouseId,
        input.clientId ?? null,
        input.connectorId,
        input.eventType,
        input.aggregateType,
        input.aggregateId,
        input.idempotencyKey,
        JSON.stringify(input.payload),
        input.correlationId,
      ],
    );
    return res.rows[0]!;
  }

  async claimOutboxBatch(client: DbClient, workerId: string, batchSize: number): Promise<OutboxRow[]> {
    const res = await client.query<OutboxRow>(
      `WITH claimed AS (
        SELECT id
        FROM integration_outbound_outbox
        WHERE (
          (status IN ('pending', 'failed_retryable') AND next_attempt_at <= CURRENT_TIMESTAMP)
          OR (status = 'processing' AND locked_until < CURRENT_TIMESTAMP)
        )
        ORDER BY next_attempt_at ASC, created_at ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE integration_outbound_outbox o
      SET status = 'processing',
          locked_by = $2,
          locked_until = CURRENT_TIMESTAMP + INTERVAL '60 seconds',
          updated_at = CURRENT_TIMESTAMP
      FROM claimed
      WHERE o.id = claimed.id
      RETURNING o.*`,
      [batchSize, workerId],
    );
    return res.rows;
  }

  async renewOutboxLease(client: DbClient, outboxId: string, workerId: string): Promise<boolean> {
    const res = await client.query<{ id: string }>(
      `UPDATE integration_outbound_outbox
       SET locked_until = CURRENT_TIMESTAMP + INTERVAL '60 seconds',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND locked_by = $2 AND status = 'processing'
       RETURNING id`,
      [outboxId, workerId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async recordAttemptAndTransitionOutbox(
    client: DbClient,
    input: {
      outboxId: string;
      warehouseId: string;
      workerId?: string;
      attemptNumber: number;
      outcome: 'success' | 'transient_failure' | 'permanent_failure';
      nextStatus: OutboxRow['status'];
      nextAttemptAt?: Date | null;
      httpStatus?: number | null;
      errorCode?: string | null;
      errorMessage?: string | null;
      durationMs: number;
    },
  ): Promise<boolean> {
    const upd = await client.query<{ id: string }>(
      `UPDATE integration_outbound_outbox
       SET status = $2::varchar,
           attempt_count = $3,
           next_attempt_at = COALESCE($4, next_attempt_at),
           locked_by = NULL,
           locked_until = NULL,
           last_http_status = $5,
           last_error = $6,
           delivered_at = CASE WHEN $2::varchar = 'delivered' THEN CURRENT_TIMESTAMP ELSE delivered_at END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
         AND ($7::varchar IS NULL OR (locked_by = $7::varchar AND status = 'processing'))
       RETURNING id`,
      [
        input.outboxId,
        input.nextStatus,
        input.attemptNumber,
        input.nextAttemptAt ?? null,
        input.httpStatus ?? null,
        input.errorMessage ?? null,
        input.workerId ?? null,
      ],
    );
    if ((upd.rowCount ?? 0) === 0) {
      return false;
    }

    await client.query(
      `INSERT INTO integration_delivery_attempts (
        id, warehouse_id, direction, event_ref_id, attempt_number, outcome,
        http_status, error_code, error_message, duration_ms
      ) VALUES ($1, $2, 'outbound', $3, $4, $5, $6, $7, $8, $9)`,
      [
        randomUUID(),
        input.warehouseId,
        input.outboxId,
        input.attemptNumber,
        input.outcome,
        input.httpStatus ?? null,
        input.errorCode ?? null,
        input.errorMessage ?? null,
        input.durationMs,
      ],
    );
    return true;
  }

  async findOutboxById(client: DbClient, id: string): Promise<OutboxRow | null> {
    const res = await client.query<OutboxRow>(
      `SELECT * FROM integration_outbound_outbox WHERE id = $1`,
      [id],
    );
    return res.rows[0] ?? null;
  }

  async replayDeadLetterOutbox(client: DbClient, outboxId: string, actorId: string): Promise<OutboxRow | null> {
    const res = await client.query<OutboxRow>(
      `UPDATE integration_outbound_outbox
       SET status = 'pending',
           attempt_count = 0,
           next_attempt_at = CURRENT_TIMESTAMP,
           last_error = NULL,
           replayed_at = CURRENT_TIMESTAMP,
           replayed_by = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status = 'dead_letter'
       RETURNING *`,
      [outboxId, actorId],
    );
    return res.rows[0] ?? null;
  }

  async listOutbox(filters: {
    warehouseIds?: string[] | undefined;
    clientIds?: string[] | undefined;
    connectorId?: string | undefined;
    status?: string | undefined;
    page: number;
    pageSize: number;
  }): Promise<{ items: OutboxRow[]; total: number }> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (filters.warehouseIds && filters.warehouseIds.length > 0) {
      clauses.push(`warehouse_id = ANY($${idx++}::uuid[])`);
      params.push(filters.warehouseIds);
    }
    if (filters.clientIds !== undefined) {
      clauses.push(`client_id = ANY($${idx++}::uuid[])`);
      params.push(filters.clientIds);
    }
    if (filters.connectorId) {
      clauses.push(`connector_id = $${idx++}::uuid`);
      params.push(filters.connectorId);
    }
    if (filters.status) {
      clauses.push(`status = $${idx++}`);
      params.push(filters.status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRes = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM integration_outbound_outbox ${where}`,
      params,
    );
    const offset = (filters.page - 1) * filters.pageSize;
    const rowsRes = await this.pool.query<OutboxRow>(
      `SELECT * FROM integration_outbound_outbox ${where} ORDER BY created_at DESC LIMIT $${idx++} OFFSET $${idx}`,
      [...params, filters.pageSize, offset],
    );
    return { items: rowsRes.rows, total: countRes.rows[0]?.total ?? 0 };
  }

  async purgeExpiredPayloads(client: DbClient): Promise<{ inboundPurged: number; outboxPurged: number }> {
    const inb = await client.query(
      `UPDATE integration_inbound_events
       SET payload = NULL, payload_purged_at = CURRENT_TIMESTAMP
       WHERE payload IS NOT NULL
         AND purge_after_at <= CURRENT_TIMESTAMP
         AND processing_status IN ('processed', 'dead_letter', 'duplicate_ignored')`,
    );
    const out = await client.query(
      `UPDATE integration_outbound_outbox
       SET payload = NULL, payload_purged_at = CURRENT_TIMESTAMP
       WHERE payload IS NOT NULL
         AND purge_after_at <= CURRENT_TIMESTAMP
         AND status = 'delivered'`,
    );
    return {
      inboundPurged: inb.rowCount ?? 0,
      outboxPurged: out.rowCount ?? 0,
    };
  }
}
