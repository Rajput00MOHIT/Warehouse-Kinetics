import type {
  AssignPutawayTaskInput,
  AwaitingPutawayLine,
  AwaitingPutawayListQuery,
  CancelPutawayTaskInput,
  ClaimPutawayTaskInput,
  MaterializePutawayTaskInput,
  PutawayException,
  PutawayOperator,
  PutawayPlacement,
  PutawayTask,
  PutawayTaskDetail,
  PutawayTaskListQuery,
  RecordPutawayPlacementInput,
  ReportPutawayExceptionInput,
  ResolvePutawayExceptionInput,
  StartPutawayTaskInput,
} from '@ops/contracts';
import { WH05_EXECUTE_ROLES, WH05_MANAGE_ROLES, WH05_READ_ROLES } from '@ops/contracts';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06Service } from '../wh06/wh06.service.js';
import { Wh05Repository } from './wh05.repository.js';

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
  if (principal.hasGlobalWarehouseAccess) return undefined;
  if (requestedWarehouseId && !principal.warehouseIds.includes(requestedWarehouseId)) return [];
  return principal.warehouseIds.length > 0 ? principal.warehouseIds : [];
}

function roundQty(v: number): number {
  return Math.round(v * 10000) / 10000;
}

const NON_STORAGE_TYPES = new Set(['receiving', 'dock', 'dispatch', 'yard', 'quarantine']);

export class Wh05Service {
  private readonly repo = new Wh05Repository();
  private readonly wh06Service: Wh06Service;

