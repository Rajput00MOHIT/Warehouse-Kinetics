import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ApproveBillingAdjustmentSchema,
  BillingRunVersionSchema,
  CaptureStorageSnapshotsSchema,
  CreateBillingAdjustmentSchema,
  CreateBillingRunSchema,
  IngestBillableEventSchema,
  ListBillableEventsQuerySchema,
  ListBillingAdjustmentsQuerySchema,
  ListBillingRunsQuerySchema,
  ListBillingStatementsQuerySchema,
  RejectBillingAdjustmentSchema,
  UuidSchema,
  WH13_APPROVE_ROLES,
  WH13_PREPARE_ROLES,
  WH13_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh13Service } from './wh13.service.js';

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

export function registerWh13Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh13Service(pool!);

  app.get(
    '/api/v1/billing/activity-catalog',
    { preHandler: requireRole(WH13_READ_ROLES) },
    async (request) => {
      const data = await service.listActivityCatalog();
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/billing/storage-snapshots/capture',
    { preHandler: requireRole(WH13_PREPARE_ROLES) },
    async (request, reply) => {
      const body = CaptureStorageSnapshotsSchema.parse(request.body);
      const data = await service.captureStorageSnapshots(
        request.principal!,
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/billing/events',
    { preHandler: requireRole(WH13_READ_ROLES) },
    async (request) => {
      const query = ListBillableEventsQuerySchema.parse(request.query);
      const { items, total } = await service.listBillableEvents(request.principal!, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, total),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/billing/events/ingest',
    { preHandler: requireRole(WH13_PREPARE_ROLES) },
    async (request, reply) => {
      const body = IngestBillableEventSchema.parse(request.body);
      const data = await service.ingestBillableEvent(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/billing/events/:eventId/re-rate',
    { preHandler: requireRole(WH13_PREPARE_ROLES) },
    async (request) => {
      const { eventId } = z.object({ eventId: UuidSchema }).parse(request.params);
      const data = await service.rerateBillableEvent(request.principal!, eventId, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/billing/events/rerate-held',
    { preHandler: requireRole(WH13_PREPARE_ROLES) },
    async (request) => {
      const body = z
        .object({
          clientId: UuidSchema.optional(),
          warehouseId: UuidSchema.optional(),
        })
        .parse(request.body ?? {});
      const data = await service.rerateAllHeldEvents(
        request.principal!,
        {
          ...(body.clientId ? { clientId: body.clientId } : {}),
          ...(body.warehouseId ? { warehouseId: body.warehouseId } : {}),
        },
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/billing/runs',
    { preHandler: requireRole(WH13_READ_ROLES) },
    async (request) => {
      const query = ListBillingRunsQuerySchema.parse(request.query);
      const { items, total } = await service.listBillingRuns(request.principal!, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, total),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/billing/runs/:runId',
    { preHandler: requireRole(WH13_READ_ROLES) },
    async (request) => {
      const { runId } = z.object({ runId: UuidSchema }).parse(request.params);
      const data = await service.getBillingRunById(request.principal!, runId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/billing/runs',
    { preHandler: requireRole(WH13_PREPARE_ROLES) },
    async (request, reply) => {
      const body = CreateBillingRunSchema.parse(request.body);
      const data = await service.createBillingRun(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/billing/runs/:runId/approve',
    { preHandler: requireRole(WH13_APPROVE_ROLES) },
    async (request) => {
      const { runId } = z.object({ runId: UuidSchema }).parse(request.params);
      const body = BillingRunVersionSchema.parse(request.body);
      const data = await service.approveBillingRun(
        request.principal!,
        runId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/billing/runs/:runId/finalize',
    { preHandler: requireRole(WH13_APPROVE_ROLES) },
    async (request) => {
      const { runId } = z.object({ runId: UuidSchema }).parse(request.params);
      const body = BillingRunVersionSchema.parse(request.body);
      const data = await service.finalizeBillingRun(
        request.principal!,
        runId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/billing/runs/:runId/cancel',
    { preHandler: requireRole(WH13_PREPARE_ROLES) },
    async (request) => {
      const { runId } = z.object({ runId: UuidSchema }).parse(request.params);
      const body = BillingRunVersionSchema.parse(request.body);
      const data = await service.cancelBillingRun(
        request.principal!,
        runId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/billing/statements',
    { preHandler: requireRole(WH13_READ_ROLES) },
    async (request) => {
      const query = ListBillingStatementsQuerySchema.parse(request.query);
      const { items, total } = await service.listStatements(request.principal!, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, total),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/billing/statements/:statementId',
    { preHandler: requireRole(WH13_READ_ROLES) },
    async (request) => {
      const { statementId } = z.object({ statementId: UuidSchema }).parse(request.params);
      const data = await service.getStatementById(request.principal!, statementId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/billing/statements/:statementId/remind',
    { preHandler: requireRole(WH13_PREPARE_ROLES) },
    async (request) => {
      const { statementId } = z.object({ statementId: UuidSchema }).parse(request.params);
      const data = await service.sendStatementReminder(request.principal!, statementId, getActor(request));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/billing/statements/:statementId/payment-status',
    { preHandler: requireRole(WH13_APPROVE_ROLES) },
    async (request) => {
      const { statementId } = z.object({ statementId: UuidSchema }).parse(request.params);
      const body = z.object({ paymentStatus: z.enum(['unpaid', 'partially_paid', 'paid']) }).parse(request.body);
      const data = await service.updateStatementPaymentStatus(
        request.principal!,
        statementId,
        body.paymentStatus,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/billing/adjustments',
    { preHandler: requireRole(WH13_READ_ROLES) },
    async (request) => {
      const query = ListBillingAdjustmentsQuerySchema.parse(request.query);
      const { items, total } = await service.listAdjustments(request.principal!, query);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, total),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/billing/adjustments',
    { preHandler: requireRole(WH13_PREPARE_ROLES) },
    async (request, reply) => {
      const body = CreateBillingAdjustmentSchema.parse(request.body);
      const data = await service.createAdjustment(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/billing/adjustments/:adjustmentId/approve',
    { preHandler: requireRole(WH13_APPROVE_ROLES) },
    async (request) => {
      const { adjustmentId } = z.object({ adjustmentId: UuidSchema }).parse(request.params);
      const body = ApproveBillingAdjustmentSchema.parse(request.body);
      const data = await service.approveAdjustment(
        request.principal!,
        adjustmentId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/billing/adjustments/:adjustmentId/reject',
    { preHandler: requireRole(WH13_APPROVE_ROLES) },
    async (request) => {
      const { adjustmentId } = z.object({ adjustmentId: UuidSchema }).parse(request.params);
      const body = RejectBillingAdjustmentSchema.parse(request.body);
      const data = await service.rejectAdjustment(
        request.principal!,
        adjustmentId,
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
