import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AuditLogListQuerySchema,
  BulkLocationCreateSchema,
  BulkLocationPreviewSchema,
  CreateLocationSchema,
  CreateWarehouseSchema,
  CreateZoneSchema,
  LocationListQuerySchema,
  LocationStatusChangeSchema,
  MultiTierLocationCreateSchema,
  MultiTierLocationPreviewSchema,
  UpdateLocationSchema,
  UpdateWarehouseSchema,
  UpdateZoneSchema,
  UuidSchema,
  WarehouseListQuerySchema,
  WarehouseStatusChangeSchema,
  ZoneStatusChangeSchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import {
  assertWarehouseScope,
  requireRole,
  WH01_READ_ROLES,
  WH01_STATUS_ROLES,
  WH01_WRITE_ROLES,
} from '../../middleware/auth.js';
import { Wh01Service, type AuditActorContext } from './wh01.service.js';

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

export function registerWh01Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh01Service(pool);

  app.get(
    '/api/v1/warehouses',
    // finance_manager needs read-only warehouse lookup for WH-13 billing & WH-14 financial reports
    { preHandler: requireRole([...WH01_READ_ROLES, 'finance_manager']) },
    async (request) => {
      const query = WarehouseListQuerySchema.parse(request.query);
      const principal = request.principal!;
      const allowedWarehouseIds = principal.hasGlobalWarehouseAccess
        ? undefined
        : principal.warehouseIds;
      const { items, totalItems } = await service.listWarehouses(query, allowedWarehouseIds);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page, query.pageSize, totalItems),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/warehouses',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request, reply) => {
      const body = CreateWarehouseSchema.parse(request.body);
      const created = await service.createWarehouse(body, getActor(request));
      return reply.status(201).send({
        success: true,
        data: created,
        meta: buildMeta(request),
      });
    },
  );

  app.get(
    '/api/v1/warehouses/:warehouseId',
    { preHandler: requireRole([...WH01_READ_ROLES, 'finance_manager']) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const warehouse = await service.getWarehouse(id);
      return {
        success: true,
        data: warehouse,
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/warehouses/:warehouseId/readiness',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const report = await service.getWarehouseReadiness(id);
      return {
        success: true,
        data: report,
        meta: buildMeta(request),
      };
    },
  );

  app.patch(
    '/api/v1/warehouses/:warehouseId',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const body = UpdateWarehouseSchema.parse(request.body);
      const updated = await service.updateWarehouse(id, body, getActor(request));
      return {
        success: true,
        data: updated,
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/warehouses/:warehouseId/status',
    { preHandler: requireRole(WH01_STATUS_ROLES) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const body = WarehouseStatusChangeSchema.parse(request.body);
      const updated = await service.changeWarehouseStatus(id, body, getActor(request));
      return {
        success: true,
        data: updated,
        meta: buildMeta(request),
      };
    },
  );

  // Zones
  app.get(
    '/api/v1/warehouses/:warehouseId/zones',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const items = await service.listZones(id);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(1, Math.max(items.length, 1), items.length),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/warehouses/:warehouseId/zones',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request, reply) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const body = CreateZoneSchema.parse(request.body);
      const created = await service.createZone(id, body, getActor(request));
      return reply.status(201).send({
        success: true,
        data: created,
        meta: buildMeta(request),
      });
    },
  );

  app.patch(
    '/api/v1/warehouses/:warehouseId/zones/:zoneId',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const params = request.params as { warehouseId: string; zoneId: string };
      const warehouseId = UuidSchema.parse(params.warehouseId);
      assertWarehouseScope(request.principal!, warehouseId);
      const zoneId = UuidSchema.parse(params.zoneId);
      const body = UpdateZoneSchema.parse(request.body);
      const updated = await service.updateZone(warehouseId, zoneId, body, getActor(request));
      return {
        success: true,
        data: updated,
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/warehouses/:warehouseId/zones/:zoneId/status',
    { preHandler: requireRole(WH01_STATUS_ROLES) },
    async (request) => {
      const params = request.params as { warehouseId: string; zoneId: string };
      const warehouseId = UuidSchema.parse(params.warehouseId);
      assertWarehouseScope(request.principal!, warehouseId);
      const zoneId = UuidSchema.parse(params.zoneId);
      const body = ZoneStatusChangeSchema.parse(request.body);
      const updated = await service.changeZoneStatus(warehouseId, zoneId, body, getActor(request));
      return {
        success: true,
        data: updated,
        meta: buildMeta(request),
      };
    },
  );

  // Locations
  app.get(
    '/api/v1/warehouses/:warehouseId/locations',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const query = LocationListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listLocations(id, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page, query.pageSize, totalItems),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/warehouses/:warehouseId/locations',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request, reply) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const body = CreateLocationSchema.parse(request.body);
      const created = await service.createLocation(id, body, getActor(request));
      return reply.status(201).send({
        success: true,
        data: created,
        meta: buildMeta(request),
      });
    },
  );

  app.patch(
    '/api/v1/warehouses/:warehouseId/locations/:locationId',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const params = request.params as { warehouseId: string; locationId: string };
      const warehouseId = UuidSchema.parse(params.warehouseId);
      assertWarehouseScope(request.principal!, warehouseId);
      const locationId = UuidSchema.parse(params.locationId);
      const body = UpdateLocationSchema.parse(request.body);
      const updated = await service.updateLocation(
        warehouseId,
        locationId,
        body,
        getActor(request),
      );
      return {
        success: true,
        data: updated,
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/warehouses/:warehouseId/locations/:locationId/status',
    { preHandler: requireRole(WH01_STATUS_ROLES) },
    async (request) => {
      const params = request.params as { warehouseId: string; locationId: string };
      const warehouseId = UuidSchema.parse(params.warehouseId);
      assertWarehouseScope(request.principal!, warehouseId);
      const locationId = UuidSchema.parse(params.locationId);
      const body = LocationStatusChangeSchema.parse(request.body);
      const updated = await service.changeLocationStatus(
        warehouseId,
        locationId,
        body,
        getActor(request),
      );
      return {
        success: true,
        data: updated,
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/warehouses/:warehouseId/locations/bulk-preview',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const body = BulkLocationPreviewSchema.parse(request.body);
      const result = await service.previewBulkLocations(id, body);
      return {
        success: true,
        data: result,
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/warehouses/:warehouseId/locations/bulk',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request, reply) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const body = BulkLocationCreateSchema.parse(request.body);
      const result = await service.bulkCreateLocations(id, body, getActor(request));
      return reply.status(201).send({
        success: true,
        data: result,
        meta: buildMeta(request),
      });
    },
  );

  app.post(
    '/api/v1/warehouses/:warehouseId/locations/multi-tier-preview',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const body = MultiTierLocationPreviewSchema.parse(request.body);
      const result = await service.previewMultiTierLocations(id, body);
      return {
        success: true,
        data: result,
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/warehouses/:warehouseId/locations/multi-tier',
    { preHandler: requireRole(WH01_WRITE_ROLES) },
    async (request, reply) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const body = MultiTierLocationCreateSchema.parse(request.body);
      const result = await service.createMultiTierLocations(id, body, getActor(request));
      return reply.status(201).send({
        success: true,
        data: result,
        meta: buildMeta(request),
      });
    },
  );

  app.get(
    '/api/v1/warehouses/:warehouseId/locations/:locationId/label',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request) => {
      const params = request.params as { warehouseId: string; locationId: string };
      const warehouseId = UuidSchema.parse(params.warehouseId);
      assertWarehouseScope(request.principal!, warehouseId);
      const locationId = UuidSchema.parse(params.locationId);
      const result = await service.getLocationLabelSvg(warehouseId, locationId);
      return {
        success: true,
        data: result,
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/warehouses/:warehouseId/locations/:locationId/label.svg',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request, reply) => {
      const params = request.params as { warehouseId: string; locationId: string };
      const warehouseId = UuidSchema.parse(params.warehouseId);
      assertWarehouseScope(request.principal!, warehouseId);
      const locationId = UuidSchema.parse(params.locationId);
      const { svgMarkup } = await service.getLocationLabelSvg(warehouseId, locationId);
      return reply.type('image/svg+xml; charset=utf-8').send(svgMarkup);
    },
  );

  // Audit Logs
  app.get(
    '/api/v1/warehouses/:warehouseId/audit-logs',
    { preHandler: requireRole(WH01_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.params as { warehouseId: string };
      const id = UuidSchema.parse(warehouseId);
      assertWarehouseScope(request.principal!, id);
      const query = AuditLogListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listAuditLogs(id, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page, query.pageSize, totalItems),
        },
        meta: buildMeta(request),
      };
    },
  );
}
