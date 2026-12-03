import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  CreatePortalMembershipSchema,
  ListPortalNotificationsQuerySchema,
  PORTAL_ADMIN_ROLES,
  PORTAL_ASN_CREATE_ROLES,
  PORTAL_ORDER_CREATE_ROLES,
  PORTAL_READ_ROLES,
  PORTAL_RMA_CREATE_ROLES,
  PortalAddRmaEvidenceSchema,
  PortalCreateAsnSchema,
  PortalCreateIntegrationSchema,
  PortalCreateOrderSchema,
  PortalCreateReturnSchema,
  PortalInventoryQuerySchema,
  PortalOrderQuerySchema,
  PortalReportQuerySchema,
  PortalRotateIntegrationSchema,
  PortalScopedQuerySchema,
  PortalUpdateIntegrationSchema,
  UpdatePortalMembershipSchema,
  UuidSchema,
} from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { PortalService } from './portal.service.js';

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

export function registerPortalRoutes(
  app: FastifyInstance,
  pool: DbPool | null,
  config?: Pick<AppConfig, 'NODE_ENV' | 'INTEGRATION_SECRET_KEY'>,
): void {
  const service = new PortalService(pool, config);

  app.get(
    '/api/v1/portal/account',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const parsedClientId = clientId ? UuidSchema.parse(clientId) : undefined;
      const data = await service.getAccount(request.principal!, parsedClientId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/portal/dashboard',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const parsedClientId = clientId ? UuidSchema.parse(clientId) : undefined;
      const data = await service.getDashboard(request.principal!, parsedClientId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/portal/inventory',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalInventoryQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listInventory(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/products',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalScopedQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listProducts(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/orders',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalOrderQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listOrders(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/orders/:orderId',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { orderId } = request.params as { orderId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const data = await service.getOrderDetail(
        request.principal!,
        UuidSchema.parse(orderId),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/portal/orders',
    { preHandler: requireRole(PORTAL_ORDER_CREATE_ROLES) },
    async (request, reply) => {
      const body = PortalCreateOrderSchema.parse(request.body);
      const result = await service.createOrder(request.principal!, body, getActor(request));
      const statusCode = result.order.idempotentReplay ? 200 : 201;
      return reply.status(statusCode).send({ success: true, data: result, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/portal/receiving',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalOrderQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listReceiving(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/receiving/:inboundId',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { inboundId } = request.params as { inboundId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const data = await service.getReceivingDetail(
        request.principal!,
        UuidSchema.parse(inboundId),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/portal/receiving',
    { preHandler: requireRole(PORTAL_ASN_CREATE_ROLES) },
    async (request, reply) => {
      const body = PortalCreateAsnSchema.parse(request.body);
      const data = await service.createAsn(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/portal/shipments',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalOrderQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listShipments(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/movements',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalScopedQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listMovements(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/returns',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalOrderQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listReturns(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/returns/:rmaId',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { rmaId } = request.params as { rmaId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const data = await service.getReturnDetail(
        request.principal!,
        UuidSchema.parse(rmaId),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/portal/returns/:rmaId/reverse-shipment',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { rmaId } = request.params as { rmaId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const data = await service.getReturnReverseShipment(
        request.principal!,
        UuidSchema.parse(rmaId),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/portal/returns/:rmaId/reverse-shipment/label',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { rmaId } = request.params as { rmaId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const data = await service.getReturnReverseLabel(
        request.principal!,
        UuidSchema.parse(rmaId),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/portal/returns',
    { preHandler: requireRole(PORTAL_RMA_CREATE_ROLES) },
    async (request, reply) => {
      const body = PortalCreateReturnSchema.parse(request.body);
      const data = await service.createReturn(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/portal/returns/:rmaId/evidence',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { rmaId } = request.params as { rmaId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const items = await service.listRmaEvidence(
        request.principal!,
        UuidSchema.parse(rmaId),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data: { items }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/portal/returns/:rmaId/evidence',
    { preHandler: requireRole(PORTAL_RMA_CREATE_ROLES) },
    async (request, reply) => {
      const { rmaId } = request.params as { rmaId: string };
      const body = PortalAddRmaEvidenceSchema.parse(request.body);
      const data = await service.addRmaEvidence(
        request.principal!,
        UuidSchema.parse(rmaId),
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/portal/damage',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalOrderQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listDamageIncidents(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/billing/statements',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalOrderQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listBillingStatements(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/billing/:statementId',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { statementId } = request.params as { statementId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const data = await service.getBillingStatementDetail(
        request.principal!,
        UuidSchema.parse(statementId),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/portal/billing/:statementId/pdf',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request, reply) => {
      const { statementId } = request.params as { statementId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const { filename, buffer } = await service.getBillingStatementPdf(
        request.principal!,
        UuidSchema.parse(statementId),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(buffer);
    },
  );

  app.get(
    '/api/v1/portal/contracts',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const data = await service.listContracts(
        request.principal!,
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data: { items: data }, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/portal/reports/summary',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalReportQuerySchema.parse(request.query);
      const data = await service.getReportSummary(request.principal!, query);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/portal/documents',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalScopedQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listDocuments(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/portal/notifications',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = ListPortalNotificationsQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listNotifications(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/portal/notifications/:notificationId/read',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { notificationId } = request.params as { notificationId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      await service.markNotificationRead(
        request.principal!,
        UuidSchema.parse(notificationId),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data: { read: true }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/portal/notifications/read-all',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const data = await service.markAllNotificationsRead(
        request.principal!,
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // --- Client Integrations (WH-15 Scoped) ---
  app.get(
    '/api/v1/portal/integrations',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalScopedQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listIntegrations(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/portal/integrations',
    { preHandler: requireRole(PORTAL_ORDER_CREATE_ROLES) },
    async (request, reply) => {
      const body = PortalCreateIntegrationSchema.parse(request.body);
      const data = await service.createIntegration(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/portal/integrations/:connectorId',
    { preHandler: requireRole(PORTAL_ORDER_CREATE_ROLES) },
    async (request) => {
      const { connectorId } = request.params as { connectorId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const body = PortalUpdateIntegrationSchema.parse(request.body);
      const data = await service.updateIntegration(
        request.principal!,
        UuidSchema.parse(connectorId),
        body,
        getActor(request),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/portal/integrations/:connectorId/rotate',
    { preHandler: requireRole(PORTAL_ORDER_CREATE_ROLES) },
    async (request) => {
      const { connectorId } = request.params as { connectorId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const body = PortalRotateIntegrationSchema.parse(request.body);
      const data = await service.rotateIntegrationCredential(
        request.principal!,
        UuidSchema.parse(connectorId),
        body,
        getActor(request),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/portal/integrations/outbox',
    { preHandler: requireRole(PORTAL_READ_ROLES) },
    async (request) => {
      const query = PortalScopedQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listIntegrationOutbox(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/portal/integrations/outbox/:eventId/replay',
    { preHandler: requireRole(PORTAL_ORDER_CREATE_ROLES) },
    async (request) => {
      const { eventId } = request.params as { eventId: string };
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const data = await service.replayIntegrationOutbox(
        request.principal!,
        UuidSchema.parse(eventId),
        getActor(request),
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // --- Portal Membership Administration ---
  app.get(
    '/api/v1/portal/memberships',
    { preHandler: requireRole(PORTAL_ADMIN_ROLES) },
    async (request) => {
      const { clientId } = (request.query ?? {}) as { clientId?: string };
      const items = await service.listMemberships(clientId ? UuidSchema.parse(clientId) : undefined);
      return { success: true, data: { items }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/portal/memberships',
    { preHandler: requireRole(PORTAL_ADMIN_ROLES) },
    async (request, reply) => {
      const body = CreatePortalMembershipSchema.parse(request.body);
      const membership = await service.createMembership(body, getActor(request));
      return reply.status(201).send({ success: true, data: membership, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/portal/memberships/:membershipId',
    { preHandler: requireRole(PORTAL_ADMIN_ROLES) },
    async (request) => {
      const { membershipId } = request.params as { membershipId: string };
      const body = UpdatePortalMembershipSchema.parse(request.body);
      const updated = await service.updateMembership(
        UuidSchema.parse(membershipId),
        body,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.delete(
    '/api/v1/portal/memberships/:membershipId',
    { preHandler: requireRole(PORTAL_ADMIN_ROLES) },
    async (request) => {
      const { membershipId } = request.params as { membershipId: string };
      await service.deleteMembership(UuidSchema.parse(membershipId), getActor(request));
      return { success: true, data: { deleted: true }, meta: buildMeta(request) };
    },
  );
}
