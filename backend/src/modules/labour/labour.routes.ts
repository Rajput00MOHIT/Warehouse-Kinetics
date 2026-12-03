import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AssignShiftWorkerSchema,
  ClockActionSchema,
  CreateShiftScheduleSchema,
  LABOUR_EXECUTE_ROLES,
  LABOUR_MANAGE_ROLES,
  LABOUR_READ_ROLES,
  ListSchedulesQuerySchema,
  ListWorkforceQuerySchema,
  LogLabourActivitySchema,
  UpdateAttendanceSchema,
  UpsertWorkforceProfileSchema,
  UuidSchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { LabourService } from './labour.service.js';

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

export function registerLabourRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new LabourService(pool!);

  // 1. Workforce Profile Endpoints
  app.get(
    '/api/v1/labour/workforce',
    { preHandler: requireRole(LABOUR_READ_ROLES) },
    async (request) => {
      const query = ListWorkforceQuerySchema.parse(request.query);
      const { items, total } = await service.listWorkforce(request.principal!, query);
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
    '/api/v1/labour/workforce/:userId',
    { preHandler: requireRole(LABOUR_READ_ROLES) },
    async (request) => {
      const { userId } = request.params as { userId: string };
      UuidSchema.parse(userId);
      const profile = await service.getWorkforceProfile(request.principal!, userId);
      return { success: true, data: profile, meta: buildMeta(request) };
    },
  );

  app.put(
    '/api/v1/labour/workforce/:userId',
    { preHandler: requireRole(LABOUR_MANAGE_ROLES) },
    async (request) => {
      const { userId } = request.params as { userId: string };
      UuidSchema.parse(userId);
      const input = UpsertWorkforceProfileSchema.parse(request.body);
      const updated = await service.upsertWorkforceProfile(
        request.principal!,
        userId,
        input,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  // 2. Shift Schedules Endpoints
  app.get(
    '/api/v1/labour/schedules',
    { preHandler: requireRole(LABOUR_READ_ROLES) },
    async (request) => {
      const query = ListSchedulesQuerySchema.parse(request.query);
      const { items, total } = await service.listShiftSchedules(request.principal!, query);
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

  app.post(
    '/api/v1/labour/schedules',
    { preHandler: requireRole(LABOUR_MANAGE_ROLES) },
    async (request, reply) => {
      const input = CreateShiftScheduleSchema.parse(request.body);
      const schedule = await service.createShiftSchedule(
        request.principal!,
        input,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: schedule, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/labour/schedules/:id',
    { preHandler: requireRole(LABOUR_READ_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const schedule = await service.getShiftSchedule(request.principal!, id);
      return { success: true, data: schedule, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/labour/schedules/:id/start',
    { preHandler: requireRole(LABOUR_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const schedule = await service.startShiftSchedule(request.principal!, id, getActor(request));
      return { success: true, data: schedule, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/labour/schedules/:id/complete',
    { preHandler: requireRole(LABOUR_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const schedule = await service.completeShiftSchedule(request.principal!, id, getActor(request));
      return { success: true, data: schedule, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/labour/schedules/:id/cancel',
    { preHandler: requireRole(LABOUR_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const schedule = await service.cancelShiftSchedule(request.principal!, id, getActor(request));
      return { success: true, data: schedule, meta: buildMeta(request) };
    },
  );

  // 3. Worker Shift Assignment & Attendance Endpoints
  app.post(
    '/api/v1/labour/schedules/:id/assign',
    { preHandler: requireRole(LABOUR_MANAGE_ROLES) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const input = AssignShiftWorkerSchema.parse(request.body);
      const assignment = await service.assignWorkerToShift(
        request.principal!,
        id,
        input,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: assignment, meta: buildMeta(request) });
    },
  );

  app.delete(
    '/api/v1/labour/schedules/:id/assign/:userId',
    { preHandler: requireRole(LABOUR_MANAGE_ROLES) },
    async (request) => {
      const { id, userId } = request.params as { id: string; userId: string };
      UuidSchema.parse(id);
      UuidSchema.parse(userId);
      await service.removeWorkerFromShift(request.principal!, id, userId);
      return { success: true, data: { removed: true }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/labour/assignments/:assignmentId/clock',
    { preHandler: requireRole(LABOUR_EXECUTE_ROLES) },
    async (request) => {
      const { assignmentId } = request.params as { assignmentId: string };
      UuidSchema.parse(assignmentId);
      const input = ClockActionSchema.parse(request.body);
      const updated = await service.recordClockAction(
        request.principal!,
        assignmentId,
        input,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/labour/assignments/:assignmentId/attendance',
    { preHandler: requireRole(LABOUR_MANAGE_ROLES) },
    async (request) => {
      const { assignmentId } = request.params as { assignmentId: string };
      UuidSchema.parse(assignmentId);
      const input = UpdateAttendanceSchema.parse(request.body);
      const updated = await service.updateAttendance(
        request.principal!,
        assignmentId,
        input,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  // 4. Labour Activity & Productivity Endpoints
  app.post(
    '/api/v1/labour/activities',
    { preHandler: requireRole(LABOUR_EXECUTE_ROLES) },
    async (request, reply) => {
      const input = LogLabourActivitySchema.parse(request.body);
      const activity = await service.logLabourActivity(request.principal!, input);
      return reply.status(201).send({ success: true, data: activity, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/labour/activities',
    { preHandler: requireRole(LABOUR_READ_ROLES) },
    async (request) => {
      const query = z.object({
        warehouseId: z.string().uuid(),
        userId: z.string().uuid().optional(),
      }).parse(request.query);

      const items = await service.listLabourActivities(
        request.principal!,
        query.warehouseId,
        query.userId,
      );
      return { success: true, data: { items }, meta: buildMeta(request) };
    },
  );

  // 5. Active Summary / KPIs
  app.get(
    '/api/v1/labour/summary',
    { preHandler: requireRole(LABOUR_READ_ROLES) },
    async (request) => {
      const query = z.object({
        warehouseId: z.string().uuid().optional(),
      }).parse(request.query);

      const summary = await service.getLabourSummary(request.principal!, query.warehouseId);
      return { success: true, data: summary, meta: buildMeta(request) };
    },
  );
}
