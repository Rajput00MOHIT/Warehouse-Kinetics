import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AssignPackTaskSchema,
  CancelPackTaskSchema,
  CreatePackPackageSchema,
  MaterializePackTaskSchema,
  PackExceptionListQuerySchema,
  PackItemSchema,
  PackPackageListQuerySchema,
  PackTaskListQuerySchema,
  PackTaskVersionSchema,
  ReportPackExceptionSchema,
  ResolvePackExceptionSchema,
  SealPackPackageSchema,
  UuidSchema,
  VoidPackPackageSchema,
  WH10_EXECUTE_ROLES,
  WH10_MANAGE_ROLES,
  WH10_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh10Service } from './wh10.service.js';

const PackingOperatorQuerySchema = z.object({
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

export function registerWh10Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh10Service(pool!);

  app.get(
    '/api/v1/packing/tasks',
    { preHandler: requireRole(WH10_READ_ROLES) },
    async (request) => {
      const query = PackTaskListQuerySchema.parse(request.query);
      const { items, total } = await service.listPackTasks(request.principal!, query);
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
    '/api/v1/packing/tasks/:taskId',
    { preHandler: requireRole(WH10_READ_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const data = await service.getPackTask(request.principal!, taskId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/packing/tasks/:taskId/cartonize',
    { preHandler: requireRole(WH10_READ_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const data = await service.recommendCartons(request.principal!, taskId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/packing/tasks/materialize',
    { preHandler: requireRole(WH10_MANAGE_ROLES) },
    async (request, reply) => {
      const body = MaterializePackTaskSchema.parse(request.body);
      const data = await service.materializePackTask(request.principal!, body, getActor(request));
      const statusCode = data.idempotentReplay ? 200 : 201;
      return reply.status(statusCode).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/packing/tasks/:taskId/assign',
    { preHandler: requireRole(WH10_MANAGE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = AssignPackTaskSchema.parse(request.body);
      const data = await service.assignPackTask(request.principal!, taskId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/packing/tasks/:taskId/claim',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = PackTaskVersionSchema.parse(request.body);
      const data = await service.claimPackTask(request.principal!, taskId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/packing/tasks/:taskId/start',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = PackTaskVersionSchema.parse(request.body);
      const data = await service.startPackTask(request.principal!, taskId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/packing/tasks/:taskId/cancel',
    { preHandler: requireRole(WH10_MANAGE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = CancelPackTaskSchema.parse(request.body);
      const data = await service.cancelPackTask(request.principal!, taskId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/packing/tasks/:taskId/complete',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = PackTaskVersionSchema.parse(request.body);
      const data = await service.completePackTask(request.principal!, taskId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/packing/packages',
    { preHandler: requireRole(WH10_READ_ROLES) },
    async (request) => {
      const query = PackPackageListQuerySchema.parse(request.query);
      const { items, total } = await service.listPackPackages(request.principal!, query);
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

  app.post(
    '/api/v1/packing/tasks/:taskId/packages',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = CreatePackPackageSchema.parse(request.body);
      const data = await service.createPackage(request.principal!, taskId, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/packing/packages/:packageId/seal',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request) => {
      const { packageId } = request.params as { packageId: string };
      UuidSchema.parse(packageId);
      const body = SealPackPackageSchema.parse(request.body);
      const data = await service.sealPackage(request.principal!, packageId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/packing/packages/:packageId/void',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request) => {
      const { packageId } = request.params as { packageId: string };
      UuidSchema.parse(packageId);
      const body = VoidPackPackageSchema.parse(request.body);
      const data = await service.voidPackage(request.principal!, packageId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/packing/tasks/:taskId/pack-item',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = PackItemSchema.parse(request.body);
      const data = await service.packItem(request.principal!, taskId, body, getActor(request));
      const statusCode = data.idempotentReplay ? 200 : 201;
      return reply.status(statusCode).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/packing/exceptions',
    { preHandler: requireRole(WH10_READ_ROLES) },
    async (request) => {
      const query = PackExceptionListQuerySchema.parse(request.query);
      const { items, total } = await service.listPackExceptions(request.principal!, query);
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

  app.post(
    '/api/v1/packing/tasks/:taskId/report-exception',
    { preHandler: requireRole(WH10_EXECUTE_ROLES) },
    async (request, reply) => {
      const { taskId } = request.params as { taskId: string };
      UuidSchema.parse(taskId);
      const body = ReportPackExceptionSchema.parse(request.body);
      const data = await service.reportPackException(
        request.principal!,
        taskId,
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/packing/exceptions/:exceptionId/resolve',
    { preHandler: requireRole(WH10_MANAGE_ROLES) },
    async (request) => {
      const { exceptionId } = request.params as { exceptionId: string };
      UuidSchema.parse(exceptionId);
      const body = ResolvePackExceptionSchema.parse(request.body);
      const data = await service.resolvePackException(
        request.principal!,
        exceptionId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/packing/operators',
    { preHandler: requireRole(WH10_READ_ROLES) },
    async (request) => {
      const { warehouseId } = PackingOperatorQuerySchema.parse(request.query);
      const items = await service.listPackingOperators(request.principal!, warehouseId);
      return {
        success: true,
        data: { items },
        meta: buildMeta(request),
      };
    },
  );
}
