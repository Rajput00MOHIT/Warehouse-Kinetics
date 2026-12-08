import { randomUUID } from 'node:crypto';
import type { DbPool } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import type {
  AddWorkDependencyRequest,
  AssignWorkRequest,
  BlockWorkRequest,
  CancelWorkRequest,
  EligibleWorker,
  OverrideWorkPriorityRequest,
  SyncWorkResponse,
  WorkAssignmentHistory,
  WorkCategory,
  WorkItem,
  WorkItemStatus,
  WorkloadSuggestion,
  WorkPriority,
  WorkSummary,
} from '@ops/contracts';
import { WorkRepository } from './work.repository.js';
import { PHASE1_AND_PHASE2_ADAPTERS, type WorkSourceRecord } from './work.adapters.js';

const MAX_CONCURRENT_TASKS = 5;

const PRIORITY_BASE: Record<WorkPriority, number> = {
  emergency: 100,
  urgent: 75,
  high: 50,
  normal: 25,
  low: 10,
};

const CATEGORY_BONUS: Partial<Record<WorkCategory, number>> = {
  replenishment: 15,
  wave_picking: 15,
  damage_inspection: 10,
  picking: 10,
  packing: 8,
  putaway: 5,
};

export function computePriorityScore(params: {
  priority: WorkPriority;
  workCategory: WorkCategory;
  createdAt: Date;
  dueAt: Date | null;
  isBlocked: boolean;
}): { score: number; explanation: string } {
  const base = PRIORITY_BASE[params.priority];
  const catBonus = CATEGORY_BONUS[params.workCategory] ?? 0;
  const ageHours = Math.max(0, Math.floor((Date.now() - params.createdAt.getTime()) / 3600000));
  const ageBonus = Math.min(24, ageHours);

  let cutoffBonus = 0;
  if (params.dueAt) {
    const hoursLeft = (params.dueAt.getTime() - Date.now()) / 3600000;
    if (hoursLeft <= 2) cutoffBonus = 30;
    else if (hoursLeft <= 6) cutoffBonus = 15;
  }

  const depPenalty = params.isBlocked ? -40 : 0;
  const score = Math.max(1, base + catBonus + ageBonus + cutoffBonus + depPenalty);
  const explanation =
    `Base(${params.priority})=${base} + Category(${params.workCategory})=${catBonus} ` +
    `+ Age=${ageBonus} + Cutoff=${cutoffBonus}` +
    (depPenalty !== 0 ? ` + BlockedPenalty=${depPenalty}` : '') +
    ` => ${score}`;

  return { score, explanation };
}

