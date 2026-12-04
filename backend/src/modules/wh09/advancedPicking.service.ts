import type { QueryResultRow } from 'pg';
import { randomUUID } from 'node:crypto';
import type {
  AutoBuildWaveInput,
  CreatePickStrategyRuleInput,
  InitializeZoneSegmentsInput,
  MobileShortPickExceptionInput,
  PickerProductivityRow,
  PickStrategyRule,
  PickStrategyType,
  PickTaskZoneSegment,
  RecommendPickStrategyInput,
  Role,
  ZoneHandoffInput,
} from '@ops/contracts';
import {
  WH06_POST_ROLES,
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  WH09_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { withTransaction } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { CountGovernanceService } from '../countGovernance/countGovernance.service.js';
import { RoutingService } from '../routing/routing.service.js';
import { WaveService } from '../wave/wave.service.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh09Service } from './wh09.service.js';

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function assertHasRole(principal: RequestPrincipal, allowed: readonly Role[]): void {
  if (!principal.roles.some((r) => allowed.includes(r))) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'Insufficient role permissions for advanced picking operation.',
    });
  }
}

export class AdvancedPickingService {
  private readonly wh09Service: Wh09Service | null;
  private readonly waveService: WaveService;
  private readonly routingService: RoutingService;
  private readonly countGovService: CountGovernanceService;

