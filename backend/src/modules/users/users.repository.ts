import { randomUUID } from 'node:crypto';
import type { EmployeeRecord, ListEmployeesQuery, Role } from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

interface EmployeeDbRow {
  id: string;
  email: string;
  full_name: string;
  employee_id: string | null;
  department: string | null;
  is_active: boolean;
  has_global_warehouse_access: boolean;
  must_change_password: boolean;
  temp_password_expires_at: Date | string | null;
  password_changed_at: Date | string | null;
  last_login_at: Date | string | null;
  invited_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export class UsersRepository {
  public async listEmployees(
    db: SqlQueryable,
    query: ListEmployeesQuery,
    scopedWarehouseIds: string[] | null,
  ): Promise<{ items: EmployeeRecord[]; total: number }> {
    const conditions: string[] = [
      `NOT EXISTS (SELECT 1 FROM user_roles ur_c WHERE ur_c.user_id = u.id AND ur_c.role = 'client_user')`,
    ];
    const params: unknown[] = [];

    if (query.search) {
      params.push(`%${query.search}%`);
      conditions.push(`(LOWER(u.email) LIKE LOWER($${params.length}) OR LOWER(u.full_name) LIKE LOWER($${params.length}) OR LOWER(COALESCE(u.employee_id, '')) LIKE LOWER($${params.length}) OR LOWER(COALESCE(u.department, '')) LIKE LOWER($${params.length}))`);
    }

    if (query.role) {
      params.push(query.role);
      conditions.push(`EXISTS (SELECT 1 FROM user_roles ur_f WHERE ur_f.user_id = u.id AND ur_f.role = $${params.length})`);
    }

    if (query.warehouseId) {
      params.push(query.warehouseId);
      conditions.push(`(u.has_global_warehouse_access = true OR EXISTS (SELECT 1 FROM user_warehouse_scopes uws_f WHERE uws_f.user_id = u.id AND uws_f.warehouse_id = $${params.length}))`);
    }

    if (query.isActive !== undefined) {
      params.push(query.isActive);
      conditions.push(`u.is_active = $${params.length}`);
    }

    if (scopedWarehouseIds !== null) {
      if (scopedWarehouseIds.length === 0) {
        return { items: [], total: 0 };
      }
      params.push(scopedWarehouseIds);
      conditions.push(`u.has_global_warehouse_access = false AND EXISTS (SELECT 1 FROM user_warehouse_scopes uws_s WHERE uws_s.user_id = u.id AND uws_s.warehouse_id = ANY($${params.length}::uuid[]))`);
    }

    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users u ${whereSql}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const offset = (query.page - 1) * query.pageSize;
    const listParams = [...params, query.pageSize, offset];
    const rowsRes = await db.query<EmployeeDbRow>(
      `SELECT u.id, u.email, u.full_name, u.employee_id, u.department, u.is_active,
              u.has_global_warehouse_access, u.must_change_password,
              u.temp_password_expires_at, u.password_changed_at,
              u.last_login_at, u.invited_at, u.created_at, u.updated_at
       FROM users u
       ${whereSql}
       ORDER BY u.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    const items = await Promise.all(rowsRes.rows.map((row) => this.hydrateEmployee(db, row)));
    return { items, total };
  }

  public async findEmployeeById(db: SqlQueryable, userId: string): Promise<EmployeeRecord | null> {
    const res = await db.query<EmployeeDbRow>(
      `SELECT u.id, u.email, u.full_name, u.employee_id, u.department, u.is_active,
              u.has_global_warehouse_access, u.must_change_password,
              u.temp_password_expires_at, u.password_changed_at,
              u.last_login_at, u.invited_at, u.created_at, u.updated_at
       FROM users u
       WHERE u.id = $1
         AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = 'client_user')`,
      [userId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return this.hydrateEmployee(db, row);
  }

  private async hydrateEmployee(db: SqlQueryable, row: EmployeeDbRow): Promise<EmployeeRecord> {
    const [rolesRes, whRes] = await Promise.all([
      db.query<{ role: Role }>(`SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role ASC`, [row.id]),
      db.query<{ warehouse_id: string }>(`SELECT warehouse_id FROM user_warehouse_scopes WHERE user_id = $1 ORDER BY warehouse_id ASC`, [row.id]),
    ]);
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      employeeId: row.employee_id,
      department: row.department,
      isActive: row.is_active,
      hasGlobalWarehouseAccess: row.has_global_warehouse_access,
      roles: rolesRes.rows.map((r) => r.role),
      warehouseIds: whRes.rows.map((w) => w.warehouse_id),
      mustChangePassword: Boolean(row.must_change_password),
      tempPasswordExpiresAt: toIso(row.temp_password_expires_at),
      passwordChangedAt: toIso(row.password_changed_at),
      lastLoginAt: toIso(row.last_login_at),
      invitedAt: toIso(row.invited_at),
      createdAt: toIso(row.created_at)!,
      updatedAt: toIso(row.updated_at)!,
    };
  }

  public async listEmployeeActivity(
    db: SqlQueryable,
    userId: string,
    limit = 20,
  ): Promise<Array<{ id: string; action: string; entityType: string; entityId: string; createdAt: string }>> {
    const res = await db.query<{
      id: string;
      action: string;
      entity_type: string;
      entity_id: string;
      created_at: Date | string;
    }>(
      `SELECT id, action, entity_type, entity_id, created_at
       FROM audit_logs
       WHERE actor_id = $1::text OR entity_id = $1::uuid
       ORDER BY created_at DESC
       LIMIT $2`,
      [userId, limit],
    );
    return res.rows.map((r) => ({
      id: r.id,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      createdAt: toIso(r.created_at)!,
    }));
  }

  public async insertAuditLog(
    db: SqlQueryable,
    params: {
      actorId: string;
      actorRole?: string;
      action: string;
      entityId: string;
      warehouseId?: string | null;
      beforeState?: unknown;
      afterState?: unknown;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO audit_logs (
         id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role,
         source_system, request_id, previous_value, new_value
       ) VALUES ($1, 'user', $2, $3, $4, $5, $6, 'web_api', $7, $8::jsonb, $9::jsonb)`,
      [
        randomUUID(),
        params.entityId,
        params.warehouseId ?? null,
        params.action,
        params.actorId,
        params.actorRole ?? 'warehouse_admin',
        randomUUID(),
        params.beforeState ? JSON.stringify(params.beforeState) : null,
        params.afterState ? JSON.stringify(params.afterState) : null,
      ],
    );
  }
}