export class WorkService {
  private readonly repo = new WorkRepository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is not configured.',
      });
    }
    return this.pool;
  }

  public async getSummary(principal: RequestPrincipal, warehouseId: string): Promise<WorkSummary> {
    assertWarehouseScope(principal, warehouseId);
    return this.repo.getSummary(this.requirePool(), warehouseId);
  }

  public async listWorkItems(
    principal: RequestPrincipal,
    filters: {
      warehouseId?: string | undefined;
      status?: string | undefined;
      workCategory?: string | undefined;
      assignedTo?: string | undefined;
      unassignedOnly?: boolean | undefined;
    },
  ): Promise<WorkItem[]> {
    const pool = this.requirePool();
    const scopedWarehouseId =
      filters.warehouseId ??
      (principal.warehouseIds.length === 1 ? principal.warehouseIds[0] : undefined);
    if (scopedWarehouseId) {
      assertWarehouseScope(principal, scopedWarehouseId);
    }
    return this.repo.listWorkItems(pool, {
      warehouseId: scopedWarehouseId,
      status: filters.status,
      workCategory: filters.workCategory,
      assignedTo: filters.assignedTo,
      unassignedOnly: filters.unassignedOnly,
    });
  }

  public async getMyQueue(
    principal: RequestPrincipal,
    filters: {
      warehouseId?: string | undefined;
      status?: string | undefined;
      includeEligible?: boolean | undefined;
    },
  ): Promise<WorkItem[]> {
    const pool = this.requirePool();
    const assigned = await this.listWorkItems(principal, {
      warehouseId: filters.warehouseId,
      status: filters.status,
      assignedTo: principal.userId,
    });

    const allowedWarehouses = principal.hasGlobalWarehouseAccess
      ? null
      : new Set(principal.warehouseIds);

    const filterScope = (items: WorkItem[]) =>
      allowedWarehouses
        ? items.filter((item) => allowedWarehouses.has(item.warehouseId))
        : items;

    const scopedAssigned = filterScope(assigned).filter(
      (item) => item.status !== 'completed' && item.status !== 'cancelled',
    );

    if (!filters.includeEligible) {
      return scopedAssigned;
    }

    let workerSkills = new Set<string>();
    try {
      const skillRes = await pool.query<{ skills: unknown; primary_role: string | null }>(
        `SELECT skills, primary_role FROM worker_profiles WHERE user_id = $1 LIMIT 1`,
        [principal.userId],
      );
      const row = skillRes.rows[0];
      if (row) {
        if (Array.isArray(row.skills)) {
          for (const s of row.skills) {
            if (typeof s === 'string') workerSkills.add(s);
          }
        }
        if (row.primary_role) workerSkills.add(row.primary_role);
      }
    } catch {
      // worker_profiles may not exist in minimal test DBs
    }

    const unassigned = await this.listWorkItems(principal, {
      warehouseId: filters.warehouseId,
      status: 'pending',
      unassignedOnly: true,
    });

    const seenIds = new Set(scopedAssigned.map((i) => i.id));
    const eligibleUnassigned = filterScope(unassigned).filter((item) => {
      if (seenIds.has(item.id)) return false;
      if (!item.requiredSkill) return true;
      if (workerSkills.size === 0) return true;
      return workerSkills.has(item.requiredSkill);
    });

    return [...scopedAssigned, ...eligibleUnassigned];
  }

  public async getWorkItemDetail(
    principal: RequestPrincipal,
    id: string,
  ): Promise<{ item: WorkItem; history: WorkAssignmentHistory[] }> {
    const pool = this.requirePool();
    const item = await this.repo.findById(pool, id);
    if (!item) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
    }
    assertWarehouseScope(principal, item.warehouseId);
    const history = await this.repo.listHistory(pool, id);
    return { item, history };
  }

  /**
   * Synchronizes operational tasks from authoritative modules (WH-05, WH-07, WH-REPLENISH,
   * WH-09, WMS-WAVE01, WH-10, WMS-DAMAGE01) without duplicating domain records.
   */
  public async syncWorkItems(
    principal: RequestPrincipal,
    warehouseId: string,
    actor: AuditActorContext,
  ): Promise<SyncWorkResponse> {
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();

    const sources: WorkSourceRecord[] = [];
    for (const adapter of PHASE1_AND_PHASE2_ADAPTERS) {
      const records = await adapter.fetchRecords(pool, warehouseId);
      sources.push(...records);
    }

    let createdCount = 0;
    let updatedCount = 0;
    const sourceToWorkId = new Map<string, { id: string; status: WorkItemStatus }>();

    for (const src of sources) {
      const mappedStatus = src.mappedStatus;
      const { score, explanation } = computePriorityScore({
        priority: src.priority,
        workCategory: src.workCategory,
        createdAt: src.createdAt,
        dueAt: src.dueAt,
        isBlocked: mappedStatus === 'blocked',
      });

      const existingRes = await pool.query<{
        id: string;
        status: WorkItemStatus;
        source_status_snapshot: string | null;
        priority_override_reason: string | null;
      }>(
        `SELECT id, status, source_status_snapshot, priority_override_reason
         FROM work_items
         WHERE source_entity_type = $1 AND source_entity_id = $2`,
        [src.sourceEntityType, src.sourceEntityId],
      );

      if (!existingRes.rows[0]) {
        const workId = randomUUID();
        const workNumber = `WRK-${Date.now().toString(36).toUpperCase()}-${workId.slice(0, 4).toUpperCase()}`;
        await pool.query(
          `INSERT INTO work_items (
             id, work_number, warehouse_id, client_id, work_category,
             source_module, source_entity_type, source_entity_id, source_reference,
             required_skill, priority, priority_score, priority_explanation,
             status, assigned_to, due_at, source_status_snapshot
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8, $9,
             $10, $11, $12, $13,
             $14, $15, $16, $17
           ) ON CONFLICT (source_entity_type, source_entity_id) DO NOTHING`,
          [
            workId,
            workNumber,
            warehouseId,
            src.clientId,
            src.workCategory,
            src.sourceModule,
            src.sourceEntityType,
            src.sourceEntityId,
            src.sourceReference,
            src.requiredSkill,
            src.priority,
            score,
            explanation,
            mappedStatus,
            src.assignedTo,
            src.dueAt,
            src.status,
          ],
        );
        await pool.query(
          `INSERT INTO work_assignment_history (id, work_item_id, action, to_user_id, to_status, actor_id, reason)
           VALUES ($1, $2, 'created', $3, $4, $5, $6)`,
          [randomUUID(), workId, src.assignedTo, mappedStatus, actor.actorId, `Synced from ${src.sourceModule}`],
        );
        createdCount += 1;
        sourceToWorkId.set(`${src.sourceEntityType}:${src.sourceEntityId}`, { id: workId, status: mappedStatus });
      } else {
        const ex = existingRes.rows[0];
        let nextStatus = ex.status;
        if (mappedStatus === 'completed' || mappedStatus === 'cancelled' || mappedStatus === 'failed') {
          nextStatus = mappedStatus;
        }
        if (ex.source_status_snapshot !== src.status || ex.status !== nextStatus) {
          await pool.query(
            `UPDATE work_items
             SET status = $2::varchar,
                 source_status_snapshot = $3,
                 completed_at = CASE WHEN $2::text = 'completed' AND completed_at IS NULL THEN CURRENT_TIMESTAMP ELSE completed_at END,
                 priority_score = CASE WHEN priority_override_reason IS NULL THEN $4 ELSE priority_score END,
                 priority_explanation = CASE WHEN priority_override_reason IS NULL THEN $5 ELSE priority_explanation END,
                 version = version + 1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [ex.id, nextStatus, src.status, score, explanation],
          );
          updatedCount += 1;
        }
        sourceToWorkId.set(`${src.sourceEntityType}:${src.sourceEntityId}`, { id: ex.id, status: nextStatus });
      }
    }

    // Link operational dependencies automatically: replenishment -> wave, pick -> pack
    let dependencyLinksCreated = 0;
    for (const src of sources) {
      if (src.workCategory === 'replenishment' && src.waveId) {
        const rplWork = sourceToWorkId.get(`replenishment_recommendation:${src.sourceEntityId}`);
        const waveWork = sourceToWorkId.get(`pick_wave:${src.waveId}`);
        if (rplWork && waveWork) {
          const depRes = await pool.query(
            `INSERT INTO work_item_dependencies (id, work_item_id, depends_on_work_item_id, dependency_type)
             VALUES ($1, $2, $3, 'replenishment_before_wave')
             ON CONFLICT (work_item_id, depends_on_work_item_id) DO NOTHING`,
            [randomUUID(), waveWork.id, rplWork.id],
          );
          if ((depRes.rowCount ?? 0) > 0) dependencyLinksCreated += 1;
          if (rplWork.status !== 'completed' && rplWork.status !== 'cancelled' && waveWork.status !== 'completed') {
            await pool.query(
              `UPDATE work_items
               SET status = 'blocked',
                   blocked_reason = COALESCE(blocked_reason, 'Waiting for dependent replenishment completion'),
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = $1 AND status IN ('available', 'queued')`,
              [waveWork.id],
            );
          }
        }
      }
      if (src.workCategory === 'packing' && src.pickTaskId) {
        const packWork = sourceToWorkId.get(`pack_task:${src.sourceEntityId}`);
        const pickWork = sourceToWorkId.get(`pick_task:${src.pickTaskId}`);
        if (packWork && pickWork) {
          const depRes = await pool.query(
            `INSERT INTO work_item_dependencies (id, work_item_id, depends_on_work_item_id, dependency_type)
             VALUES ($1, $2, $3, 'pick_before_pack')
             ON CONFLICT (work_item_id, depends_on_work_item_id) DO NOTHING`,
            [randomUUID(), packWork.id, pickWork.id],
          );
          if ((depRes.rowCount ?? 0) > 0) dependencyLinksCreated += 1;
          if (pickWork.status !== 'completed' && packWork.status !== 'completed') {
            await pool.query(
              `UPDATE work_items
               SET status = 'blocked',
                   blocked_reason = COALESCE(blocked_reason, 'Waiting for dependent pick task completion'),
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = $1 AND status IN ('available', 'queued')`,
              [packWork.id],
            );
          }
        }
      }
      if (src.workCategory === 'dispatch' && src.packTaskId) {
        const dispatchWork = sourceToWorkId.get(`shipment:${src.sourceEntityId}`);
        const packWork = sourceToWorkId.get(`pack_task:${src.packTaskId}`);
        if (dispatchWork && packWork) {
          const depRes = await pool.query(
            `INSERT INTO work_item_dependencies (id, work_item_id, depends_on_work_item_id, dependency_type)
             VALUES ($1, $2, $3, 'pack_before_dispatch')
             ON CONFLICT (work_item_id, depends_on_work_item_id) DO NOTHING`,
            [randomUUID(), dispatchWork.id, packWork.id],
          );
          if ((depRes.rowCount ?? 0) > 0) dependencyLinksCreated += 1;
          if (packWork.status !== 'completed' && dispatchWork.status !== 'completed') {
            await pool.query(
              `UPDATE work_items
               SET status = 'blocked',
                   blocked_reason = COALESCE(blocked_reason, 'Waiting for dependent pack task completion'),
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = $1 AND status IN ('available', 'queued')`,
              [dispatchWork.id],
            );
          }
        }
      }
    }

    return {
      warehouseId,
      createdCount,
      updatedCount,
      dependencyLinksCreated,
    };
  }

  /**
   * Evaluates employee eligibility using WMS-LABOUR01 workforce profiles, shift attendance,
   * warehouse scopes, skills, and active task workload.
   */
  public async listEligibleWorkers(
    principal: RequestPrincipal,
    warehouseId: string,
    workItemId?: string,
  ): Promise<EligibleWorker[]> {
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();

    let requiredSkill: string | null = null;
    if (workItemId) {
      const item = await this.repo.findById(pool, workItemId);
      if (!item) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
      }
      requiredSkill = item.requiredSkill;
    }

    const usersRes = await pool.query<{
      user_id: string;
      full_name: string;
      email: string;
      is_active: boolean;
      has_global_warehouse_access: boolean;
      in_wh_scope: boolean;
      primary_role: string | null;
      skills: unknown;
      wf_status: string | null;
      attendance_status: string | null;
      shift_name: string | null;
      assigned_zone_id: string | null;
      active_task_count: string;
    }>(
      `SELECT u.id AS user_id,
              u.full_name,
              u.email,
              u.is_active,
              u.has_global_warehouse_access,
              EXISTS (
                SELECT 1 FROM user_warehouse_scopes uws
                WHERE uws.user_id = u.id AND uws.warehouse_id = $1
              ) AS in_wh_scope,
              wp.primary_role,
              wp.skills,
              wp.status AS wf_status,
              sa.attendance_status,
              ss.shift_name,
              sa.assigned_zone_id,
              (
                SELECT COUNT(*)
                FROM work_items wi
                WHERE wi.assigned_to = u.id
                  AND wi.status IN ('assigned', 'accepted', 'in_progress')
              )::text AS active_task_count
       FROM users u
       LEFT JOIN workforce_profiles wp ON wp.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT sa2.attendance_status, sa2.assigned_zone_id, sa2.shift_schedule_id
         FROM shift_assignments sa2
         JOIN shift_schedules ss2 ON ss2.id = sa2.shift_schedule_id
         WHERE sa2.user_id = u.id
           AND sa2.warehouse_id = $1
           AND ss2.status IN ('scheduled', 'in_progress')
         ORDER BY ss2.schedule_date DESC, sa2.created_at DESC
         LIMIT 1
       ) sa ON true
       LEFT JOIN shift_schedules ss ON ss.id = sa.shift_schedule_id
       WHERE u.has_global_warehouse_access = true
          OR EXISTS (SELECT 1 FROM user_warehouse_scopes uws WHERE uws.user_id = u.id AND uws.warehouse_id = $1)
          OR sa.attendance_status IS NOT NULL
       ORDER BY u.full_name ASC`,
      [warehouseId],
    );

    return usersRes.rows.map((r) => {
      const reasons: string[] = [];
      const skills = Array.isArray(r.skills) ? (r.skills as string[]) : [];
      const wfStatus = r.wf_status ?? 'active';
      const activeCount = Number(r.active_task_count);

      if (!r.is_active) {
        reasons.push('User account is inactive');
      }
      if (wfStatus !== 'active') {
        reasons.push(`Workforce profile status is '${wfStatus}'`);
      }
      if (!r.has_global_warehouse_access && !r.in_wh_scope && !r.attendance_status) {
        reasons.push('Outside warehouse scope');
      }
      if (r.attendance_status !== 'checked_in') {
        reasons.push(
          r.attendance_status
            ? `Shift attendance is '${r.attendance_status}' (must be checked_in)`
            : 'No active checked-in shift assignment',
        );
      }
      if (requiredSkill && r.primary_role && skills.length > 0) {
        const hasSkill = skills.includes(requiredSkill) || r.primary_role === requiredSkill;
        if (!hasSkill) {
          reasons.push(`Missing required skill '${requiredSkill}'`);
        }
      }
      if (activeCount >= MAX_CONCURRENT_TASKS) {
        reasons.push(`Active workload at capacity (${activeCount}/${MAX_CONCURRENT_TASKS})`);
      }

      return {
        userId: r.user_id,
        fullName: r.full_name,
        email: r.email,
        primaryRole: r.primary_role ?? 'operator',
        skills,
        workforceStatus: wfStatus,
        attendanceStatus: r.attendance_status,
        shiftName: r.shift_name,
        assignedZoneId: r.assigned_zone_id,
        activeTaskCount: activeCount,
        maxConcurrentTasks: MAX_CONCURRENT_TASKS,
        eligible: reasons.length === 0,
        ineligibilityReasons: reasons,
      };
    });
  }

  public async assignWorkItem(
    principal: RequestPrincipal,
    id: string,
    input: AssignWorkRequest,
    actor: AuditActorContext,
  ): Promise<WorkItem> {
    const pool = this.requirePool();
    const item = await this.repo.findById(pool, id);
    if (!item) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
    }
    assertWarehouseScope(principal, item.warehouseId);

    if (['completed', 'cancelled', 'failed'].includes(item.status)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot assign work item in terminal status '${item.status}'.`,
      });
    }
    if (item.status === 'blocked' || item.hasBlockingDependencies) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: item.blockedReason ?? 'Work item is blocked by incomplete dependencies.',
      });
    }
    if (input.expectedVersion !== undefined && input.expectedVersion !== item.version) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Work item was modified concurrently. Refresh and retry.',
      });
    }

    const workers = await this.listEligibleWorkers(principal, item.warehouseId, id);
    const target = workers.find((w) => w.userId === input.assignedTo);
    if (!target) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Employee is not assigned to this warehouse or does not exist.',
      });
    }

    const nonCapacityReasons = target.ineligibilityReasons.filter(
      (r) => !r.startsWith('Active workload at capacity'),
    );
    if (nonCapacityReasons.length > 0 || (!target.eligible && !input.overrideCapacity)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Employee is ineligible: ${target.ineligibilityReasons.join('; ')}`,
      });
    }

    const action = item.assignedTo ? 'reassigned' : 'assigned';
    const updRes = await pool.query(
      `UPDATE work_items
       SET assigned_to = $2,
           assigned_by = $3,
           assigned_at = CURRENT_TIMESTAMP,
           status = CASE WHEN status IN ('available', 'queued', 'assigned', 'accepted') THEN 'assigned' ELSE status END,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND version = $4`,
      [id, input.assignedTo, principal.userId, item.version],
    );
    if (updRes.rowCount === 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Concurrent assignment conflict detected. Refresh and retry.',
      });
    }

    // Sync assignee to authoritative source table where supported
    await this.syncAssigneeToSource(pool, item, input.assignedTo);

    await pool.query(
      `INSERT INTO work_assignment_history (id, work_item_id, action, from_user_id, to_user_id, from_status, to_status, actor_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6, 'assigned', $7, $8)`,
      [
        randomUUID(),
        id,
        action,
        item.assignedTo,
        input.assignedTo,
        item.status,
        actor.actorId,
        input.reason ?? null,
      ],
    );

    await this.auditWork(pool, item, `work_${action}`, actor, {
      assignedTo: input.assignedTo,
      reason: input.reason ?? null,
    });

    return (await this.repo.findById(pool, id))!;
  }

  public async acceptWorkItem(
    principal: RequestPrincipal,
    id: string,
    actor: AuditActorContext,
  ): Promise<WorkItem> {
    const pool = this.requirePool();
    const item = await this.repo.findById(pool, id);
    if (!item) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
    }
    assertWarehouseScope(principal, item.warehouseId);
    if (item.assignedTo && item.assignedTo !== principal.userId) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Only the assigned employee can accept this work item.',
      });
    }
    if (item.status !== 'assigned' && item.status !== 'queued' && item.status !== 'available') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot accept work item in status '${item.status}'.`,
      });
    }

    await pool.query(
      `UPDATE work_items
       SET assigned_to = COALESCE(assigned_to, $2),
           status = 'accepted',
           accepted_at = CURRENT_TIMESTAMP,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, principal.userId],
    );

    await pool.query(
      `INSERT INTO work_assignment_history (id, work_item_id, action, to_user_id, from_status, to_status, actor_id)
       VALUES ($1, $2, 'accepted', $3, $4, 'accepted', $5)`,
      [randomUUID(), id, principal.userId, item.status, actor.actorId],
    );

    return (await this.repo.findById(pool, id))!;
  }

  public async startWorkItem(
    principal: RequestPrincipal,
    id: string,
    actor: AuditActorContext,
  ): Promise<WorkItem> {
    const pool = this.requirePool();
    const item = await this.repo.findById(pool, id);
    if (!item) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
    }
    assertWarehouseScope(principal, item.warehouseId);
    if (item.hasBlockingDependencies || item.status === 'blocked') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: item.blockedReason ?? 'Work item is blocked by incomplete dependencies.',
      });
    }
    if (!['assigned', 'accepted', 'queued', 'available'].includes(item.status)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot start work item in status '${item.status}'.`,
      });
    }

    await pool.query(
      `UPDATE work_items
       SET assigned_to = COALESCE(assigned_to, $2),
           status = 'in_progress',
           started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, principal.userId],
    );

    await pool.query(
      `INSERT INTO work_assignment_history (id, work_item_id, action, to_user_id, from_status, to_status, actor_id)
       VALUES ($1, $2, 'started', $3, $4, 'in_progress', $5)`,
      [randomUUID(), id, item.assignedTo ?? principal.userId, item.status, actor.actorId],
    );

    return (await this.repo.findById(pool, id))!;
  }

  public async blockWorkItem(
    principal: RequestPrincipal,
    id: string,
    input: BlockWorkRequest,
    actor: AuditActorContext,
  ): Promise<WorkItem> {
    const pool = this.requirePool();
    const item = await this.repo.findById(pool, id);
    if (!item) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
    }
    assertWarehouseScope(principal, item.warehouseId);
    if (['completed', 'cancelled', 'failed'].includes(item.status)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot block work item in terminal status '${item.status}'.`,
      });
    }

    await pool.query(
      `UPDATE work_items
       SET status = 'blocked',
           blocked_reason = $2,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, input.reason],
    );

    await pool.query(
      `INSERT INTO work_assignment_history (id, work_item_id, action, from_status, to_status, actor_id, reason)
       VALUES ($1, $2, 'blocked', $3, 'blocked', $4, $5)`,
      [randomUUID(), id, item.status, actor.actorId, input.reason],
    );

    await this.auditWork(pool, item, 'work_blocked', actor, { reason: input.reason });
    return (await this.repo.findById(pool, id))!;
  }

  public async resumeWorkItem(
    principal: RequestPrincipal,
    id: string,
    actor: AuditActorContext,
  ): Promise<WorkItem> {
    const pool = this.requirePool();
    const item = await this.repo.findById(pool, id);
    if (!item) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
    }
    assertWarehouseScope(principal, item.warehouseId);
    if (item.status !== 'blocked') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Work item is not blocked (status: '${item.status}').`,
      });
    }
    if (item.hasBlockingDependencies) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot resume work item while blocking dependencies remain incomplete.',
      });
    }

    const nextStatus: WorkItemStatus = item.assignedTo ? 'assigned' : 'queued';
    await pool.query(
      `UPDATE work_items
       SET status = $2,
           blocked_reason = NULL,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, nextStatus],
    );

    await pool.query(
      `INSERT INTO work_assignment_history (id, work_item_id, action, from_status, to_status, actor_id)
       VALUES ($1, $2, 'resumed', 'blocked', $3, $4)`,
      [randomUUID(), id, nextStatus, actor.actorId],
    );

    return (await this.repo.findById(pool, id))!;
  }

  public async cancelWorkItem(
    principal: RequestPrincipal,
    id: string,
    input: CancelWorkRequest,
    actor: AuditActorContext,
  ): Promise<WorkItem> {
    const pool = this.requirePool();
    const item = await this.repo.findById(pool, id);
    if (!item) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
    }
    assertWarehouseScope(principal, item.warehouseId);
    if (item.status === 'completed' || item.status === 'cancelled') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot cancel work item in status '${item.status}'.`,
      });
    }

    await pool.query(
      `UPDATE work_items
       SET status = 'cancelled',
           cancel_reason = $2,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, input.reason],
    );

    await pool.query(
      `INSERT INTO work_assignment_history (id, work_item_id, action, from_status, to_status, actor_id, reason)
       VALUES ($1, $2, 'cancelled', $3, 'cancelled', $4, $5)`,
      [randomUUID(), id, item.status, actor.actorId, input.reason],
    );

    await this.auditWork(pool, item, 'work_cancelled', actor, { reason: input.reason });
    return (await this.repo.findById(pool, id))!;
  }

  public async overridePriority(
    principal: RequestPrincipal,
    id: string,
    input: OverrideWorkPriorityRequest,
    actor: AuditActorContext,
  ): Promise<WorkItem> {
    const pool = this.requirePool();
    const item = await this.repo.findById(pool, id);
    if (!item) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
    }
    assertWarehouseScope(principal, item.warehouseId);

    const { score, explanation } = computePriorityScore({
      priority: input.priority,
      workCategory: item.workCategory,
      createdAt: new Date(item.createdAt),
      dueAt: item.dueAt ? new Date(item.dueAt) : null,
      isBlocked: item.status === 'blocked',
    });

    await pool.query(
      `UPDATE work_items
       SET priority = $2,
           priority_score = $3,
           priority_explanation = $4,
           priority_override_reason = $5,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        id,
        input.priority,
        score + 50, // Supervisor override boost
        `Supervisor override (${input.reason}): ${explanation}`,
        input.reason,
      ],
    );

    await pool.query(
      `INSERT INTO work_assignment_history (id, work_item_id, action, from_status, to_status, actor_id, reason)
       VALUES ($1, $2, 'priority_overridden', $3, $3, $4, $5)`,
      [randomUUID(), id, item.status, actor.actorId, `${input.priority}: ${input.reason}`],
    );

    await this.auditWork(pool, item, 'work_priority_overridden', actor, {
      priority: input.priority,
      reason: input.reason,
    });

    return (await this.repo.findById(pool, id))!;
  }

  public async addDependency(
    principal: RequestPrincipal,
    workItemId: string,
    input: AddWorkDependencyRequest,
    actor: AuditActorContext,
  ): Promise<WorkItem> {
    const pool = this.requirePool();
    const item = await this.repo.findById(pool, workItemId);
    const dep = await this.repo.findById(pool, input.dependsOnWorkItemId);
    if (!item || !dep) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Work item not found.' });
    }
    assertWarehouseScope(principal, item.warehouseId);
    if (item.warehouseId !== dep.warehouseId) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Dependencies must belong to the same warehouse.',
      });
    }
    if (workItemId === input.dependsOnWorkItemId) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'A work item cannot depend on itself.',
      });
    }

    // Prevent circular dependencies (BFS from dependsOnWorkItemId)
    const visited = new Set<string>([input.dependsOnWorkItemId]);
    const queue = [input.dependsOnWorkItemId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const nextRes = await pool.query<{ depends_on_work_item_id: string }>(
        `SELECT depends_on_work_item_id FROM work_item_dependencies WHERE work_item_id = $1`,
        [curr],
      );
      for (const row of nextRes.rows) {
        if (row.depends_on_work_item_id === workItemId) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Circular dependency detected.',
          });
        }
        if (!visited.has(row.depends_on_work_item_id)) {
          visited.add(row.depends_on_work_item_id);
          queue.push(row.depends_on_work_item_id);
        }
      }
    }

    await pool.query(
      `INSERT INTO work_item_dependencies (id, work_item_id, depends_on_work_item_id, dependency_type)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (work_item_id, depends_on_work_item_id) DO NOTHING`,
      [randomUUID(), workItemId, input.dependsOnWorkItemId, input.dependencyType],
    );

    if (dep.status !== 'completed' && dep.status !== 'cancelled' && !['completed', 'cancelled', 'failed'].includes(item.status)) {
      await pool.query(
        `UPDATE work_items
         SET status = 'blocked',
             blocked_reason = $2,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [workItemId, `Blocked by ${dep.workNumber} (${dep.workCategory})`],
      );
    }

    await this.auditWork(pool, item, 'work_dependency_added', actor, {
      dependsOnWorkItemId: input.dependsOnWorkItemId,
      dependencyType: input.dependencyType,
    });

    return (await this.repo.findById(pool, workItemId))!;
  }

  public async getWorkloadSuggestions(
    principal: RequestPrincipal,
    warehouseId: string,
  ): Promise<WorkloadSuggestion[]> {
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();

    const unassigned = (await this.repo.listWorkItems(pool, { warehouseId, unassignedOnly: true }))
      .filter((w) => ['available', 'queued'].includes(w.status) && !w.hasBlockingDependencies);

    const workers = await this.listEligibleWorkers(principal, warehouseId);
    const simulatedLoad = new Map<string, number>();
    for (const w of workers) {
      simulatedLoad.set(w.userId, w.activeTaskCount);
    }

    const suggestions: WorkloadSuggestion[] = [];
    for (const item of unassigned) {
      const candidates = workers
        .filter((w) => {
          const nonCap = w.ineligibilityReasons.filter((r) => !r.startsWith('Active workload at capacity'));
          if (nonCap.length > 0) return false;
          if (item.requiredSkill && w.skills.length > 0 && !w.skills.includes(item.requiredSkill) && w.primaryRole !== item.requiredSkill) {
            return false;
          }
          return (simulatedLoad.get(w.userId) ?? 0) < w.maxConcurrentTasks;
        })
        .sort((a, b) => (simulatedLoad.get(a.userId) ?? 0) - (simulatedLoad.get(b.userId) ?? 0));

      const best = candidates[0];
      if (!best) continue;
      const loadBefore = simulatedLoad.get(best.userId) ?? 0;
      simulatedLoad.set(best.userId, loadBefore + 1);
      suggestions.push({
        workItemId: item.id,
        workNumber: item.workNumber,
        workCategory: item.workCategory,
        priority: item.priority,
        priorityScore: item.priorityScore,
        suggestedUserId: best.userId,
        suggestedUserName: best.fullName,
        reason: `Checked-in on ${best.shiftName ?? 'active shift'}, lowest active load (${loadBefore}/${best.maxConcurrentTasks})${item.requiredSkill ? `, skill '${item.requiredSkill}'` : ''}.`,
      });
    }

    return suggestions;
  }

  private async syncAssigneeToSource(pool: DbPool, item: WorkItem, userId: string): Promise<void> {
    const tableMap: Record<string, string> = {
      putaway_task: 'putaway_tasks',
      internal_movement_task: 'internal_movement_tasks',
      replenishment_recommendation: 'replenishment_recommendations',
      pick_task: 'pick_tasks',
      pick_wave: 'pick_waves',
      pack_task: 'pack_tasks',
      cycle_count_session: 'cycle_count_sessions',
      shipment: 'shipments',
      rma_request: 'rma_requests',
    };
    const table = tableMap[item.sourceEntityType];
    if (!table) return;
    await pool.query(
      `UPDATE ${table} SET assigned_to = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [item.sourceEntityId, userId],
    );
  }

  private async auditWork(
    pool: DbPool,
    item: WorkItem,
    action: string,
    actor: AuditActorContext,
    details: Record<string, unknown>,
  ): Promise<void> {
    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'work_item', $2, $3, $4, $5, $6, 'work_orchestration', $7, $8::jsonb)`,
      [
        randomUUID(),
        item.id,
        item.warehouseId,
        action,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({ workNumber: item.workNumber, ...details }),
      ],
    );
  }
}
