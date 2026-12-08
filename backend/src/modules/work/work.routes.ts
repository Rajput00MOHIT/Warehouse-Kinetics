import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AddWorkDependencyRequestSchema,
  AssignWorkRequestSchema,
  BlockWorkRequestSchema,
  CancelWorkRequestSchema,
  OverrideWorkPriorityRequestSchema,
  SyncWorkRequestSchema,
  UuidSchema,
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  WH07_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { WorkService } from './work.service.js';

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

export function registerWorkRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new WorkService(pool);

  app.get(
    '/api/v1/work/summary',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string };
      const data = await service.getSummary(request.principal!, UuidSchema.parse(q.warehouseId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/work/items',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const q = request.query as {
        warehouseId?: string;
        status?: string;
        workCategory?: string;
        assignedTo?: string;
        unassignedOnly?: string;
      };
      const data = await service.listWorkItems(request.principal!, {
        warehouseId: q.warehouseId ? UuidSchema.parse(q.warehouseId) : undefined,
        status: q.status,
        workCategory: q.workCategory,
        assignedTo: q.assignedTo ? UuidSchema.parse(q.assignedTo) : undefined,
        unassignedOnly: q.unassignedOnly === 'true',
      });
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/work/my-queue',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string; status?: string; includeEligible?: string };
      const data = await service.getMyQueue(request.principal!, {
        warehouseId: q.warehouseId ? UuidSchema.parse(q.warehouseId) : undefined,
        status: q.status,
        includeEligible: q.includeEligible === 'true',
      });
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/work/items/:id',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await service.getWorkItemDetail(request.principal!, UuidSchema.parse(id));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/work/sync',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const body = SyncWorkRequestSchema.parse(request.body);
      const data = await service.syncWorkItems(request.principal!, body.warehouseId, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/work/workers',
    { preHandler: requireRole(WH07_READ_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string; workItemId?: string };
      const data = await service.listEligibleWorkers(
        request.principal!,
        UuidSchema.parse(q.warehouseId),
        q.workItemId ? UuidSchema.parse(q.workItemId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/work/suggestions',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const q = request.query as { warehouseId?: string };
      const data = await service.getWorkloadSuggestions(
        request.principal!,
        UuidSchema.parse(q.warehouseId),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/work/items/:id/assign',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = AssignWorkRequestSchema.parse(request.body);
      const data = await service.assignWorkItem(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/work/items/:id/accept',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await service.acceptWorkItem(
        request.principal!,
        UuidSchema.parse(id),
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/work/items/:id/start',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await service.startWorkItem(
        request.principal!,
        UuidSchema.parse(id),
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/work/items/:id/block',
    { preHandler: requireRole(WH07_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = BlockWorkRequestSchema.parse(request.body);
      const data = await service.blockWorkItem(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/work/items/:id/resume',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await service.resumeWorkItem(
        request.principal!,
        UuidSchema.parse(id),
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/work/items/:id/cancel',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = CancelWorkRequestSchema.parse(request.body);
      const data = await service.cancelWorkItem(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/work/items/:id/priority',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = OverrideWorkPriorityRequestSchema.parse(request.body);
      const data = await service.overridePriority(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/work/items/:id/dependencies',
    { preHandler: requireRole(WH07_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = AddWorkDependencyRequestSchema.parse(request.body);
      const data = await service.addDependency(
        request.principal!,
        UuidSchema.parse(id),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
