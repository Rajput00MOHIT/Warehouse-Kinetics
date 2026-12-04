import { createHash, randomUUID } from 'node:crypto';
import type {
  AdHocTransferInput,
  AssignMovementTaskInput,
  CancelMovementTaskInput,
  CreateMovementTaskInput,
  CreateSlottingRuleInput,
  EvaluateReplenishmentInput,
  EvaluateReplenishmentResult,
  ExecuteMovementTaskInput,
  InternalMovementException,
  InternalMovementExecution,
  InternalMovementTask,
  MovementExecutionListQuery,
  MovementTaskListQuery,
  ReplenishmentShortageAlert,
  ReplenishmentSlottingRule,
  ReportMovementExceptionInput,
  ResolveMovementExceptionInput,
  SlottingRuleListQuery,
  StockState,
  TaskVersionInput,
  UpdateSlottingRuleInput,
} from '@ops/contracts';
import { WH07_EXECUTE_ROLES, WH07_MANAGE_ROLES, WH07_READ_ROLES } from '@ops/contracts';
import { withTransaction, type DbPool, type TransactionContext } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { assertLocationsNotFrozenForCount } from '../wh06/wh06.service.js';
import { CapacityService } from '../capacity/capacity.service.js';
import { Wh06Repository } from '../wh06/wh06.repository.js';
import {
  Wh07Repository,
  type Wh07ContextRow,
  type Wh07LocationRow,
} from './wh07.repository.js';

const NON_STORAGE_TYPES = new Set(['receiving', 'dispatch', 'dock', 'yard']);

function roundQty(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) return;
  if (principal.warehouseIds.length === 0 || !principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have access to this warehouse.',
    });
  }
}

function assertHasRole(principal: RequestPrincipal, roles: readonly string[]): void {
  if (!principal.roles.some((r) => roles.includes(r))) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform this action.',
    });
  }
}

function getEffectiveWarehouseIds(
  principal: RequestPrincipal,
  requestedWarehouseId?: string,
): string[] | undefined {
  if (requestedWarehouseId) {
    assertWarehouseScope(principal, requestedWarehouseId);
    return [requestedWarehouseId];
  }
  if (principal.hasGlobalWarehouseAccess) return undefined;
  return principal.warehouseIds.length > 0 ? principal.warehouseIds : ['00000000-0000-0000-0000-000000000000'];
}

function computeFingerprint(payload: Record<string, unknown>): string {
  const sorted = Object.keys(payload)
    .sort()
    .reduce<Record<string, unknown>>((acc, k) => {
      acc[k] = payload[k];
      return acc;
    }, {});
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
}

export class Wh07Service {
  private readonly repo = new Wh07Repository();
  private readonly wh06Repo = new Wh06Repository();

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

