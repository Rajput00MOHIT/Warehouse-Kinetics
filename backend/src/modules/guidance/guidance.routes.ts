import type { FastifyInstance } from 'fastify';
import { GuidanceQuerySchema } from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireAuthentication } from '../../middleware/auth.js';
import { GuidanceService } from './guidance.service.js';

export function registerGuidanceRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new GuidanceService(pool);

  app.get(
    '/api/v1/guidance/current',
    { preHandler: requireAuthentication },
    async (request) => {
      const query = GuidanceQuerySchema.parse(request.query ?? {});
      const data = await service.getCurrentGuidance(request.principal!, query);
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.post(
    '/api/v1/guidance/orientation/acknowledge',
    { preHandler: requireAuthentication },
    async (request) => {
      const data = await service.acknowledgeOrientation(request.principal!);
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );
}
