import { randomUUID } from 'node:crypto';
import type { Role } from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  is_active: boolean;
  has_global_warehouse_access: boolean;
  employee_id?: string | null;
  department?: string | null;
  must_change_password?: boolean;
  temp_password_expires_at?: Date | string | null;
}

export interface SessionWithUserRow {
  session_id: string;
  csrf_token: string;
  expires_at: Date | string;
  user_id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  has_global_warehouse_access: boolean;
  employee_id?: string | null;
  department?: string | null;
  must_change_password?: boolean;
}

export interface AuthTokenRow {
  id: string;
  user_id: string;
  token_type: 'invite' | 'password_reset';
  token_hash: string;
  expires_at: Date | string;
  used_at: Date | string | null;
}

function isMissingColumnError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const msg = String((err as { message?: string })?.message ?? '').toLowerCase();
  return code === '42703' || msg.includes('does not exist') || msg.includes('not found');
}

export class AuthRepository {
  public async findUserByEmail(db: SqlQueryable, email: string): Promise<UserRow | null> {
    try {
      const res = await db.query<UserRow>(
        `SELECT id, email, password_hash, full_name, is_active, has_global_warehouse_access,
                employee_id, department, must_change_password, temp_password_expires_at
         FROM users
         WHERE LOWER(email) = LOWER($1)`,
        [email.trim()],
      );
      return res.rows[0] ?? null;
    } catch (err) {
      if (isMissingColumnError(err)) {
        const res = await db.query<UserRow>(
          `SELECT id, email, password_hash, full_name, is_active, has_global_warehouse_access
           FROM users
           WHERE LOWER(email) = LOWER($1)`,
          [email.trim()],
        );
        return res.rows[0] ?? null;
      }
      throw err;
    }
  }

  public async findUserById(db: SqlQueryable, userId: string): Promise<UserRow | null> {
    try {
      const res = await db.query<UserRow>(
        `SELECT id, email, password_hash, full_name, is_active, has_global_warehouse_access,
                employee_id, department, must_change_password, temp_password_expires_at
         FROM users
         WHERE id = $1`,
        [userId],
      );
      return res.rows[0] ?? null;
    } catch (err) {
      if (isMissingColumnError(err)) {
        const res = await db.query<UserRow>(
          `SELECT id, email, password_hash, full_name, is_active, has_global_warehouse_access
           FROM users
           WHERE id = $1`,
          [userId],
        );
        return res.rows[0] ?? null;
      }
      throw err;
    }
  }

  public async listUserRoles(db: SqlQueryable, userId: string): Promise<Role[]> {
    const res = await db.query<{ role: Role }>(
      `SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role ASC`,
      [userId],
    );
    return res.rows.map((r) => r.role);
  }

  public async listUserWarehouseIds(db: SqlQueryable, userId: string): Promise<string[]> {
    const res = await db.query<{ warehouse_id: string }>(
      `SELECT warehouse_id FROM user_warehouse_scopes WHERE user_id = $1 ORDER BY warehouse_id ASC`,
      [userId],
    );
    return res.rows.map((r) => r.warehouse_id);
  }

