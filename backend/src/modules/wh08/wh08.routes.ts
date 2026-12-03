import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  ApproveShelfLifeOverrideSchema,
  CancelOutboundOrderSchema,
  CreateOutboundOrderSchema,
  OrderVersionInputSchema,
  OutboundOrderListQuerySchema,
  RequestShelfLifeOverrideSchema,
  ReservationEventListQuerySchema,
  UpdateOutboundOrderSchema,
  UuidSchema,
  WH08_APPROVE_ROLES,
  WH08_MANAGE_ROLES,
  WH08_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh08Service } from './wh08.service.js';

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

export function registerWh08Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh08Service(pool);

  app.get(
    '/api/v1/orders',
    { preHandler: requireRole(WH08_READ_ROLES) },
    async (request) => {
      const query = OutboundOrderListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listOrders(query, request.principal!);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/orders',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateOutboundOrderSchema.parse(request.body);
      const result = await service.createOrder(body, request.principal!, getActor(request));
      const statusCode = result.order.idempotentReplay ? 200 : 201;
      return reply.status(statusCode).send({ success: true, data: result, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/orders/reservation-events',
    { preHandler: requireRole(WH08_READ_ROLES) },
    async (request) => {
      const query = ReservationEventListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listReservationEvents(query, request.principal!);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/orders/:orderId',
    { preHandler: requireRole(WH08_READ_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      UuidSchema.parse(orderId);
      const data = await service.getOrder(orderId, request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/orders/:orderId',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      UuidSchema.parse(orderId);
      const body = UpdateOutboundOrderSchema.parse(request.body);
      const data = await service.updateOrder(orderId, body, request.principal!, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/orders/:orderId/confirm',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      UuidSchema.parse(orderId);
      const body = OrderVersionInputSchema.parse(request.body);
      const data = await service.confirmOrder(orderId, body, request.principal!, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/orders/:orderId/lines/:lineId/shelf-life-override/request',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { orderId, lineId } = request.params as { orderId: string; lineId: string };
      UuidSchema.parse(orderId);
      UuidSchema.parse(lineId);
      const body = RequestShelfLifeOverrideSchema.parse(request.body);
      const data = await service.requestShelfLifeOverride(
        orderId,
        lineId,
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/orders/:orderId/lines/:lineId/shelf-life-override/approve',
    { preHandler: requireRole(WH08_APPROVE_ROLES) },
    async (request) => {
      const { orderId, lineId } = request.params as { orderId: string; lineId: string };
      UuidSchema.parse(orderId);
      UuidSchema.parse(lineId);
      const body = ApproveShelfLifeOverrideSchema.parse(request.body);
      const data = await service.approveShelfLifeOverride(
        orderId,
        lineId,
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/orders/:orderId/allocate',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      UuidSchema.parse(orderId);
      const body = OrderVersionInputSchema.parse(request.body);
      const data = await service.allocateOrder(orderId, body, request.principal!, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/orders/:orderId/unallocate',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      UuidSchema.parse(orderId);
      const body = OrderVersionInputSchema.parse(request.body);
      const data = await service.unallocateOrder(orderId, body, request.principal!, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/orders/:orderId/release-to-picking',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      UuidSchema.parse(orderId);
      const body = OrderVersionInputSchema.parse(request.body);
      const data = await service.releaseToPicking(orderId, body, request.principal!, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/orders/:orderId/cancel',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      UuidSchema.parse(orderId);
      const body = CancelOutboundOrderSchema.parse(request.body);
      const data = await service.cancelOrder(orderId, body, request.principal!, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
