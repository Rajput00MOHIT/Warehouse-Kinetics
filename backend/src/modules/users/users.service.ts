import { randomBytes, randomUUID } from 'node:crypto';
import type {
  CreateEmployee,
  EmployeeRecord,
  InternalRole,
  ListEmployeesQuery,
  UpdateEmployee,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { AuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { UsersRepository } from './users.repository.js';

function getAppOrigin(): string {
  return process.env.WEB_APP_ORIGIN?.trim() || 'http://localhost:5173';
}

const MANAGER_ASSIGNABLE_ROLES = new Set<InternalRole>([
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
  'viewer',
]);

const TEMP_PASSWORD_TTL_HOURS = 24;

export class UsersService {
  private readonly repo = new UsersRepository();
  private readonly authService: AuthService;

  constructor(private readonly pool: DbPool | null) {
    this.authService = new AuthService(pool);
  }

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

  private isAdmin(principal: RequestPrincipal): boolean {
    return principal.roles.includes('warehouse_admin');
  }

  private assertRoleAssignmentAllowed(
    principal: RequestPrincipal,
    roles: readonly InternalRole[],
    hasGlobalWarehouseAccess: boolean,
    warehouseIds: readonly string[],
  ): void {
    if (this.isAdmin(principal)) {
      return;
    }

    if (hasGlobalWarehouseAccess) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Only warehouse_admin can grant global warehouse access.',
      });
    }

    for (const role of roles) {
      if (!MANAGER_ASSIGNABLE_ROLES.has(role)) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: `You are not authorized to assign role '${role}'.`,
        });
      }
    }

    if (!principal.hasGlobalWarehouseAccess) {
      for (const whId of warehouseIds) {
        if (!principal.warehouseIds.includes(whId)) {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: `You cannot assign warehouse '${whId}' outside your scope.`,
          });
        }
      }
    }
  }

  private assertEmployeeReadable(principal: RequestPrincipal, employee: EmployeeRecord): void {
    if (principal.hasGlobalWarehouseAccess || this.isAdmin(principal)) {
      return;
    }
    const intersects = employee.warehouseIds.some((w) => principal.warehouseIds.includes(w));
    if (!intersects) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Employee is outside your warehouse scope.',
      });
    }
  }

  private assertEmployeeManageable(principal: RequestPrincipal, employee: EmployeeRecord): void {
    this.assertEmployeeReadable(principal, employee);
    if (this.isAdmin(principal)) {
      return;
    }
    this.assertRoleAssignmentAllowed(
      principal,
      employee.roles as InternalRole[],
      employee.hasGlobalWarehouseAccess,
      employee.warehouseIds,
    );
  }

  public async listEmployees(
    principal: RequestPrincipal,
    query: ListEmployeesQuery,
  ): Promise<{ items: EmployeeRecord[]; total: number }> {
    const pool = this.requirePool();
    const scopedWarehouseIds =
      principal.hasGlobalWarehouseAccess || this.isAdmin(principal)
        ? null
        : principal.warehouseIds;
    return this.repo.listEmployees(pool, query, scopedWarehouseIds);
  }

  public async getEmployeeDetail(
    principal: RequestPrincipal,
    userId: string,
  ): Promise<{ employee: EmployeeRecord; activity: Array<{ id: string; action: string; entityType: string; entityId: string; createdAt: string }> }> {
    const pool = this.requirePool();
    const employee = await this.repo.findEmployeeById(pool, userId);
    if (!employee) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Employee not found.',
      });
    }
    this.assertEmployeeReadable(principal, employee);
    const activity = await this.repo.listEmployeeActivity(pool, userId, 20);
    return { employee, activity };
  }

  public async createEmployee(
    principal: RequestPrincipal,
    input: CreateEmployee,
  ): Promise<{
    employee: EmployeeRecord;
    onboardingMode: 'invite' | 'temporary_password';
    inviteExpiresAt?: string;
    tempPasswordExpiresAt?: string;
    issuedTemporaryPassword?: string;
    issuedInviteToken?: string;
  }> {
    const pool = this.requirePool();
    this.assertRoleAssignmentAllowed(
      principal,
      input.roles,
      input.hasGlobalWarehouseAccess,
      input.warehouseIds,
    );

    if (!input.hasGlobalWarehouseAccess && input.warehouseIds.length === 0) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Assign at least one warehouse or grant global warehouse access.',
      });
    }

    const result = await withTransaction(pool, async (tx) => {
      const existing = await tx.query<{ id: string }>(
        `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
        [input.email],
      );
      if (existing.rows.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'An account with this email already exists.',
        });
      }

      if (input.warehouseIds.length > 0) {
        const whCheck = await tx.query<{ id: string }>(
          `SELECT id FROM warehouses WHERE id = ANY($1::uuid[])`,
          [input.warehouseIds],
        );
        if (whCheck.rows.length !== input.warehouseIds.length) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'One or more specified warehouse IDs do not exist.',
          });
        }
      }

      const userId = randomUUID();
      const isInvite = input.onboardingMode === 'invite';
      let rawTempPassword: string | undefined;
      let tempExpiresAt: string | null = null;
      let passwordHash: string;

      if (isInvite) {
        // Unusable random secret until employee accepts invite
        passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
      } else {
        rawTempPassword = input.temporaryPassword || `Tmp-${randomBytes(6).toString('base64url')}!9`;
        passwordHash = await hashPassword(rawTempPassword);
        tempExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 60 * 60 * 1000).toISOString();
      }

      await tx.query(
        `INSERT INTO users (
           id, email, password_hash, full_name, employee_id, department,
           is_active, has_global_warehouse_access,
           must_change_password, temp_password_expires_at,
           invited_at, invited_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz, $12)`,
        [
          userId,
          input.email.toLowerCase(),
          passwordHash,
          input.fullName,
          input.employeeId ?? null,
          input.department ?? null,
          input.isActive,
          input.hasGlobalWarehouseAccess,
          !isInvite,
          tempExpiresAt,
          isInvite ? new Date().toISOString() : null,
          isInvite ? principal.userId : null,
        ],
      );

      for (const role of new Set(input.roles)) {
        await tx.query(
          `INSERT INTO user_roles (user_id, role, assigned_by) VALUES ($1, $2, $3)`,
          [userId, role, principal.userId],
        );
      }

      for (const whId of new Set(input.warehouseIds)) {
        await tx.query(
          `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2)`,
          [userId, whId],
        );
      }

      let inviteTokenResult: { rawToken: string; expiresAt: string } | undefined;
      if (isInvite) {
        inviteTokenResult = await this.authService.issueInviteToken(tx, userId, principal.userId);
      } else {
        await tx.query(
          `INSERT INTO password_history (id, user_id, password_hash) VALUES ($1, $2, $3)`,
          [randomUUID(), userId, passwordHash],
        );
      }

      const employee = (await this.repo.findEmployeeById(tx, userId))!;
      await this.repo.insertAuditLog(tx, {
        actorId: principal.userId,
        action: 'employee_created',
        entityId: userId,
        warehouseId: input.warehouseIds[0] ?? null,
        afterState: {
          email: employee.email,
          roles: employee.roles,
          warehouseIds: employee.warehouseIds,
          onboardingMode: input.onboardingMode,
        },
      });

      return {
        employee,
        onboardingMode: input.onboardingMode,
        ...(inviteTokenResult
          ? {
              inviteExpiresAt: inviteTokenResult.expiresAt,
              issuedInviteToken: inviteTokenResult.rawToken,
            }
          : {}),
        ...(tempExpiresAt && rawTempPassword
          ? {
              tempPasswordExpiresAt: tempExpiresAt,
              issuedTemporaryPassword: rawTempPassword,
            }
          : {}),
      };
    });

    try {
      const notifications = new NotificationsService(pool);
      if (result.issuedInviteToken) {
        const inviteUrl = `${getAppOrigin()}/accept-invite?token=${encodeURIComponent(result.issuedInviteToken)}`;
        await notifications.dispatchNotification({
          idempotencyKey: `users:invite:${result.employee.id}:${Date.now()}`,
          eventType: 'auth.employee_invite',
          channels: ['email'],
          recipientUserId: result.employee.id,
          recipientAddress: result.employee.email,
          subject: 'Warehouse Kinetics — Activate Your Account',
          body: `Hello ${result.employee.fullName},\n\nYou have been invited to Warehouse Kinetics WMS.\n\nClick this link to set your password and activate your account:\n${inviteUrl}`,
          payload: {
            userId: result.employee.id,
            inviteUrl,
            html: `<div style="font-family:sans-serif;line-height:1.6;color:#1e293b"><h3>Welcome to Warehouse Kinetics</h3><p>Hello ${result.employee.fullName},</p><p>Your employee account has been created. Click the button below to set your password and activate your account:</p><p style="margin:20px 0"><a href="${inviteUrl}" style="background:#2563eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">Activate Account</a></p></div>`,
          },
        });
      } else if (result.issuedTemporaryPassword) {
        const loginUrl = `${getAppOrigin()}/login`;
        await notifications.dispatchNotification({
          idempotencyKey: `users:temp-pwd:${result.employee.id}:${Date.now()}`,
          eventType: 'auth.employee_temp_password',
          channels: ['email'],
          recipientUserId: result.employee.id,
          recipientAddress: result.employee.email,
          subject: 'Warehouse Kinetics — Your Employee Account Credentials',
          body: `Hello ${result.employee.fullName},\n\nYour Warehouse Kinetics WMS account has been created.\n\nLogin URL: ${loginUrl}\nEmail: ${result.employee.email}\nTemporary Password: ${result.issuedTemporaryPassword}\n\nYou will be asked to change your password on first sign-in.`,
          payload: { userId: result.employee.id, loginUrl },
        });
      }
    } catch {
      // Non-blocking email dispatch
    }

    return result;
  }

  public async updateEmployee(
    principal: RequestPrincipal,
    userId: string,
    input: UpdateEmployee,
  ): Promise<EmployeeRecord> {
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const before = await this.repo.findEmployeeById(tx, userId);
      if (!before) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Employee not found.',
        });
      }
      this.assertEmployeeReadable(principal, before);

      const nextRoles = input.roles ?? (before.roles as InternalRole[]);
      const nextGlobal = input.hasGlobalWarehouseAccess ?? before.hasGlobalWarehouseAccess;
      const nextWarehouses = input.warehouseIds ?? before.warehouseIds;
      this.assertRoleAssignmentAllowed(principal, nextRoles, nextGlobal, nextWarehouses);

      if (userId === principal.userId && input.isActive === false) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'You cannot deactivate your own account.',
        });
      }

      await tx.query(
        `UPDATE users
         SET full_name = COALESCE($2, full_name),
             employee_id = CASE WHEN $3::boolean THEN $4 ELSE employee_id END,
             department = CASE WHEN $5::boolean THEN $6 ELSE department END,
             has_global_warehouse_access = $7,
             is_active = COALESCE($8, is_active),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [
          userId,
          input.fullName ?? null,
          input.employeeId !== undefined,
          input.employeeId ?? null,
          input.department !== undefined,
          input.department ?? null,
          nextGlobal,
          input.isActive ?? null,
        ],
      );

      if (input.roles !== undefined) {
        await tx.query(`DELETE FROM user_roles WHERE user_id = $1`, [userId]);
        for (const role of new Set(input.roles)) {
          await tx.query(
            `INSERT INTO user_roles (user_id, role, assigned_by) VALUES ($1, $2, $3)`,
            [userId, role, principal.userId],
          );
        }
      }

      if (input.warehouseIds !== undefined) {
        await tx.query(`DELETE FROM user_warehouse_scopes WHERE user_id = $1`, [userId]);
        for (const whId of new Set(input.warehouseIds)) {
          await tx.query(
            `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2)`,
            [userId, whId],
          );
        }
      }

      if (input.isActive === false) {
        await tx.query(
          `UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
      }

      const after = (await this.repo.findEmployeeById(tx, userId))!;
      await this.repo.insertAuditLog(tx, {
        actorId: principal.userId,
        action: 'employee_updated',
        entityId: userId,
        warehouseId: after.warehouseIds[0] ?? null,
        beforeState: { roles: before.roles, warehouseIds: before.warehouseIds, isActive: before.isActive },
        afterState: { roles: after.roles, warehouseIds: after.warehouseIds, isActive: after.isActive },
      });

      return after;
    });
  }

  public async setEmployeeStatus(
    principal: RequestPrincipal,
    userId: string,
    isActive: boolean,
    reason?: string,
  ): Promise<EmployeeRecord> {
    if (userId === principal.userId && !isActive) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'You cannot deactivate your own account.',
      });
    }
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const before = await this.repo.findEmployeeById(tx, userId);
      if (!before) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Employee not found.' });
      }
      this.assertEmployeeManageable(principal, before);

      await tx.query(
        `UPDATE users SET is_active = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [userId, isActive],
      );
      if (!isActive) {
        await tx.query(
          `UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
        await tx.query(
          `UPDATE auth_tokens SET used_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND used_at IS NULL`,
          [userId],
        );
      }

      const after = (await this.repo.findEmployeeById(tx, userId))!;
      await this.repo.insertAuditLog(tx, {
        actorId: principal.userId,
        action: isActive ? 'employee_activated' : 'employee_deactivated',
        entityId: userId,
        beforeState: { isActive: before.isActive },
        afterState: { isActive: after.isActive, reason: reason ?? null },
      });
      return after;
    });
  }

  public async resendInvite(
    principal: RequestPrincipal,
    userId: string,
  ): Promise<{ userId: string; email: string; expiresAt: string; issuedInviteToken: string }> {
    const pool = this.requirePool();
    const result = await withTransaction(pool, async (tx) => {
      const employee = await this.repo.findEmployeeById(tx, userId);
      if (!employee) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Employee not found.' });
      }
      this.assertEmployeeManageable(principal, employee);
      if (!employee.isActive) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Cannot send an invitation to a deactivated employee.',
        });
      }

      const { rawToken, expiresAt } = await this.authService.issueInviteToken(tx, userId, principal.userId);
      await tx.query(
        `UPDATE users SET invited_at = CURRENT_TIMESTAMP, invited_by = $2 WHERE id = $1`,
        [userId, principal.userId],
      );
      await this.repo.insertAuditLog(tx, {
        actorId: principal.userId,
        action: 'employee_invite_resent',
        entityId: userId,
        afterState: { expiresAt },
      });

      return { userId, email: employee.email, fullName: employee.fullName, expiresAt, issuedInviteToken: rawToken };
    });

    try {
      const inviteUrl = `${getAppOrigin()}/accept-invite?token=${encodeURIComponent(result.issuedInviteToken)}`;
      const notifications = new NotificationsService(pool);
      await notifications.dispatchNotification({
        idempotencyKey: `users:invite-resend:${result.userId}:${Date.now()}`,
        eventType: 'auth.employee_invite',
        channels: ['email'],
        recipientUserId: result.userId,
        recipientAddress: result.email,
        subject: 'Warehouse Kinetics — Activate Your Account',
        body: `Hello ${result.fullName},\n\nClick this link to set your password and activate your Warehouse Kinetics WMS account:\n${inviteUrl}`,
        payload: {
          userId: result.userId,
          inviteUrl,
          html: `<div style="font-family:sans-serif;line-height:1.6;color:#1e293b"><h3>Activate Your Account</h3><p>Hello ${result.fullName},</p><p>Click the button below to set your password and activate your Warehouse Kinetics WMS account:</p><p style="margin:20px 0"><a href="${inviteUrl}" style="background:#2563eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">Activate Account</a></p></div>`,
        },
      });
    } catch {
      // Non-blocking email dispatch
    }

    return {
      userId: result.userId,
      email: result.email,
      expiresAt: result.expiresAt,
      issuedInviteToken: result.issuedInviteToken,
    };
  }

  public async issueTemporaryPassword(
    principal: RequestPrincipal,
    userId: string,
  ): Promise<{ userId: string; email: string; tempPasswordExpiresAt: string; issuedTemporaryPassword: string }> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const employee = await this.repo.findEmployeeById(tx, userId);
      if (!employee) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Employee not found.' });
      }
      this.assertEmployeeManageable(principal, employee);

      const rawTempPassword = `Tmp-${randomBytes(6).toString('base64url')}!9`;
      const passwordHash = await hashPassword(rawTempPassword);
      const tempExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 60 * 60 * 1000).toISOString();

      await tx.query(
        `UPDATE users
         SET password_hash = $2,
             must_change_password = true,
             temp_password_expires_at = $3::timestamptz,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [userId, passwordHash, tempExpiresAt],
      );
      await tx.query(
        `INSERT INTO password_history (id, user_id, password_hash) VALUES ($1, $2, $3)`,
        [randomUUID(), userId, passwordHash],
      );
      await tx.query(
        `UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
      await this.repo.insertAuditLog(tx, {
        actorId: principal.userId,
        action: 'employee_temp_password_issued',
        entityId: userId,
        afterState: { tempPasswordExpiresAt: tempExpiresAt },
      });

      return {
        userId,
        email: employee.email,
        tempPasswordExpiresAt: tempExpiresAt,
        issuedTemporaryPassword: rawTempPassword,
      };
    });
  }
}
