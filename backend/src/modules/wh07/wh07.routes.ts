import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AdHocTransferSchema,
  AssignMovementTaskSchema,
  CancelMovementTaskSchema,
  CreateMovementTaskSchema,
  CreateSlottingRuleSchema,
  EvaluateReplenishmentSchema,
  ExecuteMovementTaskSchema,
  MovementExecutionListQuerySchema,
  MovementTaskListQuerySchema,
  ReportMovementExceptionSchema,
  ResolveMovementExceptionSchema,
  SlottingRuleListQuerySchema,
  TaskVersionInputSchema,
  UpdateSlottingRuleSchema,
  UuidSchema,
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  WH07_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh07Service } from './wh07.service.js';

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

export function registerWh07Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh07Service(pool);

  app.get(
    '/api/v1/replenishment/slotting-rules',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const query = SlottingRuleListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listSlottingRules(query, request.principal!);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/replenishment/slotting-rules',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateSlottingRuleSchema.parse(request.body);
      const created = await service.createSlottingRule(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/replenishment/slotting-rules/:ruleId',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { ruleId } = request.params as { ruleId: string };
      UuidSchema.parse(ruleId);
      const body = UpdateSlottingRuleSchema.parse(request.body);
      const updated = await service.updateSlottingRule(ruleId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/replenishment/evaluate',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const body = EvaluateReplenishmentSchema.parse(request.body);
      const result = await service.evaluateReplenishment(body, request.principal!, getActor(request));
      return { success: true, data: result, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/movements/tasks',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const query = MovementTaskListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listMovementTasks(query, request.principal!);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/movements/tasks',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateMovementTaskSchema.parse(request.body);
      const created = await service.createMovementTask(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/movements/tasks/:taskId',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const detail = await service.getMovementTaskDetail(taskId, request.principal!);
      return { success: true, data: detail, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/movements/tasks/:taskId/assign',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = AssignMovementTaskSchema.parse(request.body);
      const updated = await service.assignTask(taskId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/movements/tasks/:taskId/claim',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = TaskVersionInputSchema.parse(request.body);
      const updated = await service.claimTask(taskId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/movements/tasks/:taskId/start',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = TaskVersionInputSchema.parse(request.body);
      const updated = await service.startTask(taskId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/movements/tasks/:taskId/cancel',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = CancelMovementTaskSchema.parse(request.body);
      const updated = await service.cancelTask(taskId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/movements/tasks/:taskId/execute',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = ExecuteMovementTaskSchema.parse(request.body);
      const result = await service.executeMovementTask(taskId, body, request.principal!, getActor(request));
      return { success: true, data: result, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/movements/tasks/:taskId/exceptions',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = ReportMovementExceptionSchema.parse(request.body);
      const result = await service.reportException(taskId, body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: result, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/movements/tasks/:taskId/exceptions/:exceptionId/resolve',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { taskId, exceptionId } = request.params as { taskId: string; exceptionId: string };
      UuidSchema.parse(taskId);
      UuidSchema.parse(exceptionId);
      const body = ResolveMovementExceptionSchema.parse(request.body);
      const result = await service.resolveException(taskId, exceptionId, body, request.principal!, getActor(request));
      return { success: true, data: result, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/movements/ad-hoc',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request, reply) => {
      const body = AdHocTransferSchema.parse(request.body);
      const execution = await service.executeAdHocTransfer(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: execution, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/movements/executions',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const query = MovementExecutionListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listExecutions(query, request.principal!);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems) },
        meta: buildMeta(request),
      };
    },
  );
}
