import type {
  AssignShiftWorkerInput,
  CreateShiftScheduleInput,
  EmploymentType,
  LabourActivity,
  LabourActivityType,
  LabourSummary,
  LogLabourActivityInput,
  ShiftAssignment,
  ShiftAttendanceStatus,
  ShiftSchedule,
  ShiftScheduleStatus,
  UpsertWorkforceProfileInput,
  WorkforceProfile,
  WorkforceStatus,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface WorkforceDbRow {
  user_id: string;
  full_name: string;
  email: string;
  has_global_warehouse_access: boolean;
  roles: string[];
  warehouse_ids: string[];
  badge_number: string | null;
  phone_number: string | null;
  primary_role: string | null;
  skills: string[] | null;
  employment_type: string | null;
  status: string | null;
  hourly_rate: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface ShiftScheduleDbRow {
  id: string;
  warehouse_id: string;
  warehouse_code?: string;
  shift_name: string;
  schedule_date: string;
  schedule_day?: string | null;
  timezone?: string | null;
  start_time: string;
  end_time: string;
  is_overnight?: boolean | null;
  duration_minutes?: number | null;
  planned_start_at?: Date | null;
  planned_end_at?: Date | null;
  supervisor_id: string | null;
  supervisor_name?: string | null;
  status: ShiftScheduleStatus;
  target_headcount: number;
  actual_headcount: number;
  started_at: Date | null;
  completed_at: Date | null;
  notes: string | null;
  version: number;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

export interface ShiftAssignmentDbRow {
  id: string;
  shift_schedule_id: string;
  warehouse_id: string;
  user_id: string;
  worker_name?: string;
  worker_email?: string;
  assigned_role: string;
  assigned_zone_id: string | null;
  assigned_zone_code?: string | null;
  attendance_status: ShiftAttendanceStatus;
  clock_in_at: Date | null;
  clock_out_at: Date | null;
  break_minutes: number;
  worked_minutes: number | null;
  handover_notes: string | null;
  version: number;
  assigned_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface LabourActivityDbRow {
  id: string;
  shift_assignment_id: string | null;
  warehouse_id: string;
  user_id: string;
  worker_name?: string;
  activity_type: LabourActivityType;
  reference_entity_type: string | null;
  reference_entity_id: string | null;
  units_processed: number;
  started_at: Date;
  completed_at: Date | null;
  duration_minutes: number | null;
  notes: string | null;
  created_at: Date;
}

export function mapWorkforceRow(row: WorkforceDbRow): WorkforceProfile {
  return {
    userId: row.user_id,
    fullName: row.full_name,
    email: row.email,
    roles: row.roles || [],
    warehouseIds: row.warehouse_ids || [],
    hasGlobalAccess: row.has_global_warehouse_access,
    badgeNumber: row.badge_number,
    phoneNumber: row.phone_number,
    primaryRole: row.primary_role || (row.roles && row.roles[0]) || 'operator',
    skills: Array.isArray(row.skills) ? row.skills : [],
    employmentType: (row.employment_type as EmploymentType) || 'full_time',
    status: (row.status as WorkforceStatus) || 'active',
    hourlyRate: row.hourly_rate ? Number(row.hourly_rate) : null,
    emergencyContactName: row.emergency_contact_name,
    emergencyContactPhone: row.emergency_contact_phone,
    notes: row.notes,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function mapShiftScheduleRow(row: ShiftScheduleDbRow, assignments?: ShiftAssignment[]): ShiftSchedule {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    shiftName: row.shift_name,
    scheduleDate: typeof row.schedule_date === 'string' ? row.schedule_date.substring(0, 10) : new Date(row.schedule_date).toISOString().substring(0, 10),
    scheduleDay: row.schedule_day ?? undefined,
    timezone: row.timezone ?? undefined,
    startTime: row.start_time,
    endTime: row.end_time,
    isOvernight: row.is_overnight ?? (row.end_time < row.start_time),
    durationMinutes: row.duration_minutes ?? undefined,
    plannedStartAt: row.planned_start_at ? row.planned_start_at.toISOString() : null,
    plannedEndAt: row.planned_end_at ? row.planned_end_at.toISOString() : null,
    supervisorId: row.supervisor_id,
    supervisorName: row.supervisor_name,
    status: row.status,
    targetHeadcount: row.target_headcount,
    actualHeadcount: row.actual_headcount,
    startedAt: row.started_at ? row.started_at.toISOString() : null,
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
    notes: row.notes,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    assignments,
  };
}

export function mapShiftAssignmentRow(row: ShiftAssignmentDbRow): ShiftAssignment {
  return {
    id: row.id,
    shiftScheduleId: row.shift_schedule_id,
    warehouseId: row.warehouse_id,
    userId: row.user_id,
    workerName: row.worker_name,
    workerEmail: row.worker_email,
    assignedRole: row.assigned_role,
    assignedZoneId: row.assigned_zone_id,
    assignedZoneCode: row.assigned_zone_code,
    attendanceStatus: row.attendance_status,
    clockInAt: row.clock_in_at ? row.clock_in_at.toISOString() : null,
    clockOutAt: row.clock_out_at ? row.clock_out_at.toISOString() : null,
    breakMinutes: row.break_minutes,
    workedMinutes: row.worked_minutes,
    handoverNotes: row.handover_notes,
    version: row.version,
    assignedBy: row.assigned_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function mapLabourActivityRow(row: LabourActivityDbRow): LabourActivity {
  return {
    id: row.id,
    shiftAssignmentId: row.shift_assignment_id,
    warehouseId: row.warehouse_id,
    userId: row.user_id,
    workerName: row.worker_name,
    activityType: row.activity_type,
    referenceEntityType: row.reference_entity_type,
    referenceEntityId: row.reference_entity_id,
    unitsProcessed: row.units_processed,
    startedAt: row.started_at.toISOString(),
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
    durationMinutes: row.duration_minutes,
    notes: row.notes,
    createdAt: row.created_at.toISOString(),
  };
}

export class LabourRepository {
  async listWorkforce(
    db: SqlQueryable,
    warehouseId?: string,
    search?: string,
    status?: string,
    role?: string,
    page = 1,
    pageSize = 25,
  ): Promise<{ items: WorkforceProfile[]; total: number }> {
    const conditions: string[] = ['u.is_active = true'];
    const params: unknown[] = [];

    if (warehouseId) {
      params.push(warehouseId);
      conditions.push(`(
        u.has_global_warehouse_access = true
        OR EXISTS (
          SELECT 1 FROM user_warehouse_scopes uws
          WHERE uws.user_id = u.id AND uws.warehouse_id = $${params.length}
        )
      )`);
    }

    if (status) {
      params.push(status);
      conditions.push(`COALESCE(wp.status, 'active') = $${params.length}`);
    }

    if (role) {
      params.push(role);
      conditions.push(`EXISTS (
        SELECT 1 FROM user_roles ur2
        WHERE ur2.user_id = u.id AND ur2.role = $${params.length}
      )`);
    }

    if (search) {
      params.push(`%${search.trim().toLowerCase()}%`);
      const pIdx = params.length;
      conditions.push(`(
        LOWER(u.full_name) LIKE $${pIdx}
        OR LOWER(u.email) LIKE $${pIdx}
        OR LOWER(COALESCE(wp.badge_number, '')) LIKE $${pIdx}
      )`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `
      SELECT COUNT(DISTINCT u.id) AS total
      FROM users u
      LEFT JOIN workforce_profiles wp ON wp.user_id = u.id
      ${whereClause}
    `;
    const countRes = await db.query<{ total: string }>(countSql, params);
    const total = parseInt(countRes.rows[0]?.total || '0', 10);

    const offset = (page - 1) * pageSize;
    params.push(pageSize, offset);

    const sql = `
      SELECT
        u.id AS user_id,
        u.full_name,
        u.email,
        u.has_global_warehouse_access,
        COALESCE(
          (SELECT array_agg(ur.role ORDER BY ur.role) FROM user_roles ur WHERE ur.user_id = u.id),
          '{}'
        ) AS roles,
        COALESCE(
          (SELECT array_agg(uws.warehouse_id) FROM user_warehouse_scopes uws WHERE uws.user_id = u.id),
          '{}'
        ) AS warehouse_ids,
        wp.badge_number,
        wp.phone_number,
        wp.primary_role,
        wp.skills,
        wp.employment_type,
        wp.status,
        wp.hourly_rate,
        wp.emergency_contact_name,
        wp.emergency_contact_phone,
        wp.notes,
        COALESCE(wp.created_at, u.created_at) AS created_at,
        COALESCE(wp.updated_at, u.updated_at) AS updated_at
      FROM users u
      LEFT JOIN workforce_profiles wp ON wp.user_id = u.id
      ${whereClause}
      ORDER BY u.full_name ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;

    const res = await db.query<WorkforceDbRow>(sql, params);
    return {
      items: res.rows.map(mapWorkforceRow),
      total,
    };
  }

  async findWorkforceProfile(db: SqlQueryable, userId: string): Promise<WorkforceProfile | null> {
    const sql = `
      SELECT
        u.id AS user_id,
        u.full_name,
        u.email,
        u.has_global_warehouse_access,
        COALESCE(
          (SELECT array_agg(ur.role ORDER BY ur.role) FROM user_roles ur WHERE ur.user_id = u.id),
          '{}'
        ) AS roles,
        COALESCE(
          (SELECT array_agg(uws.warehouse_id) FROM user_warehouse_scopes uws WHERE uws.user_id = u.id),
          '{}'
        ) AS warehouse_ids,
        wp.badge_number,
        wp.phone_number,
        wp.primary_role,
        wp.skills,
        wp.employment_type,
        wp.status,
        wp.hourly_rate,
        wp.emergency_contact_name,
        wp.emergency_contact_phone,
        wp.notes,
        COALESCE(wp.created_at, u.created_at) AS created_at,
        COALESCE(wp.updated_at, u.updated_at) AS updated_at
      FROM users u
      LEFT JOIN workforce_profiles wp ON wp.user_id = u.id
      WHERE u.id = $1
    `;
    const res = await db.query<WorkforceDbRow>(sql, [userId]);
    return res.rows[0] ? mapWorkforceRow(res.rows[0]) : null;
  }

  async upsertWorkforceProfile(
    db: SqlQueryable,
    userId: string,
    input: UpsertWorkforceProfileInput,
  ): Promise<WorkforceProfile> {
    const sql = `
      INSERT INTO workforce_profiles (
        user_id, badge_number, phone_number, primary_role, skills,
        employment_type, status, hourly_rate, emergency_contact_name,
        emergency_contact_phone, notes, updated_at
      )
      VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)
      ON CONFLICT (user_id) DO UPDATE SET
        badge_number = EXCLUDED.badge_number,
        phone_number = EXCLUDED.phone_number,
        primary_role = EXCLUDED.primary_role,
        skills = EXCLUDED.skills,
        employment_type = EXCLUDED.employment_type,
        status = EXCLUDED.status,
        hourly_rate = EXCLUDED.hourly_rate,
        emergency_contact_name = EXCLUDED.emergency_contact_name,
        emergency_contact_phone = EXCLUDED.emergency_contact_phone,
        notes = EXCLUDED.notes,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *
    `;

    await db.query(sql, [
      userId,
      input.badgeNumber || null,
      input.phoneNumber || null,
      input.primaryRole,
      JSON.stringify(input.skills || []),
      input.employmentType || 'full_time',
      input.status || 'active',
      input.hourlyRate !== undefined ? input.hourlyRate : null,
      input.emergencyContactName || null,
      input.emergencyContactPhone || null,
      input.notes || null,
    ]);

    const updated = await this.findWorkforceProfile(db, userId);
    return updated!;
  }

  async listShiftSchedules(
    db: SqlQueryable,
    warehouseId?: string,
    date?: string,
    status?: string,
    page = 1,
    pageSize = 25,
  ): Promise<{ items: ShiftSchedule[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (warehouseId) {
      params.push(warehouseId);
      conditions.push(`s.warehouse_id = $${params.length}`);
    }

    if (date) {
      params.push(date);
      conditions.push(`s.schedule_date = $${params.length}::date`);
    }

    if (status) {
      params.push(status);
      conditions.push(`s.status = $${params.length}`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `
      SELECT COUNT(*) AS total
      FROM shift_schedules s
      ${whereClause}
    `;
    const countRes = await db.query<{ total: string }>(countSql, params);
    const total = parseInt(countRes.rows[0]?.total || '0', 10);

    const offset = (page - 1) * pageSize;
    params.push(pageSize, offset);

    const sql = `
      SELECT
        s.*,
        w.code AS warehouse_code,
        u.full_name AS supervisor_name
      FROM shift_schedules s
      JOIN warehouses w ON w.id = s.warehouse_id
      LEFT JOIN users u ON u.id = s.supervisor_id
      ${whereClause}
      ORDER BY s.schedule_date DESC, s.start_time ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;

    const res = await db.query<ShiftScheduleDbRow>(sql, params);
    return {
      items: res.rows.map((r) => mapShiftScheduleRow(r)),
      total,
    };
  }

  async findShiftScheduleById(db: SqlQueryable, id: string): Promise<ShiftSchedule | null> {
    const sql = `
      SELECT
        s.*,
        w.code AS warehouse_code,
        u.full_name AS supervisor_name
      FROM shift_schedules s
      JOIN warehouses w ON w.id = s.warehouse_id
      LEFT JOIN users u ON u.id = s.supervisor_id
      WHERE s.id = $1
    `;
    const res = await db.query<ShiftScheduleDbRow>(sql, [id]);
    if (!res.rows[0]) return null;

    const assignments = await this.listShiftAssignments(db, id);
    return mapShiftScheduleRow(res.rows[0], assignments);
  }

  async getWarehouseTimezone(db: SqlQueryable, warehouseId: string): Promise<string> {
    const res = await db.query<{ timezone: string | null }>(
      `SELECT timezone FROM warehouses WHERE id = $1`,
      [warehouseId],
    );
    return res.rows[0]?.timezone || 'UTC';
  }

  async createShiftSchedule(
    db: SqlQueryable,
    id: string,
    input: CreateShiftScheduleInput,
    createdBy: string,
    windowMeta: {
      timezone: string;
      scheduleDay: string;
      isOvernight: boolean;
      durationMinutes: number;
      plannedStartAt: Date;
      plannedEndAt: Date;
    },
  ): Promise<ShiftSchedule> {
    const sql = `
      INSERT INTO shift_schedules (
        id, warehouse_id, shift_name, schedule_date, schedule_day, timezone,
        start_time, end_time, is_overnight, duration_minutes,
        planned_start_at, planned_end_at,
        supervisor_id, status, target_headcount, notes, created_by
      )
      VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'scheduled', $14, $15, $16)
      RETURNING *
    `;
    await db.query<ShiftScheduleDbRow>(sql, [
      id,
      input.warehouseId,
      input.shiftName.trim(),
      input.scheduleDate,
      windowMeta.scheduleDay,
      windowMeta.timezone,
      input.startTime,
      input.endTime,
      windowMeta.isOvernight,
      windowMeta.durationMinutes,
      windowMeta.plannedStartAt,
      windowMeta.plannedEndAt,
      input.supervisorId || null,
      input.targetHeadcount || 1,
      input.notes || null,
      createdBy,
    ]);
    return (await this.findShiftScheduleById(db, id))!;
  }

  async updateShiftScheduleStatus(
    db: SqlQueryable,
    id: string,
    status: ShiftScheduleStatus,
    startedAt?: Date | null,
    completedAt?: Date | null,
  ): Promise<ShiftSchedule | null> {
    const sql = `
      UPDATE shift_schedules
      SET
        status = $2,
        started_at = COALESCE($3, started_at),
        completed_at = COALESCE($4, completed_at),
        version = version + 1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING *
    `;
    const res = await db.query<ShiftScheduleDbRow>(sql, [
      id,
      status,
      startedAt || null,
      completedAt || null,
    ]);
    return res.rows[0] ? mapShiftScheduleRow(res.rows[0]) : null;
  }

  async listShiftAssignments(db: SqlQueryable, scheduleId: string): Promise<ShiftAssignment[]> {
    const sql = `
      SELECT
        sa.*,
        u.full_name AS worker_name,
        u.email AS worker_email,
        z.code AS assigned_zone_code
      FROM shift_assignments sa
      JOIN users u ON u.id = sa.user_id
      LEFT JOIN zones z ON z.id = sa.assigned_zone_id
      WHERE sa.shift_schedule_id = $1
      ORDER BY sa.attendance_status ASC, u.full_name ASC
    `;
    const res = await db.query<ShiftAssignmentDbRow>(sql, [scheduleId]);
    return res.rows.map(mapShiftAssignmentRow);
  }

  async findShiftAssignment(
    db: SqlQueryable,
    scheduleId: string,
    userId: string,
  ): Promise<ShiftAssignment | null> {
    const sql = `
      SELECT
        sa.*,
        u.full_name AS worker_name,
        u.email AS worker_email,
        z.code AS assigned_zone_code
      FROM shift_assignments sa
      JOIN users u ON u.id = sa.user_id
      LEFT JOIN zones z ON z.id = sa.assigned_zone_id
      WHERE sa.shift_schedule_id = $1 AND sa.user_id = $2
    `;
    const res = await db.query<ShiftAssignmentDbRow>(sql, [scheduleId, userId]);
    return res.rows[0] ? mapShiftAssignmentRow(res.rows[0]) : null;
  }

  async findShiftAssignmentById(db: SqlQueryable, assignmentId: string): Promise<ShiftAssignment | null> {
    const sql = `
      SELECT
        sa.*,
        u.full_name AS worker_name,
        u.email AS worker_email,
        z.code AS assigned_zone_code
      FROM shift_assignments sa
      JOIN users u ON u.id = sa.user_id
      LEFT JOIN zones z ON z.id = sa.assigned_zone_id
      WHERE sa.id = $1
    `;
    const res = await db.query<ShiftAssignmentDbRow>(sql, [assignmentId]);
    return res.rows[0] ? mapShiftAssignmentRow(res.rows[0]) : null;
  }

  async assignWorkerToShift(
    db: SqlQueryable,
    id: string,
    scheduleId: string,
    warehouseId: string,
    input: AssignShiftWorkerInput,
    assignedBy: string,
  ): Promise<ShiftAssignment> {
    const sql = `
      INSERT INTO shift_assignments (
        id, shift_schedule_id, warehouse_id, user_id, assigned_role,
        assigned_zone_id, attendance_status, assigned_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'scheduled', $7)
      RETURNING *
    `;
    await db.query<ShiftAssignmentDbRow>(sql, [
      id,
      scheduleId,
      warehouseId,
      input.userId,
      input.assignedRole,
      input.assignedZoneId || null,
      assignedBy,
    ]);

    // Update actual_headcount on shift_schedules
    await db.query(
      `UPDATE shift_schedules
       SET actual_headcount = (
         SELECT COUNT(*) FROM shift_assignments WHERE shift_schedule_id = $1
       )
       WHERE id = $1`,
      [scheduleId],
    );

    return (await this.findShiftAssignmentById(db, id))!;
  }

  async removeWorkerFromShift(db: SqlQueryable, scheduleId: string, userId: string): Promise<void> {
    await db.query(
      `DELETE FROM shift_assignments WHERE shift_schedule_id = $1 AND user_id = $2`,
      [scheduleId, userId],
    );
    await db.query(
      `UPDATE shift_schedules
       SET actual_headcount = (
         SELECT COUNT(*) FROM shift_assignments WHERE shift_schedule_id = $1
       )
       WHERE id = $1`,
      [scheduleId],
    );
  }

  async updateAssignmentAttendance(
    db: SqlQueryable,
    assignmentId: string,
    status: ShiftAttendanceStatus,
    clockInAt?: Date | null,
    clockOutAt?: Date | null,
    breakMinutes?: number,
    workedMinutes?: number | null,
    handoverNotes?: string | null,
  ): Promise<ShiftAssignment> {
    const sql = `
      UPDATE shift_assignments
      SET
        attendance_status = $2,
        clock_in_at = COALESCE($3, clock_in_at),
        clock_out_at = COALESCE($4, clock_out_at),
        break_minutes = COALESCE($5, break_minutes),
        worked_minutes = COALESCE($6, worked_minutes),
        handover_notes = COALESCE($7, handover_notes),
        version = version + 1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING *
    `;
    await db.query(sql, [
      assignmentId,
      status,
      clockInAt !== undefined ? clockInAt : null,
      clockOutAt !== undefined ? clockOutAt : null,
      breakMinutes !== undefined ? breakMinutes : null,
      workedMinutes !== undefined ? workedMinutes : null,
      handoverNotes !== undefined ? handoverNotes : null,
    ]);
    return (await this.findShiftAssignmentById(db, assignmentId))!;
  }

  async logLabourActivity(
    db: SqlQueryable,
    id: string,
    userId: string,
    input: LogLabourActivityInput,
  ): Promise<LabourActivity> {
    const sql = `
      INSERT INTO labour_activities (
        id, shift_assignment_id, warehouse_id, user_id, activity_type,
        reference_entity_type, reference_entity_id, units_processed,
        duration_minutes, notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
    `;
    const res = await db.query<LabourActivityDbRow>(sql, [
      id,
      input.shiftAssignmentId || null,
      input.warehouseId,
      userId,
      input.activityType,
      input.referenceEntityType || null,
      input.referenceEntityId || null,
      input.unitsProcessed || 0,
      input.durationMinutes || null,
      input.notes || null,
    ]);
    return mapLabourActivityRow(res.rows[0]!);
  }

  async listLabourActivities(
    db: SqlQueryable,
    warehouseId: string,
    userId?: string,
    limit = 50,
  ): Promise<LabourActivity[]> {
    const conditions: string[] = ['la.warehouse_id = $1'];
    const params: unknown[] = [warehouseId];

    if (userId) {
      params.push(userId);
      conditions.push(`la.user_id = $${params.length}`);
    }

    params.push(limit);
    const sql = `
      SELECT
        la.*,
        u.full_name AS worker_name
      FROM labour_activities la
      JOIN users u ON u.id = la.user_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY la.started_at DESC
      LIMIT $${params.length}
    `;
    const res = await db.query<LabourActivityDbRow>(sql, params);
    return res.rows.map(mapLabourActivityRow);
  }

  async getLabourSummary(db: SqlQueryable, warehouseId?: string): Promise<LabourSummary> {
    const whFilterSched = warehouseId ? 'AND s.warehouse_id = $1' : '';
    const params = warehouseId ? [warehouseId] : [];

    const sql = `
      SELECT
        COALESCE((
          SELECT COUNT(sa.id)
          FROM shift_assignments sa
          JOIN shift_schedules s ON s.id = sa.shift_schedule_id
          JOIN warehouses w ON w.id = s.warehouse_id
          WHERE s.schedule_date = (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(NULLIF(w.timezone, ''), 'UTC'))::date
          ${whFilterSched}
        ), 0) AS total_scheduled,

        COALESCE((
          SELECT COUNT(sa.id)
          FROM shift_assignments sa
          JOIN shift_schedules s ON s.id = sa.shift_schedule_id
          JOIN warehouses w ON w.id = s.warehouse_id
          WHERE s.schedule_date = (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(NULLIF(w.timezone, ''), 'UTC'))::date
            AND sa.attendance_status = 'checked_in'
          ${whFilterSched}
        ), 0) AS active_clocked_in,

        COALESCE((
          SELECT COUNT(sa.id)
          FROM shift_assignments sa
          JOIN shift_schedules s ON s.id = sa.shift_schedule_id
          JOIN warehouses w ON w.id = s.warehouse_id
          WHERE s.schedule_date = (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(NULLIF(w.timezone, ''), 'UTC'))::date
            AND sa.attendance_status = 'on_break'
          ${whFilterSched}
        ), 0) AS on_break,

        COALESCE((
          SELECT COUNT(sa.id)
          FROM shift_assignments sa
          JOIN shift_schedules s ON s.id = sa.shift_schedule_id
          JOIN warehouses w ON w.id = s.warehouse_id
          WHERE s.schedule_date = (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(NULLIF(w.timezone, ''), 'UTC'))::date
            AND sa.attendance_status = 'checked_out'
          ${whFilterSched}
        ), 0) AS completed_shifts_today,

        COALESCE((
          SELECT SUM(COALESCE(sa.worked_minutes, 0)) / 60.0
          FROM shift_assignments sa
          JOIN shift_schedules s ON s.id = sa.shift_schedule_id
          JOIN warehouses w ON w.id = s.warehouse_id
          WHERE s.schedule_date = (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(NULLIF(w.timezone, ''), 'UTC'))::date
          ${whFilterSched}
        ), 0) AS total_hours_logged
    `;

    const res = await db.query<{
      total_scheduled: string;
      active_clocked_in: string;
      on_break: string;
      completed_shifts_today: string;
      total_hours_logged: string;
    }>(sql, params);

    const row = res.rows[0];
    return {
      totalScheduledWorkers: parseInt(row?.total_scheduled || '0', 10),
      activeClockedIn: parseInt(row?.active_clocked_in || '0', 10),
      onBreak: parseInt(row?.on_break || '0', 10),
      completedShiftsToday: parseInt(row?.completed_shifts_today || '0', 10),
      totalHoursLoggedToday: Math.round(parseFloat(row?.total_hours_logged || '0') * 10) / 10,
    };
  }
}
