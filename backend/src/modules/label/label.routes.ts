import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CreateLabelTemplateSchema,
  GenerateLabelInputSchema,
  LABEL_EXECUTE_ROLES,
  LABEL_MANAGE_ROLES,
  LABEL_READ_ROLES,
  LabelEntityTypeSchema,
  ListPrintLogsQuerySchema,
  PrintLabelInputSchema,
  ReprintReasonSchema,
  UpdateLabelTemplateSchema,
  UuidSchema,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { LabelService } from './label.service.js';
import { PrinterService } from './printer.service.js';

function buildMeta(request: FastifyRequest) {
  return {
    requestId: request.id,
    timestamp: new Date().toISOString(),
  };
}

export function registerLabelRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new LabelService(pool!);
  const printerService = new PrinterService(pool!, service);

  // Summary Metrics
  app.get(
    '/api/v1/labels/summary',
    { preHandler: requireRole(LABEL_READ_ROLES) },
    async (request) => {
      const query = z.object({
        warehouseId: UuidSchema.optional(),
      }).parse(request.query);
      const data = await service.getLabelSummary(request.principal!, query.warehouseId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // List Templates
  app.get(
    '/api/v1/labels/templates',
    { preHandler: requireRole(LABEL_READ_ROLES) },
    async (request) => {
      const query = z.object({
        warehouseId: UuidSchema.optional(),
        entityType: LabelEntityTypeSchema.optional(),
      }).parse(request.query);
      const data = await service.listTemplates(
        request.principal!,
        query.warehouseId,
        query.entityType,
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Create Template
  app.post(
    '/api/v1/labels/templates',
    { preHandler: requireRole(LABEL_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateLabelTemplateSchema.parse(request.body);
      const data = await service.createTemplate(request.principal!, body);
      reply.status(201);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Get Template by ID
  app.get(
    '/api/v1/labels/templates/:id',
    { preHandler: requireRole(LABEL_READ_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const data = await service.getTemplate(request.principal!, id);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Update Template
  app.put(
    '/api/v1/labels/templates/:id',
    { preHandler: requireRole(LABEL_MANAGE_ROLES) },
    async (request) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const body = UpdateLabelTemplateSchema.parse(request.body);
      const data = await service.updateTemplate(request.principal!, id, body);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Generate / Preview Label
  app.post(
    '/api/v1/labels/preview',
    { preHandler: requireRole(LABEL_READ_ROLES) },
    async (request) => {
      const body = GenerateLabelInputSchema.parse(request.body);
      const data = await service.generateLabel(request.principal!, body);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Print Label (generates and records in print log)
  app.post(
    '/api/v1/labels/print',
    { preHandler: requireRole(LABEL_EXECUTE_ROLES) },
    async (request, reply) => {
      const body = PrintLabelInputSchema.parse(request.body);
      const data = await service.printLabel(request.principal!, body);
      reply.status(201);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Reprint Label
  app.post(
    '/api/v1/labels/reprint/:id',
    { preHandler: requireRole(LABEL_EXECUTE_ROLES) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      UuidSchema.parse(id);
      const body = z.object({
        reason: ReprintReasonSchema,
      }).parse(request.body);
      const data = await service.reprintLabel(request.principal!, id, body.reason);
      reply.status(201);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // Print History & Logs
  app.get(
    '/api/v1/labels/history',
    { preHandler: requireRole(LABEL_READ_ROLES) },
    async (request) => {
      const query = ListPrintLogsQuerySchema.parse(request.query);
      const { items, total, limit, offset } = await service.listPrintLogs(
        request.principal!,
        query,
      );
      return {
        success: true,
        data: items,
        meta: {
          ...buildMeta(request),
          total,
          limit,
          offset,
        },
      };
    },
  );

  app.get(
    '/api/v1/labels/printers',
    { preHandler: requireRole(LABEL_READ_ROLES) },
    async (request) => {
      const q = z.object({ warehouseId: UuidSchema.optional() }).parse(request.query);
      const data = await printerService.listPrinters(request.principal!, q.warehouseId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/labels/printers',
    { preHandler: requireRole(LABEL_MANAGE_ROLES) },
    async (request, reply) => {
      const body = z
        .object({
          warehouseId: UuidSchema,
          printerName: z.string().trim().min(2).max(120),
          printerType: z.enum(['thermal_zebra', 'thermal_tsc', 'cups_laser', 'browser_fallback']),
          printerModel: z.string().trim().max(80).nullable().optional(),
          connectionMethod: z.enum(['tcp_9100', 'cups', 'browser', 'zpl_download']),
          hostIp: z.string().trim().max(120).nullable().optional(),
          port: z.number().int().min(1).max(65535).optional(),
          printLanguage: z.enum(['zpl', 'html', 'svg']).optional(),
          labelSize: z.enum(['4x6', '4x2', '2x1']).optional(),
          assignedStation: z.string().trim().max(80).nullable().optional(),
        })
        .parse(request.body);
      const data = await printerService.createPrinter(request.principal!, body);
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/labels/printers/:printerId/test-print',
    { preHandler: requireRole(LABEL_EXECUTE_ROLES) },
    async (request, reply) => {
      const { printerId } = request.params as { printerId: string };
      const data = await printerService.testPrint(request.principal!, UuidSchema.parse(printerId));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/labels/jobs',
    { preHandler: requireRole(LABEL_READ_ROLES) },
    async (request) => {
      const q = z.object({ warehouseId: UuidSchema.optional() }).parse(request.query);
      const data = await printerService.listPrintJobs(request.principal!, q.warehouseId);
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/labels/jobs',
    { preHandler: requireRole(LABEL_EXECUTE_ROLES) },
    async (request, reply) => {
      const body = z
        .object({
          warehouseId: UuidSchema,
          printerId: UuidSchema,
          entityType: LabelEntityTypeSchema,
          entityId: z.string().trim().min(1).max(128),
          copies: z.number().int().min(1).max(99).optional(),
        })
        .parse(request.body);
      const data = await printerService.submitPrintJob(request.principal!, body);
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/labels/jobs/:jobId/retry',
    { preHandler: requireRole(LABEL_EXECUTE_ROLES) },
    async (request) => {
      const { jobId } = request.params as { jobId: string };
      const data = await printerService.retryPrintJob(request.principal!, UuidSchema.parse(jobId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );
}
