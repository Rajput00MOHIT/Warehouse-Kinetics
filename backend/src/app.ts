import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: string;
  }
}
import cors from '@fastify/cors';
import { ZodError } from 'zod';
import { loadConfig, type AppConfig } from './config/env.js';
import { createPool, type DbPool } from './db/connection.js';
import { createSessionMiddleware, type TestPrincipalResolver } from './middleware/auth.js';
import { registerAuthRoutes } from './modules/auth/auth.routes.js';
import { registerUserRoutes } from './modules/users/users.routes.js';
import { registerFileRoutes } from './modules/files/files.routes.js';
import { registerNotificationRoutes } from './modules/notifications/notifications.routes.js';
import { registerHealthRoutes } from './modules/health/health.routes.js';
import { registerWh01Routes } from './modules/wh01/wh01.routes.js';
import { registerWh02Routes } from './modules/wh02/wh02.routes.js';
import { registerWh03Routes } from './modules/wh03/wh03.routes.js';
import { registerWh04Routes } from './modules/wh04/wh04.routes.js';
import { registerWh05Routes } from './modules/wh05/wh05.routes.js';
import { registerWh06Routes } from './modules/wh06/wh06.routes.js';
import { registerWh07Routes } from './modules/wh07/wh07.routes.js';
import { registerWh08Routes } from './modules/wh08/wh08.routes.js';
import { registerWh09Routes } from './modules/wh09/wh09.routes.js';
import { registerWh10Routes } from './modules/wh10/wh10.routes.js';
import { registerWh11Routes } from './modules/wh11/wh11.routes.js';
import { registerWh12Routes } from './modules/wh12/wh12.routes.js';
import { registerWh13Routes } from './modules/wh13/wh13.routes.js';
import { registerWh14Routes } from './modules/wh14/wh14.routes.js';
import { registerWh15Routes } from './modules/wh15/wh15.routes.js';
import { registerGateRoutes } from './modules/gate/gate.routes.js';
import { registerLabourRoutes } from './modules/labour/labour.routes.js';
import { registerEquipmentRoutes } from './modules/equipment/equipment.routes.js';
import { registerLabelRoutes } from './modules/label/label.routes.js';
import { registerDamageRoutes } from './modules/damage/damage.routes.js';
import { registerPortalRoutes } from './modules/portal/portal.routes.js';
import { registerCarrierRoutes } from './modules/carrier/carrier.routes.js';
import { registerReverseRoutes } from './modules/reverse/reverse.routes.js';
import { registerWaveRoutes } from './modules/wave/wave.routes.js';
import { registerSlottingRoutes } from './modules/slotting/slotting.routes.js';
import { registerRoutingRoutes } from './modules/routing/routing.routes.js';
import { registerReplenishmentRoutes } from './modules/replenishment/replenishment.routes.js';
import { registerWorkRoutes } from './modules/work/work.routes.js';
import { registerConsolidationRoutes } from './modules/consolidation/consolidation.routes.js';
import { registerCrossDockRoutes } from './modules/crossdock/crossdock.routes.js';
import { registerCapacityRoutes } from './modules/capacity/capacity.routes.js';
import { registerInboundOpsRoutes } from './modules/inboundOps/inboundOps.routes.js';
import { registerCountGovernanceRoutes } from './modules/countGovernance/countGovernance.routes.js';
import { registerOrderPromiseRoutes } from './modules/orderPromise/orderPromise.routes.js';
import { registerAdvancedPickingRoutes } from './modules/wh09/advancedPicking.routes.js';
import { registerSupplierReturnRoutes } from './modules/supplierReturns/supplierReturns.routes.js';
import { registerVasRoutes } from './modules/vas/vas.routes.js';
import { registerGuidanceRoutes } from './modules/guidance/guidance.routes.js';
import { registerSchedulerRoutes } from './modules/scheduler/scheduler.routes.js';
import { SchedulerService } from './modules/scheduler/scheduler.service.js';
import { AppError, formatErrorEnvelope } from './utils/errors.js';

export interface BuildAppOptions {
  config?: Partial<AppConfig>;
  pool?: DbPool | null;
  testPrincipalResolver?: TestPrincipalResolver;
}

