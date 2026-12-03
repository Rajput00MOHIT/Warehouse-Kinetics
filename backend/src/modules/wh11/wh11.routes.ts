import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AssignShipmentPackagesSchema,
  AssignShipmentSchema,
  CancelDispatchLoadSchema,
  CancelShipmentSchema,
  ConfirmDispatchLoadSchema,
  ConfirmDispatchSchema,
  CreateDispatchLoadSchema,
  CreateShipmentSchema,
  DispatchExceptionListQuerySchema,
  DispatchLoadListQuerySchema,
  ReportDispatchExceptionSchema,
  ResolveDispatchExceptionSchema,
  ShipmentListQuerySchema,
  ShipmentVersionSchema,
  UpdateShipmentMetadataSchema,
  UuidSchema,
  VerifyShipmentPackageLpnSchema,
  WH11_EXECUTE_ROLES,
  WH11_MANAGE_ROLES,
  WH11_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh11Service } from './wh11.service.js';

const DispatchOperatorQuerySchema = z.object({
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

export function registerWh11Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh11Service(pool!);

  app.get(
    '/api/v1/dispatch/shipments',
    { preHandler: requireRole(WH11_READ_ROLES) },
    async (request) => {
      const query = ShipmentListQuerySchema.parse(request.query);
      const { items, total } = await service.listShipments(request.principal!, query);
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
    '/api/v1/dispatch/shipments/:shipmentId',
    { preHandler: requireRole(WH11_READ_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const data = await service.getShipment(request.principal!, shipmentId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/dispatch/shipments/:shipmentId/summary',
    { preHandler: requireRole(WH11_READ_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const data = await service.getDispatchSummary(request.principal!, shipmentId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/dispatch/shipments',
    { preHandler: requireRole(WH11_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateShipmentSchema.parse(request.body);
      const data = await service.createShipment(request.principal!, body, getActor(request));
      const statusCode = data.idempotentReplay ? 200 : 201;
      return reply.status(statusCode).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/dispatch/shipments/:shipmentId',
    { preHandler: requireRole(WH11_EXECUTE_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const body = UpdateShipmentMetadataSchema.parse(request.body);
      const data = await service.updateShipmentMetadata(
        request.principal!,
        shipmentId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/dispatch/shipments/:shipmentId/assign',
    { preHandler: requireRole(WH11_MANAGE_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const body = AssignShipmentSchema.parse(request.body);
      const data = await service.assignShipment(
        request.principal!,
        shipmentId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/dispatch/shipments/:shipmentId/start-loading',
    { preHandler: requireRole(WH11_EXECUTE_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const body = ShipmentVersionSchema.parse(request.body);
      const data = await service.startLoading(
        request.principal!,
        shipmentId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/dispatch/shipments/:shipmentId/packages',
    { preHandler: requireRole(WH11_EXECUTE_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const body = AssignShipmentPackagesSchema.parse(request.body);
      const data = await service.assignPackages(
        request.principal!,
        shipmentId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/dispatch/shipments/:shipmentId/verify-lpn',
    { preHandler: requireRole(WH11_EXECUTE_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const body = VerifyShipmentPackageLpnSchema.parse(request.body);
      const data = await service.verifyPackageLpn(
        request.principal!,
        shipmentId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/dispatch/shipments/:shipmentId/confirm',
    { preHandler: requireRole(WH11_EXECUTE_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const body = ConfirmDispatchSchema.parse(request.body);
      const data = await service.confirmDispatch(
        request.principal!,
        shipmentId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/dispatch/shipments/:shipmentId/cancel',
    { preHandler: requireRole(WH11_MANAGE_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const body = CancelShipmentSchema.parse(request.body);
      const data = await service.cancelShipment(
        request.principal!,
        shipmentId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/dispatch/exceptions',
    { preHandler: requireRole(WH11_READ_ROLES) },
    async (request) => {
      const query = DispatchExceptionListQuerySchema.parse(request.query);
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
    '/api/v1/dispatch/shipments/:shipmentId/report-exception',
    { preHandler: requireRole(WH11_EXECUTE_ROLES) },
    async (request, reply) => {
      const { shipmentId } = request.params as { shipmentId: string };
      UuidSchema.parse(shipmentId);
      const body = ReportDispatchExceptionSchema.parse(request.body);
      const data = await service.reportException(
        request.principal!,
        shipmentId,
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/dispatch/exceptions/:exceptionId/resolve',
    { preHandler: requireRole(WH11_MANAGE_ROLES) },
    async (request) => {
      const { exceptionId } = request.params as { exceptionId: string };
      UuidSchema.parse(exceptionId);
      const body = ResolveDispatchExceptionSchema.parse(request.body);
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
    '/api/v1/dispatch/loads',
    { preHandler: requireRole(WH11_READ_ROLES) },
    async (request) => {
      const query = DispatchLoadListQuerySchema.parse(request.query);
      const { items, total } = await service.listLoads(request.principal!, query);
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
    '/api/v1/dispatch/loads/:loadId',
    { preHandler: requireRole(WH11_READ_ROLES) },
    async (request) => {
      const { loadId } = request.params as { loadId: string };
      UuidSchema.parse(loadId);
      const data = await service.getLoad(request.principal!, loadId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/dispatch/loads',
    { preHandler: requireRole(WH11_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateDispatchLoadSchema.parse(request.body);
      const data = await service.createLoad(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/dispatch/loads/:loadId/confirm',
    { preHandler: requireRole(WH11_EXECUTE_ROLES) },
    async (request) => {
      const { loadId } = request.params as { loadId: string };
      UuidSchema.parse(loadId);
      const body = ConfirmDispatchLoadSchema.parse(request.body);
      const data = await service.confirmLoadDispatch(
        request.principal!,
        loadId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/dispatch/loads/:loadId/cancel',
    { preHandler: requireRole(WH11_MANAGE_ROLES) },
    async (request) => {
      const { loadId } = request.params as { loadId: string };
      UuidSchema.parse(loadId);
      const body = CancelDispatchLoadSchema.parse(request.body);
      const data = await service.cancelLoad(request.principal!, loadId, body, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/dispatch/operators',
    { preHandler: requireRole(WH11_READ_ROLES) },
    async (request) => {
      const { warehouseId } = DispatchOperatorQuerySchema.parse(request.query);
      const items = await service.listDispatchOperators(request.principal!, warehouseId);
      return { success: true, data: { items }, meta: buildMeta(request) };
    },
  );
}
