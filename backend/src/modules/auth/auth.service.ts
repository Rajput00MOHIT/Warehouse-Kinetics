import { createHash, randomBytes } from 'node:crypto';
import type { AuthSessionData, AuthUser } from '@ops/contracts';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { AuthRepository } from './auth.repository.js';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from './mfa.js';
import { hashPassword, verifyPassword } from './password.js';
import { NotificationsService } from '../notifications/notifications.service.js';

function getAppOrigin(): string {
  return process.env.WEB_APP_ORIGIN?.trim() || 'http://localhost:5173';
}

const SESSION_TTL_HOURS = 12;
const RESET_TOKEN_TTL_MINUTES = 60;
const INVITE_TOKEN_TTL_HOURS = 72;

export function hashSessionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

const DUMMY_PASSWORD_HASH = `scrypt$16384$8$1$${'0'.repeat(32)}$${'0'.repeat(128)}`;

export class AuthService {
  private readonly repo = new AuthRepository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  public async login(
    email: string,
    password: string,
    totpCode?: string,
  ): Promise<{ session: AuthSessionData; rawToken: string }> {
    const pool = this.requirePool();
    const user = await this.repo.findUserByEmail(pool, email);

    // Always run scrypt verification to prevent email enumeration via response timing (S10).
    const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!user || !user.is_active || !valid) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Invalid email or password.',
      });
    }

    try {
      const mfaRes = await pool.query<{ mfa_enabled: boolean; mfa_totp_secret: string | null }>(
        `SELECT mfa_enabled, mfa_totp_secret FROM users WHERE id = $1`,
        [user.id],
      );
      const mfaRow = mfaRes.rows[0];
      if (mfaRow?.mfa_enabled && mfaRow.mfa_totp_secret) {
        if (!totpCode || !verifyTotpCode(mfaRow.mfa_totp_secret, totpCode)) {
          throw new AppError({
            statusCode: 401,
            code: 'AUTHENTICATION_REQUIRED',
            message: 'MFA TOTP verification code required or invalid.',
          });
        }
      }
    } catch (err) {
      const pgCode = (err as { code?: string })?.code;
      const msg = err instanceof Error ? err.message : '';
      if (pgCode !== '42703' && !msg.includes('mfa_enabled')) {
        throw err;
      }
    }

    if (
      user.must_change_password &&
      user.temp_password_expires_at &&
      new Date(user.temp_password_expires_at).getTime() < Date.now()
    ) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Temporary password has expired. Please request a password reset.',
      });
    }

    const [roles, warehouseIds, clientIds] = await Promise.all([
      this.repo.listUserRoles(pool, user.id),
      this.repo.listUserWarehouseIds(pool, user.id),
      this.repo.listUserClientIds(pool, user.id),
    ]);

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(rawToken);
    const csrfToken = randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000).toISOString();

    await this.repo.createSession(pool, {
      tokenHash,
      csrfToken,
      userId: user.id,
      expiresAt,
    });
    await this.repo.touchLastLogin(pool, user.id);

    const authUser: AuthUser = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      roles,
      hasGlobalWarehouseAccess: user.has_global_warehouse_access,
      warehouseIds,
      clientIds,
      mustChangePassword: Boolean(user.must_change_password),
      employeeId: user.employee_id ?? null,
      department: user.department ?? null,
    };

    return {
      rawToken,
      session: {
        user: authUser,
        csrfToken,
        expiresAt,
      },
    };
  }

  public async authenticateToken(
    rawToken: string,
  ): Promise<{ principal: RequestPrincipal; csrfToken: string; expiresAt: string } | null> {
    if (!this.pool) {
      return null;
    }
    const tokenHash = hashSessionToken(rawToken);
    const row = await this.repo.findActiveSessionByTokenHash(this.pool, tokenHash);
    if (!row) {
      return null;
    }

    const [roles, warehouseIds, clientIds] = await Promise.all([
      this.repo.listUserRoles(this.pool, row.user_id),
      this.repo.listUserWarehouseIds(this.pool, row.user_id),
      this.repo.listUserClientIds(this.pool, row.user_id),
    ]);

    return {
      principal: {
        userId: row.user_id,
        email: row.email,
        fullName: row.full_name,
        roles,
        hasGlobalWarehouseAccess: row.has_global_warehouse_access,
        warehouseIds,
        clientIds,
        mustChangePassword: Boolean(row.must_change_password),
        employeeId: row.employee_id ?? null,
        department: row.department ?? null,
      } as RequestPrincipal,
      csrfToken: row.csrf_token,
      expiresAt:
        row.expires_at instanceof Date
          ? row.expires_at.toISOString()
          : new Date(row.expires_at).toISOString(),
    };
  }

  public async logout(rawToken: string): Promise<void> {
    if (!this.pool) return;
    const tokenHash = hashSessionToken(rawToken);
    await this.repo.revokeSessionByTokenHash(this.pool, tokenHash);
  }

  private async ensureNotReusedPassword(
    db: SqlQueryable,
    userId: string,
    currentHash: string,
    newPassword: string,
  ): Promise<void> {
    if (await verifyPassword(newPassword, currentHash)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'New password must be different from your current or recent passwords.',
      });
    }
    const recent = await this.repo.listRecentPasswordHashes(db, userId, 5);
    for (const oldHash of recent) {
      if (await verifyPassword(newPassword, oldHash)) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'New password cannot reuse a recent or temporary password.',
        });
      }
    }
  }

  public async requestPasswordReset(
    email: string,
    onTokenCreated?: (payload: { userId: string; email: string; fullName: string; rawToken: string; expiresAt: string }) => Promise<void> | void,
  ): Promise<{ accepted: true }> {
    const pool = this.requirePool();
    const user = await this.repo.findUserByEmail(pool, email);
    if (!user || !user.is_active) {
      return { accepted: true };
    }

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();

    await this.repo.createAuthToken(pool, {
      userId: user.id,
      tokenType: 'password_reset',
      tokenHash,
      expiresAt,
      createdBy: user.id,
    });

    if (onTokenCreated) {
      await onTokenCreated({
        userId: user.id,
        email: user.email,
        fullName: user.full_name,
        rawToken,
        expiresAt,
      });
    }

    try {
      const resetUrl = `${getAppOrigin()}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const notifications = new NotificationsService(pool);
      await notifications.dispatchNotification({
        idempotencyKey: `auth:pwd-reset:${user.id}:${tokenHash.slice(0, 16)}`,
        eventType: 'auth.password_reset',
        channels: ['email'],
        recipientUserId: user.id,
        recipientAddress: user.email,
        subject: 'Warehouse Kinetics — Reset Your Password',
        body: `Hello ${user.full_name},\n\nWe received a request to reset your Warehouse Kinetics password.\n\nClick this link to choose a new password (valid for 60 minutes):\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
        payload: {
          userId: user.id,
          expiresAt,
          resetUrl,
          html: `<div style="font-family:sans-serif;line-height:1.6;color:#1e293b"><h3>Reset Your Password</h3><p>Hello ${user.full_name},</p><p>We received a request to reset your Warehouse Kinetics password. Click the button below to choose a new password (valid for 60 minutes):</p><p style="margin:20px 0"><a href="${resetUrl}" style="background:#2563eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">Reset Password</a></p><p style="font-size:12px;color:#64748b">If you did not request this, you can safely ignore this email.</p></div>`,
        },
      });
    } catch {
      // Non-blocking email dispatch
    }

    return { accepted: true };
  }

  public async resetPassword(rawToken: string, newPassword: string): Promise<{ reset: true }> {
    const pool = this.requirePool();
    const tokenHash = hashSessionToken(rawToken);

    await withTransaction(pool, async (tx) => {
      const tokenRow = await this.repo.findValidAuthToken(tx, tokenHash, 'password_reset');
      if (!tokenRow) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Password reset token is invalid or has expired.',
        });
      }

      const user = await this.repo.findUserById(tx, tokenRow.user_id);
      if (!user || !user.is_active) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Account is inactive or unavailable.',
        });
      }

      await this.ensureNotReusedPassword(tx, user.id, user.password_hash, newPassword);
      const marked = await this.repo.markAuthTokenUsed(tx, tokenRow.id);
      if (!marked) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Password reset token has already been used.',
        });
      }

      const newHash = await hashPassword(newPassword);
      await this.repo.recordPasswordHistory(tx, user.id, user.password_hash);
      await this.repo.updateUserPassword(tx, { userId: user.id, passwordHash: newHash });
      await this.repo.revokeAllUserSessions(tx, user.id);
    });

    return { reset: true };
  }

  public async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<{ changed: true }> {
    const pool = this.requirePool();

    await withTransaction(pool, async (tx) => {
      const user = await this.repo.findUserById(tx, userId);
      if (!user || !user.is_active) {
        throw new AppError({
          statusCode: 401,
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Account is inactive or unavailable.',
        });
      }

      const valid = await verifyPassword(currentPassword, user.password_hash);
      if (!valid) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Current password is incorrect.',
        });
      }

      await this.ensureNotReusedPassword(tx, user.id, user.password_hash, newPassword);
      const newHash = await hashPassword(newPassword);
      await this.repo.recordPasswordHistory(tx, user.id, user.password_hash);
      await this.repo.updateUserPassword(tx, { userId: user.id, passwordHash: newHash });
      await this.repo.revokeAllUserSessions(tx, user.id);
    });

    return { changed: true };
  }

  public async acceptInvite(
    rawToken: string,
    password: string,
    fullName?: string,
  ): Promise<{ accepted: true; email: string }> {
    const pool = this.requirePool();
    const tokenHash = hashSessionToken(rawToken);

    const result = await withTransaction(pool, async (tx) => {
      const tokenRow = await this.repo.findValidAuthToken(tx, tokenHash, 'invite');
      if (!tokenRow) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Invitation token is invalid or has expired.',
        });
      }

      const user = await this.repo.findUserById(tx, tokenRow.user_id);
      if (!user) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Invited user account not found.',
        });
      }
      if (!user.is_active) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Deactivated user accounts cannot accept invitations.',
        });
      }

      const marked = await this.repo.markAuthTokenUsed(tx, tokenRow.id);
      if (!marked) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Invitation token has already been used.',
        });
      }

      const newHash = await hashPassword(password);
      const trimmedFullName = fullName?.trim();
      const isEmailLike = Boolean(trimmedFullName && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedFullName));
      const effectiveFullName =
        trimmedFullName && (!isEmailLike || !user.full_name?.trim())
          ? trimmedFullName
          : user.full_name;
      await this.repo.updateUserPassword(tx, {
        userId: user.id,
        passwordHash: newHash,
        activateUser: false,
        ...(trimmedFullName && (!isEmailLike || !user.full_name?.trim())
          ? { fullName: trimmedFullName }
          : {}),
      });

      return { accepted: true as const, email: user.email, userId: user.id, fullName: effectiveFullName };
    });

    try {
      const loginUrl = `${getAppOrigin()}/login`;
      const notifications = new NotificationsService(pool);
      await notifications.dispatchNotification({
        idempotencyKey: `auth:onboarding-confirmed:${result.userId}:${tokenHash.slice(0, 16)}`,
        eventType: 'auth.onboarding_confirmed',
        channels: ['email'],
        recipientUserId: result.userId,
        recipientAddress: result.email,
        subject: 'Warehouse Kinetics — Account Activated & Onboarding Confirmed',
        body: `Hello ${result.fullName || result.email},\n\nYour Warehouse Kinetics WMS account (${result.email}) is now active.\n\nSign in here: ${loginUrl}`,
        payload: { userId: result.userId, email: result.email, loginUrl },
      });
    } catch {
      // Non-blocking email dispatch
    }

    return { accepted: true, email: result.email };
  }

  public async issueInviteToken(
    db: SqlQueryable,
    userId: string,
    createdBy: string,
  ): Promise<{ rawToken: string; expiresAt: string }> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + INVITE_TOKEN_TTL_HOURS * 60 * 60 * 1000).toISOString();

    await this.repo.createAuthToken(db, {
      userId,
      tokenType: 'invite',
      tokenHash,
      expiresAt,
      createdBy,
    });

    return { rawToken, expiresAt };
  }

  public async loginWithVerifiedOidcEmail(
    email: string,
  ): Promise<{ session: AuthSessionData; rawToken: string }> {
    const pool = this.requirePool();
    const user = await this.repo.findUserByEmail(pool, email);
    if (!user || !user.is_active) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'No active internal WMS account found for verified OIDC email.',
      });
    }

    const [roles, warehouseIds, clientIds] = await Promise.all([
      this.repo.listUserRoles(pool, user.id),
      this.repo.listUserWarehouseIds(pool, user.id),
      this.repo.listUserClientIds(pool, user.id),
    ]);

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(rawToken);
    const csrfToken = randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000).toISOString();

    await this.repo.createSession(pool, { tokenHash, csrfToken, userId: user.id, expiresAt });
    await this.repo.touchLastLogin(pool, user.id);

    return {
      rawToken,
      session: {
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          roles,
          hasGlobalWarehouseAccess: user.has_global_warehouse_access,
          warehouseIds,
          clientIds,
          mustChangePassword: Boolean(user.must_change_password),
          employeeId: user.employee_id ?? null,
          department: user.department ?? null,
        },
        csrfToken,
        expiresAt,
      },
    };
  }

  public async enrollMfa(userId: string): Promise<{ secret: string; otpauthUri: string }> {
    const pool = this.requirePool();
    const userRes = await pool.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [userId]);
    const user = userRes.rows[0];
    if (!user) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'User not found.' });
    }
    const secret = generateTotpSecret();
    await pool.query(`UPDATE users SET mfa_totp_secret = $2, mfa_enabled = false, updated_at = NOW() WHERE id = $1`, [
      userId,
      secret,
    ]);
    return {
      secret,
      otpauthUri: buildOtpAuthUri({ issuer: 'WarehouseKinetics', accountEmail: user.email, secret }),
    };
  }

  public async confirmMfaEnrollment(userId: string, totpCode: string): Promise<{ mfaEnabled: boolean }> {
    const pool = this.requirePool();
    const res = await pool.query<{ mfa_totp_secret: string | null }>(
      `SELECT mfa_totp_secret FROM users WHERE id = $1`,
      [userId],
    );
    const secret = res.rows[0]?.mfa_totp_secret;
    if (!secret) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'MFA enrollment has not been initiated.' });
    }
    if (!verifyTotpCode(secret, totpCode)) {
      throw new AppError({ statusCode: 401, code: 'AUTHENTICATION_REQUIRED', message: 'Invalid TOTP verification code.' });
    }
    await pool.query(`UPDATE users SET mfa_enabled = true, updated_at = NOW() WHERE id = $1`, [userId]);
    return { mfaEnabled: true };
  }

  public async disableMfa(userId: string, totpCode: string): Promise<{ mfaEnabled: boolean }> {
    const pool = this.requirePool();
    const res = await pool.query<{ mfa_enabled: boolean; mfa_totp_secret: string | null }>(
      `SELECT mfa_enabled, mfa_totp_secret FROM users WHERE id = $1`,
      [userId],
    );
    const row = res.rows[0];
    if (!row?.mfa_enabled || !row.mfa_totp_secret) {
      return { mfaEnabled: false };
    }
    if (!verifyTotpCode(row.mfa_totp_secret, totpCode)) {
      throw new AppError({ statusCode: 401, code: 'AUTHENTICATION_REQUIRED', message: 'Invalid TOTP verification code.' });
    }
    await pool.query(`UPDATE users SET mfa_enabled = false, mfa_totp_secret = NULL, updated_at = NOW() WHERE id = $1`, [
      userId,
    ]);
    return { mfaEnabled: false };
  }
}
