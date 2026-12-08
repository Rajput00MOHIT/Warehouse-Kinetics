import { randomUUID } from 'node:crypto';
import {
  LABOUR_EXECUTE_ROLES,
  LABOUR_MANAGE_ROLES,
  LABOUR_READ_ROLES,
  type AssignShiftWorkerInput,
  type ClockActionInput,
  type CreateShiftScheduleInput,
  type LabourActivity,
  type LabourSummary,
  type ListSchedulesQuery,
  type ListWorkforceQuery,
  type LogLabourActivityInput,
  type Role,
  type ShiftAssignment,
  type ShiftSchedule,
  type UpdateAttendanceInput,
  type UpsertWorkforceProfileInput,
  type WorkforceProfile,
} from '@ops/contracts';
import { AppError } from '../../utils/errors.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { type DbPool } from '../../db/connection.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { LabourRepository } from './labour.repository.js';
import { computeShiftWindowUtc } from './shift-time.utils.js';

function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) return;
  if (principal.warehouseIds.length === 0 || !principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: `User does not have access to warehouse ${warehouseId}.`,
    });
  }
}

function assertHasRole(principal: RequestPrincipal, allowedRoles: readonly Role[]): void {
  const match = principal.roles.some((r) => allowedRoles.includes(r as Role));
  if (!match) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'User does not have permission to perform this action.',
    });
  }
}

export class LabourService {
  private repo = new LabourRepository();

  constructor(private pool: DbPool) {}

  // 1. Workforce Profile Operations
  async listWorkforce(
    principal: RequestPrincipal,
    query: ListWorkforceQuery,
  ): Promise<{ items: WorkforceProfile[]; total: number }> {
    assertHasRole(principal, LABOUR_READ_ROLES);
    if (query.warehouseId) {
      assertWarehouseScope(principal, query.warehouseId);
    }
    return this.repo.listWorkforce(
      this.pool,
      query.warehouseId,
      query.search,
      query.status,
      query.role,
      query.page,
      query.pageSize,
    );
  }

