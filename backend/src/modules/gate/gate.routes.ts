import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AssignDockSchema,
  CancelGatePassSchema,
  CheckInGatePassSchema,
  CheckOutGatePassSchema,
  CompleteWorkSchema,
  CreateGatePassSchema,
  DockArrivedSchema,
  GATE_EXECUTE_ROLES,
  GATE_MANAGE_ROLES,
  GATE_READ_ROLES,
  ListGatePassesQuerySchema,
  UuidSchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { GateService } from './gate.service.js';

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

export function registerGateRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new GateService(pool!);

  app.get(
    '/api/v1/gate/passes',
    { preHandler: requireRole(GATE_READ_ROLES) },
    async (request) => {
      const query = ListGatePassesQuerySchema.parse(request.query);
      const { items, total } = await service.listPasses(request.principal!, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page, query.pageSize, total),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/gate/passes/:id',
    { preHandler: requireRole(GATE_READ_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const pass = await service.getPass(request.principal!, id);
      return { success: true, data: pass, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/gate/passes',
    { preHandler: requireRole([...GATE_MANAGE_ROLES, ...GATE_EXECUTE_ROLES]) },
    async (request, reply) => {
      const input = CreateGatePassSchema.parse(request.body);
      const pass = await service.createPass(request.principal!, input, getActor(request));
      return reply.status(201).send({ success: true, data: pass, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/gate/passes/:id/check-in',
    { preHandler: requireRole(GATE_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const input = CheckInGatePassSchema.parse(request.body || {});
      const pass = await service.checkIn(request.principal!, id, input, getActor(request));
      return { success: true, data: pass, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/gate/passes/:id/assign-dock',
    { preHandler: requireRole(GATE_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const input = AssignDockSchema.parse(request.body);
      const pass = await service.assignDock(request.principal!, id, input, getActor(request));
      return { success: true, data: pass, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/gate/passes/:id/dock-arrived',
    { preHandler: requireRole(GATE_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const input = DockArrivedSchema.parse(request.body || {});
      const pass = await service.dockArrived(request.principal!, id, input.notes, getActor(request));
      return { success: true, data: pass, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/gate/passes/:id/complete-work',
    { preHandler: requireRole(GATE_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const input = CompleteWorkSchema.parse(request.body || {});
      const pass = await service.completeWork(request.principal!, id, input.notes, getActor(request));
      return { success: true, data: pass, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/gate/passes/:id/check-out',
    { preHandler: requireRole(GATE_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const input = CheckOutGatePassSchema.parse(request.body || {});
      const pass = await service.checkOut(request.principal!, id, input, getActor(request));
      return { success: true, data: pass, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/gate/passes/:id/cancel',
    { preHandler: requireRole(GATE_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const input = CancelGatePassSchema.parse(request.body);
      const pass = await service.cancelPass(request.principal!, id, input.cancelReason, getActor(request));
      return { success: true, data: pass, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/gate/docks',
    { preHandler: requireRole(GATE_READ_ROLES) },
    async (request) => {
      const query = z.object({ warehouseId: UuidSchema }).parse(request.query);
      const docks = await service.listDocks(request.principal!, query.warehouseId);
      return { success: true, data: docks, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/gate/summary',
    { preHandler: requireRole(GATE_READ_ROLES) },
    async (request) => {
      const query = z.object({ warehouseId: UuidSchema.optional() }).parse(request.query);
      const summary = await service.getSummary(request.principal!, query.warehouseId);
      return { success: true, data: summary, meta: buildMeta(request) };
    },
  );
}
