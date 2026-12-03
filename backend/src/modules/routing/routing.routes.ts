import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  CalculateRouteSchema,
  CreatePathwayEdgeSchema,
  CreatePathwayNodeSchema,
  UpdateLocationSpatialSchema,
  UpdatePathwayEdgeSchema,
  UuidSchema,
  WH01_READ_ROLES,
  WH01_WRITE_ROLES,
  WH09_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { RoutingService } from './routing.service.js';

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

export function registerRoutingRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new RoutingService(pool);

  app.get(
    '/api/v1/routing/warehouses/:warehouseId/layout',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const data = await service.getLayout(request.principal!, UuidSchema.parse(warehouseId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/routing/nodes',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request, reply) => {
      const body = CreatePathwayNodeSchema.parse(request.body);
      const data = await service.createNode(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/routing/edges',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request, reply) => {
      const body = CreatePathwayEdgeSchema.parse(request.body);
      const data = await service.createEdge(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/routing/edges/:edgeId',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const { edgeId } = request.params as { edgeId: string };
      const body = UpdatePathwayEdgeSchema.parse(request.body);
      const data = await service.updateEdge(
        request.principal!,
        UuidSchema.parse(edgeId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/routing/locations/:locationId/spatial',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const { locationId } = request.params as { locationId: string };
      const body = UpdateLocationSpatialSchema.parse(request.body);
      const data = await service.updateLocationSpatial(
        request.principal!,
        UuidSchema.parse(locationId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/routing/calculate',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const body = CalculateRouteSchema.parse(request.body);
      const data = await service.calculateRoute(request.principal!, body);
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