  async getWorkforceProfile(principal: RequestPrincipal, userId: string): Promise<WorkforceProfile> {
    assertHasRole(principal, LABOUR_READ_ROLES);
    const profile = await this.repo.findWorkforceProfile(this.pool, userId);
    if (!profile) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Workforce profile / user not found.',
      });
    }
    return profile;
  }

  async upsertWorkforceProfile(
    principal: RequestPrincipal,
    userId: string,
    input: UpsertWorkforceProfileInput,
    actor: AuditActorContext,
  ): Promise<WorkforceProfile> {
    assertHasRole(principal, LABOUR_MANAGE_ROLES);

    // Verify user exists
    const userRes = await this.pool.query('SELECT id FROM users WHERE id = $1', [userId]);
    if (!userRes.rows[0]) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'User not found in system.',
      });
    }

    const updated = await this.repo.upsertWorkforceProfile(this.pool, userId, input);

    // Record audit log
    if (principal.warehouseIds.length > 0) {
      await this.pool.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id, new_value)
         VALUES ($1, 'workforce_profile', $2, $3, 'workforce_profile_updated', $4, $5, $6, $7::jsonb)`,
        [
          randomUUID(),
          userId,
          principal.warehouseIds[0],
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify({ primaryRole: input.primaryRole, status: input.status, skills: input.skills }),
        ],
      ).catch(() => {});
    }

    return updated;
  }

  // 2. Shift Scheduling Operations
  async listShiftSchedules(
    principal: RequestPrincipal,
    query: ListSchedulesQuery,
  ): Promise<{ items: ShiftSchedule[]; total: number }> {
    assertHasRole(principal, LABOUR_READ_ROLES);
    if (query.warehouseId) {
      assertWarehouseScope(principal, query.warehouseId);
    }
    return this.repo.listShiftSchedules(
      this.pool,
      query.warehouseId,
      query.date,
      query.status,
      query.page,
      query.pageSize,
    );
  }

  async getShiftSchedule(principal: RequestPrincipal, scheduleId: string): Promise<ShiftSchedule> {
    assertHasRole(principal, LABOUR_READ_ROLES);
    const schedule = await this.repo.findShiftScheduleById(this.pool, scheduleId);
    if (!schedule) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Shift schedule not found.',
      });
    }
    assertWarehouseScope(principal, schedule.warehouseId);
    return schedule;
  }

  async createShiftSchedule(
    principal: RequestPrincipal,
    input: CreateShiftScheduleInput,
    actor: AuditActorContext,
  ): Promise<ShiftSchedule> {
    assertHasRole(principal, LABOUR_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const id = randomUUID();
    const timezone = await this.repo.getWarehouseTimezone(this.pool, input.warehouseId);
    const windowMeta = computeShiftWindowUtc(
      input.scheduleDate,
      input.startTime,
      input.endTime,
      timezone,
    );
    const schedule = await this.repo.createShiftSchedule(this.pool, id, input, actor.actorId, windowMeta);

    await this.pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id, new_value)
       VALUES ($1, 'shift_schedule', $2, $3, 'shift_schedule_created', $4, $5, $6, $7::jsonb)`,
      [
        randomUUID(),
        id,
        input.warehouseId,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({ shiftName: input.shiftName, scheduleDate: input.scheduleDate }),
      ],
    ).catch(() => {});

    return schedule;
  }

  async startShiftSchedule(
    principal: RequestPrincipal,
    scheduleId: string,
    _actor: AuditActorContext,
  ): Promise<ShiftSchedule> {
    assertHasRole(principal, LABOUR_MANAGE_ROLES);
    const schedule = await this.getShiftSchedule(principal, scheduleId);

    if (schedule.status === 'in_progress') return schedule;
    if (schedule.status === 'completed' || schedule.status === 'cancelled') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot start shift in ${schedule.status} status.`,
      });
    }

    const updated = await this.repo.updateShiftScheduleStatus(
      this.pool,
      scheduleId,
      'in_progress',
      new Date(),
      null,
    );
    return updated!;
  }

  async completeShiftSchedule(
    principal: RequestPrincipal,
    scheduleId: string,
    _actor: AuditActorContext,
  ): Promise<ShiftSchedule> {
    assertHasRole(principal, LABOUR_MANAGE_ROLES);
    const schedule = await this.getShiftSchedule(principal, scheduleId);

    if (schedule.status === 'completed') return schedule;
    if (schedule.status === 'cancelled') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot complete a cancelled shift schedule.',
      });
    }

    const updated = await this.repo.updateShiftScheduleStatus(
      this.pool,
      scheduleId,
      'completed',
      null,
      new Date(),
    );
    return updated!;
  }

  async cancelShiftSchedule(
    principal: RequestPrincipal,
    scheduleId: string,
    _actor: AuditActorContext,
  ): Promise<ShiftSchedule> {
    assertHasRole(principal, LABOUR_MANAGE_ROLES);
    const schedule = await this.getShiftSchedule(principal, scheduleId);

    if (schedule.status === 'completed') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot cancel an already completed shift schedule.',
      });
    }

    const updated = await this.repo.updateShiftScheduleStatus(
      this.pool,
      scheduleId,
      'cancelled',
      null,
      null,
    );
    return updated!;
  }

  // 3. Shift Worker Allocation & Attendance
  async assignWorkerToShift(
    principal: RequestPrincipal,
    scheduleId: string,
    input: AssignShiftWorkerInput,
    actor: AuditActorContext,
  ): Promise<ShiftAssignment> {
    assertHasRole(principal, LABOUR_MANAGE_ROLES);
    const schedule = await this.getShiftSchedule(principal, scheduleId);

    const existing = await this.repo.findShiftAssignment(this.pool, scheduleId, input.userId);
    if (existing) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Worker is already assigned to this shift.',
      });
    }

    const id = randomUUID();
    const assignment = await this.repo.assignWorkerToShift(
      this.pool,
      id,
      scheduleId,
      schedule.warehouseId,
      input,
      actor.actorId,
    );

    return assignment;
  }

  async removeWorkerFromShift(
    principal: RequestPrincipal,
    scheduleId: string,
    userId: string,
  ): Promise<void> {
    assertHasRole(principal, LABOUR_MANAGE_ROLES);
    await this.getShiftSchedule(principal, scheduleId);

    const assignment = await this.repo.findShiftAssignment(this.pool, scheduleId, userId);
    if (!assignment) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Worker is not assigned to this shift.',
      });
    }

    if (assignment.attendanceStatus === 'checked_in' || assignment.attendanceStatus === 'on_break') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot remove worker who is currently clocked in. Clock out worker first.',
      });
    }

    await this.repo.removeWorkerFromShift(this.pool, scheduleId, userId);
  }

  async recordClockAction(
    principal: RequestPrincipal,
    assignmentId: string,
    input: ClockActionInput,
    _actor: AuditActorContext,
  ): Promise<ShiftAssignment> {
    assertHasRole(principal, LABOUR_EXECUTE_ROLES);

    const assignment = await this.repo.findShiftAssignmentById(this.pool, assignmentId);
    if (!assignment) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Shift assignment not found.',
      });
    }
    assertWarehouseScope(principal, assignment.warehouseId);

    // If caller is an operator (not manager/admin/supervisor), they can only clock for themselves
    const isManager = principal.roles.some((r: Role) => (LABOUR_MANAGE_ROLES as readonly string[]).includes(r));
    if (!isManager && assignment.userId !== principal.userId) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Operators can only record attendance for their own assignments.',
      });
    }

    const now = new Date();

    if (input.action === 'clock_in') {
      if (assignment.attendanceStatus === 'checked_in') return assignment;
      if (assignment.attendanceStatus === 'checked_out') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Worker has already checked out for this shift.',
        });
      }

      return this.repo.updateAssignmentAttendance(
        this.pool,
        assignmentId,
        'checked_in',
        now,
        undefined,
        undefined,
        undefined,
        input.notes,
      );
    }

    if (input.action === 'start_break') {
      if (assignment.attendanceStatus !== 'checked_in') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Worker must be clocked in to start break.',
        });
      }
      return this.repo.updateAssignmentAttendance(
        this.pool,
        assignmentId,
        'on_break',
        undefined,
        undefined,
        undefined,
        undefined,
        input.notes,
      );
    }

    if (input.action === 'end_break') {
      if (assignment.attendanceStatus !== 'on_break') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Worker is not currently on break.',
        });
      }
      return this.repo.updateAssignmentAttendance(
        this.pool,
        assignmentId,
        'checked_in',
        undefined,
        undefined,
        undefined,
        undefined,
        input.notes,
      );
    }

    if (input.action === 'clock_out') {
      if (assignment.attendanceStatus !== 'checked_in' && assignment.attendanceStatus !== 'on_break') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Worker must be clocked in or on break to clock out.',
        });
      }

      const clockInTime = assignment.clockInAt ? new Date(assignment.clockInAt) : now;
      const totalElapsedMinutes = Math.max(0, Math.round((now.getTime() - clockInTime.getTime()) / 60000));
      const workedMinutes = Math.max(0, totalElapsedMinutes - (assignment.breakMinutes || 0));

      return this.repo.updateAssignmentAttendance(
        this.pool,
        assignmentId,
        'checked_out',
        undefined,
        now,
        undefined,
        workedMinutes,
        input.handoverNotes ?? input.notes,
      );
    }

    throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Unknown clock action.' });
  }

  async updateAttendance(
    principal: RequestPrincipal,
    assignmentId: string,
    input: UpdateAttendanceInput,
    _actor: AuditActorContext,
  ): Promise<ShiftAssignment> {
    assertHasRole(principal, LABOUR_MANAGE_ROLES);
    const assignment = await this.repo.findShiftAssignmentById(this.pool, assignmentId);
    if (!assignment) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Shift assignment not found.',
      });
    }
    assertWarehouseScope(principal, assignment.warehouseId);

    const status = (input.status || input.attendanceStatus)!;
    const notes = input.handoverNotes ?? input.notes;

    return this.repo.updateAssignmentAttendance(
      this.pool,
      assignmentId,
      status,
      undefined,
      undefined,
      input.breakMinutes,
      undefined,
      notes,
    );
  }

  // 4. Labour Activity & Productivity Operations
  async logLabourActivity(
    principal: RequestPrincipal,
    input: LogLabourActivityInput,
  ): Promise<LabourActivity> {
    assertHasRole(principal, LABOUR_EXECUTE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const id = randomUUID();
    return this.repo.logLabourActivity(this.pool, id, principal.userId, input);
  }

  async listLabourActivities(
    principal: RequestPrincipal,
    warehouseId: string,
    userId?: string,
  ): Promise<LabourActivity[]> {
    assertHasRole(principal, LABOUR_READ_ROLES);
    assertWarehouseScope(principal, warehouseId);
    return this.repo.listLabourActivities(this.pool, warehouseId, userId);
  }

  // 5. Summary / KPIs
  async getLabourSummary(
    principal: RequestPrincipal,
    warehouseId?: string,
  ): Promise<LabourSummary> {
    assertHasRole(principal, LABOUR_READ_ROLES);
    if (warehouseId) {
      assertWarehouseScope(principal, warehouseId);
    }
    return this.repo.getLabourSummary(this.pool, warehouseId);
  }
}
