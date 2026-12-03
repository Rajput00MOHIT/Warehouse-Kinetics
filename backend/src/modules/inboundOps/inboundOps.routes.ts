import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AddPalletItemSchema,
  ContainerStatusSchema,
  CreateInboundContainerSchema,
  CreateInboundPalletSchema,
  CreateQcInspectionSchema,
  DecideQcInspectionSchema,
  PalletStatusSchema,
  ReopenPalletSchema,
  UpdateContainerStatusSchema,
  UuidSchema,
  WH04_APPROVE_ROLES,
  WH04_READ_ROLES,
  WH04_RECEIVE_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { InboundOpsService } from './inboundOps.service.js';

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

export function registerInboundOpsRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new InboundOpsService(pool);

  app.get(
    '/api/v1/inbound-ops/overview',
    { preHandler: requireRole(WH04_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.getOverview(UuidSchema.parse(warehouseId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/inbound-ops/containers',
    { preHandler: requireRole(WH04_READ_ROLES) },
    async (request) => {
      const { warehouseId, status } = request.query as { warehouseId: string; status?: string };
      const data = await service.listContainers(
        UuidSchema.parse(warehouseId),
        request.principal!,
        status ? ContainerStatusSchema.parse(status) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound-ops/containers',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request, reply) => {
      const body = CreateInboundContainerSchema.parse(request.body);
      const data = await service.createContainer(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/inbound-ops/containers/:containerId/status',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request) => {
      const { containerId } = request.params as { containerId: string };
      const body = UpdateContainerStatusSchema.parse(request.body);
      const data = await service.updateContainerStatus(
        UuidSchema.parse(containerId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/inbound-ops/pallets',
    { preHandler: requireRole(WH04_READ_ROLES) },
    async (request) => {
      const { warehouseId, status } = request.query as { warehouseId: string; status?: string };
      const data = await service.listPallets(
        UuidSchema.parse(warehouseId),
        request.principal!,
        status ? PalletStatusSchema.parse(status) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound-ops/pallets',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request, reply) => {
      const body = CreateInboundPalletSchema.parse(request.body);
      const data = await service.createPallet(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/inbound-ops/pallets/:palletId/items',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request) => {
      const { palletId } = request.params as { palletId: string };
      const body = AddPalletItemSchema.parse(request.body);
      const data = await service.addPalletItem(
        UuidSchema.parse(palletId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound-ops/pallets/:palletId/close',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request) => {
      const { palletId } = request.params as { palletId: string };
      const body = (request.body ?? {}) as { expectedVersion?: number };
      const data = await service.closePallet(
        UuidSchema.parse(palletId),
        body.expectedVersion,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound-ops/pallets/:palletId/reopen',
    { preHandler: requireRole(WH04_APPROVE_ROLES) },
    async (request) => {
      const { palletId } = request.params as { palletId: string };
      const body = ReopenPalletSchema.parse(request.body);
      const data = await service.reopenPallet(
        UuidSchema.parse(palletId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/inbound-ops/qc',
    { preHandler: requireRole(WH04_READ_ROLES) },
    async (request) => {
      const { warehouseId, status } = request.query as { warehouseId: string; status?: string };
      const data = await service.listQcInspections(
        UuidSchema.parse(warehouseId),
        request.principal!,
        status as never,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound-ops/qc',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request, reply) => {
      const body = CreateQcInspectionSchema.parse(request.body);
      const data = await service.createQcInspection(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/inbound-ops/qc/:inspectionId/decide',
    { preHandler: requireRole(WH04_APPROVE_ROLES) },
    async (request) => {
      const { inspectionId } = request.params as { inspectionId: string };
      const body = DecideQcInspectionSchema.parse(request.body);
      const data = await service.decideQcInspection(
        UuidSchema.parse(inspectionId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
