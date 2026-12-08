import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  WH14_FIN_READ_ROLES,
  WH14_OP_READ_ROLES,
  Wh14CsvExportQuerySchema,
  Wh14DateRangeQuerySchema,
  Wh14InventoryHealthQuerySchema,
  UuidSchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { Wh14Service } from './wh14.service.js';

function buildMeta(request: FastifyRequest) {
  return {
    requestId: request.id,
    timestamp: new Date().toISOString(),
  };
}

export function registerWh14Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh14Service(pool!);

  app.get(
    '/api/v1/reports/operational/summary',
    { preHandler: requireRole(WH14_OP_READ_ROLES) },
    async (request) => {
      const query = Wh14DateRangeQuerySchema.parse(request.query);
      const data = await service.getOperationalSummary(request.principal!, query);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/reports/operational/daily-trend',
    { preHandler: requireRole(WH14_OP_READ_ROLES) },
    async (request) => {
      const query = Wh14DateRangeQuerySchema.parse(request.query);
      const data = await service.getOperationalDailyTrend(request.principal!, query);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/reports/inventory/health',
    { preHandler: requireRole(WH14_OP_READ_ROLES) },
    async (request) => {
      const query = Wh14InventoryHealthQuerySchema.parse(request.query);
      const data = await service.getInventoryHealth(request.principal!, query);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/reports/inventory/occupancy',
    { preHandler: requireRole(WH14_OP_READ_ROLES) },
    async (request) => {
      const query = Wh14DateRangeQuerySchema.parse(request.query);
      const data = await service.getOccupancyTrend(request.principal!, query);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/reports/exceptions/open',
    { preHandler: requireRole(WH14_OP_READ_ROLES) },
    async (request) => {
      const query = Wh14InventoryHealthQuerySchema.parse(request.query);
      const data = await service.getOpenExceptions(request.principal!, query);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/reports/financial/summary',
    { preHandler: requireRole(WH14_FIN_READ_ROLES) },
    async (request) => {
      const query = Wh14DateRangeQuerySchema.parse(request.query);
      const data = await service.getFinancialSummary(request.principal!, query);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/reports/export.csv',
    { preHandler: requireRole([...WH14_OP_READ_ROLES, ...WH14_FIN_READ_ROLES]) },
    async (request, reply) => {
      const query = Wh14CsvExportQuerySchema.parse(request.query);
      const { filename, stream } = await service.exportCsvStream(request.principal!, query);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(stream);
    },
  );

  app.get(
    '/api/v1/reports/advanced-kpis',
    { preHandler: requireRole(WH14_OP_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.getAdvancedKpis(request.principal!, UuidSchema.parse(warehouseId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/reports/control-tower',
    { preHandler: requireRole(WH14_OP_READ_ROLES) },
    async (request) => {
      const { warehouseId } = request.query as { warehouseId: string };
      const data = await service.getControlTower(request.principal!, UuidSchema.parse(warehouseId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