  constructor(private readonly pool: DbPool | null) {
    this.wh09Service = pool ? new Wh09Service(pool) : null;
    this.waveService = new WaveService(pool);
    this.routingService = new RoutingService(pool);
    this.countGovService = new CountGovernanceService(pool);
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database pool is not configured.',
      });
    }
    return this.pool;
  }

  private mapRule(r: QueryResultRow): PickStrategyRule {
    return {
      id: r.id,
      warehouseId: r.warehouse_id,
      clientId: r.client_id,
      ruleName: r.rule_name,
      strategyType: r.strategy_type,
      minLines: Number(r.min_lines),
      maxLines: r.max_lines !== null ? Number(r.max_lines) : null,
      requireMultiZone: Boolean(r.require_multi_zone),
      maxOrdersPerBatch: Number(r.max_orders_per_batch),
      priorityOrder: Number(r.priority_order),
      isActive: Boolean(r.is_active),
      version: Number(r.version),
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    };
  }

  private mapSegment(r: QueryResultRow): PickTaskZoneSegment {
    return {
      id: r.id,
      warehouseId: r.warehouse_id,
      pickTaskId: r.pick_task_id,
      zoneId: r.zone_id,
      zoneCode: r.zone_code ?? undefined,
      zoneName: r.zone_name ?? undefined,
      sequenceOrder: Number(r.sequence_order),
      executionMode: r.execution_mode,
      status: r.status,
      toteCode: r.tote_code,
      assignedTo: r.assigned_to,
      startedAt: r.started_at ? toIso(r.started_at) : null,
      handedOffAt: r.handed_off_at ? toIso(r.handed_off_at) : null,
      completedAt: r.completed_at ? toIso(r.completed_at) : null,
      version: Number(r.version),
    };
  }

  async listStrategyRules(warehouseId: string, principal: RequestPrincipal): Promise<PickStrategyRule[]> {
    assertHasRole(principal, WH09_READ_ROLES);
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();
    const res = await pool.query(
      `SELECT * FROM pick_strategy_rules WHERE warehouse_id = $1 ORDER BY priority_order ASC, created_at DESC`,
      [warehouseId],
    );
    return res.rows.map((r) => this.mapRule(r));
  }

  async createStrategyRule(
    input: CreatePickStrategyRuleInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PickStrategyRule> {
    assertHasRole(principal, WH09_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    return withTransaction(this.requirePool(), async (tx) => {
      const dup = await tx.query(
        `SELECT 1 FROM pick_strategy_rules WHERE warehouse_id = $1 AND priority_order = $2 AND is_active = true`,
        [input.warehouseId, input.priorityOrder],
      );
      if (dup.rows.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `An active strategy rule already uses priority_order ${input.priorityOrder}.`,
        });
      }

      const id = randomUUID();
      const inserted = await tx.query(
        `INSERT INTO pick_strategy_rules (
           id, warehouse_id, client_id, rule_name, strategy_type,
           min_lines, max_lines, require_multi_zone, max_orders_per_batch,
           priority_order, is_active, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, $11)
         RETURNING *`,
        [
          id,
          input.warehouseId,
          input.clientId ?? null,
          input.ruleName,
          input.strategyType,
          input.minLines,
          input.maxLines ?? null,
          input.requireMultiZone,
          input.maxOrdersPerBatch,
          input.priorityOrder,
          actor.actorId,
        ],
      );
      return this.mapRule(inserted.rows[0]!);
    });
  }

  async recommendStrategy(
    input: RecommendPickStrategyInput,
    principal: RequestPrincipal,
  ): Promise<{
    recommendedStrategy: PickStrategyType;
    reason: string;
    totalLines: number;
    distinctZones: number;
    orderCount: number;
  }> {
    assertHasRole(principal, WH09_READ_ROLES);
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    const statsRes = await pool.query<{ line_cnt: string; zone_cnt: string }>(
      `SELECT COUNT(DISTINCT l.id)::text AS line_cnt,
              COUNT(DISTINCT loc.zone_id)::text AS zone_cnt
       FROM outbound_order_lines l
       LEFT JOIN order_allocations oa ON oa.order_line_id = l.id
       LEFT JOIN locations loc ON loc.id = oa.location_id
       WHERE l.order_id = ANY($1::uuid[]) AND l.warehouse_id = $2 AND l.line_status <> 'cancelled'`,
      [input.orderIds, input.warehouseId],
    );
    const totalLines = Number(statsRes.rows[0]?.line_cnt ?? 0);
    const distinctZones = Number(statsRes.rows[0]?.zone_cnt ?? 0);
    const orderCount = input.orderIds.length;

    const rulesRes = await pool.query(
      `SELECT * FROM pick_strategy_rules WHERE warehouse_id = $1 AND is_active = true ORDER BY priority_order ASC`,
      [input.warehouseId],
    );
    for (const r of rulesRes.rows) {
      const rule = this.mapRule(r);
      const matchesLines =
        totalLines >= rule.minLines && (rule.maxLines === null || totalLines <= rule.maxLines);
      const matchesZone = !rule.requireMultiZone || distinctZones > 1;
      if (matchesLines && matchesZone) {
        return {
          recommendedStrategy: rule.strategyType,
          reason: `Matched rule '${rule.ruleName}' (lines=${totalLines}, zones=${distinctZones}).`,
          totalLines,
          distinctZones,
          orderCount,
        };
      }
    }

    if (distinctZones > 1 && orderCount === 1) {
      return {
        recommendedStrategy: 'zone_pick_and_pass',
        reason: `Single order spans ${distinctZones} zones; zone pick-and-pass minimizes cross-zone travel.`,
        totalLines,
        distinctZones,
        orderCount,
      };
    }
    if (orderCount > 1 && totalLines <= orderCount * 2) {
      return {
        recommendedStrategy: 'batch',
        reason: `${orderCount} orders with ${totalLines} lines fit consolidated batch picking.`,
        totalLines,
        distinctZones,
        orderCount,
      };
    }
    if (orderCount > 1) {
      return {
        recommendedStrategy: 'cluster',
        reason: `${orderCount} multi-line orders fit tote-based cluster picking.`,
        totalLines,
        distinctZones,
        orderCount,
      };
    }
    return {
      recommendedStrategy: 'discrete',
      reason: 'Single-order discrete picking.',
      totalLines,
      distinctZones,
      orderCount,
    };
  }

  async autoBuildWave(
    input: AutoBuildWaveInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ) {
    assertHasRole(principal, WH09_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const rec = await this.recommendStrategy(
      { warehouseId: input.warehouseId, orderIds: input.orderIds },
      principal,
    );
    const waveType =
      input.waveType ??
      (rec.recommendedStrategy === 'cluster' ? 'cluster' : 'batch');

    const orders = input.orderIds.map((orderId, idx) => ({
      orderId,
      ...(waveType === 'cluster' ? { toteCode: `TOTE-${idx + 1}` } : {}),
    }));

    const wave = await this.waveService.createWave(
      principal,
      {
        warehouseId: input.warehouseId,
        waveType,
        priority: input.priority,
        notes: `Auto-built via strategy '${rec.recommendedStrategy}': ${rec.reason}`,
        orders,
      },
      actor,
    );

    return { strategy: rec, wave };
  }

  async initializeZoneSegments(
    taskId: string,
    input: InitializeZoneSegmentsInput,
    principal: RequestPrincipal,
  ): Promise<PickTaskZoneSegment[]> {
    assertHasRole(principal, WH09_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const taskRes = await tx.query<{ id: string; warehouse_id: string }>(
        `SELECT id, warehouse_id FROM pick_tasks WHERE id = $1 FOR UPDATE`,
        [taskId],
      );
      if (taskRes.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
      }
      const task = taskRes.rows[0]!;
      assertWarehouseScope(principal, task.warehouse_id);

      const existingRes = await tx.query(
        `SELECT s.*, z.code AS zone_code, z.name AS zone_name
         FROM pick_task_zone_segments s
         JOIN zones z ON z.id = s.zone_id
         WHERE s.pick_task_id = $1
         ORDER BY s.sequence_order ASC`,
        [taskId],
      );
      if (existingRes.rows.length > 0) {
        return existingRes.rows.map((r) => this.mapSegment(r));
      }

      const zonesRes = await tx.query<{ zone_id: string; zone_code: string; zone_name: string }>(
        `SELECT DISTINCT loc.zone_id, z.code AS zone_code, z.name AS zone_name
         FROM pick_task_lines ptl
         JOIN locations loc ON loc.id = ptl.location_id
         JOIN zones z ON z.id = loc.zone_id
         WHERE ptl.task_id = $1
         ORDER BY z.code ASC`,
        [taskId],
      );
      if (zonesRes.rows.length === 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Pick task has no lines with valid zones.',
        });
      }

      const created: PickTaskZoneSegment[] = [];
      let seq = 0;
      for (const z of zonesRes.rows) {
        seq += 1;
        const segId = randomUUID();
        const initialStatus =
          input.executionMode === 'pick_and_pass' && seq > 1 ? 'locked' : 'pending';
        const ins = await tx.query(
          `INSERT INTO pick_task_zone_segments (
             id, warehouse_id, pick_task_id, zone_id, sequence_order, execution_mode, status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [segId, task.warehouse_id, taskId, z.zone_id, seq, input.executionMode, initialStatus],
        );

        await tx.query(
          `UPDATE pick_task_lines ptl
           SET zone_segment_id = $1
           FROM locations loc
           WHERE ptl.task_id = $2 AND ptl.location_id = loc.id AND loc.zone_id = $3`,
          [segId, taskId, z.zone_id],
        );

        created.push(
          this.mapSegment({ ...ins.rows[0]!, zone_code: z.zone_code, zone_name: z.zone_name }),
        );
      }

      return created;
    });
  }

  async listZoneSegments(taskId: string, principal: RequestPrincipal): Promise<PickTaskZoneSegment[]> {
    assertHasRole(principal, WH09_READ_ROLES);
    const pool = this.requirePool();
    const taskRes = await pool.query<{ warehouse_id: string }>(
      `SELECT warehouse_id FROM pick_tasks WHERE id = $1`,
      [taskId],
    );
    if (taskRes.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
    }
    assertWarehouseScope(principal, taskRes.rows[0]!.warehouse_id);

    const res = await pool.query(
      `SELECT s.*, z.code AS zone_code, z.name AS zone_name
       FROM pick_task_zone_segments s
       JOIN zones z ON z.id = s.zone_id
       WHERE s.pick_task_id = $1
       ORDER BY s.sequence_order ASC`,
      [taskId],
    );
    return res.rows.map((r) => this.mapSegment(r));
  }

  async handoffZoneSegment(
    taskId: string,
    segmentId: string,
    input: ZoneHandoffInput,
    principal: RequestPrincipal,
  ): Promise<{ completedSegment: PickTaskZoneSegment; unlockedSegment: PickTaskZoneSegment | null }> {
    assertHasRole(principal, WH09_EXECUTE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const segRes = await tx.query(
        `SELECT * FROM pick_task_zone_segments WHERE id = $1 AND pick_task_id = $2 FOR UPDATE`,
        [segmentId, taskId],
      );
      if (segRes.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Zone segment not found.' });
      }
      const seg = segRes.rows[0]!;
      assertWarehouseScope(principal, seg.warehouse_id);

      const taskRes = await tx.query<{ assigned_to: string | null; status: string }>(
        `SELECT assigned_to, status FROM pick_tasks WHERE id = $1 FOR UPDATE`,
        [taskId],
      );
      const task = taskRes.rows[0];
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
      }
      const isSupervisor = WH09_MANAGE_ROLES.some((r) => principal.roles.includes(r));
      const effectiveAssignee = seg.assigned_to ?? task.assigned_to;
      if (!isSupervisor && effectiveAssignee && effectiveAssignee !== principal.userId) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Only the assigned picker or a supervisor can hand off this zone segment.',
        });
      }
      if (task.status === 'pending' || task.status === 'assigned') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task must be in_progress or completed before handing off a zone segment.',
        });
      }

      if (Number(seg.version) !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Zone segment version mismatch.' });
      }
      if (seg.status === 'locked') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Zone segment is locked until preceding zone hands off.',
        });
      }
      if (seg.status === 'completed' || seg.status === 'cancelled') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Zone segment is already '${seg.status}'.`,
        });
      }

      const unpickedRes = await tx.query<{ id: string }>(
        `SELECT ptl.id
         FROM pick_task_lines ptl
         JOIN locations l ON l.id = ptl.location_id
         WHERE ptl.task_id = $1
           AND ($2::uuid IS NULL OR l.zone_id = $2::uuid)
           AND ptl.status NOT IN ('picked', 'short_closed', 'cancelled')
           AND ptl.picked_base_qty < ptl.target_base_qty
         LIMIT 1`,
        [taskId, seg.zone_id],
      );
      if (unpickedRes.rows.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot hand off zone segment while lines in this zone remain unpicked.',
        });
      }

      const upd = await tx.query(
        `UPDATE pick_task_zone_segments
         SET status = 'completed',
             tote_code = $2,
             handed_off_at = CURRENT_TIMESTAMP,
             completed_at = CURRENT_TIMESTAMP,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [segmentId, input.toteCode, ],
      );

      let unlockedSegment: PickTaskZoneSegment | null = null;
      if (seg.execution_mode === 'pick_and_pass') {
        const nextRes = await tx.query(
          `UPDATE pick_task_zone_segments
           SET status = 'pending',
               tote_code = $3,
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE pick_task_id = $1 AND sequence_order = $2 AND status = 'locked'
           RETURNING *`,
          [taskId, Number(seg.sequence_order) + 1, input.toteCode],
        );
        if (nextRes.rows[0]) {
          unlockedSegment = this.mapSegment(nextRes.rows[0]);
        }
      }

      return {
        completedSegment: this.mapSegment(upd.rows[0]!),
        unlockedSegment,
      };
    });
  }

  async resequencePickTask(taskId: string, principal: RequestPrincipal) {
    assertHasRole(principal, WH09_EXECUTE_ROLES);
    const pool = this.requirePool();
    const taskRes = await pool.query<{ id: string; warehouse_id: string }>(
      `SELECT id, warehouse_id FROM pick_tasks WHERE id = $1`,
      [taskId],
    );
    if (taskRes.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
    }
    const task = taskRes.rows[0]!;
    assertWarehouseScope(principal, task.warehouse_id);

    const linesRes = await pool.query<{ location_id: string }>(
      `SELECT DISTINCT location_id FROM pick_task_lines
       WHERE task_id = $1 AND status IN ('pending', 'in_progress')`,
      [taskId],
    );
    const locationIds = linesRes.rows.map((r) => r.location_id);
    if (locationIds.length === 0) {
      return { taskId, orderedLocationIds: [], totalDistanceM: 0 };
    }

    const route = await this.routingService.computeRouteForWarehouseLocations(
      task.warehouse_id,
      locationIds,
    );
    await pool.query(
      `UPDATE pick_tasks SET route_snapshot = $2::jsonb, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [taskId, JSON.stringify(route)],
    );
    return { taskId, ...route };
  }

  async reportMobileException(
    taskId: string,
    input: MobileShortPickExceptionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ) {
    assertHasRole(principal, WH09_EXECUTE_ROLES);
    const mappedExceptionType:
      | 'stock_short'
      | 'damaged_stock'
      | 'wrong_sku'
      | 'bin_blocked'
      | 'other' =
      input.exceptionType === 'short_pick'
        ? 'stock_short'
        : input.exceptionType === 'bin_empty'
          ? 'bin_blocked'
          : input.exceptionType;

    const exc = await this.wh09Service!.reportPickException(
      principal,
      taskId,
      {
        ...(input.taskLineId ? { taskLineId: input.taskLineId } : {}),
        exceptionType: mappedExceptionType,
        affectedQtyBase: input.affectedQtyBase,
        reason: input.reason,
        version: input.version,
      },
      actor,
    );

    let countTriggerId: string | null = null;
    if (input.fireCountTrigger && principal.roles.some((r) => WH06_POST_ROLES.includes(r))) {
      const pool = this.requirePool();
      let productId: string | undefined;
      let locationId: string | undefined;
      if (input.taskLineId) {
        const lineRes = await pool.query<{ product_id: string; location_id: string }>(
          `SELECT product_id, location_id FROM pick_task_lines WHERE id = $1`,
          [input.taskLineId],
        );
        productId = lineRes.rows[0]?.product_id;
        locationId = lineRes.rows[0]?.location_id;
      }
      if (productId && locationId) {
        const trig = await this.countGovService.fireCountTrigger(
          {
            warehouseId: exc.warehouseId,
            triggerType: input.exceptionType === 'damaged_stock' ? 'damage_reported' : 'pick_discrepancy',
            productId,
            locationId,
            referenceType: 'pick_exception',
            referenceId: exc.id,
          },
          principal,
          actor,
        );
        countTriggerId = trig.id;
      }
    }

    return { exception: exc, countTriggerId };
  }

  async getPickerProductivity(
    warehouseId: string,
    principal: RequestPrincipal,
  ): Promise<PickerProductivityRow[]> {
    assertHasRole(principal, WH09_READ_ROLES);
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();

    const res = await pool.query(
      `WITH pt_agg AS (
         SELECT assigned_to AS user_id,
                COUNT(*) FILTER (WHERE status IN ('completed', 'short_closed'))::int AS tasks_completed,
                COUNT(*)::int AS total_tasks
         FROM pick_tasks
         WHERE warehouse_id = $1 AND assigned_to IS NOT NULL
         GROUP BY assigned_to
       ),
       pe_agg AS (
         SELECT picked_by AS user_id,
                COUNT(*)::int AS executions_count,
                COALESCE(SUM(picked_qty_base), 0)::numeric AS total_units_picked
         FROM pick_executions
         WHERE warehouse_id = $1
         GROUP BY picked_by
       ),
       pex_agg AS (
         SELECT reported_by AS user_id,
                COUNT(*)::int AS exceptions_reported
         FROM pick_exceptions
         WHERE warehouse_id = $1
         GROUP BY reported_by
       )
       SELECT u.id AS operator_id,
              u.full_name AS operator_name,
              COALESCE(pt.tasks_completed, 0)::int AS tasks_completed,
              COALESCE(pe.executions_count, 0)::int AS executions_count,
              COALESCE(pe.total_units_picked, 0)::numeric AS total_units_picked,
              COALESCE(pex.exceptions_reported, 0)::int AS exceptions_reported
       FROM users u
       LEFT JOIN pt_agg pt ON pt.user_id = u.id
       LEFT JOIN pe_agg pe ON pe.user_id = u.id
       LEFT JOIN pex_agg pex ON pex.user_id = u.id
       WHERE pt.user_id IS NOT NULL OR pe.user_id IS NOT NULL OR pex.user_id IS NOT NULL
       ORDER BY total_units_picked DESC`,
      [warehouseId],
    );

    return res.rows.map((r) => ({
      operatorId: r.operator_id,
      operatorName: r.operator_name,
      tasksCompleted: Number(r.tasks_completed),
      executionsCount: Number(r.executions_count),
      totalUnitsPicked: Number(r.total_units_picked),
      exceptionsReported: Number(r.exceptions_reported),
    }));
  }
}
