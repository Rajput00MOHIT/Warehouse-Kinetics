import type { FastifyInstance } from 'fastify';
import {
  AcceptInviteRequestSchema,
  ChangePasswordRequestSchema,
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  ResetPasswordRequestSchema,
} from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import {
  extractSessionToken,
  requireAuthentication,
  SESSION_COOKIE_NAME,
} from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { AuthService } from './auth.service.js';
import { OidcVerificationService } from './oidc.service.js';

const AUTH_RATE_WINDOW_MS = 60_000;
const AUTH_RATE_MAX_ATTEMPTS = 20;
const authRateBucket = new Map<string, number[]>();

function enforceAuthRateLimit(key: string): void {
  const now = Date.now();
  const recent = (authRateBucket.get(key) ?? []).filter((ts) => now - ts < AUTH_RATE_WINDOW_MS);
  if (recent.length >= AUTH_RATE_MAX_ATTEMPTS) {
    throw new AppError({
      statusCode: 429,
      code: 'RATE_LIMITED',
      message: 'Too many authentication requests. Please wait a minute and try again.',
    });
  }
  recent.push(now);
  authRateBucket.set(key, recent);
}

export function registerAuthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  pool: DbPool | null,
): void {
  const authService = new AuthService(pool);

  app.post('/api/v1/auth/login', async (request, reply) => {
    const body = LoginRequestSchema.parse(request.body);
    const { session, rawToken } = await authService.login(body.email, body.password);

    reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: config.NODE_ENV === 'production',
      expires: new Date(session.expiresAt),
    });

    return {
      success: true,
      data: {
        ...session,
        bearerToken: rawToken,
      },
      meta: {
        requestId: request.id,
        timestamp: new Date().toISOString(),
      },
    };
  });

  app.get('/api/v1/auth/sso/status', async (request) => {
    const issuer = process.env.OIDC_ISSUER?.trim() || null;
    const clientId = process.env.OIDC_CLIENT_ID?.trim() || null;
    return {
      success: true,
      data: {
        enabled: Boolean(issuer && clientId),
        providerType: issuer ? 'oidc' : 'local',
        issuer,
      },
      meta: {
        requestId: request.id,
        timestamp: new Date().toISOString(),
      },
    };
  });

  app.post('/api/v1/auth/sso/exchange', async (request, reply) => {
    const issuer = process.env.OIDC_ISSUER?.trim();
    const clientId = process.env.OIDC_CLIENT_ID?.trim();
    if (!issuer || !clientId) {
      return reply.status(503).send({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'External OIDC Identity Provider is not configured (set OIDC_ISSUER and OIDC_CLIENT_ID).',
        },
      });
    }

    const body = (request.body ?? {}) as { idToken?: string; nonce?: string };
    if (!body.idToken) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'OIDC idToken is required for token exchange.',
      });
    }

    const oidc = new OidcVerificationService();
    const claims = await oidc.verifyIdToken(
      body.idToken,
      {
        issuer,
        clientId,
        ...(process.env.OIDC_JWKS_URI?.trim() ? { jwksUri: process.env.OIDC_JWKS_URI.trim() } : {}),
      },
      { ...(body.nonce ? { expectedNonce: body.nonce } : {}) },
    );

    const { session, rawToken } = await authService.loginWithVerifiedOidcEmail(claims.email);
    reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: config.NODE_ENV === 'production',
      expires: new Date(session.expiresAt),
    });

    return {
      success: true,
      data: { ...session, bearerToken: rawToken },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get(
    '/api/v1/auth/me',
    { preHandler: requireAuthentication },
    async (request) => {
      const p = request.principal!;
      return {
        success: true,
        data: {
          user: {
            id: p.userId,
            email: p.email ?? '',
            fullName: p.fullName ?? '',
            roles: p.roles,
            hasGlobalWarehouseAccess: p.hasGlobalWarehouseAccess,
            warehouseIds: p.warehouseIds,
            clientIds: p.clientIds ?? [],
            mustChangePassword: Boolean(p.mustChangePassword),
            department: p.department ?? null,
          },
          csrfToken: request.sessionCsrfToken ?? '',
          expiresAt: request.sessionExpiresAt ?? new Date().toISOString(),
        },
        meta: {
          requestId: request.id,
          timestamp: new Date().toISOString(),
        },
      };
    },
  );

  app.post(
    '/api/v1/auth/logout',
    { preHandler: requireAuthentication },
    async (request, reply) => {
      const extracted = extractSessionToken(request);
      if (extracted) {
        await authService.logout(extracted.token);
      }

      reply.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: config.NODE_ENV === 'production',
      });

      return {
        success: true,
        data: { loggedOut: true },
        meta: {
          requestId: request.id,
          timestamp: new Date().toISOString(),
        },
      };
    },
  );

  app.post('/api/v1/auth/forgot-password', async (request) => {
    enforceAuthRateLimit(`forgot:${request.ip}`);
    const body = ForgotPasswordRequestSchema.parse(request.body);
    const data = await authService.requestPasswordReset(body.email);
    return {
      success: true,
      data,
      meta: {
        requestId: request.id,
        timestamp: new Date().toISOString(),
      },
    };
  });

  app.post('/api/v1/auth/reset-password', async (request) => {
    enforceAuthRateLimit(`reset:${request.ip}`);
    const body = ResetPasswordRequestSchema.parse(request.body);
    const data = await authService.resetPassword(body.token, body.newPassword);
    return {
      success: true,
      data,
      meta: {
        requestId: request.id,
        timestamp: new Date().toISOString(),
      },
    };
  });

  app.post(
    '/api/v1/auth/change-password',
    { preHandler: requireAuthentication },
    async (request) => {
      const body = ChangePasswordRequestSchema.parse(request.body);
      const data = await authService.changePassword(
        request.principal!.userId,
        body.currentPassword,
        body.newPassword,
      );
      return {
        success: true,
        data,
        meta: {
          requestId: request.id,
          timestamp: new Date().toISOString(),
        },
      };
    },
  );

  app.post('/api/v1/auth/accept-invite', async (request) => {
    enforceAuthRateLimit(`invite:${request.ip}`);
    const body = AcceptInviteRequestSchema.parse(request.body);
    const data = await authService.acceptInvite(body.token, body.password, body.fullName);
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
