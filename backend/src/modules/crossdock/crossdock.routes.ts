import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  CancelCrossDockRequestSchema,
  ExecuteCrossDockStageRequestSchema,
  MatchCrossDockRequestSchema,
  UuidSchema,
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  WH07_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { CrossDockService } from './crossdock.service.js';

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

export function registerCrossDockRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new CrossDockService(pool);

  app.get(
    '/api/v1/cross-dock/summary',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string };
      const data = await service.getSummary(request.principal!, UuidSchema.parse(q.warehouseId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/cross-dock/plans',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string; status?: string; mode?: string };
      const data = await service.listPlans(request.principal!, {
        warehouseId: q.warehouseId ? UuidSchema.parse(q.warehouseId) : undefined,
        status: q.status,
        mode: q.mode,
      });
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/cross-dock/match',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const body = MatchCrossDockRequestSchema.parse(request.body);
      const data = await service.matchCrossDock(request.principal!, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/cross-dock/plans/:id/confirm',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await service.confirmPlan(
        request.principal!,
        UuidSchema.parse(id),
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/cross-dock/plans/:id/stage',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = ExecuteCrossDockStageRequestSchema.parse(request.body ?? {});
      const data = await service.stageAndAllocate(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/cross-dock/plans/:id/cancel',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = CancelCrossDockRequestSchema.parse(request.body);
      const data = await service.cancelPlan(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
