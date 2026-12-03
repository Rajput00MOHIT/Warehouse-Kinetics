import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AssignEquipmentSchema,
  CreateEquipmentSchema,
  CreateInspectionSchema,
  CreateMaintenanceLogSchema,
  EQUIPMENT_EXECUTE_ROLES,
  EQUIPMENT_MANAGE_ROLES,
  EQUIPMENT_READ_ROLES,
  ListEquipmentQuerySchema,
  ReturnEquipmentSchema,
  UpdateEquipmentSchema,
  UpdateMaintenanceLogSchema,
  UuidSchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { EquipmentService } from './equipment.service.js';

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

const ListMaintenanceQuerySchema = z.object({
  warehouseId: UuidSchema.optional(),
  equipmentId: UuidSchema.optional(),
  status: z.string().optional(),
  priority: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export function registerEquipmentRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new EquipmentService(pool!);

  // Summary Metrics
  app.get(
    '/api/v1/equipment/summary',
    { preHandler: requireRole(EQUIPMENT_READ_ROLES) },
    async (request) => {
      const query = z.object({
        warehouseId: UuidSchema.optional(),
      }).parse(request.query);
      const data = await service.getEquipmentSummary(request.principal!, query.warehouseId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // List Maintenance Logs
  app.get(
    '/api/v1/equipment/maintenance',
    { preHandler: requireRole(EQUIPMENT_READ_ROLES) },
    async (request) => {
      const query = ListMaintenanceQuerySchema.parse(request.query);
      const { items, total } = await service.listMaintenanceLogs(request.principal!, query);
      return {
        success: true,
        data: items,
        meta: {
          ...buildMeta(request),
          total,
          limit: query.limit,
          offset: query.offset,
        },
      };
    },
  );

  // Create Maintenance Log
  app.post(
    '/api/v1/equipment/maintenance',
    { preHandler: requireRole(EQUIPMENT_EXECUTE_ROLES) },
    async (request, reply) => {
      const body = CreateMaintenanceLogSchema.parse(request.body);
      const data = await service.createMaintenanceLog(request.principal!, body);
      reply.status(201);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Update Maintenance Log
  app.patch(
    '/api/v1/equipment/maintenance/:id',
    { preHandler: requireRole(EQUIPMENT_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const body = UpdateMaintenanceLogSchema.parse(request.body);
      const data = await service.updateMaintenanceLog(request.principal!, id, body);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // List Equipment
  app.get(
    '/api/v1/equipment',
    { preHandler: requireRole(EQUIPMENT_READ_ROLES) },
    async (request) => {
      const query = ListEquipmentQuerySchema.parse(request.query);
      const { items, total, page, pageSize } = await service.listEquipment(
        request.principal!,
        query,
      );
      return {
        success: true,
        data: items,
        meta: {
          ...buildMeta(request),
          pagination: buildPaginationMeta(page, pageSize, total),
        },
      };
    },
  );

  // Create Equipment
  app.post(
    '/api/v1/equipment',
    { preHandler: requireRole(EQUIPMENT_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateEquipmentSchema.parse(request.body);
      const data = await service.createEquipment(request.principal!, body);
      reply.status(201);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Get Equipment by ID
  app.get(
    '/api/v1/equipment/:id',
    { preHandler: requireRole(EQUIPMENT_READ_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const data = await service.getEquipment(request.principal!, id);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Update Equipment
  app.put(
    '/api/v1/equipment/:id',
    { preHandler: requireRole(EQUIPMENT_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const body = UpdateEquipmentSchema.parse(request.body);
      const data = await service.updateEquipment(request.principal!, id, body);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Assign Equipment
  app.post(
    '/api/v1/equipment/:id/assign',
    { preHandler: requireRole(EQUIPMENT_EXECUTE_ROLES) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const body = AssignEquipmentSchema.parse(request.body);
      const data = await service.assignEquipment(request.principal!, id, body);
      reply.status(201);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Return Equipment
  app.post(
    '/api/v1/equipment/:id/return',
    { preHandler: requireRole(EQUIPMENT_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const body = ReturnEquipmentSchema.parse(request.body);
      const data = await service.returnEquipment(request.principal!, id, body);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // List Equipment Assignments
  app.get(
    '/api/v1/equipment/:id/assignments',
    { preHandler: requireRole(EQUIPMENT_READ_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const data = await service.listAssignments(request.principal!, id);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Create Inspection
  app.post(
    '/api/v1/equipment/:id/inspections',
    { preHandler: requireRole(EQUIPMENT_EXECUTE_ROLES) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const body = CreateInspectionSchema.parse(request.body);
      const data = await service.createInspection(request.principal!, id, body);
      reply.status(201);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // List Inspections
  app.get(
    '/api/v1/equipment/:id/inspections',
    { preHandler: requireRole(EQUIPMENT_READ_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const data = await service.listInspections(request.principal!, id);
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
