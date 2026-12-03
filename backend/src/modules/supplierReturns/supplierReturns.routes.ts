import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  CreateSupplierReturnSchema,
  SupplierReturnVersionSchema,
  UuidSchema,
  WH12_EXECUTE_ROLES,
  WH12_MANAGE_ROLES,
  WH12_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { SupplierReturnsService } from './supplierReturns.service.js';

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

export function registerSupplierReturnRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new SupplierReturnsService(pool);

  app.get(
    '/api/v1/supplier-returns',
    { preHandler: requireRole(WH12_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.listSupplierReturns(UuidSchema.parse(warehouseId), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/supplier-returns/:id',
    { preHandler: requireRole(WH12_READ_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await service.getSupplierReturn(UuidSchema.parse(id), request.principal!);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/supplier-returns',
    { preHandler: requireRole(WH12_EXECUTE_ROLES) },
    async (request, reply) => {
      const input = CreateSupplierReturnSchema.parse(request.body);
      const data = await service.createSupplierReturn(input, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/supplier-returns/:id/approve',
    { preHandler: requireRole(WH12_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const input = SupplierReturnVersionSchema.parse(request.body);
      const data = await service.approveSupplierReturn(
        UuidSchema.parse(id),
        input,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/supplier-returns/:id/ship',
    { preHandler: requireRole(WH12_EXECUTE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const input = SupplierReturnVersionSchema.parse(request.body);
      const data = await service.shipSupplierReturn(
        UuidSchema.parse(id),
        input,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/supplier-returns/:id/issue-debit',
    { preHandler: requireRole(WH12_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const input = SupplierReturnVersionSchema.parse(request.body);
      const data = await service.issueDebitNote(
        UuidSchema.parse(id),
        input,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/supplier-returns/:id/settle',
    { preHandler: requireRole(WH12_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      const input = SupplierReturnVersionSchema.parse(request.body);
      const data = await service.settleSupplierReturn(
        UuidSchema.parse(id),
        input,
        request.principal!,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
