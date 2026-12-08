import { timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  WH01_READ_ROLES,
  WH01_STATUS_ROLES,
  WH01_WRITE_ROLES,
  WH02_APPROVE_ROLES,
  WH02_READ_ROLES,
  WH02_WRITE_ROLES,
  type Role,
} from '@ops/contracts';
import type { AppConfig } from '../config/env.js';
import type { DbPool } from '../db/connection.js';
import { AuthService } from '../modules/auth/auth.service.js';
import { AppError } from '../utils/errors.js';

export {
  WH01_READ_ROLES,
  WH01_STATUS_ROLES,
  WH01_WRITE_ROLES,
  WH02_APPROVE_ROLES,
  WH02_READ_ROLES,
  WH02_WRITE_ROLES,
};

export const SESSION_COOKIE_NAME = 'ops_session';

export interface RequestPrincipal {
  userId: string;
  email?: string;
  fullName?: string;
  roles: Role[];
  hasGlobalWarehouseAccess: boolean;
  warehouseIds: string[];
  clientIds?: string[];
  mustChangePassword?: boolean;
  employeeId?: string | null;
  department?: string | null;
}

export type TestPrincipalResolver = (request: FastifyRequest) => Promise<void>;

declare module 'fastify' {
  interface FastifyRequest {
    principal?: RequestPrincipal;
    authTransport?: 'cookie' | 'bearer' | 'test';
    sessionCsrfToken?: string;
    sessionExpiresAt?: string;
  }
}

export function extractSessionToken(
  request: FastifyRequest,
): { token: string; transport: 'cookie' | 'bearer' } | null {
  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0) {
      return { token, transport: 'bearer' };
    }
  }

  const cookieToken = request.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
    return { token: cookieToken.trim(), transport: 'cookie' };
  }

  return null;
}

function tokensEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

export function createSessionMiddleware(
  config: AppConfig,
  pool: DbPool | null,
  testPrincipalResolver?: TestPrincipalResolver,
) {
  const authService = new AuthService(pool);

  return async function resolveSessionAndCsrf(request: FastifyRequest): Promise<void> {
    if (config.NODE_ENV === 'test' && testPrincipalResolver) {
      await testPrincipalResolver(request);
      if (request.principal) {
        request.authTransport = 'test';
        return;
      }
    }

    const extracted = extractSessionToken(request);
    if (!extracted) {
      return;
    }

    const resolved = await authService.authenticateToken(extracted.token);
    if (!resolved) {
      return;
    }

    request.principal = resolved.principal;
    request.authTransport = extracted.transport;
    request.sessionCsrfToken = resolved.csrfToken;
    request.sessionExpiresAt = resolved.expiresAt;

    if (
      extracted.transport === 'cookie' &&
      MUTATING_METHODS.has(request.method) &&
      !request.url.startsWith('/api/v1/auth/login')
    ) {
      const csrfHeader = request.headers['x-csrf-token'];
      if (typeof csrfHeader !== 'string' || !tokensEqual(csrfHeader, resolved.csrfToken)) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Missing or invalid CSRF token for cookie-authenticated request.',
        });
      }
    }
  };
}

const PASSWORD_CHANGE_EXEMPT_PATHS = new Set([
  '/api/v1/auth/me',
  '/api/v1/auth/logout',
  '/api/v1/auth/change-password',
]);

function assertPasswordChangeNotRequired(request: FastifyRequest): void {
  if (!request.principal?.mustChangePassword) {
    return;
  }
  const pathOnly = request.url.split('?')[0] ?? request.url;
  if (PASSWORD_CHANGE_EXEMPT_PATHS.has(pathOnly)) {
    return;
  }
  throw new AppError({
    statusCode: 403,
    code: 'PERMISSION_DENIED',
    message: 'Password change required before accessing this resource.',
  });
}

export async function requireAuthentication(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  if (!request.principal) {
    throw new AppError({
      statusCode: 401,
      code: 'AUTHENTICATION_REQUIRED',
      message: 'Authentication is required for this resource.',
    });
  }
  assertPasswordChangeNotRequired(request);
}

export function requireRole(allowedRoles: readonly Role[]) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    if (!request.principal) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Authentication is required.',
      });
    }
    assertPasswordChangeNotRequired(request);
    const hasRole = request.principal.roles.some((role) => allowedRoles.includes(role));
    if (!hasRole) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Insufficient permissions to perform this action.',
      });
    }
  };
}

export function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) {
    return;
  }
  if (!principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have access to this warehouse.',
    });
  }
}
