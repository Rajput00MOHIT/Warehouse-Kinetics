import { createHash, randomUUID } from 'node:crypto';
import { Wh10Service } from '../wh10/wh10.service.js';
import type {
  AssignPickTaskInput,
  CancelPickTaskInput,
  ConfirmPickInput,
  MaterializePickTaskInput,
  PickException,
  PickExceptionListQuery,
  PickExecution,
  PickExecutionListQuery,
  PickTask,
  PickTaskLine,
  PickTaskListQuery,
  PickTaskVersionInput,
  ReportPickExceptionInput,
  ResolvePickExceptionInput,
} from '@ops/contracts';
import {
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  WH09_READ_ROLES,
} from '@ops/contracts';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06Repository } from '../wh06/wh06.repository.js';
import { Wh08Repository } from '../wh08/wh08.repository.js';
import {
  Wh09Repository,
  type PickExceptionRow,
  type PickExecutionRow,
  type PickTaskLineRow,
  type PickTaskRow,
} from './wh09.repository.js';

function roundQty(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toDateStr(value: Date | string | null): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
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
  return principal.warehouseIds.length > 0
    ? principal.warehouseIds
    : ['00000000-0000-0000-0000-000000000000'];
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

function mapTaskLine(row: PickTaskLineRow): PickTaskLine {
  const mapped: PickTaskLine = {
    id: row.id,
    taskId: row.task_id,
    orderAllocationId: row.order_allocation_id,
    orderLineId: row.order_line_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    locationId: row.location_id,
    baseUom: row.base_uom,
    targetBaseQty: Number(row.target_base_qty),
    pickedBaseQty: Number(row.picked_base_qty),
    status: row.status,
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: toDateStr(row.expiry_date),
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
  if (row.sku_code !== undefined) mapped.skuCode = row.sku_code;
  if (row.product_name !== undefined) mapped.productName = row.product_name;
  if (row.location_code !== undefined) mapped.locationCode = row.location_code;
  return mapped;
}

function mapTask(
  row: PickTaskRow,
  lines?: PickTaskLineRow[],
  idempotentReplay?: boolean,
): PickTask {
  const mapped: PickTask = {
    id: row.id,
    taskNumber: row.task_number,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    orderId: row.order_id,
    status: row.status,
    priority: row.priority,
    stagingLocationId: row.staging_location_id,
    assignedTo: row.assigned_to,
    assignedAt: row.assigned_at ? toIso(row.assigned_at) : null,
    startedAt: row.started_at ? toIso(row.started_at) : null,
    completedAt: row.completed_at ? toIso(row.completed_at) : null,
    cancelledBy: row.cancelled_by,
    cancelledAt: row.cancelled_at ? toIso(row.cancelled_at) : null,
    cancelReason: row.cancel_reason,
    version: row.version,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
  if (row.warehouse_code !== undefined) mapped.warehouseCode = row.warehouse_code;
  if (row.client_code !== undefined) mapped.clientCode = row.client_code;
  if (row.order_number !== undefined) mapped.orderNumber = row.order_number;
  if (row.staging_location_code !== undefined) mapped.stagingLocationCode = row.staging_location_code;
  if (row.assigned_to_name !== undefined) mapped.assignedToName = row.assigned_to_name;
  if (lines !== undefined) mapped.lines = lines.map(mapTaskLine);
  if (idempotentReplay !== undefined) mapped.idempotentReplay = idempotentReplay;
  return mapped;
}

function mapExecution(row: PickExecutionRow, idempotentReplay?: boolean): PickExecution {
  const mapped: PickExecution = {
    id: row.id,
    executionNumber: row.execution_number,
    taskLineId: row.task_line_id,
    taskId: row.task_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    locationId: row.location_id,
    orderAllocationId: row.order_allocation_id,
    baseUom: row.base_uom,
    pickedQtyBase: Number(row.picked_qty_base),
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: toDateStr(row.expiry_date),
    idempotencyKey: row.idempotency_key,
    wh06LedgerRefId: row.wh06_ledger_ref_id,
    resEventRefId: row.res_event_ref_id,
    pickedBy: row.picked_by,
    pickedAt: toIso(row.picked_at),
  };
  if (idempotentReplay !== undefined) mapped.idempotentReplay = idempotentReplay;
  return mapped;
}

function mapException(row: PickExceptionRow): PickException {
  return {
    id: row.id,
    taskId: row.task_id,
    taskLineId: row.task_line_id,
    warehouseId: row.warehouse_id,
    exceptionType: row.exception_type,
    affectedQtyBase: Number(row.affected_qty_base),
    reason: row.reason,
    resolutionStatus: row.resolution_status,
    resolutionAction: row.resolution_action,
    reportedBy: row.reported_by,
    reportedAt: toIso(row.reported_at),
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at ? toIso(row.resolved_at) : null,
    resolutionNotes: row.resolution_notes,
    createdAt: toIso(row.created_at),
  };
}

export class Wh09Service {
  private readonly repo = new Wh09Repository();
  private readonly wh06Repo = new Wh06Repository();
  private readonly wh08Repo = new Wh08Repository();

  constructor(private readonly pool: DbPool) {}

  async listPickTasks(
    principal: RequestPrincipal,
    query: PickTaskListQuery,
  ): Promise<{ items: PickTask[]; total: number }> {
    assertHasRole(principal, WH09_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listTasks(this.pool, warehouseIds, query);
    return { items: rows.map((r) => mapTask(r)), total };
  }

  async getPickTask(principal: RequestPrincipal, taskId: string): Promise<PickTask> {
    assertHasRole(principal, WH09_READ_ROLES);
    const row = await this.repo.findTaskById(this.pool, taskId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);
    const lines = await this.repo.listTaskLinesOrdered(this.pool, taskId);
    return mapTask(row, lines);
  }

  async materializePickTask(
    principal: RequestPrincipal,
    input: MaterializePickTaskInput,
    actor: AuditActorContext,
  ): Promise<PickTask> {
    assertHasRole(principal, WH09_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const order = await this.repo.findOrderForMaterialize(tx, input.orderId);
      if (!order) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Outbound order not found.',
        });
      }
      assertWarehouseScope(principal, order.warehouse_id);

      // Idempotent replay if active pick task already exists for this order
      const existing = await this.repo.findActiveTaskByOrderId(tx, order.id);
      if (existing) {
        const lines = await this.repo.listTaskLinesOrdered(tx, existing.id);
        return mapTask(existing, lines, true);
      }

      if (order.status !== 'released_to_picking') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Order must be in released_to_picking status to materialize a pick task.',
        });
      }

      const stagingLocationId = input.stagingLocationId ?? null;
      if (stagingLocationId) {
        const validLoc = await this.repo.validateStagingLocation(
          tx,
          stagingLocationId,
          order.warehouse_id,
        );
        if (!validLoc) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Staging location is invalid or inactive in this warehouse.',
          });
        }
      }

      const allocations = await this.repo.listEligibleAllocationsForOrder(tx, order.id);
      if (allocations.length === 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'No eligible released allocations found for this order.',
        });
      }

      const taskId = randomUUID();
      await this.repo.insertPickTask(tx, {
        id: taskId,
        warehouseId: order.warehouse_id,
        clientId: order.client_id,
        orderId: order.id,
        priority: order.priority,
        stagingLocationId,
        createdBy: principal.userId,
      });

      for (const alloc of allocations) {
        const picked = Number(alloc.picked_base_qty);
        await this.repo.insertPickTaskLine(tx, {
          id: randomUUID(),
          taskId,
          orderAllocationId: alloc.id,
          orderLineId: alloc.order_line_id,
          warehouseId: alloc.warehouse_id,
          clientId: alloc.client_id,
          productId: alloc.product_id,
          locationId: alloc.location_id,
          baseUom: alloc.base_uom,
          targetBaseQty: Number(alloc.allocated_base_qty),
          pickedBaseQty: picked,
          status: picked > 0 ? 'in_progress' : 'pending',
          batchNumber: alloc.batch_number,
          serialNumber: alloc.serial_number,
          expiryDate: toDateStr(alloc.expiry_date),
        });
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pick_task',
        entityId: taskId,
        warehouseId: order.warehouse_id,
        action: 'materialize',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh09',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { orderId: order.id, lineCount: allocations.length, status: 'pending' },
        reason: 'Materialized discrete pick task from released outbound order',
      });

      const created = (await this.repo.findTaskById(tx, taskId))!;
      const lines = await this.repo.listTaskLinesOrdered(tx, taskId);
      return mapTask(created, lines, false);
    });
  }

  async assignPickTask(
    principal: RequestPrincipal,
    taskId: string,
    input: AssignPickTaskInput,
    actor: AuditActorContext,
  ): Promise<PickTask> {
    assertHasRole(principal, WH09_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task version conflict. Please refresh and try again.',
        });
      }
      if (!['pending', 'assigned'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Pick task in status '${task.status}' cannot be assigned.`,
        });
      }

      const activeUser = await this.repo.isUserActiveInWarehouse(
        tx,
        input.assignToUserId,
        task.warehouse_id,
      );
      if (!activeUser) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Assignee must be an active user scoped to this warehouse.',
        });
      }

      const updated = await this.repo.assignTask(tx, taskId, input.assignToUserId, input.version);
      if (!updated) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task was modified concurrently.',
        });
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pick_task',
        entityId: taskId,
        warehouseId: task.warehouse_id,
        action: 'assign',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh09',
        requestId: actor.requestId,
        previousValue: { status: task.status, assignedTo: task.assigned_to },
        newValue: { status: 'assigned', assignedTo: input.assignToUserId },
        reason: null,
      });

      const full = (await this.repo.findTaskById(tx, taskId))!;
      const lines = await this.repo.listTaskLinesOrdered(tx, taskId);
      return mapTask(full, lines);
    });
  }

  async claimPickTask(
    principal: RequestPrincipal,
    taskId: string,
    input: PickTaskVersionInput,
    actor: AuditActorContext,
    externalTx?: SqlQueryable,
  ): Promise<PickTask> {
    assertHasRole(principal, WH09_EXECUTE_ROLES);

    const runInTx = async (tx: SqlQueryable) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task version conflict. Please refresh and try again.',
        });
      }
      if (task.status !== 'pending') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only pending pick tasks can be claimed (current: '${task.status}').`,
        });
      }

      const updated = await this.repo.assignTask(tx, taskId, principal.userId, input.version);
      if (!updated) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task was claimed concurrently.',
        });
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pick_task',
        entityId: taskId,
        warehouseId: task.warehouse_id,
        action: 'claim',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh09',
        requestId: actor.requestId,
        previousValue: { status: 'pending', assignedTo: null },
        newValue: { status: 'assigned', assignedTo: principal.userId },
        reason: null,
      });

      const full = (await this.repo.findTaskById(tx, taskId))!;
      const lines = await this.repo.listTaskLinesOrdered(tx, taskId);
      return mapTask(full, lines);
    };
    return externalTx ? runInTx(externalTx) : withTransaction(this.pool, runInTx);
  }

  async startPickTask(
    principal: RequestPrincipal,
    taskId: string,
    input: PickTaskVersionInput,
    actor: AuditActorContext,
    externalTx?: SqlQueryable,
  ): Promise<PickTask> {
    assertHasRole(principal, WH09_EXECUTE_ROLES);

    const runInTx = async (tx: SqlQueryable) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task version conflict. Please refresh and try again.',
        });
      }
      if (task.status !== 'assigned') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only assigned pick tasks can be started (current: '${task.status}').`,
        });
      }
      const isManager = principal.roles.some((r) => WH09_MANAGE_ROLES.includes(r));
      if (task.assigned_to !== principal.userId && !isManager) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Only the assigned operator or a supervisor can start this pick task.',
        });
      }

      const updated = await this.repo.startTask(tx, taskId, input.version);
      if (!updated) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task was modified concurrently.',
        });
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pick_task',
        entityId: taskId,
        warehouseId: task.warehouse_id,
        action: 'start',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh09',
        requestId: actor.requestId,
        previousValue: { status: 'assigned' },
        newValue: { status: 'in_progress' },
        reason: null,
      });

      const full = (await this.repo.findTaskById(tx, taskId))!;
      const lines = await this.repo.listTaskLinesOrdered(tx, taskId);
      return mapTask(full, lines);
    };
    return externalTx ? runInTx(externalTx) : withTransaction(this.pool, runInTx);
  }

  async confirmPick(
    principal: RequestPrincipal,
    taskId: string,
    input: ConfirmPickInput,
    actor: AuditActorContext,
    externalTx?: SqlQueryable,
  ): Promise<{ execution: PickExecution; task: PickTask }> {
    assertHasRole(principal, WH09_EXECUTE_ROLES);

    const requestFingerprint = computeFingerprint({
      taskId,
      taskLineId: input.taskLineId,
      pickedQtyBase: roundQty(input.pickedQtyBase),
      locationId: input.locationId,
      productId: input.productId,
      batchNumber: input.batchNumber ?? null,
      serialNumber: input.serialNumber ?? null,
    });

    const runInTx = async (tx: SqlQueryable) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      // Idempotent replay check before version/status rejections
      const existingExec = await this.repo.findExecutionByIdempotencyKey(
        tx,
        task.warehouse_id,
        input.idempotencyKey,
      );
      if (existingExec) {
        if (existingExec.request_fingerprint !== requestFingerprint) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key already used with a different pick payload.',
          });
        }
        const fullTask = (await this.repo.findTaskById(tx, taskId))!;
        const lines = await this.repo.listTaskLinesOrdered(tx, taskId);
        return { execution: mapExecution(existingExec, true), task: mapTask(fullTask, lines) };
      }

      if (task.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task version conflict. Please refresh and try again.',
        });
      }
      if (task.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Pick task must be in_progress to confirm picks (current: '${task.status}').`,
        });
      }
      const isManager = principal.roles.some((r) => WH09_MANAGE_ROLES.includes(r));
      if (task.assigned_to !== principal.userId && !isManager) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Only the assigned operator or a supervisor can confirm picks for this task.',
        });
      }

      const line = await this.repo.lockTaskLineById(tx, input.taskLineId);
      if (!line || line.task_id !== taskId) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Pick task line not found on this task.',
        });
      }
      if (!['pending', 'in_progress'].includes(line.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Pick task line in status '${line.status}' cannot be picked.`,
        });
      }
      if (input.locationId !== line.location_id) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Scanned location does not match the allocated pick location.',
        });
      }
      if (input.productId !== line.product_id) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Scanned product does not match the allocated SKU.',
        });
      }
      if (line.batch_number && input.batchNumber !== line.batch_number) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Batch number does not match the allocated batch.',
        });
      }
      if (line.serial_number && input.serialNumber !== line.serial_number) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Serial number does not match the allocated serial.',
        });
      }

      const alloc = await this.repo.lockAllocationById(tx, line.order_allocation_id);
      if (!alloc || !['released_to_picking', 'partially_picked'].includes(alloc.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Underlying order allocation is not eligible for picking.',
        });
      }

      const pickQty = roundQty(input.pickedQtyBase);
      const allocTarget = Number(alloc.allocated_base_qty);
      const allocPicked = Number(alloc.picked_base_qty);
      const remaining = roundQty(allocTarget - allocPicked);

      if (pickQty <= 0 || pickQty > remaining) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Picked quantity (${pickQty}) exceeds remaining allocated quantity (${remaining}).`,
        });
      }

      const bal = await this.repo.lockBalanceById(tx, alloc.balance_id);
      if (!bal) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Source inventory balance not found.',
        });
      }

      // 5-Way Atomic Commit (M08-C03-R02):
      // 1. Decrement reserved_qty_base first (preserving reserved <= on_hand), then on_hand_qty_base
      const newReserved = await this.wh08Repo.adjustBalanceReservedQty(tx, bal.id, -pickQty);
      if (newReserved === null) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Insufficient reserved quantity on source inventory balance.',
        });
      }
      const newOnHand = roundQty(Number(bal.on_hand_qty_base) - pickQty);
      if (newOnHand < newReserved) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Inventory balance invariant violation (on_hand < reserved).',
        });
      }
      await this.wh06Repo.updateBalanceAfterMovement(tx, bal.id, newOnHand);

      // 2. Update order_allocations
      const newAllocPicked = roundQty(allocPicked + pickQty);
      const newAllocStatus = newAllocPicked === allocTarget ? 'picked' : 'partially_picked';
      await this.repo.updateAllocationPickProgress(tx, alloc.id, newAllocPicked, newAllocStatus);

      // 3. Insert WH-06 inventory_ledger_entries ('pick_out')
      const pickExecId = randomUUID();
      const ledgerEntry = await this.wh06Repo.insertLedgerEntry(tx, {
        warehouseId: task.warehouse_id,
        clientId: task.client_id,
        productId: line.product_id,
        locationId: line.location_id,
        balanceId: bal.id,
        baseUom: line.base_uom,
        stockState: bal.stock_state,
        batchNumber: line.batch_number,
        serialNumber: line.serial_number,
        expiryDate: toDateStr(line.expiry_date),
        movementType: 'pick_out',
        qtyDeltaBase: -pickQty,
        balanceAfterBase: newOnHand,
        sourceModule: 'wh09',
        sourceEntityType: 'pick_execution',
        sourceEntityId: pickExecId,
        reasonCode: 'ORDER_PICK',
        reasonNotes: `Discrete pick for task ${task.task_number}`,
        // Bound derived ledger key to <=128 chars even when caller sends max-length idempotencyKey
        idempotencyKey: `wh09-l-${pickExecId}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
      });

      // 4. Insert WH-08 reservation_events ('release')
      const resEvent = await this.wh08Repo.insertReservationEvent(tx, {
        id: randomUUID(),
        eventNumber: `RES-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 4).toUpperCase()}`,
        warehouseId: task.warehouse_id,
        clientId: task.client_id,
        productId: line.product_id,
        locationId: line.location_id,
        balanceId: bal.id,
        orderId: alloc.order_id,
        orderLineId: alloc.order_line_id,
        allocationId: alloc.id,
        eventType: 'release',
        qtyDeltaBase: -pickQty,
        reservedAfterBase: newReserved,
        reasonNotes: `WH-09 pick confirmation (${task.task_number})`,
        idempotencyKey: `wh09-r-${pickExecId}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
      });

      // 5. Insert immutable pick_executions + update pick_task_lines + check task completion
      const execRow = await this.repo.insertPickExecution(tx, {
        id: pickExecId,
        taskLineId: line.id,
        taskId,
        warehouseId: task.warehouse_id,
        clientId: task.client_id,
        productId: line.product_id,
        locationId: line.location_id,
        orderAllocationId: alloc.id,
        baseUom: line.base_uom,
        pickedQtyBase: pickQty,
        batchNumber: line.batch_number,
        serialNumber: line.serial_number,
        expiryDate: toDateStr(line.expiry_date),
        idempotencyKey: input.idempotencyKey,
        requestFingerprint,
        wh06LedgerRefId: ledgerEntry.id,
        resEventRefId: resEvent.id,
        pickedBy: principal.userId,
      });

      const newLinePicked = roundQty(Number(line.picked_base_qty) + pickQty);
      const lineTarget = Number(line.target_base_qty);
      const newLineStatus = newLinePicked === lineTarget ? 'picked' : 'in_progress';
      await this.repo.updateTaskLinePickProgress(tx, line.id, newLinePicked, newLineStatus);

      const allStatuses = await this.repo.listTaskLineStatuses(tx, taskId);
      const allTerminal = allStatuses.every((s) => s === 'picked' || s === 'short_closed');
      if (allTerminal) {
        const hasShortClosed = allStatuses.some((s) => s === 'short_closed');
        await this.repo.updateTaskStatus(
          tx,
          taskId,
          hasShortClosed ? 'short_closed' : 'completed',
          { completedAt: !hasShortClosed },
        );
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pick_execution',
        entityId: pickExecId,
        warehouseId: task.warehouse_id,
        action: 'confirm_pick',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh09',
        requestId: actor.requestId,
        previousValue: { pickedBaseQty: allocPicked, status: alloc.status },
        newValue: {
          pickedBaseQty: newAllocPicked,
          status: newAllocStatus,
          ledgerEntryId: ledgerEntry.id,
          reservationEventId: resEvent.id,
        },
        reason: null,
      });

      const fullTask = (await this.repo.findTaskById(tx, taskId))!;
      const lines = await this.repo.listTaskLinesOrdered(tx, taskId);
      return { execution: mapExecution(execRow, false), task: mapTask(fullTask, lines) };
    };

    const result = externalTx ? await runInTx(externalTx) : await withTransaction(this.pool, runInTx);

    if (!externalTx && ['completed', 'short_closed'].includes(result.task.status)) {
      try {
        const wh10Service = new Wh10Service(this.pool);
        const autoPrincipal: RequestPrincipal = {
          ...principal,
          roles: ['warehouse_admin'],
          hasGlobalWarehouseAccess: true,
        };
        await wh10Service.materializePackTask(
          autoPrincipal,
          { orderId: result.task.orderId },
          actor,
        );
      } catch {
        // Best-effort auto-materialization (e.g. multi-zone segments still open)
      }
    }

    return result;
  }

  async reportPickException(
    principal: RequestPrincipal,
    taskId: string,
    input: ReportPickExceptionInput,
    actor: AuditActorContext,
  ): Promise<PickException> {
    assertHasRole(principal, WH09_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task version conflict. Please refresh and try again.',
        });
      }
      if (task.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Exceptions can only be reported on in_progress tasks (current: '${task.status}').`,
        });
      }
      const isManager = principal.roles.some((r) => WH09_MANAGE_ROLES.includes(r));
      if (task.assigned_to !== principal.userId && !isManager) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Only the assigned operator or a supervisor can report an exception.',
        });
      }

      if (input.taskLineId) {
        const line = await this.repo.lockTaskLineById(tx, input.taskLineId);
        if (!line || line.task_id !== taskId) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Pick task line not found on this task.',
          });
        }
        if (['picked', 'short_closed', 'cancelled'].includes(line.status)) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Cannot report exception on terminal line status '${line.status}'.`,
          });
        }
      }

      const excId = randomUUID();
      const excRow = await this.repo.insertPickException(tx, {
        id: excId,
        taskId,
        taskLineId: input.taskLineId ?? null,
        warehouseId: task.warehouse_id,
        exceptionType: input.exceptionType,
        affectedQtyBase: roundQty(input.affectedQtyBase),
        reason: input.reason,
        reportedBy: principal.userId,
      });

      await this.repo.updateTaskStatus(tx, taskId, 'exception_hold');

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pick_exception',
        entityId: excId,
        warehouseId: task.warehouse_id,
        action: 'report_exception',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh09',
        requestId: actor.requestId,
        previousValue: { taskStatus: task.status },
        newValue: {
          taskStatus: 'exception_hold',
          exceptionType: input.exceptionType,
          affectedQtyBase: input.affectedQtyBase,
        },
        reason: input.reason,
      });

      return mapException(excRow);
    });
  }

  async resolvePickException(
    principal: RequestPrincipal,
    exceptionId: string,
    input: ResolvePickExceptionInput,
    actor: AuditActorContext,
  ): Promise<{ exception: PickException; task: PickTask }> {
    assertHasRole(principal, WH09_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const exc = await this.repo.lockExceptionById(tx, exceptionId);
      if (!exc) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Pick exception not found.',
        });
      }
      assertWarehouseScope(principal, exc.warehouse_id);

      if (exc.resolution_status !== 'open') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Pick exception is already resolved ('${exc.resolution_status}').`,
        });
      }
      if (exc.reported_by === principal.userId) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Non-self resolution required: exception reporter cannot resolve their own exception.',
        });
      }

      const task = await this.repo.lockTaskById(tx, exc.task_id);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
      }

      let resolutionStatus: 'short_closed' | 'reopened' | 'cancelled' = 'reopened';
      if (input.resolutionAction === 'short_close') {
        resolutionStatus = 'short_closed';
        if (exc.task_line_id) {
          const line = await this.repo.lockTaskLineById(tx, exc.task_line_id);
          if (line && !['picked', 'short_closed', 'cancelled'].includes(line.status)) {
            const alloc = await this.repo.lockAllocationById(tx, line.order_allocation_id);
            if (alloc && ['released_to_picking', 'partially_picked'].includes(alloc.status)) {
              const allocTarget = Number(alloc.allocated_base_qty);
              const allocPicked = Number(alloc.picked_base_qty);
              const remaining = roundQty(allocTarget - allocPicked);

              await this.repo.updateAllocationPickProgress(tx, alloc.id, allocPicked, 'short_closed');

              if (remaining > 0) {
                const bal = await this.repo.lockBalanceById(tx, alloc.balance_id);
                if (!bal) {
                  throw new AppError({
                    statusCode: 409,
                    code: 'CONFLICT',
                    message: 'Source inventory balance not found.',
                  });
                }
                const newReserved = await this.wh08Repo.adjustBalanceReservedQty(
                  tx,
                  bal.id,
                  -remaining,
                );
                if (newReserved === null) {
                  throw new AppError({
                    statusCode: 409,
                    code: 'CONFLICT',
                    message: 'Failed to release remaining reserved quantity.',
                  });
                }
                await this.wh08Repo.insertReservationEvent(tx, {
                  id: randomUUID(),
                  eventNumber: `RES-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 4).toUpperCase()}`,
                  warehouseId: task.warehouse_id,
                  clientId: task.client_id,
                  productId: line.product_id,
                  locationId: line.location_id,
                  balanceId: bal.id,
                  orderId: alloc.order_id,
                  orderLineId: alloc.order_line_id,
                  allocationId: alloc.id,
                  eventType: 'release',
                  qtyDeltaBase: -remaining,
                  reservedAfterBase: newReserved,
                  reasonNotes: `WH-09 short-close (${task.task_number}): ${input.resolutionNotes}`,
                  idempotencyKey: `wh09-short-${alloc.id}`,
                  actorId: actor.actorId,
                  actorRole: actor.actorRole,
                });
              }
            }
            await this.repo.updateTaskLinePickProgress(
              tx,
              line.id,
              Number(line.picked_base_qty),
              'short_closed',
            );
          }
        }
      } else if (input.resolutionAction === 'cancel') {
        resolutionStatus = 'cancelled';
      }

      const resolvedExc = await this.repo.resolveExceptionRow(tx, {
        exceptionId,
        resolutionStatus,
        resolutionAction: input.resolutionAction,
        resolvedBy: principal.userId,
        resolutionNotes: input.resolutionNotes,
      });

      const openRemaining = await this.repo.countOpenExceptionsForTask(tx, task.id);
      if (openRemaining === 0 && task.status === 'exception_hold') {
        const allStatuses = await this.repo.listTaskLineStatuses(tx, task.id);
        const allTerminal = allStatuses.every((s) => s === 'picked' || s === 'short_closed');
        if (allTerminal) {
          const hasShortClosed = allStatuses.some((s) => s === 'short_closed');
          await this.repo.updateTaskStatus(
            tx,
            task.id,
            hasShortClosed ? 'short_closed' : 'completed',
            { completedAt: !hasShortClosed },
          );
        } else {
          await this.repo.updateTaskStatus(tx, task.id, 'in_progress');
        }
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pick_exception',
        entityId: exceptionId,
        warehouseId: exc.warehouse_id,
        action: `resolve_${input.resolutionAction}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh09',
        requestId: actor.requestId,
        previousValue: { resolutionStatus: 'open' },
        newValue: { resolutionStatus, resolutionAction: input.resolutionAction },
        reason: input.resolutionNotes,
      });

      const fullTask = (await this.repo.findTaskById(tx, task.id))!;
      const lines = await this.repo.listTaskLinesOrdered(tx, task.id);
      return { exception: mapException(resolvedExc), task: mapTask(fullTask, lines) };
    });
  }

  async cancelPickTask(
    principal: RequestPrincipal,
    taskId: string,
    input: CancelPickTaskInput,
    actor: AuditActorContext,
  ): Promise<PickTask> {
    assertHasRole(principal, WH09_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task version conflict. Please refresh and try again.',
        });
      }
      if (['completed', 'short_closed', 'cancelled'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Terminal pick task in status '${task.status}' cannot be cancelled.`,
        });
      }

      const totalPicked = await this.repo.sumPickedQtyForTask(tx, taskId);
      if (totalPicked > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick tasks with confirmed picks cannot be cancelled; use short_close instead.',
        });
      }

      const cancelled = await this.repo.cancelTask(
        tx,
        taskId,
        principal.userId,
        input.cancelReason,
        input.version,
      );
      if (!cancelled) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Pick task was modified concurrently.',
        });
      }
      await this.repo.cancelTaskLines(tx, taskId);

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pick_task',
        entityId: taskId,
        warehouseId: task.warehouse_id,
        action: 'cancel',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh09',
        requestId: actor.requestId,
        previousValue: { status: task.status },
        newValue: { status: 'cancelled' },
        reason: input.cancelReason,
      });

      const full = (await this.repo.findTaskById(tx, taskId))!;
      const lines = await this.repo.listTaskLinesOrdered(tx, taskId);
      return mapTask(full, lines);
    });
  }

  async listPickExecutions(
    principal: RequestPrincipal,
    query: PickExecutionListQuery,
  ): Promise<{ items: PickExecution[]; total: number }> {
    assertHasRole(principal, WH09_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listExecutions(this.pool, warehouseIds, query);
    return { items: rows.map((r) => mapExecution(r)), total };
  }

  async listPickExceptions(
    principal: RequestPrincipal,
    query: PickExceptionListQuery,
  ): Promise<{ items: PickException[]; total: number }> {
    assertHasRole(principal, WH09_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listExceptions(this.pool, warehouseIds, query);
    return { items: rows.map(mapException), total };
  }

  async listPickingOperators(
    principal: RequestPrincipal,
    warehouseId: string,
  ): Promise<Array<{ id: string; fullName: string; email: string }>> {
    assertHasRole(principal, WH09_MANAGE_ROLES);
    assertWarehouseScope(principal, warehouseId);
    return this.repo.listPickingOperators(this.pool, warehouseId);
  }
}