  public async listUserClientIds(db: SqlQueryable, userId: string): Promise<string[]> {
    try {
      const res = await db.query<{ client_id: string }>(
        `SELECT client_id
         FROM user_client_scopes
         WHERE user_id = $1 AND is_active = true
         ORDER BY client_id ASC`,
        [userId],
      );
      return res.rows.map((r) => r.client_id);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === '42P01') {
        return [];
      }
      throw err;
    }
  }

  public async createSession(
    db: SqlQueryable,
    params: {
      tokenHash: string;
      csrfToken: string;
      userId: string;
      expiresAt: string;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO sessions (id, token_hash, csrf_token, user_id, expires_at)
       VALUES ($1, $2, $3, $4, $5::timestamptz)`,
      [randomUUID(), params.tokenHash, params.csrfToken, params.userId, params.expiresAt],
    );
  }

  public async findActiveSessionByTokenHash(
    db: SqlQueryable,
    tokenHash: string,
  ): Promise<SessionWithUserRow | null> {
    try {
      const res = await db.query<SessionWithUserRow>(
        `SELECT s.id AS session_id,
                s.csrf_token,
                s.expires_at,
                u.id AS user_id,
                u.email,
                u.full_name,
                u.is_active,
                u.has_global_warehouse_access,
                u.employee_id,
                u.department,
                u.must_change_password
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1
           AND s.revoked_at IS NULL
           AND s.expires_at > $2::timestamptz
           AND u.is_active = true`,
        [tokenHash, new Date().toISOString()],
      );
      return res.rows[0] ?? null;
    } catch (err) {
      if (isMissingColumnError(err)) {
        const res = await db.query<SessionWithUserRow>(
          `SELECT s.id AS session_id,
                  s.csrf_token,
                  s.expires_at,
                  u.id AS user_id,
                  u.email,
                  u.full_name,
                  u.is_active,
                  u.has_global_warehouse_access
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1
             AND s.revoked_at IS NULL
             AND s.expires_at > $2::timestamptz
             AND u.is_active = true`,
          [tokenHash, new Date().toISOString()],
        );
        return res.rows[0] ?? null;
      }
      throw err;
    }
  }

  public async revokeSessionByTokenHash(db: SqlQueryable, tokenHash: string): Promise<void> {
    await db.query(
      `UPDATE sessions
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash],
    );
  }

  public async revokeAllUserSessions(db: SqlQueryable, userId: string): Promise<void> {
    await db.query(
      `UPDATE sessions
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
  }

  public async touchLastLogin(db: SqlQueryable, userId: string): Promise<void> {
    try {
      await db.query(
        `UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [userId],
      );
    } catch (err) {
      if (!isMissingColumnError(err)) {
        throw err;
      }
    }
  }

  public async createAuthToken(
    db: SqlQueryable,
    params: {
      userId: string;
      tokenType: 'invite' | 'password_reset';
      tokenHash: string;
      expiresAt: string;
      createdBy?: string | null;
    },
  ): Promise<void> {
    // Invalidate prior unused tokens of same type for this user
    await db.query(
      `UPDATE auth_tokens
       SET used_at = CURRENT_TIMESTAMP
       WHERE user_id = $1 AND token_type = $2 AND used_at IS NULL`,
      [params.userId, params.tokenType],
    );
    await db.query(
      `INSERT INTO auth_tokens (id, user_id, token_type, token_hash, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $6)`,
      [
        randomUUID(),
        params.userId,
        params.tokenType,
        params.tokenHash,
        params.expiresAt,
        params.createdBy ?? null,
      ],
    );
  }

  public async findValidAuthToken(
    db: SqlQueryable,
    tokenHash: string,
    tokenType: 'invite' | 'password_reset',
  ): Promise<AuthTokenRow | null> {
    const res = await db.query<AuthTokenRow>(
      `SELECT id, user_id, token_type, token_hash, expires_at, used_at
       FROM auth_tokens
       WHERE token_hash = $1
         AND token_type = $2
         AND used_at IS NULL
         AND expires_at > CURRENT_TIMESTAMP`,
      [tokenHash, tokenType],
    );
    return res.rows[0] ?? null;
  }

  public async markAuthTokenUsed(db: SqlQueryable, tokenId: string): Promise<boolean> {
    const res = await db.query(
      `UPDATE auth_tokens
       SET used_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND used_at IS NULL`,
      [tokenId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  public async listRecentPasswordHashes(
    db: SqlQueryable,
    userId: string,
    limit = 5,
  ): Promise<string[]> {
    try {
      const res = await db.query<{ password_hash: string }>(
        `SELECT password_hash
         FROM password_history
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [userId, limit],
      );
      return res.rows.map((r) => r.password_hash);
    } catch (err) {
      if ((err as { code?: string })?.code === '42P01') {
        return [];
      }
      throw err;
    }
  }

  public async recordPasswordHistory(
    db: SqlQueryable,
    userId: string,
    passwordHash: string,
  ): Promise<void> {
    try {
      await db.query(
        `INSERT INTO password_history (id, user_id, password_hash) VALUES ($1, $2, $3)`,
        [randomUUID(), userId, passwordHash],
      );
    } catch (err) {
      if ((err as { code?: string })?.code !== '42P01') {
        throw err;
      }
    }
  }

  public async updateUserPassword(
    db: SqlQueryable,
    params: {
      userId: string;
      passwordHash: string;
      activateUser?: boolean;
      fullName?: string;
    },
  ): Promise<void> {
    await db.query(
      `UPDATE users
       SET password_hash = $2,
           must_change_password = false,
           temp_password_expires_at = NULL,
           password_changed_at = CURRENT_TIMESTAMP,
           is_active = CASE WHEN $3::boolean THEN true ELSE is_active END,
           full_name = COALESCE($4, full_name),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [params.userId, params.passwordHash, params.activateUser ?? false, params.fullName ?? null],
    );
  }
}
