import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AddDamageEvidenceSchema,
  ApproveDispositionInputSchema,
  DAMAGE_APPROVE_ROLES,
  DAMAGE_EXECUTE_ROLES,
  DAMAGE_INSPECT_ROLES,
  DAMAGE_READ_ROLES,
  DAMAGE_REPORT_ROLES,
  ExecuteDispositionInputSchema,
  InspectDamageInputSchema,
  ListDamageIncidentsQuerySchema,
  ReportDamageInputSchema,
  UuidSchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { DamageService } from './damage.service.js';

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

export function registerDamageRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new DamageService(pool!);

  // 1. Summary Metrics
  app.get(
    '/api/v1/damage/summary',
    { preHandler: requireRole(DAMAGE_READ_ROLES) },
    async (request) => {
      const query = z.object({
        warehouseId: UuidSchema.optional(),
      }).parse(request.query);
      const data = await service.getSummary(request.principal!, query.warehouseId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // 2. List Incidents
  app.get(
    '/api/v1/damage/incidents',
    { preHandler: requireRole(DAMAGE_READ_ROLES) },
    async (request) => {
      const query = ListDamageIncidentsQuerySchema.parse(request.query);
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? query.limit ?? 25;
      const { items, total } = await service.listIncidents(request.principal!, query);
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

  // 3. Report Incident
  app.post(
    '/api/v1/damage/incidents',
    { preHandler: requireRole(DAMAGE_REPORT_ROLES) },
    async (request, reply) => {
      const body = ReportDamageInputSchema.parse(request.body);
      const incident = await service.reportDamage(request.principal!, body);
      reply.status(201);
      return { success: true, data: incident, meta: buildMeta(request) };
    },
  );

  // 4. Get Incident Detail
  app.get(
    '/api/v1/damage/incidents/:id',
    { preHandler: requireRole(DAMAGE_READ_ROLES) },
    async (request) => {
      const params = z.object({ id: UuidSchema }).parse(request.params);
      const incident = await service.getIncidentById(request.principal!, params.id);
      return { success: true, data: incident, meta: buildMeta(request) };
    },
  );

  // 5. Inspect Incident
  app.post(
    '/api/v1/damage/incidents/:id/inspect',
    { preHandler: requireRole(DAMAGE_INSPECT_ROLES) },
    async (request) => {
      const params = z.object({ id: UuidSchema }).parse(request.params);
      const body = InspectDamageInputSchema.parse(request.body);
      const incident = await service.inspectDamage(request.principal!, params.id, body);
      return { success: true, data: incident, meta: buildMeta(request) };
    },
  );

  // 6. Approve / Reject Disposition (with non-self approval enforcement)
  app.post(
    '/api/v1/damage/incidents/:id/approve',
    { preHandler: requireRole(DAMAGE_APPROVE_ROLES) },
    async (request) => {
      const params = z.object({ id: UuidSchema }).parse(request.params);
      const body = ApproveDispositionInputSchema.parse(request.body);
      const incident = await service.approveDisposition(request.principal!, params.id, body);
      return { success: true, data: incident, meta: buildMeta(request) };
    },
  );

  // 7. Execute Disposition
  app.post(
    '/api/v1/damage/incidents/:id/execute',
    { preHandler: requireRole(DAMAGE_EXECUTE_ROLES) },
    async (request) => {
      const params = z.object({ id: UuidSchema }).parse(request.params);
      const body = ExecuteDispositionInputSchema.parse(request.body);
      const incident = await service.executeDisposition(request.principal!, params.id, body);
      return { success: true, data: incident, meta: buildMeta(request) };
    },
  );

  // 8. Cancel Incident
  app.post(
    '/api/v1/damage/incidents/:id/cancel',
    { preHandler: requireRole(DAMAGE_APPROVE_ROLES) },
    async (request) => {
      const params = z.object({ id: UuidSchema }).parse(request.params);
      const body = z.object({
        notes: z.string().min(1, 'Cancellation reason is required'),
        version: z.number().int().min(1),
      }).parse(request.body);
      const incident = await service.cancelIncident(request.principal!, params.id, body.notes, body.version);
      return { success: true, data: incident, meta: buildMeta(request) };
    },
  );

  // 9. Add Evidence
  app.post(
    '/api/v1/damage/incidents/:id/evidence',
    { preHandler: requireRole(DAMAGE_REPORT_ROLES) },
    async (request, reply) => {
      const params = z.object({ id: UuidSchema }).parse(request.params);
      const body = AddDamageEvidenceSchema.parse(request.body);
      const evidence = await service.addEvidence(request.principal!, params.id, body);
      reply.status(201);
      return { success: true, data: evidence, meta: buildMeta(request) };
    },
  );
}
