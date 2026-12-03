import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  UpdateOrderCommitmentsSchema,
  UpsertClientShelfLifeRuleSchema,
  UpsertOrderReleasePolicySchema,
  UuidSchema,
  WH08_MANAGE_ROLES,
  WH08_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { OrderPromiseService } from './orderPromise.service.js';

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

export function registerOrderPromiseRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new OrderPromiseService(pool);

  app.get(
    '/api/v1/order-promise/overview',
    { preHandler: requireRole(WH08_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.getOverview(UuidSchema.parse(warehouseId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/order-promise/shelf-life-rules',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request, reply) => {
      const input = UpsertClientShelfLifeRuleSchema.parse(request.body);
      const data = await service.upsertShelfLifeRule(input, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/order-promise/release-policies',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request, reply) => {
      const input = UpsertOrderReleasePolicySchema.parse(request.body);
      const data = await service.upsertReleasePolicy(input, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/order-promise/orders/:orderId/commitments',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      const input = UpdateOrderCommitmentsSchema.parse(request.body);
      const data = await service.updateOrderCommitments(UuidSchema.parse(orderId), input, request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/order-promise/orders/:orderId/evaluate',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request, reply) => {
      const { orderId } = request.params as { orderId: string };
      const data = await service.evaluateOrderPromise(UuidSchema.parse(orderId), request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/order-promise/orders/:orderId/release',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      const data = await service.evaluateAndReleaseOrder(
        UuidSchema.parse(orderId),
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/order-promise/re-evaluate',
    { preHandler: requireRole(WH08_MANAGE_ROLES) },
    async (request) => {
      const { warehouseId } = request.body as { warehouseId: string };
      const data = await service.reEvaluateDeferredOrders(
        UuidSchema.parse(warehouseId),
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
