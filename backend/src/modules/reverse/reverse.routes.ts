import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  BookReversePickupSchema,
  CancelReverseShipmentSchema,
  CARRIER_EXECUTE_ROLES,
  CARRIER_MANAGE_ROLES,
  CARRIER_READ_ROLES,
  LinkReverseGatePassSchema,
  ListReverseShipmentsQuerySchema,
  RescheduleReversePickupSchema,
  UuidSchema,
} from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { ReverseLogisticsService } from './reverse.service.js';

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

export function registerReverseRoutes(
  app: FastifyInstance,
  pool: DbPool | null,
  config?: Pick<AppConfig, 'INTEGRATION_SECRET_KEY'>,
): void {
  const service = new ReverseLogisticsService(pool, config);

  app.get(
    '/api/v1/reverse-shipments',
    { preHandler: requireRole(CARRIER_READ_ROLES) },
    async (request) => {
      const query = ListReverseShipmentsQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listReverseShipments(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/returns/:rmaId/reverse-shipment',
    { preHandler: requireRole(CARRIER_READ_ROLES) },
    async (request) => {
      const { rmaId } = request.params as { rmaId: string };
      const data = await service.getRmaReverseShipment(request.principal!, UuidSchema.parse(rmaId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/returns/:rmaId/reverse-pickup',
    { preHandler: requireRole(CARRIER_EXECUTE_ROLES) },
    async (request, reply) => {
      const { rmaId } = request.params as { rmaId: string };
      const body = BookReversePickupSchema.parse(request.body);
      const data = await service.bookReversePickup(
        request.principal!,
        UuidSchema.parse(rmaId),
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/reverse-shipments/:reverseShipmentId/label',
    { preHandler: requireRole(CARRIER_READ_ROLES) },
    async (request) => {
      const { reverseShipmentId } = request.params as { reverseShipmentId: string };
      const data = await service.getReverseLabel(
        request.principal!,
        UuidSchema.parse(reverseShipmentId),
        true,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/reverse-shipments/:reverseShipmentId/sync',
    { preHandler: requireRole(CARRIER_EXECUTE_ROLES) },
    async (request) => {
      const { reverseShipmentId } = request.params as { reverseShipmentId: string };
      const data = await service.syncReverseTracking(
        request.principal!,
        UuidSchema.parse(reverseShipmentId),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/reverse-shipments/:reverseShipmentId/reschedule',
    { preHandler: requireRole(CARRIER_EXECUTE_ROLES) },
    async (request) => {
      const { reverseShipmentId } = request.params as { reverseShipmentId: string };
      const body = RescheduleReversePickupSchema.parse(request.body);
      const data = await service.reschedulePickup(
        request.principal!,
        UuidSchema.parse(reverseShipmentId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/reverse-shipments/:reverseShipmentId/link-gate-pass',
    { preHandler: requireRole(CARRIER_EXECUTE_ROLES) },
    async (request) => {
      const { reverseShipmentId } = request.params as { reverseShipmentId: string };
      const body = LinkReverseGatePassSchema.parse(request.body);
      const data = await service.linkGatePass(
        request.principal!,
        UuidSchema.parse(reverseShipmentId),
        body.gatePassId,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/reverse-shipments/:reverseShipmentId/cancel',
    { preHandler: requireRole(CARRIER_MANAGE_ROLES) },
    async (request) => {
      const { reverseShipmentId } = request.params as { reverseShipmentId: string };
      const body = CancelReverseShipmentSchema.parse(request.body);
      const data = await service.cancelReverseShipment(
        request.principal!,
        UuidSchema.parse(reverseShipmentId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post('/api/v1/reverse-shipments/webhooks/:accountId', async (request) => {
    const { accountId } = request.params as { accountId: string };
    const sig =
      (request.headers['x-shiprocket-hmac-sha256'] as string | undefined) ??
      (request.headers['x-webhook-signature'] as string | undefined);
    const payload = (request.body ?? {}) as Record<string, unknown>;
    const rawBody = request.rawBody ?? JSON.stringify(payload);
    const data = await service.ingestReverseWebhook({
      accountId: UuidSchema.parse(accountId),
      ...(sig ? { signatureHeader: sig } : {}),
      rawBody,
      payload,
    });
    return { success: true, data, meta: buildMeta(request) };
  });
}
