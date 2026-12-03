import type { FastifyInstance } from 'fastify';
import type { HealthCheckResponse } from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { buildHealthStatus } from './health.service.js';

export function registerHealthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  pool: DbPool | null,
): void {
  app.get('/api/v1/health', async (request): Promise<HealthCheckResponse> => {
    const data = await buildHealthStatus(config, pool);
    return {
      success: true,
      data,
      meta: {
        requestId: request.id,
        timestamp: new Date().toISOString(),
      },
    };
  });
}
