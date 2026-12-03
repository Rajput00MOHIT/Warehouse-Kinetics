import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AssignPutWallRequestSchema,
  CreateCartonTypeRequestSchema,
  CreatePutWallRequestSchema,
  DecideCartonizationPlanRequestSchema,
  RecommendCartonizationRequestSchema,
  ScanPutWallRequestSchema,
  UuidSchema,
  WH10_EXECUTE_ROLES,
  WH10_MANAGE_ROLES,
  WH10_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { ConsolidationService } from './consolidation.service.js';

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

export function registerConsolidationRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new ConsolidationService(pool);

  app.get(
    '/api/v1/consolidation/put-walls',
    { preHandler: requireRole(WH10_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string };
      const data = await service.listPutWalls(request.principal!, UuidSchema.parse(q.warehouseId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/consolidation/put-walls',
    { preHandler: requireRole(WH10_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreatePutWallRequestSchema.parse(request.body);
      const data = await service.createPutWall(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/consolidation/put-walls/:wallId/assign',
    { preHandler: requireRole(WH10_MANAGE_ROLES) },
    async (request) => {
      const { wallId } = request.params as { wallId: string };
      const body = AssignPutWallRequestSchema.parse(request.body ?? {});
      const data = await service.assignToPutWall(
        request.principal!,
        UuidSchema.parse(wallId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/consolidation/compartments/:compartmentId/scan',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request) => {
      const { compartmentId } = request.params as { compartmentId: string };
      const body = ScanPutWallRequestSchema.parse(request.body);
      const data = await service.scanIntoCompartment(
        request.principal!,
        UuidSchema.parse(compartmentId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/consolidation/compartments/:compartmentId/release-to-pack',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request) => {
      const { compartmentId } = request.params as { compartmentId: string };
      const data = await service.releaseToPack(
        request.principal!,
        UuidSchema.parse(compartmentId),
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/cartonization/carton-types',
    { preHandler: requireRole(WH10_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string };
      const data = await service.listCartonTypes(request.principal!, UuidSchema.parse(q.warehouseId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/cartonization/carton-types',
    { preHandler: requireRole(WH10_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateCartonTypeRequestSchema.parse(request.body);
      const data = await service.createCartonType(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/cartonization/recommend',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request) => {
      const body = RecommendCartonizationRequestSchema.parse(request.body);
      const data = await service.recommendCartonization(request.principal!, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/cartonization/plans/:planId/decide',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request) => {
      const { planId } = request.params as { planId: string };
      const body = DecideCartonizationPlanRequestSchema.parse(request.body);
      const data = await service.decideCartonizationPlan(
        request.principal!,
        UuidSchema.parse(planId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
