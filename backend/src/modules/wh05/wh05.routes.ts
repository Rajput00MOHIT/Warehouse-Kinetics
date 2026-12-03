import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AssignPutawayTaskSchema,
  AwaitingPutawayListQuerySchema,
  CancelPutawayTaskSchema,
  ClaimPutawayTaskSchema,
  MaterializePutawayTaskSchema,
  PutawayOperatorQuerySchema,
  PutawayTaskListQuerySchema,
  RecordPutawayPlacementSchema,
  ReportPutawayExceptionSchema,
  ResolvePutawayExceptionSchema,
  StartPutawayTaskSchema,
  UuidSchema,
  WH05_EXECUTE_ROLES,
  WH05_MANAGE_ROLES,
  WH05_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh05Service } from './wh05.service.js';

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

export function registerWh05Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh05Service(pool);

  app.get(
    '/api/v1/putaway/operators',
    { preHandler: requireRole(WH05_MANAGE_ROLES) },
    async (request) => {
      const query = PutawayOperatorQuerySchema.parse(request.query);
      const items = await service.listEligibleOperators(query.warehouseId, request.principal!);
      return {
        success: true,
        data: { items },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/putaway/awaiting',
    { preHandler: requireRole(WH05_READ_ROLES) },
    async (request) => {
      const query = AwaitingPutawayListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listAwaitingPutaway(query, request.principal!);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/putaway/tasks',
    { preHandler: requireRole(WH05_READ_ROLES) },
    async (request) => {
      const query = PutawayTaskListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listTasks(query, request.principal!);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/putaway/tasks',
    { preHandler: requireRole(WH05_EXECUTE_ROLES) },
    async (request, reply) => {
      const body = MaterializePutawayTaskSchema.parse(request.body);
      const created = await service.materializeTask(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/putaway/tasks/:taskId',
    { preHandler: requireRole(WH05_READ_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const detail = await service.getTaskDetail(taskId, request.principal!);
      return { success: true, data: detail, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/putaway/tasks/:taskId/assign',
    { preHandler: requireRole(WH05_MANAGE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = AssignPutawayTaskSchema.parse(request.body);
      const updated = await service.assignTask(taskId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/putaway/tasks/:taskId/claim',
    { preHandler: requireRole(WH05_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = ClaimPutawayTaskSchema.parse(request.body);
      const updated = await service.claimTask(taskId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/putaway/tasks/:taskId/start',
    { preHandler: requireRole(WH05_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = StartPutawayTaskSchema.parse(request.body);
      const updated = await service.startTask(taskId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/putaway/tasks/:taskId/placements',
    { preHandler: requireRole(WH05_EXECUTE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = RecordPutawayPlacementSchema.parse(request.body);
      const placement = await service.recordPlacement(taskId, body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: placement, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/putaway/tasks/:taskId/exceptions',
    { preHandler: requireRole(WH05_EXECUTE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = ReportPutawayExceptionSchema.parse(request.body);
      const exception = await service.reportException(taskId, body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: exception, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/putaway/tasks/:taskId/exceptions/:exceptionId/resolve',
    { preHandler: requireRole(WH05_MANAGE_ROLES) },
    async (request) => {
      const { taskId, exceptionId } = request.params as { taskId: string; exceptionId: string };
      UuidSchema.parse(taskId);
      UuidSchema.parse(exceptionId);
      const body = ResolvePutawayExceptionSchema.parse(request.body);
      const resolved = await service.resolveException(
        taskId,
        exceptionId,
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: resolved, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/putaway/tasks/:taskId/cancel',
    { preHandler: requireRole(WH05_MANAGE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = CancelPutawayTaskSchema.parse(request.body);
      const cancelled = await service.cancelTask(taskId, body, request.principal!, getActor(request));
      return { success: true, data: cancelled, meta: buildMeta(request) };
    },
  );
}
