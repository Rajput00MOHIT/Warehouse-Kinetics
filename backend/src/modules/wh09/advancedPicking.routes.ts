import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AutoBuildWaveSchema,
  CreatePickStrategyRuleSchema,
  InitializeZoneSegmentsSchema,
  MobileShortPickExceptionSchema,
  RecommendPickStrategySchema,
  UuidSchema,
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  WH09_READ_ROLES,
  ZoneHandoffInputSchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { AdvancedPickingService } from './advancedPicking.service.js';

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

export function registerAdvancedPickingRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new AdvancedPickingService(pool);

  app.get(
    '/api/v1/picking/strategy/rules',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.listStrategyRules(UuidSchema.parse(warehouseId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/strategy/rules',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request, reply) => {
      const input = CreatePickStrategyRuleSchema.parse(request.body);
      const data = await service.createStrategyRule(input, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/picking/strategy/recommend',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const input = RecommendPickStrategySchema.parse(request.body);
      const data = await service.recommendStrategy(input, request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/waves/auto-build',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request, reply) => {
      const input = AutoBuildWaveSchema.parse(request.body);
      const data = await service.autoBuildWave(input, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/zones/initialize',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      const input = InitializeZoneSegmentsSchema.parse(request.body ?? {});
      const data = await service.initializeZoneSegments(UuidSchema.parse(taskId), input, request.principal!);
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/picking/tasks/:taskId/zones',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      const data = await service.listZoneSegments(UuidSchema.parse(taskId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/zones/:segmentId/handoff',
    { preHandler: requireRole(WH09_EXECUTE_ROLES) },
    async (request) => {
      const { taskId, segmentId } = request.params as { taskId: string; segmentId: string };
      const input = ZoneHandoffInputSchema.parse(request.body);
      const data = await service.handoffZoneSegment(
        UuidSchema.parse(taskId),
        UuidSchema.parse(segmentId),
        input,
        request.principal!,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/resequence',
    { preHandler: requireRole(WH09_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      const data = await service.resequencePickTask(UuidSchema.parse(taskId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/mobile-exception',
    { preHandler: requireRole(WH09_EXECUTE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      const input = MobileShortPickExceptionSchema.parse(request.body);
      const data = await service.reportMobileException(
        UuidSchema.parse(taskId),
        input,
        request.principal!,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/picking/productivity',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.getPickerProductivity(UuidSchema.parse(warehouseId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
