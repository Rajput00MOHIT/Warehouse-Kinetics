import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  CreateCountFreezeSchema,
  CreateCountPolicySchema,
  FireCountTriggerSchema,
  SubmitDualCountSchema,
  UuidSchema,
  WH06_MANAGE_ROLES,
  WH06_POST_ROLES,
  WH06_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { CountGovernanceService } from './countGovernance.service.js';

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

export function registerCountGovernanceRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new CountGovernanceService(pool);

  app.get(
    '/api/v1/count-governance/overview',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.getOverview(UuidSchema.parse(warehouseId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/count-governance/policies',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.listPolicies(UuidSchema.parse(warehouseId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/count-governance/policies',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateCountPolicySchema.parse(request.body);
      const data = await service.createPolicy(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/count-governance/freezes',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.listFreezes(UuidSchema.parse(warehouseId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/count-governance/freezes',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateCountFreezeSchema.parse(request.body);
      const data = await service.createFreeze(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/count-governance/freezes/:freezeId/release',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request) => {
      const { freezeId } = request.params as { freezeId: string };
      const data = await service.releaseFreeze(
        UuidSchema.parse(freezeId),
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/count-governance/triggers',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.listTriggers(UuidSchema.parse(warehouseId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/count-governance/triggers/fire',
    { preHandler: requireRole(WH06_POST_ROLES) },
    async (request, reply) => {
      const body = FireCountTriggerSchema.parse(request.body);
      const data = await service.fireCountTrigger(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/count-governance/dual-verifications',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.listDualVerifications(
        UuidSchema.parse(warehouseId),
        request.principal!,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/count-governance/dual-verifications',
    { preHandler: requireRole(WH06_POST_ROLES) },
    async (request, reply) => {
      const body = SubmitDualCountSchema.parse(request.body);
      const data = await service.submitDualCount(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );
}
