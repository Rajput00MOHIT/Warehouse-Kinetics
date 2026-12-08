import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  CreateConnectorSchema,
  EnqueueOutboxEventSchema,
  InboundWebhookBodySchema,
  ListConnectorsQuerySchema,
  ListInboundEventsQuerySchema,
  ListOutboxQuerySchema,
  RotateCredentialSchema,
  UpdateConnectorSchema,
  UuidSchema,
  WH15_MANAGE_ROLES,
  WH15_READ_ROLES,
  WMS_EVENT_CATALOG,
} from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh15Service } from './wh15.service.js';

function getActor(request: FastifyRequest): AuditActorContext {
  return {
    actorId: request.principal?.userId ?? 'unknown',
    actorRole: request.principal?.roles[0] ?? 'unknown',
    requestId: request.id,
  };
}

function buildMeta(request: FastifyRequest) {
  return {
    requestId: request.id,
    timestamp: new Date().toISOString(),
  };
}

function buildPaginationMeta(page: number, pageSize: number, totalItems: number) {
  const totalPages = Math.max(Math.ceil(totalItems / pageSize), 1);
  return {
    page,
    pageSize,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

export function registerWh15Routes(
  app: FastifyInstance,
  config: AppConfig,
  pool: DbPool | null,
): void {
  const service = new Wh15Service(pool!, config);

  app.get(
    '/api/v1/integrations/event-catalog',
    { preHandler: requireRole(WH15_READ_ROLES) },
    async (request) => ({
      success: true,
      data: WMS_EVENT_CATALOG,
      meta: buildMeta(request),
    }),
  );

  app.get(
    '/api/v1/integrations/connectors',
    { preHandler: requireRole(WH15_READ_ROLES) },
    async (request) => {
      const query = ListConnectorsQuerySchema.parse(request.query);
      const { items, total } = await service.listConnectors(request.principal!, query);
      return {
        success: true,
        data: items,
        pagination: buildPaginationMeta(query.page, query.pageSize, total),
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/integrations/connectors',
    { preHandler: requireRole(WH15_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateConnectorSchema.parse(request.body);
      const data = await service.createConnector(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/integrations/connectors/:connectorId',
    { preHandler: requireRole(WH15_MANAGE_ROLES) },
    async (request) => {
      const connectorId = UuidSchema.parse((request.params as { connectorId: string }).connectorId);
      const body = UpdateConnectorSchema.parse(request.body);
      const data = await service.updateConnector(
        request.principal!,
        connectorId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/integrations/connectors/:connectorId/rotate-credential',
    { preHandler: requireRole(WH15_MANAGE_ROLES) },
    async (request) => {
      const connectorId = UuidSchema.parse((request.params as { connectorId: string }).connectorId);
      const body = RotateCredentialSchema.parse(request.body);
      const data = await service.rotateCredential(
        request.principal!,
        connectorId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/integrations/inbound-events',
    { preHandler: requireRole(WH15_READ_ROLES) },
    async (request) => {
      const query = ListInboundEventsQuerySchema.parse(request.query);
      const { items, total } = await service.listInboundEvents(request.principal!, query);
      return {
        success: true,
        data: items,
        pagination: buildPaginationMeta(query.page, query.pageSize, total),
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/integrations/outbox',
    { preHandler: requireRole(WH15_READ_ROLES) },
    async (request) => {
      const query = ListOutboxQuerySchema.parse(request.query);
      const { items, total } = await service.listOutbox(request.principal!, query);
      return {
        success: true,
        data: items,
        pagination: buildPaginationMeta(query.page, query.pageSize, total),
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/integrations/outbox/enqueue',
    { preHandler: requireRole(WH15_MANAGE_ROLES) },
    async (request, reply) => {
      const body = EnqueueOutboxEventSchema.parse(request.body);
      const data = await service.enqueueOutboxEvent(request.principal!, body);
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/integrations/outbox/process',
    { preHandler: requireRole(WH15_MANAGE_ROLES) },
    async (request) => {
      const data = await service.processOutboxBatch();
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/integrations/outbox/:outboxId/replay',
    { preHandler: requireRole(WH15_MANAGE_ROLES) },
    async (request) => {
      const outboxId = UuidSchema.parse((request.params as { outboxId: string }).outboxId);
      const data = await service.replayOutboxEvent(request.principal!, outboxId, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/integrations/purge-expired',
    { preHandler: requireRole(WH15_MANAGE_ROLES) },
    async (request) => {
      const data = await service.purgeExpiredPayloads();
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Machine-to-machine inbound webhook (uses HMAC/API-key auth, not ops_session)
  app.post('/api/v1/integrations/webhooks/inbound', async (request, reply) => {
    const connectorId = UuidSchema.parse(request.headers['x-wms-connector-id']);
    const body = InboundWebhookBodySchema.parse(request.body);
    const data = await service.ingestWebhook({
      connectorId,
      timestampHeader:
        typeof request.headers['x-wms-timestamp'] === 'string'
          ? request.headers['x-wms-timestamp']
          : undefined,
      signatureHeader:
        typeof request.headers['x-wms-signature'] === 'string'
          ? request.headers['x-wms-signature']
          : undefined,
      apiKeyHeader:
        typeof request.headers['x-api-key'] === 'string' ? request.headers['x-api-key'] : undefined,
      rawBodyText: request.rawBody ?? JSON.stringify(request.body ?? {}),
      headers: request.headers as Record<string, unknown>,
      body,
      requestId: request.id,
    });
    return reply.status(data.status === 'duplicate_ignored' ? 200 : 202).send({
      success: true,
      data,
      meta: buildMeta(request),
    });
  });
}
