import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AssignPickWaveSchema,
  CancelPickWaveSchema,
  ConfirmWaveBatchPickSchema,
  CreatePickWaveSchema,
  ListPickWavesQuerySchema,
  UuidSchema,
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  WH09_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { WaveService } from './wave.service.js';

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

export function registerWaveRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new WaveService(pool);

  app.get(
    '/api/v1/waves',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const query = ListPickWavesQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listWaves(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/waves',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreatePickWaveSchema.parse(request.body);
      const data = await service.createWave(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/waves/:waveId',
    { preHandler: requireRole(WH09_READ_ROLES) },
    async (request) => {
      const { waveId } = request.params as { waveId: string };
      const data = await service.getWaveDetail(request.principal!, UuidSchema.parse(waveId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/waves/:waveId/release',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request) => {
      const { waveId } = request.params as { waveId: string };
      const data = await service.releaseWave(
        request.principal!,
        UuidSchema.parse(waveId),
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/waves/:waveId/assign',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request) => {
      const { waveId } = request.params as { waveId: string };
      const body = AssignPickWaveSchema.parse(request.body);
      const data = await service.assignWave(
        request.principal!,
        UuidSchema.parse(waveId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/waves/:waveId/confirm-pick',
    { preHandler: requireRole(WH09_EXECUTE_ROLES) },
    async (request) => {
      const { waveId } = request.params as { waveId: string };
      const body = ConfirmWaveBatchPickSchema.parse(request.body);
      const data = await service.confirmBatchPick(
        request.principal!,
        UuidSchema.parse(waveId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/waves/:waveId/cancel',
    { preHandler: requireRole(WH09_MANAGE_ROLES) },
    async (request) => {
      const { waveId } = request.params as { waveId: string };
      const body = CancelPickWaveSchema.parse(request.body);
      const data = await service.cancelWave(
        request.principal!,
        UuidSchema.parse(waveId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
