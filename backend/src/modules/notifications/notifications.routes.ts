import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { USER_MANAGE_ROLES, UuidSchema } from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireAuthentication, requireRole } from '../../middleware/auth.js';
import { NotificationsService } from './notifications.service.js';

const PreferenceBodySchema = z.object({
  eventType: z.string().trim().min(2).max(64),
  channel: z.enum(['in_app', 'email', 'sms', 'push']),
  enabled: z.boolean(),
});

export function registerNotificationRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new NotificationsService(pool);

  app.get(
    '/api/v1/notifications/outbox',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request) => {
      const items = await service.listOutbox(50);
      return {
        success: true,
        data: { items },
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.post(
    '/api/v1/notifications/outbox/:outboxId/retry',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request) => {
      const { outboxId } = request.params as { outboxId: string };
      const data = await service.retryOutbox(UuidSchema.parse(outboxId));
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.put(
    '/api/v1/notifications/preferences',
    { preHandler: requireAuthentication },
    async (request) => {
      const body = PreferenceBodySchema.parse(request.body);
      await service.updatePreference(
        request.principal!.userId,
        body.eventType,
        body.channel,
        body.enabled,
      );
      return {
        success: true,
        data: { updated: true },
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );
}
