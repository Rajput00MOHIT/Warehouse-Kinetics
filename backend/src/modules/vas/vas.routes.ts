import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { UuidSchema, WH06_MANAGE_ROLES, WH06_READ_ROLES } from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { VasService } from './vas.service.js';

function getActor(request: FastifyRequest): AuditActorContext {
  return {
    actorId: request.principal?.userId ?? 'unknown',
    actorRole: request.principal?.roles[0] ?? 'unknown',
    requestId: request.id,
  };
}

export function registerVasRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new VasService(pool);

  app.get('/api/v1/vas/boms', { preHandler: requireRole(WH06_READ_ROLES) }, async (request) => {
    const { clientId } = (request.query ?? {}) as { clientId?: string };
    const items = await service.listBoms(clientId ? UuidSchema.parse(clientId) : undefined);
    return { success: true, data: { items }, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/vas/boms', { preHandler: requireRole(WH06_MANAGE_ROLES) }, async (request, reply) => {
    const body = z
      .object({
        clientId: UuidSchema,
        parentProductId: UuidSchema,
        name: z.string().trim().min(2).max(160),
        components: z
          .array(z.object({ componentProductId: UuidSchema, qtyPerKit: z.number().positive() }))
          .min(1),
      })
      .parse(request.body);
    const data = await service.upsertBom(body, getActor(request));
    return reply.status(201).send({ success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } });
  });

  app.get('/api/v1/vas/work-orders', { preHandler: requireRole(WH06_READ_ROLES) }, async (request) => {
    const { warehouseId } = (request.query ?? {}) as { warehouseId?: string };
    const items = await service.listWorkOrders(
      request.principal!,
      warehouseId ? UuidSchema.parse(warehouseId) : undefined,
    );
    return { success: true, data: { items }, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/vas/work-orders', { preHandler: requireRole(WH06_MANAGE_ROLES) }, async (request, reply) => {
    const body = z
      .object({
        warehouseId: UuidSchema,
        clientId: UuidSchema,
        workType: z.enum(['kit_assembly', 'relabeling', 'bundling', 'custom_vas']),
        parentProductId: UuidSchema.nullable().optional(),
        targetLocationId: UuidSchema.nullable().optional(),
        quantity: z.number().positive(),
        notes: z.string().trim().max(500).nullable().optional(),
      })
      .parse(request.body);
    const data = await service.createWorkOrder(request.principal!, body, getActor(request));
    return reply.status(201).send({ success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } });
  });

  app.post('/api/v1/vas/work-orders/:workOrderId/complete', { preHandler: requireRole(WH06_MANAGE_ROLES) }, async (request) => {
    const { workOrderId } = request.params as { workOrderId: string };
    const data = await service.completeWorkOrder(request.principal!, UuidSchema.parse(workOrderId), getActor(request));
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });
}
