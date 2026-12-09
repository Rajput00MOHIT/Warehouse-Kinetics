import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../../middleware/auth.js';
import type { SchedulerService } from './scheduler.service.js';

const JobKeyParamSchema = z.object({
  jobKey: z.string().min(1).max(120),
});

const PatchJobSchema = z.object({
  enabled: z.boolean().optional(),
  intervalMs: z.number().int().min(1000).max(2592000000).optional(),
});

export function registerSchedulerRoutes(
  app: FastifyInstance,
  scheduler: SchedulerService | null,
): void {
  const adminOnly = requireRole(['warehouse_admin']);

  app.get(
    '/api/v1/scheduler/jobs',
    { preHandler: adminOnly },
    async (_request, reply) => {
      if (!scheduler) {
        return reply.send({ success: true, data: [] });
      }
      const jobs = await scheduler.listJobs();
      return reply.send({ success: true, data: jobs });
    },
  );

  app.patch(
    '/api/v1/scheduler/jobs/:jobKey',
    { preHandler: adminOnly },
    async (request, reply) => {
      const { jobKey } = JobKeyParamSchema.parse(request.params);
      const body = PatchJobSchema.parse(request.body ?? {});
      if (!scheduler) {
        return reply.status(503).send({
          success: false,
          error: { code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' },
        });
      }
      const job = await scheduler.updateJobConfig(jobKey, body);
      return reply.send({ success: true, data: job });
    },
  );

  app.post(
    '/api/v1/scheduler/jobs/:jobKey/run',
    { preHandler: adminOnly },
    async (request, reply) => {
      const { jobKey } = JobKeyParamSchema.parse(request.params);
      if (!scheduler) {
        return reply.status(503).send({
          success: false,
          error: { code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' },
        });
      }
      const job = await scheduler.runJobNow(jobKey);
      return reply.send({ success: true, data: job });
    },
  );
}
