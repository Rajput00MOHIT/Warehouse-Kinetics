import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CancelInboundSchema,
  CancelReceiptSchema,
  CheckInInboundSchema,
  CloseShortInboundSchema,
  CompleteReceiptSchema,
  CreateInboundOrderSchema,
  InboundLineInputSchema,
  InboundListQuerySchema,
  RecordReceiptLineSchema,
  ResolveDiscrepancySchema,
  StartReceiptSchema,
  UpdateInboundOrderSchema,
  UuidSchema,
  WH04_PLAN_ROLES,
  WH04_READ_ROLES,
  WH04_RECEIVE_ROLES,
  WH04_APPROVE_ROLES,
  ReceiptListQuerySchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh04Service } from './wh04.service.js';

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

export function registerWh04Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh04Service(pool);

  // ── Inbound Orders ──────────────────────────────────────────────────────

  app.post(
    '/api/v1/inbound',
    { preHandler: requireRole(WH04_PLAN_ROLES) },
    async (request, reply) => {
      const body = CreateInboundOrderSchema.parse(request.body);
      const created = await service.createInboundOrder(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/inbound',
    { preHandler: requireRole(WH04_READ_ROLES) },
    async (request) => {
      const query = InboundListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listInboundOrders(query, request.principal!);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/inbound/:inboundId',
    { preHandler: requireRole(WH04_READ_ROLES) },
    async (request) => {
      const { inboundId } = request.params as { inboundId: string };
      UuidSchema.parse(inboundId);
      const detail = await service.getInboundOrderDetail(inboundId, request.principal!);
      return { success: true, data: detail, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/inbound/:inboundId',
    { preHandler: requireRole(WH04_PLAN_ROLES) },
    async (request) => {
      const { inboundId } = request.params as { inboundId: string };
      UuidSchema.parse(inboundId);
      const body = UpdateInboundOrderSchema.parse(request.body);
      const updated = await service.updateInboundOrder(inboundId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound/:inboundId/lines',
    { preHandler: requireRole(WH04_PLAN_ROLES) },
    async (request, reply) => {
      const { inboundId } = request.params as { inboundId: string };
      UuidSchema.parse(inboundId);
      const body = InboundLineInputSchema.parse(request.body);
      const line = await service.addInboundLine(inboundId, body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: line, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/inbound/:inboundId/release',
    { preHandler: requireRole(WH04_PLAN_ROLES) },
    async (request) => {
      const { inboundId } = request.params as { inboundId: string };
      UuidSchema.parse(inboundId);
      const { version } = z.object({ version: z.coerce.number().int().positive() }).parse(request.body);
      const updated = await service.releaseInboundOrder(inboundId, version, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound/:inboundId/check-in',
    { preHandler: requireRole(WH04_PLAN_ROLES) },
    async (request) => {
      const { inboundId } = request.params as { inboundId: string };
      UuidSchema.parse(inboundId);
      const body = CheckInInboundSchema.parse(request.body);
      const updated = await service.checkInInbound(inboundId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound/:inboundId/close-short',
    { preHandler: requireRole(WH04_PLAN_ROLES) },
    async (request) => {
      const { inboundId } = request.params as { inboundId: string };
      UuidSchema.parse(inboundId);
      const body = CloseShortInboundSchema.parse(request.body);
      const updated = await service.closeShortInbound(inboundId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound/:inboundId/complete',
    { preHandler: requireRole(WH04_PLAN_ROLES) },
    async (request) => {
      const { inboundId } = request.params as { inboundId: string };
      UuidSchema.parse(inboundId);
      const { version } = z.object({ version: z.coerce.number().int().positive() }).parse(request.body);
      const updated = await service.completeInboundOrder(inboundId, version, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inbound/:inboundId/cancel',
    { preHandler: requireRole(WH04_PLAN_ROLES) },
    async (request) => {
      const { inboundId } = request.params as { inboundId: string };
      UuidSchema.parse(inboundId);
      const body = CancelInboundSchema.parse(request.body);
      const updated = await service.cancelInbound(inboundId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  // ── Receipts ─────────────────────────────────────────────────────────────

  app.post(
    '/api/v1/receipts',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request, reply) => {
      const body = StartReceiptSchema.parse(request.body);
      const receipt = await service.startReceivingSession(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: receipt, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/receipts',
    { preHandler: requireRole(WH04_READ_ROLES) },
    async (request) => {
      const query = ReceiptListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listReceipts(query, request.principal!);
      return {
        success: true,
        data: {
          items,
          pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems),
        },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/receipts/:receiptId',
    { preHandler: requireRole(WH04_READ_ROLES) },
    async (request) => {
      const { receiptId } = request.params as { receiptId: string };
      UuidSchema.parse(receiptId);
      const detail = await service.getReceiptDetail(receiptId, request.principal!);
      return { success: true, data: detail, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/receipts/:receiptId/lines',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request, reply) => {
      const { receiptId } = request.params as { receiptId: string };
      UuidSchema.parse(receiptId);
      const body = RecordReceiptLineSchema.parse(request.body);
      const result = await service.recordReceiptLine(receiptId, body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: result.line, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/receipts/:receiptId/submit',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request) => {
      const { receiptId } = request.params as { receiptId: string };
      UuidSchema.parse(receiptId);
      const { version } = z.object({ version: z.coerce.number().int().positive() }).parse(request.body);
      const updated = await service.submitReceiptForApproval(receiptId, version, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/receipts/:receiptId/complete',
    { preHandler: requireRole(WH04_RECEIVE_ROLES) },
    async (request) => {
      const { receiptId } = request.params as { receiptId: string };
      UuidSchema.parse(receiptId);
      const body = CompleteReceiptSchema.parse(request.body);
      const updated = await service.completeReceipt(receiptId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/receipts/:receiptId/cancel',
    { preHandler: requireRole(WH04_PLAN_ROLES) },
    async (request) => {
      const { receiptId } = request.params as { receiptId: string };
      UuidSchema.parse(receiptId);
      const body = CancelReceiptSchema.parse(request.body);
      const updated = await service.cancelReceipt(receiptId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/receipts/:receiptId/discrepancies/:discrepancyId/resolve',
    { preHandler: requireRole(WH04_APPROVE_ROLES) },
    async (request) => {
      const { receiptId, discrepancyId } = request.params as {
        receiptId: string;
        discrepancyId: string;
      };
      UuidSchema.parse(receiptId);
      UuidSchema.parse(discrepancyId);
      const body = ResolveDiscrepancySchema.parse(request.body);
      const resolved = await service.resolveDiscrepancy(
        receiptId,
        discrepancyId,
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: resolved, meta: buildMeta(request) };
    },
  );
}
