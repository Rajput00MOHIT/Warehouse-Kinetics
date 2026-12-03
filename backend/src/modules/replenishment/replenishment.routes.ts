import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AssignReplenishmentRequestSchema,
  CancelReplenishmentRequestSchema,
  CreateReplenishmentPolicyRequestSchema,
  EvaluateReplenishmentRequestSchema,
  ExecuteReplenishmentRequestSchema,
  UpdateReplenishmentPolicyRequestSchema,
  UuidSchema,
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  WH07_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { ReplenishmentService } from './replenishment.service.js';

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

export function registerReplenishmentRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new ReplenishmentService(pool);

  app.get(
    '/api/v1/replenishment/policies',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string; activeOnly?: string };
      const data = await service.listPolicies(
        request.principal!,
        q.warehouseId ? UuidSchema.parse(q.warehouseId) : undefined,
        q.activeOnly === 'true',
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/replenishment/policies',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateReplenishmentPolicyRequestSchema.parse(request.body);
      const data = await service.createPolicy(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/replenishment/policies/:id',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = UpdateReplenishmentPolicyRequestSchema.parse(request.body);
      const data = await service.updatePolicy(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/replenishment/summary',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string };
      const warehouseId = UuidSchema.parse(q.warehouseId);
      const data = await service.getSummary(request.principal!, warehouseId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/replenishment/recommendations',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string; status?: string; waveId?: string };
      const data = await service.listRecommendations(request.principal!, {
        warehouseId: q.warehouseId ? UuidSchema.parse(q.warehouseId) : undefined,
        status: q.status,
        waveId: q.waveId ? UuidSchema.parse(q.waveId) : undefined,
      });
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/replenishment/plans/evaluate',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const body = EvaluateReplenishmentRequestSchema.parse(request.body);
      const data = await service.evaluateReplenishment(request.principal!, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/replenishment/recommendations/:id/plan',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await service.planRecommendation(
        request.principal!,
        UuidSchema.parse(id),
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/replenishment/recommendations/:id/assign',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = AssignReplenishmentRequestSchema.parse(request.body ?? {});
      const data = await service.assignRecommendation(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/replenishment/recommendations/:id/start',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await service.startRecommendation(
        request.principal!,
        UuidSchema.parse(id),
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/replenishment/recommendations/:id/execute',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = ExecuteReplenishmentRequestSchema.parse(request.body ?? {});
      const data = await service.executeRecommendation(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/replenishment/recommendations/:id/cancel',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = CancelReplenishmentRequestSchema.parse(request.body);
      const data = await service.cancelRecommendation(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/replenishment/waves/:waveId/check',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const { waveId } = request.params as { waveId: string };
      const data = await service.checkWaveReplenishment(
        request.principal!,
        UuidSchema.parse(waveId),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