  constructor(private readonly pool: DbPool | null) {
    this.wh06Service = new Wh06Service(pool);
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured. Set DATABASE_URL to use WH-05 endpoints.',
      });
    }
    return this.pool;
  }

  private async validateDestination(
    db: SqlQueryable,
    params: {
      locationId: string;
      warehouseId: string;
      clientId: string;
      environmentType: string;
      hazardClass: string;
      weightKg: number | null;
      placedBaseQty: number;
      confirmAdvisoryCapacity: boolean;
      requireQuarantine?: boolean;
      allowQuarantine?: boolean;
    },
  ): Promise<{ advisoryUsed: boolean }> {
    const loc = await this.repo.getDestinationLocation(
      db,
      params.locationId,
      params.warehouseId,
      params.clientId,
    );
    if (!loc) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Destination location not found in this warehouse or client allocation is missing.',
      });
    }
    if (!loc.allocation_active) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Client-warehouse allocation is not active.',
      });
    }
    if (loc.warehouse_status !== 'active' || loc.zone_status !== 'active' || loc.status !== 'active') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Destination warehouse, zone, or location is not active.',
      });
    }

    if (params.requireQuarantine || (params.allowQuarantine && loc.location_type === 'quarantine')) {
      if (loc.location_type !== 'quarantine') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Quarantine destination must have locationType "quarantine".',
        });
      }
      return { advisoryUsed: false };
    }

    if (!loc.is_leaf_storable || !loc.is_putaway_eligible || NON_STORAGE_TYPES.has(loc.location_type)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Destination location is not eligible for storage putaway.',
      });
    }

    if (
      (loc.allocation_ownership_rule === 'dedicated_only' || loc.effective_client_mode === 'dedicated') &&
      loc.effective_client_id !== params.clientId
    ) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Destination location is dedicated to a different client.',
      });
    }

    // Hard block (zero override): environment & hazard compatibility
    if (loc.zone_environment_type !== params.environmentType) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Environment mismatch: product requires "${params.environmentType}", zone is "${loc.zone_environment_type}".`,
      });
    }
    if (loc.zone_hazard_class !== params.hazardClass) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Hazard mismatch: product is "${params.hazardClass}", zone is "${loc.zone_hazard_class}".`,
      });
    }

    // WH-01 Capacity enforcement (cumulative against existing on-hand at destination)
    if (loc.capacity_enforcement !== 'none') {
      let currentOnHand = 0;
      let currentWeight = 0;
      try {
        const curRes = await db.query<{ on_hand: string; on_hand_weight: string }>(
          `SELECT COALESCE(SUM(ib.on_hand_qty_base), 0)::text AS on_hand,
                  COALESCE(SUM(ib.on_hand_qty_base * COALESCE(p.weight_kg, 0)), 0)::text AS on_hand_weight
           FROM inventory_balances ib
           JOIN products p ON p.id = ib.product_id
           WHERE ib.warehouse_id = $1 AND ib.location_id = $2`,
          [params.warehouseId, params.locationId],
        );
        currentOnHand = parseFloat(curRes.rows[0]?.on_hand ?? '0');
        currentWeight = parseFloat(curRes.rows[0]?.on_hand_weight ?? '0');
      } catch (err) {
        if ((err as { code?: string })?.code !== '42P01') throw err;
      }

      const unitExceeded =
        loc.max_units !== null &&
        (loc.unit_of_measure === null || loc.unit_of_measure === 'unit') &&
        roundQty(currentOnHand + params.placedBaseQty) > loc.max_units;
      const weightExceeded =
        loc.max_weight !== null &&
        params.weightKg !== null &&
        roundQty(currentWeight + params.weightKg * params.placedBaseQty) >
          (typeof loc.max_weight === 'string' ? parseFloat(loc.max_weight) : loc.max_weight);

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

  async listAwaitingPutaway(
    query: AwaitingPutawayListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: AwaitingPutawayLine[]; totalItems: number }> {
    assertHasRole(principal, WH05_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      return { items: [], totalItems: 0 };
    }
    return this.repo.listAwaitingPutawayLines(pool, query, warehouseIds);
  }

  async listEligibleOperators(
    warehouseId: string,
    principal: RequestPrincipal,
  ): Promise<PutawayOperator[]> {
    assertHasRole(principal, WH05_MANAGE_ROLES);
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();
    return this.repo.listEligibleOperators(pool, warehouseId, WH05_EXECUTE_ROLES);
  }

  async listTasks(
    query: PutawayTaskListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: PutawayTask[]; totalItems: number }> {
    assertHasRole(principal, WH05_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      return { items: [], totalItems: 0 };
    }
    return this.repo.listTasks(pool, query, warehouseIds);
  }

  async getTaskDetail(
    taskId: string,
    principal: RequestPrincipal,
  ): Promise<PutawayTaskDetail> {
    assertHasRole(principal, WH05_READ_ROLES);
    const pool = this.requirePool();
    const detail = await this.repo.getTaskById(pool, taskId);
    if (!detail) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });
    }
    assertWarehouseScope(principal, detail.warehouseId);
    return detail;
  }

  async materializeTask(
    input: MaterializePutawayTaskInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PutawayTask> {
    assertHasRole(principal, WH05_EXECUTE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const ctx = await this.repo.lockReceiptLineContext(tx, input.receiptLineId);
      if (!ctx) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt line not found.' });
      }
      assertWarehouseScope(principal, ctx.warehouse_id);

      if (input.idempotencyKey) {
        const existingByKey = await this.repo.findTaskByIdempotencyKey(
          tx,
          ctx.warehouse_id,
          input.idempotencyKey,
        );
        if (existingByKey) {
          if (existingByKey.receiptLineId !== input.receiptLineId) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Idempotency key was already used for a different receipt line.',
            });
          }
          return existingByKey;
        }
      }

      if (ctx.receipt_status !== 'completed' || ctx.putaway_handoff_status !== 'awaiting_putaway') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Receipt line is not eligible for putaway (must be completed GRN and awaiting_putaway).',
        });
      }

      const activeExisting = await this.repo.findActiveTaskByReceiptLine(tx, input.receiptLineId);
      if (activeExisting) {
        const keyRes = await tx.query<{ idempotency_key: string | null }>(
          `SELECT idempotency_key FROM putaway_tasks WHERE id = $1`,
          [activeExisting.id],
        );
        const existingKey = keyRes.rows[0]?.idempotency_key ?? null;
        if (
          existingKey?.startsWith('auto-putaway:') &&
          activeExisting.status === 'pending' &&
          !input.idempotencyKey?.startsWith('auto-putaway:')
        ) {
          await tx.query(
            `UPDATE putaway_tasks
             SET idempotency_key = $2,
                 planned_location_id = COALESCE($3, planned_location_id),
                 updated_at = NOW()
             WHERE id = $1`,
            [activeExisting.id, input.idempotencyKey ?? null, input.plannedLocationId ?? null],
          );
          return (await this.repo.findActiveTaskByReceiptLine(tx, input.receiptLineId)) ?? activeExisting;
        }
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `An active putaway task (${activeExisting.taskNumber}) already exists for this receipt line.`,
        });
      }

      const accepted = typeof ctx.accepted_base_qty === 'string'
        ? parseFloat(ctx.accepted_base_qty)
        : ctx.accepted_base_qty;
      const prior = await this.repo.sumCompletedOrReconciledForLine(tx, input.receiptLineId);
      const remaining = roundQty(accepted - prior.placed - prior.reconciled);
      if (remaining <= 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Receipt line has no remaining accepted quantity for putaway.',
        });
      }

      if (input.plannedLocationId) {
        await this.validateDestination(tx, {
          locationId: input.plannedLocationId,
          warehouseId: ctx.warehouse_id,
          clientId: ctx.client_id,
          environmentType: ctx.environment_type,
          hazardClass: ctx.hazard_class,
          weightKg: ctx.weight_kg !== null ? Number(ctx.weight_kg) : null,
          placedBaseQty: remaining,
          confirmAdvisoryCapacity: true,
        });
      }

      const created = await this.repo.insertTask(tx, {
        warehouseId: ctx.warehouse_id,
        clientId: ctx.client_id,
        receiptId: ctx.receipt_id,
        receiptLineId: ctx.receipt_line_id,
        sourceLocationId: ctx.receiving_location_id,
        plannedLocationId: input.plannedLocationId ?? null,
        priority: input.priority ?? 'normal',
        targetQtyBase: remaining,
        idempotencyKey: input.idempotencyKey ?? null,
        createdBy: principal.userId,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'putaway_task',
        entityId: created.id,
        warehouseId: created.warehouseId,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { taskNumber: created.taskNumber, receiptLineId: created.receiptLineId, targetQtyBase: created.targetQtyBase },
        reason: null,
      });

      return created;
    });
  }

  async assignTask(
    taskId: string,
    input: AssignPutawayTaskInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PutawayTask> {
    assertHasRole(principal, WH05_MANAGE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskForUpdate(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });
      }
      assertWarehouseScope(principal, task.warehouseId);

      if (!['pending', 'assigned', 'in_progress'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot assign/update task in status ${task.status}.`,
        });
      }

      if (input.plannedLocationId) {
        const ctx = await this.repo.lockReceiptLineContext(tx, task.receiptLineId);
        if (ctx) {
          await this.validateDestination(tx, {
            locationId: input.plannedLocationId,
            warehouseId: task.warehouseId,
            clientId: task.clientId,
            environmentType: ctx.environment_type,
            hazardClass: ctx.hazard_class,
            weightKg: ctx.weight_kg !== null ? Number(ctx.weight_kg) : null,
            placedBaseQty: task.outstandingQtyBase,
            confirmAdvisoryCapacity: true,
          });
        }
      }

      const nextStatus =
        task.status === 'in_progress'
          ? 'in_progress'
          : input.assignedTo
            ? 'assigned'
            : 'pending';

      const updated = await this.repo.updateTask(tx, taskId, input.version, {
        status: nextStatus,
        assignedTo: input.assignedTo,
        assignedAt: input.assignedTo ? new Date().toISOString() : null,
        ...(input.plannedLocationId !== undefined ? { plannedLocationId: input.plannedLocationId } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'putaway_task',
        entityId: taskId,
        warehouseId: task.warehouseId,
        action: 'assign',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { assignedTo: task.assignedTo, plannedLocationId: task.plannedLocationId },
        newValue: { assignedTo: updated.assignedTo, plannedLocationId: updated.plannedLocationId },
        reason: null,
      });

      return updated;
    });
  }

  async claimTask(
    taskId: string,
    input: ClaimPutawayTaskInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PutawayTask> {
    assertHasRole(principal, WH05_EXECUTE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskForUpdate(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });
      }
      assertWarehouseScope(principal, task.warehouseId);

      if (task.status !== 'pending') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only pending tasks can be claimed. Current status: ${task.status}.`,
        });
      }

      const updated = await this.repo.updateTask(tx, taskId, input.version, {
        status: 'assigned',
        assignedTo: principal.userId,
        assignedAt: new Date().toISOString(),
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'putaway_task',
        entityId: taskId,
        warehouseId: task.warehouseId,
        action: 'claim',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'pending', assignedTo: null },
        newValue: { status: 'assigned', assignedTo: principal.userId },
        reason: null,
      });

      return updated;
    });
  }

  async startTask(
    taskId: string,
    input: StartPutawayTaskInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PutawayTask> {
    assertHasRole(principal, WH05_EXECUTE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskForUpdate(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });
      }
      assertWarehouseScope(principal, task.warehouseId);

      if (task.status !== 'assigned') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only assigned tasks can be started. Current status: ${task.status}.`,
        });
      }

      const isManager = principal.roles.some((r) => WH05_MANAGE_ROLES.includes(r));
      if (task.assignedTo !== principal.userId && !isManager) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Task is assigned to another operator.',
        });
      }

      const updated = await this.repo.updateTask(tx, taskId, input.version, {
        status: 'in_progress',
        startedAt: new Date().toISOString(),
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'putaway_task',
        entityId: taskId,
        warehouseId: task.warehouseId,
        action: 'start',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'assigned' },
        newValue: { status: 'in_progress' },
        reason: null,
      });

      return updated;
    });
  }

  async recordPlacement(
    taskId: string,
    input: RecordPutawayPlacementInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PutawayPlacement> {
    assertHasRole(principal, WH05_EXECUTE_ROLES);
    const pool = this.requirePool();

    const createdPlacement = await withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskForUpdate(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });
      }
      assertWarehouseScope(principal, task.warehouseId);

      if (input.idempotencyKey) {
        const existing = await this.repo.findPlacementByIdempotencyKey(
          tx,
          taskId,
          input.idempotencyKey,
        );
        if (existing) {
          const samePayload =
            existing.actualLocationId === input.actualLocationId &&
            existing.placedUomCode === input.placedUomCode &&
            existing.placedQty === input.placedQty;
          if (!samePayload) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Idempotency key was already used with a different placement payload.',
            });
          }
          return existing;
        }
      }

      if (task.version !== input.expectedTaskVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Putaway task was modified concurrently. Refresh and retry.',
        });
      }

      if (task.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Placements can only be recorded on in_progress tasks. Current status: ${task.status}.`,
        });
      }

      const isManager = principal.roles.some((r) => WH05_MANAGE_ROLES.includes(r));
      if (task.assignedTo && task.assignedTo !== principal.userId && !isManager) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Task is assigned to another operator.',
        });
      }

      const ctx = await this.repo.lockReceiptLineContext(tx, task.receiptLineId);
      if (!ctx || ctx.product_status !== 'active') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Source receipt line or product is no longer active.',
        });
      }

      const uom = await this.repo.getProductUom(tx, ctx.product_id, input.placedUomCode);
      if (!uom) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `UOM "${input.placedUomCode}" is not configured for this product.`,
        });
      }
      const multiplier = typeof uom.base_quantity_multiplier === 'string'
        ? parseFloat(uom.base_quantity_multiplier)
        : uom.base_quantity_multiplier;
      const placedBaseQty = roundQty(input.placedQty * multiplier);

      if (ctx.base_uom === 'unit' && !Number.isInteger(placedBaseQty)) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Base UOM "unit" requires integer base quantities.',
        });
      }

      if (placedBaseQty > task.outstandingQtyBase + 0.0001) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Placed quantity (${placedBaseQty}) exceeds outstanding task quantity (${task.outstandingQtyBase}).`,
        });
      }

      // Tracking validations
      if (ctx.track_batch && (!input.tracking || input.tracking.length === 0 || !input.tracking.every((t) => t.batchNumber))) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Product requires batch number for all placement tracking entries.',
        });
      }
      if (ctx.track_serial) {
        if (!input.tracking || input.tracking.length === 0 || !input.tracking.every((t) => t.serialNumber && t.qtyBase === 1)) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Serial-tracked product requires serialNumber and qtyBase = 1 for every entry.',
          });
        }
        const seenSerials = new Set<string>();
        for (const t of input.tracking) {
          const serial = t.serialNumber!.trim();
          if (seenSerials.has(serial)) {
            throw new AppError({
              statusCode: 422,
              code: 'VALIDATION_ERROR',
              message: `Duplicate serial number "${serial}" in placement tracking.`,
            });
          }
          seenSerials.add(serial);
        }
      }
      if (ctx.track_expiry && (!input.tracking || input.tracking.length === 0 || !input.tracking.every((t) => t.expiryDate))) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Product requires expiry date for all placement tracking entries.',
        });
      }
      if (input.tracking && input.tracking.length > 0) {
        if (input.tracking.some((t) => t.qtyBase <= 0)) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'All placement tracking slice quantities must be positive.',
          });
        }
        if (ctx.base_uom === 'unit' && input.tracking.some((t) => !Number.isInteger(t.qtyBase))) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Base UOM "unit" requires integer tracking slice quantities.',
          });
        }
        const sumTracking = roundQty(input.tracking.reduce((s, t) => s + t.qtyBase, 0));
        if (Math.abs(sumTracking - placedBaseQty) > 0.0001) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: `Tracking slice sum (${sumTracking}) must equal placedBaseQty (${placedBaseQty}).`,
          });
        }
      }

      const qExRes = await tx.query<{ has_q: boolean }>(
        `SELECT EXISTS(
           SELECT 1 FROM putaway_exceptions
           WHERE task_id = $1 AND resolution_status = 'quarantined'
         ) AS has_q`,
        [taskId],
      );
      const { advisoryUsed } = await this.validateDestination(tx, {
        locationId: input.actualLocationId,
        warehouseId: task.warehouseId,
        clientId: task.clientId,
        environmentType: ctx.environment_type,
        hazardClass: ctx.hazard_class,
        weightKg: ctx.weight_kg !== null ? Number(ctx.weight_kg) : null,
        placedBaseQty,
        confirmAdvisoryCapacity: input.confirmAdvisoryCapacity,
        allowQuarantine: Boolean(qExRes.rows[0]?.has_q),
      });

      const placement = await this.repo.insertPlacement(tx, {
        taskId,
        receiptLineId: task.receiptLineId,
        warehouseId: task.warehouseId,
        clientId: task.clientId,
        productId: ctx.product_id,
        sourceLocationId: task.sourceLocationId,
        plannedLocationId: task.plannedLocationId,
        actualLocationId: input.actualLocationId,
        placedUomCode: input.placedUomCode,
        uomMultiplierSnapshot: multiplier,
        placedQty: input.placedQty,
        placedBaseQty,
        capacityOverrideAdvisory: advisoryUsed,
        idempotencyKey: input.idempotencyKey ?? null,
        placedBy: principal.userId,
      });

      const trackingRecords = [];
      for (const te of input.tracking ?? []) {
        trackingRecords.push(
          await this.repo.insertPlacementTracking(tx, {
            placementId: placement.id,
            sourceTrackingId: te.sourceTrackingId ?? null,
            productId: ctx.product_id,
            batchNumber: te.batchNumber ?? null,
            serialNumber: te.serialNumber ?? null,
            expiryDate: te.expiryDate ?? null,
            qtyBase: te.qtyBase,
          }),
        );
      }

      const newPlacedQtyBase = roundQty(task.placedQtyBase + placedBaseQty);
      const isTaskDone = Math.abs(newPlacedQtyBase + task.reconciledQtyBase - task.targetQtyBase) <= 0.0001;
      const now = new Date().toISOString();

      await this.repo.updateTask(tx, taskId, task.version, {
        placedQtyBase: newPlacedQtyBase,
        ...(isTaskDone ? { status: 'completed', completedAt: now } : {}),
      });

      // Check WH-04 handoff completion (strictly when 100% of accepted_base_qty is placed or reconciled by WH-06)
      const accepted = typeof ctx.accepted_base_qty === 'string'
        ? parseFloat(ctx.accepted_base_qty)
        : ctx.accepted_base_qty;
      const totals = await this.repo.sumCompletedOrReconciledForLine(tx, task.receiptLineId);
      if (Math.abs(totals.placed + totals.reconciled - accepted) <= 0.0001) {
        await this.repo.markReceiptLinePutawayCompleted(tx, task.receiptLineId);
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'putaway_placement',
        entityId: placement.id,
        warehouseId: task.warehouseId,
        action: isTaskDone ? 'complete' : 'place',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { placedQtyBase: task.placedQtyBase },
        newValue: {
          placementId: placement.id,
          actualLocationId: placement.actualLocationId,
          placedBaseQty,
          taskCompleted: isTaskDone,
        },
        reason: null,
      });

      return { ...placement, tracking: trackingRecords };
    });

    // OQ-WH06-01: Automatic placement posting into WH-06 with durable pending->posted recovery
    try {
      const posted = await this.wh06Service.postPutawayPlacement(
        createdPlacement.id,
        principal,
        actor,
        { skipRoleCheck: true },
      );
      return {
        ...createdPlacement,
        wh06PostingStatus: posted.wh06PostingStatus,
        wh06PostedAt: posted.wh06PostedAt,
        wh06LedgerRefId: posted.wh06LedgerRefId,
      };
    } catch {
      return createdPlacement;
    }
  }

  async reportException(
    taskId: string,
    input: ReportPutawayExceptionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PutawayException> {
    assertHasRole(principal, WH05_EXECUTE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskForUpdate(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });
      }
      assertWarehouseScope(principal, task.warehouseId);

      if (task.version !== input.expectedTaskVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Putaway task was modified concurrently. Refresh and retry.',
        });
      }
      if (task.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Exceptions can only be reported on in_progress tasks. Current status: ${task.status}.`,
        });
      }
      if (input.affectedQtyBase > task.outstandingQtyBase + 0.0001) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: `Affected quantity (${input.affectedQtyBase}) exceeds outstanding task quantity (${task.outstandingQtyBase}).`,
        });
      }

      if (input.quarantineLocationId) {
        await this.validateDestination(tx, {
          locationId: input.quarantineLocationId,
          warehouseId: task.warehouseId,
          clientId: task.clientId,
          environmentType: 'ambient',
          hazardClass: 'non_hazardous',
          weightKg: null,
          placedBaseQty: input.affectedQtyBase,
          confirmAdvisoryCapacity: true,
          requireQuarantine: true,
        });
      }

      const ex = await this.repo.insertException(tx, {
        taskId,
        warehouseId: task.warehouseId,
        exceptionType: input.exceptionType,
        affectedQtyBase: input.affectedQtyBase,
        quarantineLocationId: input.quarantineLocationId ?? null,
        reason: input.reason,
        reportedBy: principal.userId,
      });

      await this.repo.updateTask(tx, taskId, task.version, { status: 'exception_hold' });

      await this.repo.insertAuditLog(tx, {
        entityType: 'putaway_exception',
        entityId: ex.id,
        warehouseId: task.warehouseId,
        action: 'exception_report',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'in_progress' },
        newValue: { status: 'exception_hold', exceptionType: ex.exceptionType, affectedQtyBase: ex.affectedQtyBase },
        reason: input.reason,
      });

      return ex;
    });
  }

  async resolveException(
    taskId: string,
    exceptionId: string,
    input: ResolvePutawayExceptionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PutawayException> {
    assertHasRole(principal, WH05_MANAGE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskForUpdate(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });
      }
      assertWarehouseScope(principal, task.warehouseId);

      if (['completed', 'cancelled'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot resolve exception on terminal task (${task.status}).`,
        });
      }

      const ex = await this.repo.getExceptionById(tx, exceptionId, taskId);
      if (!ex) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway exception not found.' });
      }
      if (ex.resolutionStatus !== 'pending') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Exception is already resolved.',
        });
      }
      if (ex.reportedBy === principal.userId) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Self-approval of putaway exceptions is prohibited.',
        });
      }

      if (input.resolutionStatus === 'quarantined') {
        const qLocId = input.quarantineLocationId ?? ex.quarantineLocationId;
        if (!qLocId) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'quarantineLocationId is required when resolving as quarantined.',
          });
        }
        await this.validateDestination(tx, {
          locationId: qLocId,
          warehouseId: task.warehouseId,
          clientId: task.clientId,
          environmentType: 'ambient',
          hazardClass: 'non_hazardous',
          weightKg: null,
          placedBaseQty: ex.affectedQtyBase,
          confirmAdvisoryCapacity: true,
          requireQuarantine: true,
        });
      }

      const resolved = await this.repo.resolveException(tx, exceptionId, {
        resolutionStatus: input.resolutionStatus,
        resolvedBy: principal.userId,
        resolutionNotes: input.resolutionNotes,
        quarantineLocationId: input.quarantineLocationId,
      });

      // Supervisor shortfall escalation updates adjustment_pending_qty_base and releases task to allow placing remaining good units
      if (input.resolutionStatus === 'escalated_to_wh06') {
        await this.repo.updateTask(tx, taskId, task.version, {
          adjustmentPendingQtyBase: roundQty(task.adjustmentPendingQtyBase + ex.affectedQtyBase),
          status: task.assignedTo ? 'in_progress' : 'pending',
        });
      } else {
        await this.repo.updateTask(tx, taskId, task.version, {
          status: task.assignedTo ? 'in_progress' : 'pending',
        });
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'putaway_exception',
        entityId: exceptionId,
        warehouseId: task.warehouseId,
        action: 'exception_resolve',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { resolutionStatus: 'pending' },
        newValue: { resolutionStatus: input.resolutionStatus },
        reason: input.resolutionNotes,
      });

      return resolved;
    });
  }

  async cancelTask(
    taskId: string,
    input: CancelPutawayTaskInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PutawayTask> {
    assertHasRole(principal, WH05_MANAGE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const task = await this.repo.lockTaskForUpdate(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });
      }
      assertWarehouseScope(principal, task.warehouseId);

      if (['completed', 'cancelled'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Task in ${task.status} status cannot be cancelled.`,
        });
      }
      if (task.placedQtyBase > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot cancel a task that already has immutable completed placements.',
        });
      }

      const cancelled = await this.repo.updateTask(tx, taskId, input.version, {
        status: 'cancelled',
        cancelledAt: new Date().toISOString(),
        cancelledBy: principal.userId,
        cancelReason: input.reason,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'putaway_task',
        entityId: taskId,
        warehouseId: task.warehouseId,
        action: 'cancel',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: task.status },
        newValue: { status: 'cancelled', reason: input.reason },
        reason: input.reason,
      });

      return cancelled;
    });
  }
}
