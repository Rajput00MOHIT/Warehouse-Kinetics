import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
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
const LOGIN_LOCKOUT_WINDOW_MS = 15 * 60_000;
const LOGIN_MAX_FAILED_ATTEMPTS = 5;
const authRateBucket = new Map<string, number[]>();
const failedLoginBucket = new Map<string, number[]>();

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

function assertLoginNotLockedOut(ip: string, email: string): void {
  const now = Date.now();
  const ipRecent = (authRateBucket.get(`login:ip:${ip}`) ?? []).filter((ts) => now - ts < AUTH_RATE_WINDOW_MS);
  if (ipRecent.length >= 60) {
    throw new AppError({
      statusCode: 429,
      code: 'RATE_LIMITED',
      message: 'Too many login requests from this IP. Please wait a minute and try again.',
    });
  }
  ipRecent.push(now);
  authRateBucket.set(`login:ip:${ip}`, ipRecent);

  const emailKey = email.trim().toLowerCase();
  const recentFailures = (failedLoginBucket.get(emailKey) ?? []).filter(
    (ts) => now - ts < LOGIN_LOCKOUT_WINDOW_MS,
  );
  if (recentFailures.length >= LOGIN_MAX_FAILED_ATTEMPTS) {
    throw new AppError({
      statusCode: 429,
      code: 'RATE_LIMITED',
      message: 'Too many failed login attempts. Account is temporarily locked.',
    });
  }
  failedLoginBucket.set(emailKey, recentFailures);
}

function recordFailedLogin(email: string): void {
  const now = Date.now();
  const emailKey = email.trim().toLowerCase();
  const recentFailures = (failedLoginBucket.get(emailKey) ?? []).filter(
    (ts) => now - ts < LOGIN_LOCKOUT_WINDOW_MS,
  );
  recentFailures.push(now);
  failedLoginBucket.set(emailKey, recentFailures);
}

function clearFailedLogins(email: string): void {
  failedLoginBucket.delete(email.trim().toLowerCase());
}

export function registerAuthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  pool: DbPool | null,
): void {
  const authService = new AuthService(pool);
  const oidcService = new OidcVerificationService();

  app.post('/api/v1/auth/login', async (request, reply) => {
    const body = LoginRequestSchema.extend({
      totpCode: z.string().trim().min(6).max(8).optional(),
    }).parse(request.body);
    assertLoginNotLockedOut(request.ip, body.email);
    let loginResult: Awaited<ReturnType<AuthService['login']>>;
    try {
      loginResult = await authService.login(body.email, body.password, body.totpCode);
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 401) {
        recordFailedLogin(body.email);
      }
      throw err;
    }
    clearFailedLogins(body.email);
    const { session, rawToken } = loginResult;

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

    const claims = await oidcService.verifyIdToken(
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
            employeeId: p.employeeId ?? null,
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

  app.post(
    '/api/v1/auth/mfa/enroll',
    { preHandler: requireAuthentication },
    async (request) => {
      const data = await authService.enrollMfa(request.principal!.userId);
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

  app.post(
    '/api/v1/auth/mfa/verify-enroll',
    { preHandler: requireAuthentication },
    async (request) => {
      const body = z.object({ totpCode: z.string().trim().min(6).max(8) }).parse(request.body);
      const data = await authService.confirmMfaEnrollment(request.principal!.userId, body.totpCode);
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

  app.post(
    '/api/v1/auth/mfa/disable',
    { preHandler: requireAuthentication },
    async (request) => {
      const body = z.object({ totpCode: z.string().trim().min(6).max(8) }).parse(request.body);
      const data = await authService.disableMfa(request.principal!.userId, body.totpCode);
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
}
