import type { HealthCheckData } from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import { getDatabaseStatus, type DbPool } from '../../db/connection.js';

export async function buildHealthStatus(
  config: AppConfig,
  pool: DbPool | null,
): Promise<HealthCheckData> {
  return {
    status: 'ok',
    service: 'warehouse-ops-api',
    version: '0.1.0',
    environment: config.NODE_ENV,
    uptimeSeconds: Math.round(process.uptime() * 100) / 100,
    timestamp: new Date().toISOString(),
    dependencies: {
      database: await getDatabaseStatus(config, pool),
    },
  };
}
