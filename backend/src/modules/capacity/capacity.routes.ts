import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  CompatibilityCheckRequestSchema,
  EnvironmentalViolationStatusSchema,
  RecordEnvironmentalReadingSchema,
  UpdateLocationCapacityProfileSchema,
  UpdateViolationStatusSchema,
  UpdateZoneEnvironmentalProfileSchema,
  UuidSchema,
  WH01_WRITE_ROLES,
  WH01_READ_ROLES,
  WH05_EXECUTE_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { CapacityService } from './capacity.service.js';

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

export function registerCapacityRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new CapacityService(pool);

  app.get(
    '/api/v1/capacity/overview',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.getWarehouseCapacityOverview(
        UuidSchema.parse(warehouseId),
        request.principal!,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/capacity/locations',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request) => {
      const { warehouseId, zoneId } = request.query as { warehouseId: string; zoneId?: string };
      const data = await service.listLocationUtilization(
        UuidSchema.parse(warehouseId),
        request.principal!,
        zoneId ? UuidSchema.parse(zoneId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/capacity/locations/:locationId',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const { locationId } = request.params as { locationId: string };
      const { warehouseId } = request.query as { warehouseId: string };
      const body = UpdateLocationCapacityProfileSchema.parse(request.body);
      const data = await service.updateLocationCapacityProfile(
        UuidSchema.parse(warehouseId),
        UuidSchema.parse(locationId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/capacity/zones/:zoneId',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const { zoneId } = request.params as { zoneId: string };
      const { warehouseId } = request.query as { warehouseId: string };
      const body = UpdateZoneEnvironmentalProfileSchema.parse(request.body);
      const data = await service.updateZoneEnvironmentalProfile(
        UuidSchema.parse(warehouseId),
        UuidSchema.parse(zoneId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/capacity/compatibility-check',
    { preHandler: requireRole([...WH01_READ_ROLES, ...WH05_EXECUTE_ROLES]) },
    async (request) => {
      const body = CompatibilityCheckRequestSchema.parse(request.body);
      const data = await service.evaluateCompatibility(body, request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/capacity/environmental-readings',
    { preHandler: requireRole([...WH01_WRITE_ROLES, ...WH05_EXECUTE_ROLES]) },
    async (request, reply) => {
      const body = RecordEnvironmentalReadingSchema.parse(request.body);
      const data = await service.recordEnvironmentalReading(
        body,
        request.principal!,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/capacity/environmental-violations',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request) => {
      const { warehouseId, status } = request.query as { warehouseId: string; status?: string };
      const data = await service.listEnvironmentalViolations(
        UuidSchema.parse(warehouseId),
        request.principal!,
        status ? EnvironmentalViolationStatusSchema.parse(status) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/capacity/environmental-violations/:violationId',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const { violationId } = request.params as { violationId: string };
      const body = UpdateViolationStatusSchema.parse(request.body);
      const data = await service.updateViolationStatus(
        UuidSchema.parse(violationId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
