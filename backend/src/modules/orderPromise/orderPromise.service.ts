import type { QueryResultRow } from 'pg';
import { randomUUID } from 'node:crypto';
import type {
  ClientShelfLifeRule,
  CutoffStatus,
  LineShelfLifeEvaluation,
  OrderPriorityTier,
  OrderPromiseEvaluation,
  OrderPromiseOverview,
  OrderPromiseStatus,
  OrderReleaseDecision,
  OrderReleasePolicy,
  ReleaseDecisionType,
  UpdateOrderCommitmentsInput,
  UpsertClientShelfLifeRuleInput,
  UpsertOrderReleasePolicyInput,
  WorkloadSnapshot,
} from '@ops/contracts';
import type { Role } from '@ops/contracts';
import { WH08_MANAGE_ROLES, WH08_READ_ROLES } from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { withTransaction } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { getTodayDateStr } from '../../utils/dates.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh08Service } from '../wh08/wh08.service.js';

type DbQueryClient = Pick<DbPool, 'query'>;

function assertHasRole(principal: RequestPrincipal, allowed: readonly Role[]): void {
  if (!principal.roles.some((r) => allowed.includes(r))) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'Insufficient role permissions for order promise operation.',
    });
  }
}

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toDateStr(v: Date | string | null): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function roundQty(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function daysBetween(targetDate: Date, expiryDateStr: string): number {
  const exp = new Date(`${expiryDateStr.slice(0, 10)}T00:00:00.000Z`);
  const ref = new Date(`${targetDate.toISOString().slice(0, 10)}T00:00:00.000Z`);
  return Math.floor((exp.getTime() - ref.getTime()) / 86_400_000);
}

function computeLocalCutoffUtc(cutoffTimeLocal: string, timeZone: string, now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const localNowStr = `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:00Z`;
  const targetCutoffStr = `${get('year')}-${get('month')}-${get('day')}T${cutoffTimeLocal}:00Z`;

  const offsetMs = new Date(localNowStr).getTime() - now.getTime();
  return new Date(new Date(targetCutoffStr).getTime() - offsetMs);
}

export class OrderPromiseService {
  private readonly wh08Service: Wh08Service;

  constructor(private readonly pool: DbPool | null) {
    this.wh08Service = new Wh08Service(pool);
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

  private async getWorkloadSnapshot(client: DbQueryClient, warehouseId: string): Promise<WorkloadSnapshot> {
    const pickRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM pick_tasks WHERE warehouse_id = $1 AND status IN ('pending', 'assigned', 'in_progress')`,
      [warehouseId],
    );
    const packRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM pack_tasks WHERE warehouse_id = $1 AND status IN ('pending', 'assigned', 'in_progress')`,
      [warehouseId],
    );
    const waveRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM pick_waves WHERE warehouse_id = $1 AND status IN ('released', 'in_progress')`,
      [warehouseId],
    );
    const replRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM replenishment_recommendations WHERE warehouse_id = $1 AND status IN ('suggested', 'planned', 'assigned', 'in_progress')`,
      [warehouseId],
    );
    const workRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM work_items WHERE warehouse_id = $1 AND status IN ('queued', 'assigned', 'in_progress')`,
      [warehouseId],
    );
    const labourRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM shift_assignments WHERE warehouse_id = $1 AND attendance_status = 'checked_in'`,
      [warehouseId],
    );
    const pendingRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM outbound_orders WHERE warehouse_id = $1 AND status IN ('confirmed', 'allocated', 'partially_allocated', 'backordered')`,
      [warehouseId],
    );

    return {
      activePickTasks: Number(pickRes.rows[0]?.cnt ?? 0),
      activePackTasks: Number(packRes.rows[0]?.cnt ?? 0),
      activeWaves: Number(waveRes.rows[0]?.cnt ?? 0),
      pendingReplenishments: Number(replRes.rows[0]?.cnt ?? 0),
      activeWorkItems: Number(workRes.rows[0]?.cnt ?? 0),
      checkedInWorkers: Number(labourRes.rows[0]?.cnt ?? 0),
      pendingReleaseOrders: Number(pendingRes.rows[0]?.cnt ?? 0),
    };
  }

  private mapRule(r: QueryResultRow): ClientShelfLifeRule {
    return {
      id: r.id,
      warehouseId: r.warehouse_id,
      clientId: r.client_id,
      productId: r.product_id,
      minRemainingShelfLifeDays: r.min_remaining_shelf_life_days !== null ? Number(r.min_remaining_shelf_life_days) : null,
      minRemainingShelfLifePct: r.min_remaining_shelf_life_pct !== null ? Number(r.min_remaining_shelf_life_pct) : null,
      allowMissingExpiry: Boolean(r.allow_missing_expiry),
      allowOverride: Boolean(r.allow_override),
      isActive: Boolean(r.is_active),
      version: Number(r.version),
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    };
  }

  private mapPolicy(r: QueryResultRow): OrderReleasePolicy {
    return {
      id: r.id,
      warehouseId: r.warehouse_id,
      clientId: r.client_id,
      policyName: r.policy_name,
      cutoffTimeLocal: r.cutoff_time_local,
      approachWindowMinutes: Number(r.approach_window_minutes),
      maxActivePickTasks: r.max_active_pick_tasks !== null ? Number(r.max_active_pick_tasks) : null,
      maxActivePackTasks: r.max_active_pack_tasks !== null ? Number(r.max_active_pack_tasks) : null,
      maxPendingReleaseOrders: r.max_pending_release_orders !== null ? Number(r.max_pending_release_orders) : null,
      allowUrgentBypassCapacity: Boolean(r.allow_urgent_bypass_capacity),
      isActive: Boolean(r.is_active),
      version: Number(r.version),
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    };
  }

  private mapEvaluation(r: QueryResultRow): OrderPromiseEvaluation {
    return {
      id: r.id,
      warehouseId: r.warehouse_id,
      clientId: r.client_id,
      orderId: r.order_id,
      orderNumber: r.order_number ?? undefined,
      orderVersion: Number(r.order_version),
      promiseStatus: r.promise_status,
      priorityTier: r.priority_tier,
      priorityReason: r.priority_reason,
      cutoffStatus: r.cutoff_status,
      cutoffAt: r.cutoff_at ? toIso(r.cutoff_at) : null,
      totalOrderedQty: Number(r.total_ordered_qty),
      totalEligibleQty: Number(r.total_eligible_qty),
      totalShortfallQty: Number(r.total_shortfall_qty),
      shelfLifePassed: Boolean(r.shelf_life_passed),
      capacityPassed: Boolean(r.capacity_passed),
      blockingReasons: Array.isArray(r.blocking_reasons) ? r.blocking_reasons : [],
      lineEvaluations: Array.isArray(r.line_evaluations) ? r.line_evaluations : [],
      evaluatedBy: r.evaluated_by,
      evaluatedAt: toIso(r.evaluated_at),
    };
  }

  private mapDecision(r: QueryResultRow): OrderReleaseDecision {
    return {
      id: r.id,
      warehouseId: r.warehouse_id,
      clientId: r.client_id,
      orderId: r.order_id,
      orderNumber: r.order_number ?? undefined,
      evaluationId: r.evaluation_id,
      decision: r.decision,
      priorityTier: r.priority_tier,
      priorityReason: r.priority_reason,
      shelfLifeResult: r.shelf_life_result,
      capacityResult: r.capacity_result,
      cutoffStatus: r.cutoff_status,
      blockingCondition: r.blocking_condition,
      workloadSnapshot: r.workload_snapshot,
      actorId: r.actor_id,
      actorRole: r.actor_role,
      createdAt: toIso(r.created_at),
    };
  }

  async getOverview(warehouseId: string, principal: RequestPrincipal): Promise<OrderPromiseOverview> {
    assertHasRole(principal, WH08_READ_ROLES);
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();

    const [whRes, workload, rulesRes, policiesRes, evalRes, decRes, ordersRes] = await Promise.all([
      pool.query<{ timezone: string }>(`SELECT timezone FROM warehouses WHERE id = $1`, [warehouseId]),
      this.getWorkloadSnapshot(pool, warehouseId),
      pool.query(`SELECT * FROM client_shelf_life_rules WHERE warehouse_id = $1 ORDER BY created_at DESC LIMIT 100`, [warehouseId]),
      pool.query(`SELECT * FROM order_release_policies WHERE warehouse_id = $1 ORDER BY created_at DESC LIMIT 100`, [warehouseId]),
      pool.query(
        `SELECT e.*, o.order_number
         FROM order_promise_evaluations e
         JOIN outbound_orders o ON o.id = e.order_id
         WHERE e.warehouse_id = $1
         ORDER BY e.evaluated_at DESC
         LIMIT 100`,
        [warehouseId],
      ),
      pool.query(
        `SELECT d.*, o.order_number
         FROM order_release_decisions d
         JOIN outbound_orders o ON o.id = d.order_id
         WHERE d.warehouse_id = $1
         ORDER BY d.created_at DESC
         LIMIT 100`,
        [warehouseId],
      ),
      pool.query(
        `SELECT id, order_number, client_id, status, priority, promise_status,
                requested_delivery_date, promised_delivery_date, cutoff_at, version
         FROM outbound_orders
         WHERE warehouse_id = $1 AND status <> 'cancelled'
         ORDER BY created_at DESC
         LIMIT 100`,
        [warehouseId],
      ),
    ]);

    if (whRes.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
    }

    return {
      warehouseId,
      warehouseTimezone: whRes.rows[0]!.timezone,
      workload,
      shelfLifeRules: rulesRes.rows.map((r) => this.mapRule(r)),
      releasePolicies: policiesRes.rows.map((r) => this.mapPolicy(r)),
      evaluations: evalRes.rows.map((r) => this.mapEvaluation(r)),
      decisions: decRes.rows.map((r) => this.mapDecision(r)),
      orders: ordersRes.rows.map((o) => ({
        id: o.id,
        orderNumber: o.order_number,
        clientId: o.client_id,
        status: o.status,
        priority: o.priority,
        promiseStatus: o.promise_status,
        requestedDeliveryDate: toDateStr(o.requested_delivery_date),
        promisedDeliveryDate: toDateStr(o.promised_delivery_date),
        cutoffAt: o.cutoff_at ? toIso(o.cutoff_at) : null,
        version: Number(o.version),
      })),
    };
  }

  async upsertShelfLifeRule(
    input: UpsertClientShelfLifeRuleInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ClientShelfLifeRule> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    return withTransaction(this.requirePool(), async (tx) => {
      const allocRes = await tx.query(
        `SELECT 1 FROM client_warehouse_allocations WHERE client_id = $1 AND warehouse_id = $2 AND is_active = true`,
        [input.clientId, input.warehouseId],
      );
      if (allocRes.rows.length === 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Client is not actively allocated to this warehouse.',
        });
      }

      if (input.productId) {
        await tx.query(
          `UPDATE client_shelf_life_rules
           SET is_active = false, updated_at = CURRENT_TIMESTAMP
           WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3 AND is_active = true`,
          [input.warehouseId, input.clientId, input.productId],
        );
      } else {
        await tx.query(
          `UPDATE client_shelf_life_rules
           SET is_active = false, updated_at = CURRENT_TIMESTAMP
           WHERE warehouse_id = $1 AND client_id = $2 AND product_id IS NULL AND is_active = true`,
          [input.warehouseId, input.clientId],
        );
      }

      const id = randomUUID();
      const inserted = await tx.query(
        `INSERT INTO client_shelf_life_rules (
           id, warehouse_id, client_id, product_id,
           min_remaining_shelf_life_days, min_remaining_shelf_life_pct,
           allow_missing_expiry, allow_override, is_active, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, $9)
         RETURNING *`,
        [
          id,
          input.warehouseId,
          input.clientId,
          input.productId ?? null,
          input.minRemainingShelfLifeDays ?? null,
          input.minRemainingShelfLifePct ?? null,
          input.allowMissingExpiry,
          input.allowOverride,
          actor.actorId,
        ],
      );

      return this.mapRule(inserted.rows[0]!);
    });
  }

  async upsertReleasePolicy(
    input: UpsertOrderReleasePolicyInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<OrderReleasePolicy> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    return withTransaction(this.requirePool(), async (tx) => {
      if (input.clientId) {
        await tx.query(
          `UPDATE order_release_policies
           SET is_active = false, updated_at = CURRENT_TIMESTAMP
           WHERE warehouse_id = $1 AND client_id = $2 AND is_active = true`,
          [input.warehouseId, input.clientId],
        );
      } else {
        await tx.query(
          `UPDATE order_release_policies
           SET is_active = false, updated_at = CURRENT_TIMESTAMP
           WHERE warehouse_id = $1 AND client_id IS NULL AND is_active = true`,
          [input.warehouseId],
        );
      }

      const id = randomUUID();
      const inserted = await tx.query(
        `INSERT INTO order_release_policies (
           id, warehouse_id, client_id, policy_name, cutoff_time_local,
           approach_window_minutes, max_active_pick_tasks, max_active_pack_tasks,
           max_pending_release_orders, allow_urgent_bypass_capacity, is_active, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, $11)
         RETURNING *`,
        [
          id,
          input.warehouseId,
          input.clientId ?? null,
          input.policyName,
          input.cutoffTimeLocal ?? null,
          input.approachWindowMinutes,
          input.maxActivePickTasks ?? null,
          input.maxActivePackTasks ?? null,
          input.maxPendingReleaseOrders ?? null,
          input.allowUrgentBypassCapacity,
          actor.actorId,
        ],
      );

      return this.mapPolicy(inserted.rows[0]!);
    });
  }

  async updateOrderCommitments(
    orderId: string,
    input: UpdateOrderCommitmentsInput,
    principal: RequestPrincipal,
  ) {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const ordRes = await tx.query<{ warehouse_id: string }>(
        `SELECT warehouse_id FROM outbound_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      if (ordRes.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, ordRes.rows[0]!.warehouse_id);

      const updated = await tx.query(
        `UPDATE outbound_orders
         SET requested_delivery_date = COALESCE($2, requested_delivery_date),
             promised_delivery_date = COALESCE($3, promised_delivery_date),
             cutoff_at = COALESCE($4::timestamptz, cutoff_at),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING id, order_number, requested_delivery_date, promised_delivery_date, cutoff_at, promise_status`,
        [
          orderId,
          input.requestedDeliveryDate ?? null,
          input.promisedDeliveryDate ?? null,
          input.cutoffAt ?? null,
        ],
      );
      const row = updated.rows[0]!;
      return {
        id: row.id,
        orderNumber: row.order_number,
        requestedDeliveryDate: toDateStr(row.requested_delivery_date),
        promisedDeliveryDate: toDateStr(row.promised_delivery_date),
        cutoffAt: row.cutoff_at ? toIso(row.cutoff_at) : null,
        promiseStatus: row.promise_status,
      };
    });
  }

  private async runEvaluationInTx(
    tx: DbQueryClient,
    orderId: string,
    actorId: string,
    now: Date,
  ): Promise<{
    order: QueryResultRow;
    evaluation: OrderPromiseEvaluation;
    workload: WorkloadSnapshot;
    blockingReasons: string[];
    capacityReasons: string[];
  }> {
    const ordRes = await tx.query(
      `SELECT o.*, w.timezone AS warehouse_timezone
       FROM outbound_orders o
       JOIN warehouses w ON w.id = o.warehouse_id
       WHERE o.id = $1
       FOR UPDATE OF o`,
      [orderId],
    );
    if (ordRes.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
    }
    const order = ordRes.rows[0]!;

    const linesRes = await tx.query(
      `SELECT l.*, p.sku_code, p.track_expiry, p.shelf_life_days, p.min_remaining_shelf_life_days
       FROM outbound_order_lines l
       JOIN products p ON p.id = l.product_id
       WHERE l.order_id = $1 AND l.line_status <> 'cancelled'
       ORDER BY l.line_number ASC`,
      [orderId],
    );
    const policyRes = await tx.query(
      `SELECT * FROM order_release_policies
       WHERE warehouse_id = $1 AND is_active = true AND (client_id = $2 OR client_id IS NULL)
       ORDER BY client_id NULLS LAST
       LIMIT 1`,
      [order.warehouse_id, order.client_id],
    );
    const workload = await this.getWorkloadSnapshot(tx, order.warehouse_id);

    const whTzRes = await tx.query<{ timezone: string | null }>(
      `SELECT timezone FROM warehouses WHERE id = $1`,
      [order.warehouse_id],
    );
    const todayInWh = getTodayDateStr(whTzRes.rows[0]?.timezone, now);
    const policy = policyRes.rows[0] ? this.mapPolicy(policyRes.rows[0]) : null;
    const referenceDateStr =
      toDateStr(order.promised_delivery_date) ??
      toDateStr(order.requested_delivery_date) ??
      todayInWh;
    const referenceDate = new Date(`${referenceDateStr}T00:00:00.000Z`);

    const lineEvaluations: LineShelfLifeEvaluation[] = [];
    const blockingReasons: string[] = [];
    let totalOrderedQty = 0;
    let totalEligibleQty = 0;
    let totalShortfallQty = 0;
    let shelfLifePassed = true;

    for (const line of linesRes.rows) {
      const orderedQty = Number(line.ordered_base_qty);
      const alreadyAllocatedQty = Number(line.allocated_base_qty);
      totalOrderedQty = roundQty(totalOrderedQty + orderedQty);

      // Resolve client shelf-life rule: SKU-specific -> Client default -> Product MRSL
      const ruleRes = await tx.query(
        `SELECT * FROM client_shelf_life_rules
         WHERE warehouse_id = $1 AND client_id = $2 AND is_active = true
           AND (product_id = $3 OR product_id IS NULL)
         ORDER BY product_id NULLS LAST
         LIMIT 1`,
        [order.warehouse_id, order.client_id, line.product_id],
      );
      const rule = ruleRes.rows[0] ? this.mapRule(ruleRes.rows[0]) : null;

      let requiredMinDays: number | null =
        line.min_remaining_shelf_life_days !== null ? Number(line.min_remaining_shelf_life_days) : null;
      const lineReasons: string[] = [];

      if (rule) {
        let ruleDays = rule.minRemainingShelfLifeDays;
        if (rule.minRemainingShelfLifePct !== null) {
          if (line.shelf_life_days !== null && Number(line.shelf_life_days) > 0) {
            const pctDays = Math.ceil((rule.minRemainingShelfLifePct / 100) * Number(line.shelf_life_days));
            ruleDays = ruleDays !== null ? Math.max(ruleDays, pctDays) : pctDays;
          } else {
            lineReasons.push(
              `Client shelf-life percentage (${rule.minRemainingShelfLifePct}%) configured but product shelf_life_days is missing.`,
            );
          }
        }
        if (ruleDays !== null) {
          requiredMinDays = requiredMinDays !== null ? Math.max(requiredMinDays, ruleDays) : ruleDays;
        }
      }

      const balRes = await tx.query(
        `SELECT on_hand_qty_base, reserved_qty_base, stock_state, expiry_date
         FROM inventory_balances
         WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3`,
        [order.warehouse_id, order.client_id, line.product_id],
      );

      let eligibleQty = 0;
      let belowShelfLifeQty = 0;
      let expiredQty = 0;
      let missingExpiryQty = 0;
      let quarantinedOrBlockedQty = 0;
      let reservedOtherQty = 0;

      const overrideApproved = Boolean(line.shelf_life_override_approved_by);
      const allowMissingExpiry = rule?.allowMissingExpiry ?? false;
      const allowOverride = rule?.allowOverride ?? true;

      const classifyStock = (qty: number, expiryDateRaw: string | Date | null): void => {
        if (!line.track_expiry) {
          eligibleQty = roundQty(eligibleQty + qty);
          return;
        }
        const expStr = toDateStr(expiryDateRaw);
        if (!expStr) {
          if (allowMissingExpiry) {
            eligibleQty = roundQty(eligibleQty + qty);
          } else {
            missingExpiryQty = roundQty(missingExpiryQty + qty);
          }
          return;
        }
        const remDays = daysBetween(referenceDate, expStr);
        if (remDays < 0) {
          expiredQty = roundQty(expiredQty + qty);
          return;
        }
        if (requiredMinDays !== null && remDays < requiredMinDays) {
          if (overrideApproved && allowOverride) {
            eligibleQty = roundQty(eligibleQty + qty);
          } else {
            belowShelfLifeQty = roundQty(belowShelfLifeQty + qty);
          }
          return;
        }
        eligibleQty = roundQty(eligibleQty + qty);
      };

      if (alreadyAllocatedQty > 0) {
        if (!line.track_expiry) {
          eligibleQty = roundQty(eligibleQty + alreadyAllocatedQty);
        } else {
          const allocRes = await tx.query<{ allocated_base_qty: string | number; expiry_date: Date | string | null }>(
            `SELECT allocated_base_qty, expiry_date
             FROM order_allocations
             WHERE order_line_id = $1 AND status IN ('reserved', 'released_to_picking', 'partially_picked', 'picked')`,
            [line.id],
          );
          if (allocRes.rows.length === 0) {
            eligibleQty = roundQty(eligibleQty + alreadyAllocatedQty);
          } else {
            for (const alloc of allocRes.rows) {
              classifyStock(Number(alloc.allocated_base_qty), alloc.expiry_date);
            }
          }
        }
      }

      for (const bal of balRes.rows) {
        const onHand = Number(bal.on_hand_qty_base);
        const reserved = Number(bal.reserved_qty_base);
        const free = roundQty(Math.max(0, onHand - reserved));

        if (bal.stock_state !== 'available') {
          quarantinedOrBlockedQty = roundQty(quarantinedOrBlockedQty + onHand);
          continue;
        }
        if (reserved > 0) {
          reservedOtherQty = roundQty(reservedOtherQty + reserved);
        }
        if (free <= 0) continue;

        classifyStock(free, bal.expiry_date);
      }

      const cappedEligible = Math.min(orderedQty, eligibleQty);
      const lineShortfall = roundQty(Math.max(0, orderedQty - cappedEligible));
      totalEligibleQty = roundQty(totalEligibleQty + cappedEligible);
      totalShortfallQty = roundQty(totalShortfallQty + lineShortfall);

      const lineEligible = lineShortfall === 0;
      if (!lineEligible) {
        if (belowShelfLifeQty > 0 || expiredQty > 0 || missingExpiryQty > 0) {
          shelfLifePassed = false;
          if (belowShelfLifeQty > 0) {
            lineReasons.push(
              `SKU ${line.sku_code}: ${belowShelfLifeQty} units below required ${requiredMinDays}d remaining shelf life.`,
            );
          }
          if (expiredQty > 0) {
            lineReasons.push(`SKU ${line.sku_code}: ${expiredQty} units are expired.`);
          }
          if (missingExpiryQty > 0) {
            lineReasons.push(`SKU ${line.sku_code}: ${missingExpiryQty} units lack expiry dates.`);
          }
        }
        if (lineShortfall > belowShelfLifeQty + expiredQty + missingExpiryQty) {
          lineReasons.push(`SKU ${line.sku_code}: short ${lineShortfall} units of eligible available stock.`);
        }
        blockingReasons.push(...lineReasons);
      }

      lineEvaluations.push({
        orderLineId: line.id,
        productId: line.product_id,
        skuCode: line.sku_code,
        orderedBaseQty: orderedQty,
        eligibleQty: cappedEligible,
        belowShelfLifeQty,
        expiredQty,
        missingExpiryQty,
        quarantinedOrBlockedQty,
        reservedOtherQty,
        requiredMinDays,
        overrideApproved,
        eligible: lineEligible,
        reasons: lineReasons,
      });
    }

    // Cutoff calculation
    let effectiveCutoffAt: Date | null = order.cutoff_at ? new Date(order.cutoff_at) : null;
    if (!effectiveCutoffAt && policy?.cutoffTimeLocal) {
      effectiveCutoffAt = computeLocalCutoffUtc(policy.cutoffTimeLocal, order.warehouse_timezone, now);
    }

    let cutoffStatus: CutoffStatus = 'not_configured';
    if (effectiveCutoffAt) {
      const diffMs = effectiveCutoffAt.getTime() - now.getTime();
      const approachMs = (policy?.approachWindowMinutes ?? 120) * 60_000;
      if (diffMs < 0) cutoffStatus = 'missed';
      else if (diffMs <= approachMs) cutoffStatus = 'approaching';
      else cutoffStatus = 'on_track';
    }

    // Capacity evaluation
    const capacityReasons: string[] = [];
    if (policy) {
      if (policy.maxActivePickTasks !== null && workload.activePickTasks >= policy.maxActivePickTasks) {
        capacityReasons.push(
          `Active pick tasks (${workload.activePickTasks}) reached limit (${policy.maxActivePickTasks}).`,
        );
      }
      if (policy.maxActivePackTasks !== null && workload.activePackTasks >= policy.maxActivePackTasks) {
        capacityReasons.push(
          `Active pack tasks (${workload.activePackTasks}) reached limit (${policy.maxActivePackTasks}).`,
        );
      }
      if (policy.maxPendingReleaseOrders !== null && workload.pendingReleaseOrders > policy.maxPendingReleaseOrders) {
        capacityReasons.push(
          `Pending release orders (${workload.pendingReleaseOrders}) exceed limit (${policy.maxPendingReleaseOrders}).`,
        );
      }
    }

    const urgentBypass = order.priority === 'urgent' && (policy?.allowUrgentBypassCapacity ?? false);
    const capacityPassed = capacityReasons.length === 0 || urgentBypass;
    if (!capacityPassed) {
      blockingReasons.push(...capacityReasons);
    }

    // Promise status & priority tier
    let promiseStatus: OrderPromiseStatus = 'eligible';
    if (order.status === 'draft' || order.status === 'cancelled') {
      promiseStatus = 'blocked_hold';
      blockingReasons.push(`Order is in '${order.status}' status.`);
    } else if (!shelfLifePassed) {
      promiseStatus = 'blocked_shelf_life';
    } else if (totalShortfallQty > 0) {
      promiseStatus = totalEligibleQty > 0 && order.allow_partial_allocation ? 'partial_eligible' : 'blocked_inventory';
    } else if (!capacityPassed) {
      promiseStatus = 'deferred_capacity';
    }

    let priorityTier: OrderPriorityTier = 'standard';
    let priorityReason = 'Standard fulfillment schedule.';
    const todayStr = now.toISOString().slice(0, 10);
    if (promiseStatus === 'blocked_hold' || promiseStatus === 'blocked_inventory' || promiseStatus === 'blocked_shelf_life') {
      priorityTier = 'blocked';
      priorityReason = blockingReasons[0] ?? 'Blocked by eligibility or inventory shortfall.';
    } else if (order.priority === 'urgent' || cutoffStatus === 'missed') {
      priorityTier = 'urgent';
      priorityReason =
        cutoffStatus === 'missed'
          ? 'Order has missed the applicable warehouse cutoff.'
          : 'Order marked urgent by customer/operations.';
    } else if (cutoffStatus === 'approaching') {
      priorityTier = 'approaching_cutoff';
      priorityReason = `Order is within ${policy?.approachWindowMinutes ?? 120} minutes of cutoff.`;
    } else if (
      toDateStr(order.promised_delivery_date) === todayStr ||
      toDateStr(order.requested_delivery_date) === todayStr ||
      order.priority === 'high'
    ) {
      priorityTier = 'due_today';
      priorityReason = 'Order has same-day delivery commitment or high priority.';
    }

    const evalId = randomUUID();
    const insertedEval = await tx.query(
      `INSERT INTO order_promise_evaluations (
         id, warehouse_id, client_id, order_id, order_version,
         promise_status, priority_tier, priority_reason, cutoff_status, cutoff_at,
         total_ordered_qty, total_eligible_qty, total_shortfall_qty,
         shelf_life_passed, capacity_passed, blocking_reasons, line_evaluations, evaluated_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17::jsonb, $18)
       RETURNING *`,
      [
        evalId,
        order.warehouse_id,
        order.client_id,
        order.id,
        order.version,
        promiseStatus,
        priorityTier,
        priorityReason,
        cutoffStatus,
        effectiveCutoffAt ? effectiveCutoffAt.toISOString() : null,
        totalOrderedQty,
        totalEligibleQty,
        totalShortfallQty,
        shelfLifePassed,
        capacityPassed,
        JSON.stringify(blockingReasons),
        JSON.stringify(lineEvaluations),
        actorId,
      ],
    );

    await tx.query(
      `UPDATE outbound_orders
       SET promise_status = $2,
           last_promise_evaluated_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [order.id, promiseStatus],
    );

    const evaluation = this.mapEvaluation({
      ...insertedEval.rows[0]!,
      order_number: order.order_number,
    });

    return { order, evaluation, workload, blockingReasons, capacityReasons };
  }

  async evaluateOrderPromise(
    orderId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<OrderPromiseEvaluation> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const ordCheck = await tx.query<{ warehouse_id: string }>(
        `SELECT warehouse_id FROM outbound_orders WHERE id = $1`,
        [orderId],
      );
      if (ordCheck.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, ordCheck.rows[0]!.warehouse_id);

      const { evaluation } = await this.runEvaluationInTx(tx, orderId, actor.actorId, new Date());
      return evaluation;
    });
  }

  async evaluateAndReleaseOrder(
    orderId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ released: boolean; evaluation: OrderPromiseEvaluation; decision: OrderReleaseDecision }> {
    assertHasRole(principal, WH08_MANAGE_ROLES);

    const outcome = await withTransaction(this.requirePool(), async (tx) => {
      const ordCheck = await tx.query<{ warehouse_id: string; status: string }>(
        `SELECT warehouse_id, status FROM outbound_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      if (ordCheck.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, ordCheck.rows[0]!.warehouse_id);

      if (ordCheck.rows[0]!.status === 'released_to_picking') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Order has already been released to picking.',
        });
      }

      const { order, evaluation, workload, blockingReasons } = await this.runEvaluationInTx(
        tx,
        orderId,
        actor.actorId,
        new Date(),
      );

      let decisionType: ReleaseDecisionType;
      let canRelease = false;

      if (order.status === 'draft' || order.status === 'cancelled') {
        decisionType = 'blocked_hold';
      } else if (!evaluation.shelfLifePassed) {
        decisionType = 'blocked_shelf_life';
      } else if (
        evaluation.promiseStatus === 'blocked_inventory' ||
        !['allocated', 'partially_allocated'].includes(order.status) ||
        (order.status === 'partially_allocated' && !order.allow_partial_allocation)
      ) {
        decisionType = 'blocked_inventory';
      } else if (!evaluation.capacityPassed) {
        decisionType = 'deferred_capacity';
      } else {
        decisionType = 'released';
        canRelease = true;
      }

      const decId = randomUUID();
      const insertedDec = await tx.query(
        `INSERT INTO order_release_decisions (
           id, warehouse_id, client_id, order_id, evaluation_id,
           decision, priority_tier, priority_reason, shelf_life_result,
           capacity_result, cutoff_status, blocking_condition, workload_snapshot,
           actor_id, actor_role
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15)
         RETURNING *`,
        [
          decId,
          order.warehouse_id,
          order.client_id,
          order.id,
          evaluation.id,
          decisionType,
          evaluation.priorityTier,
          evaluation.priorityReason,
          evaluation.shelfLifePassed ? 'passed' : 'failed',
          evaluation.capacityPassed ? 'passed' : 'throttled',
          evaluation.cutoffStatus,
          blockingReasons.join(' | ') || null,
          JSON.stringify(workload),
          actor.actorId,
          actor.actorRole,
        ],
      );

      const decision = this.mapDecision({
        ...insertedDec.rows[0]!,
        order_number: order.order_number,
      });

      return { canRelease, orderVersion: Number(order.version), evaluation, decision };
    });

    if (outcome.canRelease) {
      await this.wh08Service.releaseToPicking(orderId, { version: outcome.orderVersion }, principal, actor);
    }

    return {
      released: outcome.canRelease,
      evaluation: outcome.evaluation,
      decision: outcome.decision,
    };
  }

  async reEvaluateDeferredOrders(
    warehouseId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ evaluatedCount: number; readyCount: number; evaluations: OrderPromiseEvaluation[] }> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    assertWarehouseScope(principal, warehouseId);

    return withTransaction(this.requirePool(), async (tx) => {
      const deferredRes = await tx.query<{ id: string }>(
        `SELECT id FROM outbound_orders
         WHERE warehouse_id = $1
           AND promise_status = 'deferred_capacity'
           AND status NOT IN ('released_to_picking', 'cancelled')
         ORDER BY created_at ASC`,
        [warehouseId],
      );

      const evaluations: OrderPromiseEvaluation[] = [];
      let readyCount = 0;

      for (const row of deferredRes.rows) {
        const { order, evaluation, workload, blockingReasons } = await this.runEvaluationInTx(
          tx,
          row.id,
          actor.actorId,
          new Date(),
        );
        evaluations.push(evaluation);

        if (evaluation.capacityPassed && evaluation.shelfLifePassed && evaluation.promiseStatus === 'eligible') {
          readyCount += 1;
          await tx.query(
            `INSERT INTO order_release_decisions (
               id, warehouse_id, client_id, order_id, evaluation_id,
               decision, priority_tier, priority_reason, shelf_life_result,
               capacity_result, cutoff_status, blocking_condition, workload_snapshot,
               actor_id, actor_role
             ) VALUES ($1, $2, $3, $4, $5, 're_evaluated_ready', $6, $7, 'passed', 'passed', $8, $9, $10::jsonb, $11, $12)`,
            [
              randomUUID(),
              order.warehouse_id,
              order.client_id,
              order.id,
              evaluation.id,
              evaluation.priorityTier,
              evaluation.priorityReason,
              evaluation.cutoffStatus,
              blockingReasons.join(' | ') || null,
              JSON.stringify(workload),
              actor.actorId,
              actor.actorRole,
            ],
          );
        }
      }

      return {
        evaluatedCount: deferredRes.rows.length,
        readyCount,
        evaluations,
      };
    });
  }
}
