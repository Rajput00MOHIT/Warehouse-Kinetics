import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { USER_MANAGE_ROLES, UuidSchema } from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireAuthentication, requireRole } from '../../middleware/auth.js';
import { NotificationsService, getEmailProviderStatus } from './notifications.service.js';

const PreferenceBodySchema = z.object({
  eventType: z.string().trim().min(2).max(64),
  channel: z.enum(['in_app', 'email', 'sms', 'push']),
  enabled: z.boolean(),
});

const TestEmailBodySchema = z.object({
  toEmail: z.string().email().optional(),
  subject: z.string().trim().min(2).max(160).optional(),
  body: z.string().trim().min(2).max(2000).optional(),
});

export function registerNotificationRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new NotificationsService(pool);

  app.get(
    '/api/v1/notifications/email-status',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request) => ({
      success: true,
      data: getEmailProviderStatus(),
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    }),
  );

  app.post(
    '/api/v1/notifications/test-email',
    { preHandler: requireRole(USER_MANAGE_ROLES) },
    async (request) => {
      const body = TestEmailBodySchema.parse(request.body ?? {});
      const targetEmail = body.toEmail ?? request.principal!.email ?? null;
      if (!targetEmail) {
        return {
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'Provide toEmail in request body.' },
          meta: { requestId: request.id, timestamp: new Date().toISOString() },
        };
      }
      const result = await service.dispatchNotification({
        idempotencyKey: `test-email:${request.id}`,
        eventType: 'system.test_email',
        channels: ['email'],
        recipientUserId: request.principal!.userId,
        recipientAddress: targetEmail,
        subject: body.subject ?? 'Warehouse Kinetics — Test Email Delivery',
        body: body.body ?? `This is a test email from Warehouse Kinetics WMS to ${targetEmail}.`,
        payload: { triggeredBy: request.principal!.email ?? request.principal!.userId },
      });
      return {
        success: true,
        data: { targetEmail, ...result, provider: getEmailProviderStatus() },
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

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