export async function buildApp(
  options: BuildAppOptions | Partial<AppConfig> = {},
): Promise<FastifyInstance> {
  const isBuildOptions =
    'config' in options || 'pool' in options || 'testPrincipalResolver' in options;
  const customConfig = isBuildOptions
    ? (options as BuildAppOptions).config
    : (options as Partial<AppConfig>);
  const config: AppConfig = { ...loadConfig(), ...customConfig };
  const pool =
    isBuildOptions && (options as BuildAppOptions).pool !== undefined
      ? (options as BuildAppOptions).pool!
      : createPool(config);
  const testPrincipalResolver = isBuildOptions
    ? (options as BuildAppOptions).testPrincipalResolver
    : undefined;

  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: config.LOG_LEVEL,
          },
  });

  await app.register(cookie);
  await app.register(cors, {
    origin: config.CORS_ORIGIN,
    credentials: true,
  });

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : String(body ?? '');
    req.rawBody = raw;
    if (raw.trim().length === 0) {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      (err as Error & { statusCode?: number }).statusCode = 400;
      done(err as Error, undefined);
    }
  });

  app.addHook('onRequest', createSessionMiddleware(config, pool, testPrincipalResolver));

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('x-request-id', request.id);
    return payload;
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send(
        formatErrorEnvelope({
          code: error.code,
          message: error.message,
          requestId: request.id,
          ...(error.details ? { details: error.details } : {}),
        }),
      );
    }

    if (error instanceof ZodError) {
      return reply.status(400).send(
        formatErrorEnvelope({
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          requestId: request.id,
          details: error.issues.map((issue) => ({
            field: issue.path.join('.') || 'body',
            message: issue.message,
            code: issue.code,
          })),
        }),
      );
    }

    const pgCode = (error as { code?: string }).code;
    if (pgCode === '23505' || pgCode === '23503' || pgCode === '40001' || pgCode === '40P01') {
      const msg =
        pgCode === '23505'
          ? 'Resource already exists or conflicts with an existing record.'
          : pgCode === '23503'
            ? 'Referenced record does not exist or is still in use.'
            : 'Concurrent modification detected. Please retry.';
      return reply.status(409).send(
        formatErrorEnvelope({
          code: 'CONFLICT',
          message: msg,
          requestId: request.id,
        }),
      );
    }
    if (pgCode === '23514' || pgCode === '22003' || pgCode === '22P02' || pgCode === '23502') {
      return reply.status(422).send(
        formatErrorEnvelope({
          code: 'VALIDATION_ERROR',
          message: 'Request violates a data constraint or numeric range.',
          requestId: request.id,
        }),
      );
    }

    const fastifyStatus = (error as { statusCode?: number }).statusCode;
    if (typeof fastifyStatus === 'number' && fastifyStatus >= 400 && fastifyStatus < 500) {
      const code =
        fastifyStatus === 401
          ? 'AUTHENTICATION_REQUIRED'
          : fastifyStatus === 403
            ? 'PERMISSION_DENIED'
            : fastifyStatus === 404
              ? 'NOT_FOUND'
              : fastifyStatus === 409
                ? 'CONFLICT'
                : fastifyStatus === 429
                  ? 'RATE_LIMITED'
                  : 'VALIDATION_ERROR';
      return reply.status(fastifyStatus).send(
        formatErrorEnvelope({
          code,
          message: (error instanceof Error && error.message) || 'Bad request.',
          requestId: request.id,
        }),
      );
    }

    request.log.error(error, 'Unhandled API error');
    return reply.status(500).send(
      formatErrorEnvelope({
        code: 'INTERNAL_ERROR',
        message: 'An unexpected internal error occurred.',
        requestId: request.id,
      }),
    );
  });

  app.setNotFoundHandler((request, reply) => {
    return reply.status(404).send(
      formatErrorEnvelope({
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url} not found.`,
        requestId: request.id,
      }),
    );
  });

  registerHealthRoutes(app, config, pool);
  registerAuthRoutes(app, config, pool);
  registerUserRoutes(app, pool);
  registerFileRoutes(app, pool);
  registerNotificationRoutes(app, pool);
  registerWh01Routes(app, pool);
  registerWh02Routes(app, pool);
  registerWh03Routes(app, pool);
  registerWh04Routes(app, pool);
  registerWh05Routes(app, pool);
  registerWh06Routes(app, pool);
  registerWh07Routes(app, pool);
  registerWh08Routes(app, pool);
  registerWh09Routes(app, pool);
  registerWh10Routes(app, pool);
  registerWh11Routes(app, pool);
  registerWh12Routes(app, pool);
  registerWh13Routes(app, pool);
  registerWh14Routes(app, pool);
  registerWh15Routes(app, config, pool);
  registerGateRoutes(app, pool);
  registerLabourRoutes(app, pool);
  registerEquipmentRoutes(app, pool);
  registerLabelRoutes(app, pool);
  registerDamageRoutes(app, pool);
  registerPortalRoutes(app, pool, config);
  registerCarrierRoutes(app, pool, config);
  registerReverseRoutes(app, pool, config);
  registerWaveRoutes(app, pool);
  registerSlottingRoutes(app, pool);
  registerRoutingRoutes(app, pool);
  registerReplenishmentRoutes(app, pool);
  registerWorkRoutes(app, pool);
  registerConsolidationRoutes(app, pool);
  registerCrossDockRoutes(app, pool);
  registerCapacityRoutes(app, pool);
  registerInboundOpsRoutes(app, pool);
  registerCountGovernanceRoutes(app, pool);
  registerOrderPromiseRoutes(app, pool);
  registerAdvancedPickingRoutes(app, pool);
  registerSupplierReturnRoutes(app, pool);
  registerVasRoutes(app, pool);
  registerGuidanceRoutes(app, pool);

  const scheduler = pool ? new SchedulerService(pool, config, app.log) : null;
  registerSchedulerRoutes(app, scheduler);

  if (scheduler) {
    app.addHook('onReady', async () => {
      if (config.NODE_ENV !== 'test') {
        scheduler.start();
      }
    });
    app.addHook('onClose', async () => {
      scheduler.stop();
    });
  }

  return app;
}
