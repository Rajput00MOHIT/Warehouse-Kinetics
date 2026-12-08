import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AmendContractSchema,
  AuditLogListQuerySchema,
  ClientListQuerySchema,
  ClientStatusChangeSchema,
  ContractReasonSchema,
  CreateClientAllocationSchema,
  CreateClientContactSchema,
  CreateClientContractSchema,
  CreateClientSchema,
  CreateRateCardRuleSchema,
  UpdateClientSchema,
  UuidSchema,
  WH02_APPROVE_ROLES,
  WH02_READ_ROLES,
  WH02_WRITE_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { assertWarehouseScope, requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh02Service } from './wh02.service.js';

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

export function registerWh02Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh02Service(pool);

  app.get('/api/v1/clients', { preHandler: requireRole(WH02_READ_ROLES) }, async (request) => {
    const query = ClientListQuerySchema.parse(request.query);
    const { items, totalItems } = await service.listClients(query, request.principal);
    return {
      success: true,
      data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
      meta: buildMeta(request),
    };
  });

  app.post(
    '/api/v1/clients',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request, reply) => {
      const body = CreateClientSchema.parse(request.body);
      const created = await service.createClient(body, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/clients/:clientId',
    { preHandler: requireRole(WH02_READ_ROLES) },
    async (request) => {
      const { clientId } = request.params as { clientId: string };
      const client = await service.getClient(UuidSchema.parse(clientId), request.principal);
      return { success: true, data: client, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/clients/:clientId/readiness',
    { preHandler: requireRole(WH02_READ_ROLES) },
    async (request) => {
      const { clientId } = request.params as { clientId: string };
      const report = await service.getClientReadiness(UuidSchema.parse(clientId), request.principal);
      return { success: true, data: report, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/clients/:clientId',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request) => {
      const { clientId } = request.params as { clientId: string };
      const body = UpdateClientSchema.parse(request.body);
      const updated = await service.updateClient(UuidSchema.parse(clientId), body, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/clients/:clientId/status',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request) => {
      const { clientId } = request.params as { clientId: string };
      const body = ClientStatusChangeSchema.parse(request.body);
      const updated = await service.changeClientStatus(
        UuidSchema.parse(clientId),
        body,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  // Contacts
  app.get(
    '/api/v1/clients/:clientId/contacts',
    { preHandler: requireRole(WH02_READ_ROLES) },
    async (request) => {
      const { clientId } = request.params as { clientId: string };
      const items = await service.listContacts(UuidSchema.parse(clientId));
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(1, Math.max(items.length, 1), items.length) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/clients/:clientId/contacts',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request, reply) => {
      const { clientId } = request.params as { clientId: string };
      const body = CreateClientContactSchema.parse(request.body);
      const created = await service.addContact(UuidSchema.parse(clientId), body, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  // Warehouse Allocations
  app.get(
    '/api/v1/clients/:clientId/allocations',
    { preHandler: requireRole(WH02_READ_ROLES) },
    async (request) => {
      const { clientId } = request.params as { clientId: string };
      const items = await service.listAllocations(UuidSchema.parse(clientId));
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(1, Math.max(items.length, 1), items.length) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/clients/:clientId/allocations',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request, reply) => {
      const { clientId } = request.params as { clientId: string };
      const body = CreateClientAllocationSchema.parse(request.body);
      assertWarehouseScope(request.principal!, body.warehouseId);
      const allocation = await service.allocateWarehouse(
        UuidSchema.parse(clientId),
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: allocation, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/clients/:clientId/allocations/:warehouseId/deactivate',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request) => {
      const params = request.params as { clientId: string; warehouseId: string };
      const warehouseId = UuidSchema.parse(params.warehouseId);
      assertWarehouseScope(request.principal!, warehouseId);
      const body = ContractReasonSchema.parse(request.body);
      const updated = await service.deactivateAllocation(
        UuidSchema.parse(params.clientId),
        warehouseId,
        body.reason,
        getActor(request),
        request.principal,
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  // Contracts & Rate Cards
  app.get(
    '/api/v1/clients/:clientId/contracts',
    { preHandler: requireRole(WH02_READ_ROLES) },
    async (request) => {
      const { clientId } = request.params as { clientId: string };
      const items = await service.listContracts(UuidSchema.parse(clientId));
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(1, Math.max(items.length, 1), items.length) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/clients/:clientId/contracts',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request, reply) => {
      const { clientId } = request.params as { clientId: string };
      const body = CreateClientContractSchema.parse(request.body);
      assertWarehouseScope(request.principal!, body.warehouseId);
      const created = await service.createContract(
        UuidSchema.parse(clientId),
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/clients/:clientId/contracts/:contractId/rules',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request, reply) => {
      const params = request.params as { clientId: string; contractId: string };
      const body = CreateRateCardRuleSchema.parse(request.body);
      const rule = await service.addRateRule(
        UuidSchema.parse(params.clientId),
        UuidSchema.parse(params.contractId),
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: rule, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/clients/:clientId/contracts/:contractId/submit',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request) => {
      const params = request.params as { clientId: string; contractId: string };
      const updated = await service.submitContract(
        UuidSchema.parse(params.clientId),
        UuidSchema.parse(params.contractId),
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/clients/:clientId/contracts/:contractId/approve',
    { preHandler: requireRole(WH02_APPROVE_ROLES) },
    async (request) => {
      const params = request.params as { clientId: string; contractId: string };
      const updated = await service.approveContract(
        UuidSchema.parse(params.clientId),
        UuidSchema.parse(params.contractId),
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/clients/:clientId/contracts/:contractId/reject',
    { preHandler: requireRole(WH02_APPROVE_ROLES) },
    async (request) => {
      const params = request.params as { clientId: string; contractId: string };
      const body = ContractReasonSchema.parse(request.body);
      const updated = await service.rejectContract(
        UuidSchema.parse(params.clientId),
        UuidSchema.parse(params.contractId),
        body,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/clients/:clientId/contracts/:contractId/terminate',
    { preHandler: requireRole(WH02_APPROVE_ROLES) },
    async (request) => {
      const params = request.params as { clientId: string; contractId: string };
      const body = ContractReasonSchema.parse(request.body);
      const updated = await service.terminateContract(
        UuidSchema.parse(params.clientId),
        UuidSchema.parse(params.contractId),
        body,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/clients/:clientId/contracts/:contractId/amend',
    { preHandler: requireRole(WH02_WRITE_ROLES) },
    async (request, reply) => {
      const params = request.params as { clientId: string; contractId: string };
      const body = AmendContractSchema.parse(request.body);
      const amended = await service.amendContract(
        UuidSchema.parse(params.clientId),
        UuidSchema.parse(params.contractId),
        body,
        getActor(request),
        request.principal,
      );
      return reply.status(201).send({ success: true, data: amended, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/clients/:clientId/audit-logs',
    { preHandler: requireRole(WH02_READ_ROLES) },
    async (request) => {
      const { clientId } = request.params as { clientId: string };
      const query = AuditLogListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listClientAuditLogs(
        UuidSchema.parse(clientId),
        query,
      );
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );
}
