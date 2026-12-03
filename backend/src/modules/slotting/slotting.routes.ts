import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  ExecuteSlottingRecommendationSchema,
  ListSlottingRecommendationsQuerySchema,
  ReviewSlottingRecommendationSchema,
  RunSlottingAnalysisSchema,
  UuidSchema,
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  WH07_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { SlottingService } from './slotting.service.js';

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

export function registerSlottingRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new SlottingService(pool);

  app.get(
    '/api/v1/slotting/summary',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const { warehouseId } = (request.query ?? {}) as { warehouseId?: string };
      const data = await service.getSummary(
        request.principal!,
        warehouseId ? UuidSchema.parse(warehouseId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/slotting/runs',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const { warehouseId } = (request.query ?? {}) as { warehouseId?: string };
      const items = await service.listRuns(
        request.principal!,
        warehouseId ? UuidSchema.parse(warehouseId) : undefined,
      );
      return { success: true, data: { items }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/slotting/analyze',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request, reply) => {
      const body = RunSlottingAnalysisSchema.parse(request.body);
      const data = await service.runAnalysis(
        request.principal!,
        body.warehouseId,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/slotting/recommendations',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const query = ListSlottingRecommendationsQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listRecommendations(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/slotting/recommendations/:id',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await service.getRecommendation(request.principal!, UuidSchema.parse(id));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/slotting/recommendations/:id/approve',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = ReviewSlottingRecommendationSchema.parse(request.body);
      const data = await service.approveRecommendation(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/slotting/recommendations/:id/reject',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = ReviewSlottingRecommendationSchema.parse(request.body);
      const data = await service.rejectRecommendation(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/slotting/recommendations/:id/execute',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = ExecuteSlottingRecommendationSchema.parse(request.body);
      const data = await service.executeRecommendation(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
