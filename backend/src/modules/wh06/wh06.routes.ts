import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AdjustmentDecisionInputSchema,
  AdjustmentListQuerySchema,
  CreateCycleCountSessionSchema,
  CreateInventoryAdjustmentSchema,
  CreateWh06ReconciliationSchema,
  CycleCountListQuerySchema,
  CycleCountSessionActionSchema,
  GlobalAvailabilityQuerySchema,
  InventoryBalanceListQuerySchema,
  InventoryLedgerListQuerySchema,
  PendingPostingListQuerySchema,
  ReconciliationListQuerySchema,
  RecoverPendingPostingsInputSchema,
  StateTransitionInputSchema,
  SubmitCycleCountLineSchema,
  UuidSchema,
  WH06_COUNT_ROLES,
  WH06_MANAGE_ROLES,
  WH06_POST_ROLES,
  WH06_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06Service } from './wh06.service.js';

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

export function registerWh06Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh06Service(pool);

  app.get(
    '/api/v1/inventory/availability',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const query = GlobalAvailabilityQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listGlobalAvailability(query, request.principal!);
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
    '/api/v1/inventory/balances',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const query = InventoryBalanceListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listBalances(query, request.principal!);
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
    '/api/v1/inventory/ledger',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const query = InventoryLedgerListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listLedgerEntries(query, request.principal!);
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
    '/api/v1/inventory/postings/pending',
    { preHandler: requireRole(WH06_POST_ROLES) },
    async (request) => {
      const query = PendingPostingListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listPendingPlacements(query, request.principal!);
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
    '/api/v1/inventory/postings/failures',
    { preHandler: requireRole(WH06_POST_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId?: string };
      if (warehouseId) UuidSchema.parse(warehouseId);
      const items = await service.listPostingFailures(warehouseId, request.principal!);
      return {
        success: true,
        data: { items },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/inventory/postings/placements/:placementId',
    { preHandler: requireRole(WH06_POST_ROLES) },
    async (request) => {
      const { placementId } = request.params as { placementId: string };
      UuidSchema.parse(placementId);
      const result = await service.postPutawayPlacement(
        placementId,
        request.principal!,
        getActor(request),
      );
      return {
        success: true,
        data: result,
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/inventory/postings/recover',
    { preHandler: requireRole(WH06_POST_ROLES) },
    async (request) => {
      const body = RecoverPendingPostingsInputSchema.parse(request.body ?? {});
      const result = await service.recoverPendingPostings(
        body,
        request.principal!,
        getActor(request),
      );
      return {
        success: true,
        data: result,
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/inventory/state-transitions',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request) => {
      const body = StateTransitionInputSchema.parse(request.body);
      const result = await service.transitionStockState(body, request.principal!, getActor(request));
      return { success: true, data: result, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/inventory/adjustments',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const query = AdjustmentListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listAdjustments(query, request.principal!);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/inventory/adjustments',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateInventoryAdjustmentSchema.parse(request.body);
      const created = await service.requestAdjustment(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/inventory/adjustments/:adjustmentId',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const { adjustmentId } = request.params as { adjustmentId: string };
      UuidSchema.parse(adjustmentId);
      const item = await service.getAdjustmentDetail(adjustmentId, request.principal!);
      return { success: true, data: item, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inventory/adjustments/:adjustmentId/approve',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request) => {
      const { adjustmentId } = request.params as { adjustmentId: string };
      UuidSchema.parse(adjustmentId);
      const body = AdjustmentDecisionInputSchema.parse(request.body);
      const updated = await service.approveAdjustment(adjustmentId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inventory/adjustments/:adjustmentId/reject',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request) => {
      const { adjustmentId } = request.params as { adjustmentId: string };
      UuidSchema.parse(adjustmentId);
      const body = AdjustmentDecisionInputSchema.parse(request.body);
      const updated = await service.rejectAdjustment(adjustmentId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/inventory/cycle-counts',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const query = CycleCountListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listCycleCountSessions(query, request.principal!);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/inventory/cycle-counts',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateCycleCountSessionSchema.parse(request.body);
      const created = await service.createCycleCountSession(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/inventory/cycle-counts/:sessionId',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const { sessionId } = request.params as { sessionId: string };
      UuidSchema.parse(sessionId);
      const detail = await service.getCycleCountSessionDetail(sessionId, request.principal!);
      return { success: true, data: detail, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inventory/cycle-counts/:sessionId/start',
    { preHandler: requireRole(WH06_COUNT_ROLES) },
    async (request) => {
      const { sessionId } = request.params as { sessionId: string };
      UuidSchema.parse(sessionId);
      const body = CycleCountSessionActionSchema.parse(request.body);
      const updated = await service.startCycleCountSession(sessionId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inventory/cycle-counts/:sessionId/lines/:lineId/count',
    { preHandler: requireRole(WH06_COUNT_ROLES) },
    async (request) => {
      const { sessionId, lineId } = request.params as { sessionId: string; lineId: string };
      UuidSchema.parse(sessionId);
      UuidSchema.parse(lineId);
      const body = SubmitCycleCountLineSchema.parse(request.body);
      const updated = await service.submitCycleCountLine(sessionId, lineId, body, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inventory/cycle-counts/:sessionId/lines/:lineId/request-recount',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request) => {
      const { sessionId, lineId } = request.params as { sessionId: string; lineId: string };
      UuidSchema.parse(sessionId);
      UuidSchema.parse(lineId);
      const updated = await service.requestCycleCountRecount(sessionId, lineId, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/inventory/cycle-counts/:sessionId/lines/:lineId/approve',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request) => {
      const { sessionId, lineId } = request.params as { sessionId: string; lineId: string };
      UuidSchema.parse(sessionId);
      UuidSchema.parse(lineId);
      const updated = await service.approveCycleCountLine(sessionId, lineId, request.principal!, getActor(request));
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/inventory/reconciliations',
    { preHandler: requireRole(WH06_READ_ROLES) },
    async (request) => {
      const query = ReconciliationListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listReconciliations(query, request.principal!);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page ?? 1, query.pageSize ?? 25, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/inventory/reconciliations',
    { preHandler: requireRole(WH06_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateWh06ReconciliationSchema.parse(request.body);
      const created = await service.reconcileWh05Exception(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );
}
