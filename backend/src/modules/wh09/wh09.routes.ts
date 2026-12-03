import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AssignPickTaskSchema,
  CancelPickTaskSchema,
  ConfirmPickSchema,
  MaterializePickTaskSchema,
  PickExceptionListQuerySchema,
  PickExecutionListQuerySchema,
  PickTaskListQuerySchema,
  PickTaskVersionSchema,
  ReportPickExceptionSchema,
  ResolvePickExceptionSchema,
  UuidSchema,
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  WH09_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh09Service } from './wh09.service.js';

const PickingOperatorQuerySchema = z.object({
  warehouseId: UuidSchema,
});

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

export function registerWh09Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh09Service(pool!);

  app.get(
    '/api/v1/picking/tasks',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const query = PickTaskListQuerySchema.parse(request.query);
      const { items, total } = await service.listPickTasks(request.principal!, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, total),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/picking/tasks/:taskId',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const data = await service.getPickTask(request.principal!, taskId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/tasks/materialize',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request, reply) => {
      const body = MaterializePickTaskSchema.parse(request.body);
      const data = await service.materializePickTask(request.principal!, body, getActor(request));
      const statusCode = data.idempotentReplay ? 200 : 201;
      return reply.status(statusCode).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/assign',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = AssignPickTaskSchema.parse(request.body);
      const data = await service.assignPickTask(request.principal!, taskId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/claim',
    { preHandler: requireRole(WH09_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = PickTaskVersionSchema.parse(request.body);
      const data = await service.claimPickTask(request.principal!, taskId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/start',
    { preHandler: requireRole(WH09_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = PickTaskVersionSchema.parse(request.body);
      const data = await service.startPickTask(request.principal!, taskId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/confirm-pick',
    { preHandler: requireRole(WH09_EXECUTE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = ConfirmPickSchema.parse(request.body);
      const data = await service.confirmPick(request.principal!, taskId, body, getActor(request));
      const statusCode = data.execution.idempotentReplay ? 200 : 201;
      return reply.status(statusCode).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/report-exception',
    { preHandler: requireRole(WH09_EXECUTE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = ReportPickExceptionSchema.parse(request.body);
      const data = await service.reportPickException(
        request.principal!,
        taskId,
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/picking/exceptions/:exceptionId/resolve',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request) => {
      const { exceptionId } = request.params as { exceptionId: string };
      UuidSchema.parse(exceptionId);
      const body = ResolvePickExceptionSchema.parse(request.body);
      const data = await service.resolvePickException(
        request.principal!,
        exceptionId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/picking/tasks/:taskId/cancel',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = CancelPickTaskSchema.parse(request.body);
      const data = await service.cancelPickTask(request.principal!, taskId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/picking/executions',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const query = PickExecutionListQuerySchema.parse(request.query);
      const { items, total } = await service.listPickExecutions(request.principal!, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, total),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/picking/exceptions',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const query = PickExceptionListQuerySchema.parse(request.query);
      const { items, total } = await service.listPickExceptions(request.principal!, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, total),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/picking/operators',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request) => {
      const query = PickingOperatorQuerySchema.parse(request.query);
      const items = await service.listPickingOperators(request.principal!, query.warehouseId);
      return { success: true, data: { items }, meta: buildMeta(request) };
    },
  );
}
