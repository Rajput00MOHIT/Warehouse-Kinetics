import type { FastifyInstance } from 'fastify';
import {
  CreateEmployeeSchema,
  EmployeeStatusReasonSchema,
  ListEmployeesQuerySchema,
  UpdateEmployeeSchema,
  USER_MANAGE_ROLES,
  USER_READ_ROLES,
  UuidSchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { UsersService } from './users.service.js';

export function registerUserRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new UsersService(pool);

  app.get(
    '/api/v1/users',
    { preHandler: requireRole(USER_READ_ROLES) },
    async (request) => {
      const query = ListEmployeesQuerySchema.parse(request.query);
      const { items, total } = await service.listEmployees(request.principal!, query);
      return {
        success: true,
        data: {
          items,
          pagination: {
            page: query.page,
            pageSize: query.pageSize,
            totalItems: total,
            totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
          },
        },
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.get(
    '/api/v1/users/:userId',
    { preHandler: requireRole(USER_READ_ROLES) },
    async (request) => {
      const { userId } = request.params as { userId: string };
      const parsedId = UuidSchema.parse(userId);
      const data = await service.getEmployeeDetail(request.principal!, parsedId);
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.post(
    '/api/v1/users',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateEmployeeSchema.parse(request.body);
      const data = await service.createEmployee(request.principal!, body);
      return reply.status(201).send({
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      });
    },
  );

  app.patch(
    '/api/v1/users/:userId',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request) => {
      const { userId } = request.params as { userId: string };
      const parsedId = UuidSchema.parse(userId);
      const body = UpdateEmployeeSchema.parse(request.body);
      const data = await service.updateEmployee(request.principal!, parsedId, body);
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.post(
    '/api/v1/users/:userId/activate',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request) => {
      const { userId } = request.params as { userId: string };
      const parsedId = UuidSchema.parse(userId);
      const body = EmployeeStatusReasonSchema.parse(request.body ?? {});
      const data = await service.setEmployeeStatus(request.principal!, parsedId, true, body.reason);
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.post(
    '/api/v1/users/:userId/deactivate',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request) => {
      const { userId } = request.params as { userId: string };
      const parsedId = UuidSchema.parse(userId);
      const body = EmployeeStatusReasonSchema.parse(request.body ?? {});
      const data = await service.setEmployeeStatus(request.principal!, parsedId, false, body.reason);
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.post(
    '/api/v1/users/:userId/resend-invite',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request) => {
      const { userId } = request.params as { userId: string };
      const parsedId = UuidSchema.parse(userId);
      const data = await service.resendInvite(request.principal!, parsedId);
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.post(
    '/api/v1/users/:userId/issue-temp-password',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request) => {
      const { userId } = request.params as { userId: string };
      const parsedId = UuidSchema.parse(userId);
      const data = await service.issueTemporaryPassword(request.principal!, parsedId);
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );
}
