import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CancelRmaSchema,
  CreateRmaSchema,
  DispositionInspectionSchema,
  InspectRmaLineSchema,
  ListReturnExceptionsQuerySchema,
  ListRmasQuerySchema,
  ReceiveRmaLineSchema,
  ReportReturnExceptionSchema,
  ResolveReturnExceptionSchema,
  UuidSchema,
  WH12_EXECUTE_ROLES,
  WH12_MANAGE_ROLES,
  WH12_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh12Service } from './wh12.service.js';

const ReturnOperatorQuerySchema = z.object({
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

export function registerWh12Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh12Service(pool!);

  app.get(
    '/api/v1/returns/rmas',
    { preHandler: requireRole(WH12_READ_ROLES) },
    async (request) => {
      const query = ListRmasQuerySchema.parse(request.query);
      const { items, total } = await service.listRmas(request.principal!, query);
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
    '/api/v1/returns/rmas/:rmaId',
    { preHandler: requireRole(WH12_READ_ROLES) },
    async (request) => {
      const { rmaId } = z.object({ rmaId: UuidSchema }).parse(request.params);
      const data = await service.getRmaById(request.principal!, rmaId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/returns/rmas',
    { preHandler: requireRole(WH12_EXECUTE_ROLES) },
    async (request, reply) => {
      const body = CreateRmaSchema.parse(request.body);
      const data = await service.createRma(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/returns/rmas/:rmaId/cancel',
    { preHandler: requireRole(WH12_MANAGE_ROLES) },
    async (request) => {
      const { rmaId } = z.object({ rmaId: UuidSchema }).parse(request.params);
      const body = CancelRmaSchema.parse(request.body);
      const data = await service.cancelRma(request.principal!, rmaId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/returns/rmas/:rmaId/receive',
    { preHandler: requireRole(WH12_EXECUTE_ROLES) },
    async (request) => {
      const { rmaId } = z.object({ rmaId: UuidSchema }).parse(request.params);
      const body = ReceiveRmaLineSchema.parse(request.body);
      const data = await service.receiveRmaLine(request.principal!, rmaId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/returns/rmas/:rmaId/inspect',
    { preHandler: requireRole(WH12_EXECUTE_ROLES) },
    async (request) => {
      const { rmaId } = z.object({ rmaId: UuidSchema }).parse(request.params);
      const body = InspectRmaLineSchema.parse(request.body);
      const data = await service.inspectRmaLine(request.principal!, rmaId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/returns/inspections/:inspectionId/disposition',
    { preHandler: requireRole(WH12_EXECUTE_ROLES) },
    async (request) => {
      const { inspectionId } = z.object({ inspectionId: UuidSchema }).parse(request.params);
      const body = DispositionInspectionSchema.parse(request.body);
      const data = await service.dispositionInspection(
        request.principal!,
        inspectionId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/returns/exceptions',
    { preHandler: requireRole(WH12_READ_ROLES) },
    async (request) => {
      const query = ListReturnExceptionsQuerySchema.parse(request.query);
      const { items, total } = await service.listExceptions(request.principal!, query);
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
    '/api/v1/returns/rmas/:rmaId/report-exception',
    { preHandler: requireRole(WH12_EXECUTE_ROLES) },
    async (request) => {
      const { rmaId } = z.object({ rmaId: UuidSchema }).parse(request.params);
      const body = ReportReturnExceptionSchema.parse(request.body);
      const data = await service.reportException(request.principal!, rmaId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/returns/exceptions/:exceptionId/resolve',
    { preHandler: requireRole(WH12_MANAGE_ROLES) },
    async (request) => {
      const { exceptionId } = z.object({ exceptionId: UuidSchema }).parse(request.params);
      const body = ResolveReturnExceptionSchema.parse(request.body);
      const data = await service.resolveException(
        request.principal!,
        exceptionId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/returns/operators',
    { preHandler: requireRole(WH12_READ_ROLES) },
    async (request) => {
      const query = ReturnOperatorQuerySchema.parse(request.query);
      const data = await service.listOperators(request.principal!, query.warehouseId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