  private validateContextAndTracking(
    ctx: Wh07ContextRow,
    input: {
      batchNumber?: string | null | undefined;
      serialNumber?: string | null | undefined;
      expiryDate?: string | null | undefined;
      qtyBase?: number;
    },
  ): void {
    if (ctx.warehouse_status !== 'active') {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Warehouse is not active.' });
    }
    if (!ctx.allocation_active) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Client warehouse allocation is not active.' });
    }
    if (ctx.product_status !== 'active') {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Product is not active.' });
    }
    if (ctx.track_batch && !input.batchNumber) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Batch number is required for batch-tracked products.' });
    }
    if (ctx.track_serial && !input.serialNumber) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Serial number is required for serial-tracked products.' });
    }
    if (ctx.track_expiry && !input.expiryDate) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Expiry date is required for expiry-tracked products.' });
    }
    if (input.qtyBase !== undefined) {
      if (ctx.base_uom === 'unit' && !Number.isInteger(input.qtyBase)) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Unit-based products require integer base quantities.' });
      }
      if (ctx.track_serial && input.qtyBase !== 1) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Serial-tracked movements must have base quantity 1.' });
      }
    }
  }

  private async validateDestinationLocation(
    db: TransactionContext,
    loc: Wh07LocationRow,
    ctx: Wh07ContextRow,
    params: {
      clientId: string;
      stockState: StockState;
      movedBaseQty: number;
      confirmAdvisoryCapacity?: boolean;
      requirePickReplenishEligible?: boolean;
    },
  ): Promise<{ advisoryUsed: boolean }> {
    if (loc.status !== 'active' || !loc.is_leaf_storable) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Destination location must be active and leaf-storable.',
      });
    }
    if (NON_STORAGE_TYPES.has(loc.location_type)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Destination location type "${loc.location_type}" is not valid for internal storage movement.`,
      });
    }
    if (params.stockState !== 'available' && loc.is_picking_eligible && loc.location_type !== 'quarantine') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot move ${params.stockState} stock into a picking-eligible location.`,
      });
    }
    if (params.requirePickReplenishEligible && (!loc.is_picking_eligible || !loc.is_replenishment_eligible)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Forward-pick destination must have both isPickingEligible and isReplenishmentEligible enabled.',
      });
    }
    if (
      (ctx.allocation_ownership_rule === 'dedicated_only' || loc.effective_client_mode === 'dedicated') &&
      loc.effective_client_id !== params.clientId
    ) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Destination location is dedicated to a different client.',
      });
    }
    if (loc.zone_environment_type !== ctx.environment_type) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Environment mismatch: product requires "${ctx.environment_type}", zone is "${loc.zone_environment_type}".`,
      });
    }
    if (loc.zone_hazard_class !== ctx.hazard_class) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Hazard mismatch: product is "${ctx.hazard_class}", zone is "${loc.zone_hazard_class}".`,
      });
    }
    if (loc.capacity_enforcement !== 'none' && params.movedBaseQty > 0) {
      const curRes = await db.query<{ on_hand: string; on_hand_weight: string }>(
        `SELECT COALESCE(SUM(ib.on_hand_qty_base), 0)::text AS on_hand,
                COALESCE(SUM(ib.on_hand_qty_base * COALESCE(p.weight_kg, 0)), 0)::text AS on_hand_weight
         FROM inventory_balances ib
         JOIN products p ON p.id = ib.product_id
         WHERE ib.warehouse_id = $1 AND ib.location_id = $2`,
        [loc.warehouse_id, loc.id],
      );
      const currentOnHand = parseFloat(curRes.rows[0]?.on_hand ?? '0');
      const currentWeight = parseFloat(curRes.rows[0]?.on_hand_weight ?? '0');

      const unitExceeded =
        loc.max_units !== null &&
        (loc.unit_of_measure === null || loc.unit_of_measure === 'unit') &&
        roundQty(currentOnHand + params.movedBaseQty) > loc.max_units;
      const weightKg = ctx.weight_kg !== null ? (typeof ctx.weight_kg === 'string' ? parseFloat(ctx.weight_kg) : ctx.weight_kg) : null;
      const maxWeight = loc.max_weight !== null ? (typeof loc.max_weight === 'string' ? parseFloat(loc.max_weight) : loc.max_weight) : null;
      const weightExceeded =
        maxWeight !== null && weightKg !== null && roundQty(currentWeight + weightKg * params.movedBaseQty) > maxWeight;

      if (unitExceeded || weightExceeded) {
        if (loc.capacity_enforcement === 'strict') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Destination location strict capacity limit exceeded.',
          });
        }
        if (loc.capacity_enforcement === 'advisory' && !params.confirmAdvisoryCapacity) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Destination location advisory capacity limit exceeded. Set confirmAdvisoryCapacity=true to proceed.',
          });
        }
        return { advisoryUsed: true };
      }
    }
    return { advisoryUsed: false };
  }

  async listSlottingRules(
    query: SlottingRuleListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: ReplenishmentSlottingRule[]; totalItems: number }> {
    assertHasRole(principal, WH07_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    return this.repo.listSlottingRules(pool, query, warehouseIds);
  }

  async createSlottingRule(
    input: CreateSlottingRuleInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ReplenishmentSlottingRule> {
    assertHasRole(principal, WH07_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const ctx = await this.repo.getContext(tx, input.warehouseId, input.clientId, input.productId);
      if (!ctx) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse, client allocation, or product not found.' });
      }
      this.validateContextAndTracking(ctx, {});

      const loc = await this.repo.getLocation(tx, input.warehouseId, input.pickLocationId);
      if (!loc) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick location not found.' });
      }
      await this.validateDestinationLocation(tx, loc, ctx, {
        clientId: input.clientId,
        stockState: 'available',
        movedBaseQty: 0,
        requirePickReplenishEligible: true,
      });

      if (input.preferredReplenishUom) {
        const mult = await this.repo.getProductUomMultiplier(tx, input.productId, input.preferredReplenishUom);
        if (mult === null) {
          throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Preferred replenish UOM is not configured on this product.' });
        }
      }

      try {
        const created = await this.repo.createSlottingRule(tx, {
          warehouseId: input.warehouseId,
          clientId: input.clientId,
          productId: input.productId,
          pickLocationId: input.pickLocationId,
          minQtyBase: roundQty(input.minQtyBase),
          maxQtyBase: roundQty(input.maxQtyBase),
          preferredReplenishUom: input.preferredReplenishUom ?? null,
          isActive: input.isActive ?? true,
          actorId: actor.actorId,
        });

        await this.wh06Repo.insertAuditLog(tx, {
          entityType: 'replenishment_slotting_rule',
          entityId: created.id,
          warehouseId: input.warehouseId,
          action: 'slotting_rule_created',
          actorId: actor.actorId,
          actorRole: actor.actorRole,
          sourceSystem: 'web_api',
          requestId: actor.requestId,
          previousValue: null,
          newValue: { minQtyBase: created.minQtyBase, maxQtyBase: created.maxQtyBase, pickLocationId: created.pickLocationId },
          reason: null,
        });
        return created;
      } catch (err: unknown) {
        if ((err as { code?: string }).code === '23505') {
          throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'A slotting rule already exists for this SKU and pick location.' });
        }
        throw err;
      }
    });
  }

  async updateSlottingRule(
    ruleId: string,
    input: UpdateSlottingRuleInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ReplenishmentSlottingRule> {
    assertHasRole(principal, WH07_MANAGE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.lockSlottingRuleById(tx, ruleId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Slotting rule not found.' });
      }
      assertWarehouseScope(principal, existing.warehouseId);

      const nextMin = input.minQtyBase !== undefined ? roundQty(input.minQtyBase) : existing.minQtyBase;
      const nextMax = input.maxQtyBase !== undefined ? roundQty(input.maxQtyBase) : existing.maxQtyBase;
      if (nextMax <= nextMin) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'maxQtyBase must be strictly greater than minQtyBase.' });
      }
      const nextUom = input.preferredReplenishUom !== undefined ? input.preferredReplenishUom : existing.preferredReplenishUom;
      if (nextUom) {
        const mult = await this.repo.getProductUomMultiplier(tx, existing.productId, nextUom);
        if (mult === null) {
          throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Preferred replenish UOM is not configured on this product.' });
        }
      }

      const updated = await this.repo.updateSlottingRule(tx, ruleId, input.version, {
        minQtyBase: nextMin,
        maxQtyBase: nextMax,
        preferredReplenishUom: nextUom,
        isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
        actorId: actor.actorId,
      });
      if (!updated) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Slotting rule version conflict.' });
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'replenishment_slotting_rule',
        entityId: updated.id,
        warehouseId: updated.warehouseId,
        action: 'slotting_rule_updated',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { minQtyBase: existing.minQtyBase, maxQtyBase: existing.maxQtyBase, isActive: existing.isActive },
        newValue: { minQtyBase: updated.minQtyBase, maxQtyBase: updated.maxQtyBase, isActive: updated.isActive },
        reason: null,
      });
      return updated;
    });
  }

  async evaluateReplenishment(
    input: EvaluateReplenishmentInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<EvaluateReplenishmentResult> {
    assertHasRole(principal, WH07_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const rules = await this.repo.lockActiveSlottingRulesForEvaluation(tx, {
        warehouseId: input.warehouseId,
        ...(input.clientId ? { clientId: input.clientId } : {}),
        ...(input.productId ? { productId: input.productId } : {}),
        ...(input.pickLocationId ? { pickLocationId: input.pickLocationId } : {}),
      });

      const tasksCreated: InternalMovementTask[] = [];
      const shortageAlerts: ReplenishmentShortageAlert[] = [];

      const plannedByBalanceKey = new Map<string, number>();

      for (const rule of rules) {
        const ctx = await this.repo.getContext(tx, rule.warehouseId, rule.clientId, rule.productId);
        if (!ctx || ctx.warehouse_status !== 'active' || !ctx.allocation_active || ctx.product_status !== 'active') {
          continue;
        }
        const pickLoc = await this.repo.getLocation(tx, rule.warehouseId, rule.pickLocationId);
        if (!pickLoc || pickLoc.status !== 'active' || !pickLoc.is_picking_eligible || !pickLoc.is_replenishment_eligible) {
          continue;
        }

        const pickAvail = await this.repo.getPickFaceAvailableQty(
          tx,
          rule.warehouseId,
          rule.clientId,
          rule.productId,
          rule.pickLocationId,
        );
        const openInbound = await this.repo.getOpenReplenishmentInboundQty(
          tx,
          rule.warehouseId,
          rule.clientId,
          rule.productId,
          rule.pickLocationId,
        );
        const effectivePick = roundQty(pickAvail + openInbound);
        if (effectivePick > rule.minQtyBase) {
          continue;
        }

        const deficit = roundQty(rule.maxQtyBase - effectivePick);
        if (deficit <= 0) continue;

        const reserves = await this.repo.findReserveBalancesForReplenishment(
          tx,
          rule.warehouseId,
          rule.clientId,
          rule.productId,
          rule.pickLocationId,
          ctx.picking_rule,
        );

        let remainingDeficit = deficit;
        let plannedTotal = 0;

        for (const resBal of reserves) {
          if (remainingDeficit <= 0) break;
          const balKey = `${resBal.locationId}:${resBal.batchNumber ?? ''}:${resBal.serialNumber ?? ''}:${resBal.expiryDate ?? ''}`;
          const alreadyPlanned = plannedByBalanceKey.get(balKey) ?? 0;
          const openReservedRes = await tx.query<{ planned: string }>(
            `SELECT COALESCE(SUM(target_qty_base - moved_qty_base), 0)::text AS planned
             FROM internal_movement_tasks
             WHERE warehouse_id = $1
               AND client_id = $2
               AND product_id = $3
               AND source_location_id = $4
               AND task_type = 'replenishment'
               AND status IN ('pending', 'assigned', 'in_progress', 'exception_hold')`,
            [rule.warehouseId, rule.clientId, rule.productId, resBal.locationId],
          );
          const alreadyOpenFromLoc = parseFloat(openReservedRes.rows[0]?.planned ?? '0');
          const effectiveAvail = roundQty(Math.max(0, resBal.availableQtyBase - alreadyPlanned - alreadyOpenFromLoc));
          if (effectiveAvail <= 0) continue;

          const allocQty = ctx.track_serial
            ? (remainingDeficit >= 1 && effectiveAvail >= 1 ? 1 : 0)
            : roundQty(Math.min(remainingDeficit, effectiveAvail));
          if (allocQty <= 0) continue;

          const task = await this.repo.createMovementTask(tx, {
            taskType: 'replenishment',
            warehouseId: rule.warehouseId,
            clientId: rule.clientId,
            productId: rule.productId,
            slottingRuleId: rule.id,
            sourceLocationId: resBal.locationId,
            suggestedSourceLocationId: resBal.locationId,
            destinationLocationId: rule.pickLocationId,
            stockState: 'available',
            batchNumber: resBal.batchNumber,
            serialNumber: resBal.serialNumber,
            expiryDate: resBal.expiryDate,
            targetQtyBase: allocQty,
            priority: input.priority ?? 'normal',
            assignedTo: null,
            idempotencyKey: null,
            actorId: actor.actorId,
          });
          tasksCreated.push(task);
          plannedByBalanceKey.set(balKey, roundQty(alreadyPlanned + allocQty));
          plannedTotal = roundQty(plannedTotal + allocQty);
          remainingDeficit = roundQty(remainingDeficit - allocQty);
        }

        if (remainingDeficit > 0) {
          shortageAlerts.push({
            slottingRuleId: rule.id,
            productId: rule.productId,
            pickLocationId: rule.pickLocationId,
            deficitQtyBase: deficit,
            plannedQtyBase: plannedTotal,
            shortageQtyBase: remainingDeficit,
          });
        }
      }

      if (tasksCreated.length > 0) {
        await this.wh06Repo.insertAuditLog(tx, {
          entityType: 'replenishment_evaluation',
          entityId: input.warehouseId,
          warehouseId: input.warehouseId,
          action: 'replenishment_evaluated',
          actorId: actor.actorId,
          actorRole: actor.actorRole,
          sourceSystem: 'web_api',
          requestId: actor.requestId,
          previousValue: null,
          newValue: { rulesEvaluated: rules.length, tasksCreated: tasksCreated.length, shortageAlerts: shortageAlerts.length },
          reason: null,
        });
      }

      return { rulesEvaluated: rules.length, tasksCreated, shortageAlerts };
    });
  }

  async listMovementTasks(
    query: MovementTaskListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: InternalMovementTask[]; totalItems: number }> {
    assertHasRole(principal, WH07_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    return this.repo.listMovementTasks(pool, query, warehouseIds);
  }

  async getMovementTaskDetail(
    taskId: string,
    principal: RequestPrincipal,
  ): Promise<{
    task: InternalMovementTask;
    executions: InternalMovementExecution[];
    exceptions: InternalMovementException[];
  }> {
    assertHasRole(principal, WH07_READ_ROLES);
    const pool = this.requirePool();
    const task = await this.repo.getTaskById(pool, taskId);
    if (!task) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Movement task not found.' });
    }
    assertWarehouseScope(principal, task.warehouseId);
    const [execs, exceptions] = await Promise.all([
      this.repo.listExecutions(pool, { taskId, page: 1, pageSize: 100, sortDir: 'desc' }, [task.warehouseId]),
      this.repo.listExceptionsForTask(pool, taskId),
    ]);
    return { task, executions: execs.items, exceptions };
  }

  async createMovementTask(
    input: CreateMovementTaskInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InternalMovementTask> {
    assertHasRole(principal, WH07_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      if (input.idempotencyKey) {
        const existing = await this.repo.findTaskByIdempotency(tx, input.warehouseId, input.idempotencyKey);
        if (existing) return existing;
      }

      const ctx = await this.repo.getContext(tx, input.warehouseId, input.clientId, input.productId);
      if (!ctx) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse, client allocation, or product not found.' });
      }
      this.validateContextAndTracking(ctx, {
        batchNumber: input.batchNumber,
        serialNumber: input.serialNumber,
        expiryDate: input.expiryDate,
        qtyBase: input.targetQtyBase,
      });

      const [srcLoc, dstLoc] = await Promise.all([
        this.repo.getLocation(tx, input.warehouseId, input.sourceLocationId),
        this.repo.getLocation(tx, input.warehouseId, input.destinationLocationId),
      ]);
      if (!srcLoc || srcLoc.status !== 'active' || !srcLoc.is_leaf_storable) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Source location must be active and leaf-storable.' });
      }
      if (!dstLoc) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Destination location not found.' });
      }
      await this.validateDestinationLocation(tx, dstLoc, ctx, {
        clientId: input.clientId,
        stockState: input.stockState,
        movedBaseQty: input.targetQtyBase,
        confirmAdvisoryCapacity: true,
      });

      const created = await this.repo.createMovementTask(tx, {
        taskType: 'internal_movement',
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        productId: input.productId,
        slottingRuleId: null,
        sourceLocationId: input.sourceLocationId,
        suggestedSourceLocationId: null,
        destinationLocationId: input.destinationLocationId,
        stockState: input.stockState,
        batchNumber: input.batchNumber ?? null,
        serialNumber: input.serialNumber ?? null,
        expiryDate: input.expiryDate ?? null,
        targetQtyBase: roundQty(input.targetQtyBase),
        priority: input.priority ?? 'normal',
        assignedTo: input.assignedTo ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        actorId: actor.actorId,
      });

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'internal_movement_task',
        entityId: created.id,
        warehouseId: created.warehouseId,
        action: 'movement_task_created',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { taskNumber: created.taskNumber, targetQtyBase: created.targetQtyBase },
        reason: null,
      });
      return created;
    });
  }

  async assignTask(
    taskId: string,
    input: AssignMovementTaskInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InternalMovementTask> {
    assertHasRole(principal, WH07_MANAGE_ROLES);
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Movement task not found.' });
      assertWarehouseScope(principal, task.warehouseId);
      if (!['pending', 'assigned'].includes(task.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot assign task in "${task.status}" status.` });
      }
      const assigneeActive = await this.repo.isUserActive(tx, input.assignedTo);
      if (!assigneeActive) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Assigned operator user not found or inactive.' });
      }
      const updated = await this.repo.updateTaskLifecycle(tx, taskId, input.version, {
        status: 'assigned',
        assignedTo: input.assignedTo,
        assignedAt: new Date().toISOString(),
      });
      if (!updated) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Task version conflict.' });
      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'internal_movement_task',
        entityId: taskId,
        warehouseId: task.warehouseId,
        action: 'movement_task_assigned',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { assignedTo: input.assignedTo },
        reason: null,
      });
      return updated;
    });
  }

  async claimTask(
    taskId: string,
    input: TaskVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InternalMovementTask> {
    assertHasRole(principal, WH07_EXECUTE_ROLES);
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Movement task not found.' });
      assertWarehouseScope(principal, task.warehouseId);
      if (task.status !== 'pending') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Only pending tasks can be claimed.' });
      }
      const updated = await this.repo.updateTaskLifecycle(tx, taskId, input.version, {
        status: 'assigned',
        assignedTo: principal.userId,
        assignedAt: new Date().toISOString(),
      });
      if (!updated) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Task version conflict.' });
      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'internal_movement_task',
        entityId: taskId,
        warehouseId: task.warehouseId,
        action: 'movement_task_claimed',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: null,
        reason: null,
      });
      return updated;
    });
  }

  async startTask(
    taskId: string,
    input: TaskVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InternalMovementTask> {
    assertHasRole(principal, WH07_EXECUTE_ROLES);
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Movement task not found.' });
      assertWarehouseScope(principal, task.warehouseId);
      if (!['pending', 'assigned'].includes(task.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot start task in "${task.status}" status.` });
      }
      const isManager = principal.roles.some((r) => WH07_MANAGE_ROLES.includes(r));
      if (task.assignedTo && task.assignedTo !== principal.userId && !isManager) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Task is assigned to a different operator.' });
      }
      const now = new Date().toISOString();
      const updated = await this.repo.updateTaskLifecycle(tx, taskId, input.version, {
        status: 'in_progress',
        assignedTo: task.assignedTo ?? principal.userId,
        assignedAt: task.assignedAt ?? now,
        startedAt: task.startedAt ?? now,
      });
      if (!updated) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Task version conflict.' });
      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'internal_movement_task',
        entityId: taskId,
        warehouseId: task.warehouseId,
        action: 'movement_task_started',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: null,
        reason: null,
      });
      return updated;
    });
  }

  async cancelTask(
    taskId: string,
    input: CancelMovementTaskInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InternalMovementTask> {
    assertHasRole(principal, WH07_MANAGE_ROLES);
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Movement task not found.' });
      assertWarehouseScope(principal, task.warehouseId);
      if (['completed', 'cancelled'].includes(task.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot cancel terminal task (${task.status}).` });
      }
      const rem = roundQty(task.targetQtyBase - task.movedQtyBase);
      const updated = await this.repo.updateTaskLifecycle(tx, taskId, input.version, {
        status: 'cancelled',
        shortageQtyBase: rem,
        cancelledAt: new Date().toISOString(),
        cancelledBy: actor.actorId,
        cancelReason: input.cancelReason,
      });
      if (!updated) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Task version conflict.' });
      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'internal_movement_task',
        entityId: taskId,
        warehouseId: task.warehouseId,
        action: 'movement_task_cancelled',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: null,
        reason: input.cancelReason,
      });
      return updated;
    });
  }

  private async postMovementExecution(
    tx: Parameters<Parameters<typeof withTransaction>[1]>[0],
    params: {
      executionMode: InternalMovementExecution['executionMode'];
      taskId: string | null;
      warehouseId: string;
      clientId: string;
      productId: string;
      fromLocationId: string;
      toLocationId: string;
      stockState: StockState;
      batchNumber: string | null;
      serialNumber: string | null;
      expiryDate: string | null;
      uomCode?: InternalMovementExecution['movedUomCode'] | undefined;
      qty: number;
      confirmAdvisoryCapacity?: boolean | undefined;
      reasonCode: string | null;
      reasonNotes: string | null;
      idempotencyKey?: string | undefined;
      requestFingerprint: string;
      actor: AuditActorContext;
      requirePickReplenishEligible?: boolean;
    },
  ): Promise<InternalMovementExecution> {
    if (params.idempotencyKey) {
      const existing = await this.repo.findExecutionByIdempotency(
        tx,
        params.warehouseId,
        params.idempotencyKey,
      );
      if (existing) {
        if (existing.requestFingerprint !== params.requestFingerprint) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key reused with a different request payload.',
          });
        }
        return { ...existing, idempotentReplay: true };
      }
    }

    const ctx = await this.repo.getContext(tx, params.warehouseId, params.clientId, params.productId);
    if (!ctx) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse, client allocation, or product not found.' });
    }
    await assertLocationsNotFrozenForCount(tx, params.warehouseId, [params.fromLocationId, params.toLocationId]);

    const uomCode = params.uomCode ?? ctx.base_uom;
    const multiplier = await this.repo.getProductUomMultiplier(tx, params.productId, uomCode);
    if (multiplier === null) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: `UOM "${uomCode}" is not configured for this product.` });
    }
    const movedBaseQty = roundQty(params.qty * multiplier);

    this.validateContextAndTracking(ctx, {
      batchNumber: params.batchNumber,
      serialNumber: params.serialNumber,
      expiryDate: params.expiryDate,
      qtyBase: movedBaseQty,
    });

    const [srcLoc, dstLoc] = await Promise.all([
      this.repo.getLocation(tx, params.warehouseId, params.fromLocationId),
      this.repo.getLocation(tx, params.warehouseId, params.toLocationId),
    ]);
    if (!srcLoc || srcLoc.status !== 'active' || !srcLoc.is_leaf_storable) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Source location must be active and leaf-storable.' });
    }
    if (!dstLoc) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Destination location not found.' });
    }

    const { advisoryUsed } = await this.validateDestinationLocation(tx, dstLoc, ctx, {
      clientId: params.clientId,
      stockState: params.stockState,
      movedBaseQty,
      ...(params.confirmAdvisoryCapacity !== undefined ? { confirmAdvisoryCapacity: params.confirmAdvisoryCapacity } : {}),
      ...(params.requirePickReplenishEligible !== undefined ? { requirePickReplenishEligible: params.requirePickReplenishEligible } : {}),
    });

    const capacitySvc = new CapacityService(this.pool);
    const compat = await capacitySvc.evaluateCompatibility(
      {
        warehouseId: params.warehouseId,
        locationId: params.toLocationId,
        productId: params.productId,
        qtyBase: movedBaseQty,
      },
      {
        userId: params.actor.actorId,
        roles: [params.actor.actorRole as never],
        hasGlobalWarehouseAccess: true,
        warehouseIds: [params.warehouseId],
      },
      tx as unknown as DbPool,
    );
    const envOrVolumeBlocking = compat.reasons.find(
      (r) =>
        r.severity === 'blocking' &&
        [
          'TEMPERATURE_INCOMPATIBLE',
          'HUMIDITY_INCOMPATIBLE',
          'FOOD_GRADE_REQUIRED',
          'SECURE_STORAGE_REQUIRED',
          'SEGREGATION_CONFLICT',
          'MIXED_SKU_NOT_ALLOWED',
          'MAX_VOLUME_EXCEEDED',
        ].includes(r.code),
    );
    if (envOrVolumeBlocking) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: envOrVolumeBlocking.message,
      });
    }

    // Lock balances in deterministic order, then ALWAYS decrement source before incrementing destination
    const lockFirstIsSource = params.fromLocationId <= params.toLocationId;
    const nowIso = new Date().toISOString();

    const lockSource = () =>
      this.wh06Repo.upsertAndLockBalance(tx, {
        warehouseId: params.warehouseId,
        clientId: params.clientId,
        productId: params.productId,
        locationId: params.fromLocationId,
        baseUom: ctx.base_uom,
        stockState: params.stockState,
        batchNumber: params.batchNumber,
        serialNumber: params.serialNumber,
        expiryDate: params.expiryDate,
        firstReceivedAt: nowIso,
      });

    const lockDest = (firstReceivedAt: string) =>
      this.wh06Repo.upsertAndLockBalance(tx, {
        warehouseId: params.warehouseId,
        clientId: params.clientId,
        productId: params.productId,
        locationId: params.toLocationId,
        baseUom: ctx.base_uom,
        stockState: params.stockState,
        batchNumber: params.batchNumber,
        serialNumber: params.serialNumber,
        expiryDate: params.expiryDate,
        firstReceivedAt,
      });

    let fromBal;
    let toBal;
    if (lockFirstIsSource) {
      fromBal = await lockSource();
      if (fromBal.availableQtyBase < movedBaseQty) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Insufficient available quantity (${fromBal.availableQtyBase}) at source location for movement (${movedBaseQty}).`,
        });
      }
      const fromAfter = roundQty(fromBal.onHandQtyBase - movedBaseQty);
      await this.wh06Repo.updateBalanceAfterMovement(tx, fromBal.id, fromAfter);
      toBal = await lockDest(fromBal.firstReceivedAt ?? nowIso);
      const toAfter = roundQty(toBal.onHandQtyBase + movedBaseQty);
      await this.wh06Repo.updateBalanceAfterMovement(tx, toBal.id, toAfter);
      fromBal = { ...fromBal, onHandQtyBase: fromAfter };
      toBal = { ...toBal, onHandQtyBase: toAfter };
    } else {
      toBal = await lockDest(nowIso);
      fromBal = await lockSource();
      if (fromBal.availableQtyBase < movedBaseQty) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Insufficient available quantity (${fromBal.availableQtyBase}) at source location for movement (${movedBaseQty}).`,
        });
      }
      const fromAfter = roundQty(fromBal.onHandQtyBase - movedBaseQty);
      await this.wh06Repo.updateBalanceAfterMovement(tx, fromBal.id, fromAfter);
      const toAfter = roundQty(toBal.onHandQtyBase + movedBaseQty);
      await this.wh06Repo.updateBalanceAfterMovement(tx, toBal.id, toAfter);
      fromBal = { ...fromBal, onHandQtyBase: fromAfter };
      toBal = { ...toBal, onHandQtyBase: toAfter };
    }

    const executionId = randomUUID();
    const transferGroupId = randomUUID();
    const isReplenishment = params.executionMode === 'replenishment';

    const { outId, inId } = await this.repo.insertMovementLedgerPair(tx, {
      warehouseId: params.warehouseId,
      clientId: params.clientId,
      productId: params.productId,
      baseUom: ctx.base_uom,
      stockState: params.stockState,
      batchNumber: params.batchNumber,
      serialNumber: params.serialNumber,
      expiryDate: params.expiryDate,
      fromLocationId: params.fromLocationId,
      fromBalanceId: fromBal.id,
      fromAfter: fromBal.onHandQtyBase,
      toLocationId: params.toLocationId,
      toBalanceId: toBal.id,
      toAfter: toBal.onHandQtyBase,
      qtyBase: movedBaseQty,
      outMovementType: isReplenishment ? 'replenishment_out' : 'internal_transfer_out',
      inMovementType: isReplenishment ? 'replenishment_in' : 'internal_transfer_in',
      executionId,
      transferGroupId,
      reasonCode: params.reasonCode,
      reasonNotes: params.reasonNotes,
      actorId: params.actor.actorId,
      actorRole: params.actor.actorRole,
    });

    const execution = await this.repo.insertExecution(tx, {
      id: executionId,
      executionMode: params.executionMode,
      taskId: params.taskId,
      warehouseId: params.warehouseId,
      clientId: params.clientId,
      productId: params.productId,
      fromLocationId: params.fromLocationId,
      toLocationId: params.toLocationId,
      stockState: params.stockState,
      batchNumber: params.batchNumber,
      serialNumber: params.serialNumber,
      expiryDate: params.expiryDate,
      movedUomCode: uomCode,
      uomMultiplierSnapshot: multiplier,
      movedQty: params.qty,
      movedBaseQty,
      capacityOverrideAdvisory: advisoryUsed,
      reasonCode: params.reasonCode,
      reasonNotes: params.reasonNotes,
      transferGroupId,
      outLedgerEntryId: outId,
      inLedgerEntryId: inId,
      idempotencyKey: params.idempotencyKey ?? null,
      requestFingerprint: params.idempotencyKey ? params.requestFingerprint : null,
      executedBy: params.actor.actorId,
    });

    await this.wh06Repo.insertAuditLog(tx, {
      entityType: 'internal_movement_execution',
      entityId: execution.id,
      warehouseId: params.warehouseId,
      action: `movement_${params.executionMode}_executed`,
      actorId: params.actor.actorId,
      actorRole: params.actor.actorRole,
      sourceSystem: 'web_api',
      requestId: params.actor.requestId,
      previousValue: null,
      newValue: {
        fromLocationId: params.fromLocationId,
        toLocationId: params.toLocationId,
        movedBaseQty,
        transferGroupId,
      },
      reason: params.reasonNotes ?? null,
    });

    return { ...execution, idempotentReplay: false };
  }

  async executeAdHocTransfer(
    input: AdHocTransferInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
    externalTx?: TransactionContext,
  ): Promise<InternalMovementExecution> {
    assertHasRole(principal, WH07_EXECUTE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    const fingerprint = computeFingerprint({
      warehouseId: input.warehouseId,
      clientId: input.clientId,
      productId: input.productId,
      fromLocationId: input.fromLocationId,
      toLocationId: input.toLocationId,
      stockState: input.stockState,
      batchNumber: input.batchNumber ?? null,
      serialNumber: input.serialNumber ?? null,
      expiryDate: input.expiryDate ?? null,
      uomCode: input.uomCode ?? null,
      qty: input.qty,
    });

    const params = {
      executionMode: 'ad_hoc' as const,
      taskId: null,
      warehouseId: input.warehouseId,
      clientId: input.clientId,
      productId: input.productId,
      fromLocationId: input.fromLocationId,
      toLocationId: input.toLocationId,
      stockState: input.stockState,
      batchNumber: input.batchNumber ?? null,
      serialNumber: input.serialNumber ?? null,
      expiryDate: input.expiryDate ?? null,
      uomCode: input.uomCode,
      qty: input.qty,
      confirmAdvisoryCapacity: input.confirmAdvisoryCapacity,
      reasonCode: input.reasonCode,
      reasonNotes: input.reasonNotes ?? null,
      idempotencyKey: input.idempotencyKey,
      requestFingerprint: fingerprint,
      actor,
    };

    try {
      if (externalTx) {
        return await this.postMovementExecution(externalTx, params);
      }
      return await withTransaction(pool, (tx) => this.postMovementExecution(tx, params));
    } catch (err: unknown) {
      if (input.idempotencyKey && (err as { code?: string }).code === '23505') {
        const existing = await this.repo.findExecutionByIdempotency(
          pool,
          input.warehouseId,
          input.idempotencyKey,
        );
        if (existing) {
          if (existing.requestFingerprint !== fingerprint) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Idempotency key reused with a different request payload.',
            });
          }
          return { ...existing, idempotentReplay: true };
        }
      }
      throw err;
    }
  }

  async executeMovementTask(
    taskId: string,
    input: ExecuteMovementTaskInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ task: InternalMovementTask; execution: InternalMovementExecution }> {
    assertHasRole(principal, WH07_EXECUTE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Movement task not found.' });
      }
      assertWarehouseScope(principal, task.warehouseId);

      const fingerprint = computeFingerprint({
        taskId,
        fromLocationId: input.fromLocationId,
        toLocationId: input.toLocationId,
        uomCode: input.uomCode ?? null,
        qty: input.qty,
      });

      if (input.idempotencyKey) {
        const existingExec = await this.repo.findExecutionByIdempotency(
          tx,
          task.warehouseId,
          input.idempotencyKey,
        );
        if (existingExec) {
          if (existingExec.requestFingerprint !== fingerprint) {
            throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Idempotency key reused with a different request payload.' });
          }
          return { task, execution: { ...existingExec, idempotentReplay: true } };
        }
      }

      if (task.status !== 'in_progress') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Task must be in_progress to execute (current: "${task.status}").` });
      }
      const isManager = principal.roles.some((r) => WH07_MANAGE_ROLES.includes(r));
      if (task.assignedTo && task.assignedTo !== principal.userId && !isManager) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Task is assigned to a different operator.' });
      }
      if (input.toLocationId !== task.destinationLocationId) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Destination location must match the task destination.' });
      }
      if (
        task.sourceLocationId &&
        !task.suggestedSourceLocationId &&
        input.fromLocationId !== task.sourceLocationId
      ) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Source location must match the assigned task source location.',
        });
      }
      if (
        task.suggestedSourceLocationId &&
        input.fromLocationId !== task.suggestedSourceLocationId &&
        !input.sourceOverrideReason
      ) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'sourceOverrideReason is required when overriding suggested source location.',
        });
      }

      const execution = await this.postMovementExecution(tx, {
        executionMode: task.taskType === 'replenishment' ? 'replenishment' : 'task_movement',
        taskId: task.id,
        warehouseId: task.warehouseId,
        clientId: task.clientId,
        productId: task.productId,
        fromLocationId: input.fromLocationId,
        toLocationId: input.toLocationId,
        stockState: task.stockState,
        batchNumber: task.batchNumber,
        serialNumber: task.serialNumber,
        expiryDate: task.expiryDate,
        uomCode: input.uomCode,
        qty: input.qty,
        confirmAdvisoryCapacity: input.confirmAdvisoryCapacity,
        reasonCode: task.taskType,
        reasonNotes: input.reasonNotes ?? null,
        idempotencyKey: input.idempotencyKey,
        requestFingerprint: fingerprint,
        actor,
        requirePickReplenishEligible: task.taskType === 'replenishment',
      });

      const nextMoved = roundQty(task.movedQtyBase + execution.movedBaseQty);
      if (nextMoved + task.shortageQtyBase > task.targetQtyBase) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Moved quantity (${nextMoved}) exceeds remaining task target (${task.remainingQtyBase}).`,
        });
      }
      const isDone = nextMoved + task.shortageQtyBase === task.targetQtyBase;
      const updatedTask = await this.repo.updateTaskLifecycle(tx, task.id, input.version, {
        movedQtyBase: nextMoved,
        sourceLocationId: input.fromLocationId,
        ...(input.sourceOverrideReason ? { sourceOverrideReason: input.sourceOverrideReason } : {}),
        ...(isDone ? { status: 'completed', completedAt: new Date().toISOString() } : {}),
      });
      if (!updatedTask) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Task version conflict.' });
      }

      return { task: updatedTask, execution };
    });
  }

  async reportException(
    taskId: string,
    input: ReportMovementExceptionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ task: InternalMovementTask; exception: InternalMovementException }> {
    assertHasRole(principal, WH07_EXECUTE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Movement task not found.' });
      assertWarehouseScope(principal, task.warehouseId);
      if (!['assigned', 'in_progress'].includes(task.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot report exception in "${task.status}" status.` });
      }
      const isManager = principal.roles.some((r) => WH07_MANAGE_ROLES.includes(r));
      if (task.assignedTo && task.assignedTo !== principal.userId && !isManager) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Task is assigned to a different operator.' });
      }

      const exception = await this.repo.insertException(tx, {
        taskId: task.id,
        warehouseId: task.warehouseId,
        exceptionType: input.exceptionType,
        affectedQtyBase: roundQty(input.affectedQtyBase),
        reason: input.reason,
        reportedBy: actor.actorId,
      });

      const updatedTask = await this.repo.updateTaskLifecycle(tx, task.id, input.version, {
        status: 'exception_hold',
      });
      if (!updatedTask) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Task version conflict.' });

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'internal_movement_exception',
        entityId: exception.id,
        warehouseId: task.warehouseId,
        action: 'movement_exception_reported',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: null,
        reason: input.reason,
      });

      return { task: updatedTask, exception };
    });
  }

  async resolveException(
    taskId: string,
    exceptionId: string,
    input: ResolveMovementExceptionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ task: InternalMovementTask; exception: InternalMovementException }> {
    assertHasRole(principal, WH07_MANAGE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Movement task not found.' });
      assertWarehouseScope(principal, task.warehouseId);

      const exc = await this.repo.lockExceptionById(tx, exceptionId, taskId);
      if (!exc) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Movement exception not found.' });
      if (['completed', 'cancelled'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot resolve exception on terminal task (${task.status}).`,
        });
      }
      if (exc.resolutionStatus !== 'pending') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Exception is already resolved.' });
      }
      if (exc.reportedBy === actor.actorId) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Non-self approval required: reporter cannot resolve their own exception.' });
      }

      if (input.resolutionStatus === 'resourced') {
        if (!input.newSourceLocationId) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'newSourceLocationId is required when resolutionStatus is "resourced".',
          });
        }
        if (input.newSourceLocationId === task.destinationLocationId) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'New source location must differ from destination location.',
          });
        }
        const newSrc = await this.repo.getLocation(tx, task.warehouseId, input.newSourceLocationId);
        if (!newSrc) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'New source location not found.' });
        }
        if (newSrc.status !== 'active' || !newSrc.is_leaf_storable) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'New source location must be active and leaf-storable.',
          });
        }
      }

      const resolved = await this.repo.resolveException(tx, exc.id, {
        resolutionStatus: input.resolutionStatus,
        resolvedBy: actor.actorId,
        resolutionNotes: input.resolutionNotes,
      });

      const nowIso = new Date().toISOString();
      let updatedTask: InternalMovementTask | null = null;
      if (input.resolutionStatus === 'cancelled_remainder') {
        const rem = roundQty(task.targetQtyBase - task.movedQtyBase);
        updatedTask = await this.repo.updateTaskLifecycle(tx, task.id, task.version, {
          status: task.movedQtyBase > 0 ? 'completed' : 'cancelled',
          shortageQtyBase: rem,
          ...(task.movedQtyBase > 0
            ? { completedAt: nowIso }
            : { cancelledAt: nowIso, cancelledBy: actor.actorId, cancelReason: input.resolutionNotes }),
        });
      } else {
        updatedTask = await this.repo.updateTaskLifecycle(tx, task.id, task.version, {
          status: 'in_progress',
          startedAt: task.startedAt ?? nowIso,
          ...(input.newSourceLocationId ? { sourceLocationId: input.newSourceLocationId } : {}),
        });
      }
      if (!updatedTask) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Task version conflict.' });

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'internal_movement_exception',
        entityId: resolved.id,
        warehouseId: task.warehouseId,
        action: 'movement_exception_resolved',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { resolutionStatus: input.resolutionStatus },
        reason: input.resolutionNotes,
      });

      return { task: updatedTask, exception: resolved };
    });
  }

  async listExecutions(
    query: MovementExecutionListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: InternalMovementExecution[]; totalItems: number }> {
    assertHasRole(principal, WH07_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    return this.repo.listExecutions(pool, query, warehouseIds);
  }
}
