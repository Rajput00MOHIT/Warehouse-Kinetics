import { createHash, randomUUID } from 'node:crypto';
import type {
  AssignPackTaskInput,
  CancelPackTaskInput,
  CreatePackPackageInput,
  MaterializePackTaskInput,
  PackException,
  PackExceptionListQuery,
  PackItemInput,
  PackPackage,
  PackPackageItem,
  PackPackageListQuery,
  PackTask,
  PackTaskLine,
  PackTaskListQuery,
  PackTaskVersionInput,
  ReportPackExceptionInput,
  ResolvePackExceptionInput,
  SealPackPackageInput,
  VoidPackPackageInput,
} from '@ops/contracts';
import { WH10_EXECUTE_ROLES, WH10_MANAGE_ROLES, WH10_READ_ROLES } from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06Repository } from '../wh06/wh06.repository.js';
import {
  recommendCartonsForItems,
  type CartonCandidate,
  type CartonizableItem,
  type CartonizationResult,
} from './cartonization.js';
import {
  Wh10Repository,
  type DbClient,
  type PackExceptionRow,
  type PackPackageItemRow,
  type PackPackageRow,
  type PackTaskLineRow,
  type PackTaskRow,
} from './wh10.repository.js';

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
  if (principal.warehouseIds.length === 0) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'No warehouse access is assigned to this user.',
    });
  }
  return principal.warehouseIds;
}

function generateCode(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = randomUUID().slice(0, 8).toUpperCase();
  return `${prefix}-${datePart}-${suffix}`;
}

function computePackItemFingerprint(taskId: string, input: PackItemInput): string {
  const payload = JSON.stringify({
    taskId,
    packageId: input.packageId,
    taskLineId: input.taskLineId,
    productId: input.productId,
    packedQtyBase: roundQty(input.packedQtyBase),
    batchNumber: input.batchNumber ?? null,
    serialNumber: input.serialNumber ?? null,
  });
  return createHash('sha256').update(payload).digest('hex');
}

function mapTaskLine(row: PackTaskLineRow): PackTaskLine {
  return {
    id: row.id,
    taskId: row.task_id,
    pickTaskLineId: row.pick_task_line_id,
    orderAllocationId: row.order_allocation_id,
    orderLineId: row.order_line_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    skuCode: row.sku_code,
    productName: row.product_name,
    baseUom: row.base_uom,
    pickedBaseQty: Number(row.picked_base_qty),
    packedBaseQty: Number(row.packed_base_qty),
    status: row.status,
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: toDateStr(row.expiry_date),
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapPackageItem(row: PackPackageItemRow, idempotentReplay?: boolean): PackPackageItem {
  return {
    id: row.id,
    packageId: row.package_id,
    taskId: row.task_id,
    taskLineId: row.task_line_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    skuCode: row.sku_code,
    productName: row.product_name,
    baseUom: row.base_uom,
    packedQtyBase: Number(row.packed_qty_base),
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: toDateStr(row.expiry_date),
    isVoided: row.is_voided,
    idempotencyKey: row.idempotency_key,
    packedBy: row.packed_by,
    packedAt: toIso(row.packed_at),
    ...(idempotentReplay !== undefined ? { idempotentReplay } : {}),
  };
}

function mapPackage(row: PackPackageRow, items?: PackPackageItem[]): PackPackage {
  return {
    id: row.id,
    packageNumber: row.package_number,
    lpnCode: row.lpn_code,
    taskId: row.task_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    orderId: row.order_id,
    cartonTypeCode: row.carton_type_code,
    status: row.status,
    weightKg: row.weight_kg !== null ? Number(row.weight_kg) : null,
    lengthCm: row.length_cm !== null ? Number(row.length_cm) : null,
    widthCm: row.width_cm !== null ? Number(row.width_cm) : null,
    heightCm: row.height_cm !== null ? Number(row.height_cm) : null,
    sealedBy: row.sealed_by,
    sealedAt: row.sealed_at ? toIso(row.sealed_at) : null,
    voidedBy: row.voided_by,
    voidedAt: row.voided_at ? toIso(row.voided_at) : null,
    voidReason: row.void_reason,
    version: row.version,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    ...(items ? { items } : {}),
  };
}

function mapTask(
  row: PackTaskRow,
  lines?: PackTaskLine[],
  packages?: PackPackage[],
  idempotentReplay?: boolean,
): PackTask {
  return {
    id: row.id,
    taskNumber: row.task_number,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    clientId: row.client_id,
    clientCode: row.client_code,
    orderId: row.order_id,
    orderNumber: row.order_number,
    pickTaskId: row.pick_task_id,
    status: row.status,
    priority: row.priority,
    stagingLocationId: row.staging_location_id,
    stagingLocationCode: row.staging_location_code,
    assignedTo: row.assigned_to,
    assignedToName: row.assigned_to_name,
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
    ...(lines ? { lines } : {}),
    ...(packages ? { packages } : {}),
    ...(idempotentReplay !== undefined ? { idempotentReplay } : {}),
  };
}

function mapException(row: PackExceptionRow): PackException {
  return {
    id: row.id,
    taskId: row.task_id,
    taskLineId: row.task_line_id,
    packageId: row.package_id,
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

export class Wh10Service {
  private readonly repo = new Wh10Repository();
  private readonly wh06Repo = new Wh06Repository();

  constructor(private readonly pool: DbPool) {}

  private async hydrateTask(
    db: DbClient,
    taskId: string,
    idempotentReplay?: boolean,
  ): Promise<PackTask> {
    const task = await this.repo.findTaskById(db, taskId);
    if (!task) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Pack task not found.',
      });
    }
    const [lineRows, pkgRows, itemRows] = await Promise.all([
      this.repo.listTaskLines(db, taskId),
      this.repo.listPackagesByTaskId(db, taskId),
      this.repo.listPackageItemsByTaskId(db, taskId),
    ]);

    const itemsByPackage = new Map<string, PackPackageItem[]>();
    for (const itemRow of itemRows) {
      const list = itemsByPackage.get(itemRow.package_id) ?? [];
      list.push(mapPackageItem(itemRow));
      itemsByPackage.set(itemRow.package_id, list);
    }

    const packages = pkgRows.map((p) => mapPackage(p, itemsByPackage.get(p.id) ?? []));
    const lines = lineRows.map(mapTaskLine);
    return mapTask(task, lines, packages, idempotentReplay);
  }

  async listPackTasks(
    principal: RequestPrincipal,
    query: PackTaskListQuery,
  ): Promise<{ items: PackTask[]; total: number }> {
    assertHasRole(principal, WH10_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listTasks(this.pool, warehouseIds, query);
    return {
      items: rows.map((r) => mapTask(r)),
      total,
    };
  }

  async getPackTask(principal: RequestPrincipal, taskId: string): Promise<PackTask> {
    assertHasRole(principal, WH10_READ_ROLES);
    const task = await this.hydrateTask(this.pool, taskId);
    assertWarehouseScope(principal, task.warehouseId);
    return task;
  }

  async listPackPackages(
    principal: RequestPrincipal,
    query: PackPackageListQuery,
  ): Promise<{ items: PackPackage[]; total: number }> {
    assertHasRole(principal, WH10_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listPackages(this.pool, warehouseIds, query);
    return {
      items: rows.map((r) => mapPackage(r)),
      total,
    };
  }

  async listPackExceptions(
    principal: RequestPrincipal,
    query: PackExceptionListQuery,
  ): Promise<{ items: PackException[]; total: number }> {
    assertHasRole(principal, WH10_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listExceptions(this.pool, warehouseIds, query);
    return {
      items: rows.map(mapException),
      total,
    };
  }

  async listPackingOperators(
    principal: RequestPrincipal,
    warehouseId: string,
  ): Promise<Array<{ id: string; fullName: string; email: string }>> {
    assertHasRole(principal, WH10_READ_ROLES);
    assertWarehouseScope(principal, warehouseId);
    return this.repo.listPackingOperators(this.pool, warehouseId);
  }

  async materializePackTask(
    principal: RequestPrincipal,
    input: MaterializePackTaskInput,
    actor: AuditActorContext,
  ): Promise<PackTask> {
    assertHasRole(principal, WH10_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const order = await this.repo.findOrderForPacking(tx, input.orderId);
      if (!order) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Outbound order not found.',
        });
      }
      assertWarehouseScope(principal, order.warehouse_id);

      const existing = await this.repo.findActivePackTaskByOrderId(tx, input.orderId);
      if (existing) {
        return this.hydrateTask(tx, existing.id, true);
      }

      const pickTask = await this.repo.findLatestPickTaskForOrder(tx, input.orderId);
      if (!pickTask || !['completed', 'short_closed'].includes(pickTask.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Order is not eligible for packing until picking is completed or short-closed.',
        });
      }

      // Multi-zone completion gate (Task #49 / Backlog 10)
      const incompleteZones = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM pick_task_zone_segments
         WHERE pick_task_id = $1 AND status NOT IN ('completed', 'cancelled')`,
        [pickTask.id],
      );
      if (Number(incompleteZones.rows[0]?.cnt ?? 0) > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Order has incomplete zone pick segments and cannot be materialized for packing yet.',
        });
      }

      const pickedLines = await this.repo.findPickedLinesByPickTaskId(tx, pickTask.id);
      if (pickedLines.length === 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Order has no picked quantity available to pack.',
        });
      }

      const stagingLocationId =
        input.stagingLocationId !== undefined
          ? input.stagingLocationId
          : pickTask.staging_location_id;

      if (stagingLocationId) {
        const loc = await this.repo.findLocationInWarehouse(tx, stagingLocationId, order.warehouse_id);
        if (!loc || loc.status !== 'active') {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Staging location must be an active location in the same warehouse.',
          });
        }
      }

      const task = await this.repo.insertPackTask(tx, {
        taskNumber: generateCode('PCK'),
        warehouseId: order.warehouse_id,
        clientId: order.client_id,
        orderId: order.id,
        pickTaskId: pickTask.id,
        priority: pickTask.priority,
        stagingLocationId,
        createdBy: principal.userId,
      });

      for (const pl of pickedLines) {
        await this.repo.insertPackTaskLine(tx, {
          taskId: task.id,
          pickTaskLineId: pl.id,
          orderAllocationId: pl.order_allocation_id,
          orderLineId: pl.order_line_id,
          warehouseId: pl.warehouse_id,
          clientId: pl.client_id,
          productId: pl.product_id,
          baseUom: pl.base_uom,
          pickedBaseQty: Number(pl.picked_base_qty),
          batchNumber: pl.batch_number,
          serialNumber: pl.serial_number,
          expiryDate: pl.expiry_date,
        });
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_task',
        entityId: task.id,
        warehouseId: task.warehouse_id,
        action: 'pack_task.materialized',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          orderId: order.id,
          pickTaskId: pickTask.id,
          lineCount: pickedLines.length,
        },
        reason: null,
      });

      return this.hydrateTask(tx, task.id, false);
    });
  }

  async assignPackTask(
    principal: RequestPrincipal,
    taskId: string,
    input: AssignPackTaskInput,
    actor: AuditActorContext,
  ): Promise<PackTask> {
    assertHasRole(principal, WH10_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pack task version conflict.' });
      }
      if (!['pending', 'assigned'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot assign pack task in status ${task.status}.`,
        });
      }

      const eligible = await this.repo.isEligiblePackingOperator(
        tx,
        input.assignToUserId,
        task.warehouse_id,
      );
      if (!eligible) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Target user is not an active operator with access to this warehouse.',
        });
      }

      await tx.query(
        `
        UPDATE pack_tasks
        SET status = 'assigned',
            assigned_to = $2,
            assigned_at = CURRENT_TIMESTAMP,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [task.id, input.assignToUserId],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_task',
        entityId: task.id,
        warehouseId: task.warehouse_id,
        action: 'pack_task.assigned',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: { status: task.status, assignedTo: task.assigned_to },
        newValue: { status: 'assigned', assignedTo: input.assignToUserId },
        reason: null,
      });

      return this.hydrateTask(tx, task.id);
    });
  }

  async claimPackTask(
    principal: RequestPrincipal,
    taskId: string,
    input: PackTaskVersionInput,
    actor: AuditActorContext,
  ): Promise<PackTask> {
    assertHasRole(principal, WH10_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pack task version conflict.' });
      }
      if (task.status !== 'pending') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot claim pack task in status ${task.status}.`,
        });
      }

      await tx.query(
        `
        UPDATE pack_tasks
        SET status = 'assigned',
            assigned_to = $2,
            assigned_at = CURRENT_TIMESTAMP,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [task.id, principal.userId],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_task',
        entityId: task.id,
        warehouseId: task.warehouse_id,
        action: 'pack_task.claimed',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: { status: task.status },
        newValue: { status: 'assigned', assignedTo: principal.userId },
        reason: null,
      });

      return this.hydrateTask(tx, task.id);
    });
  }

  async startPackTask(
    principal: RequestPrincipal,
    taskId: string,
    input: PackTaskVersionInput,
    actor: AuditActorContext,
  ): Promise<PackTask> {
    assertHasRole(principal, WH10_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pack task version conflict.' });
      }
      if (!['pending', 'assigned'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot start pack task in status ${task.status}.`,
        });
      }

      const isManager = principal.roles.some((r) => WH10_MANAGE_ROLES.includes(r));
      if (task.status === 'assigned' && task.assigned_to !== principal.userId && !isManager) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'This pack task is assigned to another operator.',
        });
      }

      const assignedTo = task.assigned_to ?? principal.userId;
      await tx.query(
        `
        UPDATE pack_tasks
        SET status = 'in_progress',
            assigned_to = $2,
            assigned_at = COALESCE(assigned_at, CURRENT_TIMESTAMP),
            started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [task.id, assignedTo],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_task',
        entityId: task.id,
        warehouseId: task.warehouse_id,
        action: 'pack_task.started',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: { status: task.status },
        newValue: { status: 'in_progress', assignedTo },
        reason: null,
      });

      return this.hydrateTask(tx, task.id);
    });
  }

  async cancelPackTask(
    principal: RequestPrincipal,
    taskId: string,
    input: CancelPackTaskInput,
    actor: AuditActorContext,
  ): Promise<PackTask> {
    assertHasRole(principal, WH10_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pack task version conflict.' });
      }
      if (['packed', 'cancelled'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot cancel pack task in status ${task.status}.`,
        });
      }

      const lines = await this.repo.listTaskLines(tx, task.id);
      const totalPacked = lines.reduce((sum, l) => sum + Number(l.packed_base_qty), 0);
      if (totalPacked > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot cancel pack task with packed items; void packages first.',
        });
      }

      const packages = await this.repo.listPackagesByTaskId(tx, task.id);
      if (packages.some((p) => p.status !== 'voided')) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Void active packages before cancelling the pack task.',
        });
      }

      await tx.query(
        `
        UPDATE pack_task_lines
        SET status = 'cancelled',
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE task_id = $1 AND status <> 'cancelled'
        `,
        [task.id],
      );

      await tx.query(
        `
        UPDATE pack_tasks
        SET status = 'cancelled',
            cancelled_by = $2,
            cancelled_at = CURRENT_TIMESTAMP,
            cancel_reason = $3,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [task.id, principal.userId, input.cancelReason],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_task',
        entityId: task.id,
        warehouseId: task.warehouse_id,
        action: 'pack_task.cancelled',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: { status: task.status },
        newValue: { status: 'cancelled' },
        reason: input.cancelReason,
      });

      return this.hydrateTask(tx, task.id);
    });
  }

  async completePackTask(
    principal: RequestPrincipal,
    taskId: string,
    input: PackTaskVersionInput,
    actor: AuditActorContext,
  ): Promise<PackTask> {
    assertHasRole(principal, WH10_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pack task version conflict.' });
      }
      if (task.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot complete pack task in status ${task.status}.`,
        });
      }

      const [lines, packages] = await Promise.all([
        this.repo.listTaskLines(tx, task.id),
        this.repo.listPackagesByTaskId(tx, task.id),
      ]);

      const hasUnfinishedLine = lines.some((l) => !['packed', 'short_closed', 'cancelled'].includes(l.status));
      if (hasUnfinishedLine) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'All pack task lines must be packed or short-closed before completing the task.',
        });
      }

      if (packages.some((p) => p.status === 'open')) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'All open packages must be sealed or voided before completing the pack task.',
        });
      }

      const totalPacked = lines.reduce((sum, l) => sum + Number(l.packed_base_qty), 0);
      if (totalPacked > 0 && !packages.some((p) => p.status === 'sealed')) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'At least one sealed package is required to complete packing.',
        });
      }

      await tx.query(
        `
        UPDATE pack_tasks
        SET status = 'packed',
            completed_at = CURRENT_TIMESTAMP,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [task.id],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_task',
        entityId: task.id,
        warehouseId: task.warehouse_id,
        action: 'pack_task.completed',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: { status: task.status },
        newValue: { status: 'packed', sealedPackageCount: packages.filter((p) => p.status === 'sealed').length },
        reason: null,
      });

      return this.hydrateTask(tx, task.id);
    });
  }

  async createPackage(
    principal: RequestPrincipal,
    taskId: string,
    input: CreatePackPackageInput,
    actor: AuditActorContext,
  ): Promise<PackPackage> {
    assertHasRole(principal, WH10_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pack task version conflict.' });
      }
      if (task.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot create package for pack task in status ${task.status}.`,
        });
      }

      const pkg = await this.repo.insertPackage(tx, {
        packageNumber: generateCode('PKG'),
        lpnCode: generateCode('LPN'),
        taskId: task.id,
        warehouseId: task.warehouse_id,
        clientId: task.client_id,
        orderId: task.order_id,
        cartonTypeCode: input.cartonTypeCode ?? null,
        weightKg: input.weightKg ?? null,
        lengthCm: input.lengthCm ?? null,
        widthCm: input.widthCm ?? null,
        heightCm: input.heightCm ?? null,
        createdBy: principal.userId,
      });

      await tx.query(
        `UPDATE pack_tasks SET version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [task.id],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_package',
        entityId: pkg.id,
        warehouseId: pkg.warehouse_id,
        action: 'pack_package.created',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          taskId: task.id,
          packageNumber: pkg.package_number,
          lpnCode: pkg.lpn_code,
          cartonTypeCode: pkg.carton_type_code,
        },
        reason: null,
      });

      return mapPackage(pkg, []);
    });
  }

  async sealPackage(
    principal: RequestPrincipal,
    packageId: string,
    input: SealPackPackageInput,
    actor: AuditActorContext,
  ): Promise<PackPackage> {
    assertHasRole(principal, WH10_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const pkg = await this.repo.lockPackageById(tx, packageId);
      if (!pkg) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Package not found.' });
      }
      assertWarehouseScope(principal, pkg.warehouse_id);

      const task = await this.repo.lockTaskById(tx, pkg.task_id);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }

      if (pkg.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Package version conflict.' });
      }
      if (pkg.status !== 'open') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot seal package in status ${pkg.status}.`,
        });
      }
      if (task.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot seal package while pack task is in status ${task.status}.`,
        });
      }

      const items = await this.repo.listPackageItemsByPackageId(tx, pkg.id);
      const activeItems = items.filter((i) => !i.is_voided);
      if (activeItems.length === 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot seal an empty package.',
        });
      }

      const updatedRes = await tx.query<PackPackageRow>(
        `
        UPDATE pack_packages
        SET status = 'sealed',
            weight_kg = COALESCE($2, weight_kg),
            length_cm = COALESCE($3, length_cm),
            width_cm = COALESCE($4, width_cm),
            height_cm = COALESCE($5, height_cm),
            sealed_by = $6,
            sealed_at = CURRENT_TIMESTAMP,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        RETURNING *
        `,
        [
          pkg.id,
          input.weightKg ?? null,
          input.lengthCm ?? null,
          input.widthCm ?? null,
          input.heightCm ?? null,
          principal.userId,
        ],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_package',
        entityId: pkg.id,
        warehouseId: pkg.warehouse_id,
        action: 'pack_package.sealed',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: { status: pkg.status },
        newValue: { status: 'sealed', itemCount: activeItems.length },
        reason: null,
      });

      return mapPackage(updatedRes.rows[0]!, items.map((i) => mapPackageItem(i)));
    });
  }

  async voidPackage(
    principal: RequestPrincipal,
    packageId: string,
    input: VoidPackPackageInput,
    actor: AuditActorContext,
  ): Promise<PackPackage> {
    assertHasRole(principal, WH10_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const pkg = await this.repo.lockPackageById(tx, packageId);
      if (!pkg) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Package not found.' });
      }
      assertWarehouseScope(principal, pkg.warehouse_id);

      const task = await this.repo.lockTaskById(tx, pkg.task_id);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }

      if (pkg.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Package version conflict.' });
      }
      if (pkg.status === 'voided') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Package is already voided.',
        });
      }
      if (['packed', 'cancelled'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot void package when pack task is in status ${task.status}.`,
        });
      }

      const items = await this.repo.listPackageItemsByPackageId(tx, pkg.id);
      const activeItems = items.filter((i) => !i.is_voided);

      if (activeItems.length > 0) {
        await tx.query(
          `
          UPDATE pack_package_items
          SET is_voided = true
          WHERE package_id = $1 AND is_voided = false
          `,
          [pkg.id],
        );

        const qtyByLine = new Map<string, number>();
        for (const item of activeItems) {
          qtyByLine.set(
            item.task_line_id,
            roundQty((qtyByLine.get(item.task_line_id) ?? 0) + Number(item.packed_qty_base)),
          );
        }

        for (const [lineId, qtyToSubtract] of qtyByLine.entries()) {
          const line = await this.repo.lockTaskLineById(tx, lineId);
          if (!line) continue;
          const nextPacked = Math.max(0, roundQty(Number(line.packed_base_qty) - qtyToSubtract));
          const nextStatus = nextPacked === 0 ? 'pending' : 'in_progress';
          await tx.query(
            `
            UPDATE pack_task_lines
            SET packed_base_qty = $2,
                status = $3,
                version = version + 1,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [line.id, nextPacked, nextStatus],
          );
        }
      }

      const updatedRes = await tx.query<PackPackageRow>(
        `
        UPDATE pack_packages
        SET status = 'voided',
            voided_by = $2,
            voided_at = CURRENT_TIMESTAMP,
            void_reason = $3,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        RETURNING *
        `,
        [pkg.id, principal.userId, input.voidReason],
      );

      await tx.query(
        `UPDATE pack_tasks SET version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [task.id],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_package',
        entityId: pkg.id,
        warehouseId: pkg.warehouse_id,
        action: 'pack_package.voided',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: { status: pkg.status },
        newValue: { status: 'voided', voidedItemCount: activeItems.length },
        reason: input.voidReason,
      });

      const updatedItems = await this.repo.listPackageItemsByPackageId(tx, pkg.id);
      return mapPackage(updatedRes.rows[0]!, updatedItems.map((i) => mapPackageItem(i)));
    });
  }

  async packItem(
    principal: RequestPrincipal,
    taskId: string,
    input: PackItemInput,
    actor: AuditActorContext,
  ): Promise<PackPackageItem> {
    assertHasRole(principal, WH10_EXECUTE_ROLES);

    const fingerprint = computePackItemFingerprint(taskId, input);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      const existingItem = await this.repo.findPackageItemByIdempotencyKey(
        tx,
        task.warehouse_id,
        input.idempotencyKey,
      );
      if (existingItem) {
        if (existingItem.request_fingerprint !== fingerprint) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key has already been used with a different pack payload.',
          });
        }
        return mapPackageItem(existingItem, true);
      }

      if (task.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pack task version conflict.' });
      }
      if (task.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot pack items when pack task is in status ${task.status}.`,
        });
      }

      const pkg = await this.repo.lockPackageById(tx, input.packageId);
      if (!pkg || pkg.task_id !== task.id) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Package not found for this pack task.',
        });
      }
      if (pkg.status !== 'open') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot pack items into package in status ${pkg.status}.`,
        });
      }

      const line = await this.repo.lockTaskLineById(tx, input.taskLineId);
      if (!line || line.task_id !== task.id) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Pack task line not found for this pack task.',
        });
      }
      if (!['pending', 'in_progress'].includes(line.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot pack items for line in status ${line.status}.`,
        });
      }
      if (line.product_id !== input.productId) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Product ID does not match pack task line.',
        });
      }

      if (line.serial_number && input.serialNumber !== line.serial_number) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Serial number does not match picked serial number.',
        });
      }
      if (line.batch_number && input.batchNumber && input.batchNumber !== line.batch_number) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Batch number does not match picked batch number.',
        });
      }

      const pickedQty = Number(line.picked_base_qty);
      const currentPacked = Number(line.packed_base_qty);
      const nextPacked = roundQty(currentPacked + input.packedQtyBase);
      if (nextPacked > pickedQty) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Packed quantity cannot exceed picked quantity.',
        });
      }

      const inserted = await this.repo.insertPackageItem(tx, {
        packageId: pkg.id,
        taskId: task.id,
        taskLineId: line.id,
        warehouseId: task.warehouse_id,
        clientId: task.client_id,
        productId: line.product_id,
        baseUom: line.base_uom,
        packedQtyBase: roundQty(input.packedQtyBase),
        batchNumber: input.batchNumber ?? line.batch_number,
        serialNumber: input.serialNumber ?? line.serial_number,
        expiryDate: line.expiry_date,
        idempotencyKey: input.idempotencyKey,
        requestFingerprint: fingerprint,
        packedBy: principal.userId,
      });

      const nextLineStatus = nextPacked === pickedQty ? 'packed' : 'in_progress';
      await tx.query(
        `
        UPDATE pack_task_lines
        SET packed_base_qty = $2,
            status = $3,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [line.id, nextPacked, nextLineStatus],
      );

      await tx.query(
        `UPDATE pack_tasks SET version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [task.id],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_package_item',
        entityId: inserted.id,
        warehouseId: task.warehouse_id,
        action: 'pack_item.confirmed',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          taskId: task.id,
          packageId: pkg.id,
          taskLineId: line.id,
          packedQtyBase: roundQty(input.packedQtyBase),
          linePackedBaseQty: nextPacked,
        },
        reason: null,
      });

      return mapPackageItem(inserted, false);
    });
  }

  async reportPackException(
    principal: RequestPrincipal,
    taskId: string,
    input: ReportPackExceptionInput,
    actor: AuditActorContext,
  ): Promise<PackException> {
    assertHasRole(principal, WH10_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const task = await this.repo.lockTaskById(tx, taskId);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }
      assertWarehouseScope(principal, task.warehouse_id);

      if (task.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Pack task version conflict.' });
      }
      if (!['assigned', 'in_progress', 'exception_hold'].includes(task.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot report exception for pack task in status ${task.status}.`,
        });
      }

      if (input.taskLineId) {
        const line = await this.repo.lockTaskLineById(tx, input.taskLineId);
        if (!line || line.task_id !== task.id) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Pack task line not found for this pack task.',
          });
        }
      }

      if (input.packageId) {
        const pkg = await this.repo.findPackageById(tx, input.packageId);
        if (!pkg || pkg.task_id !== task.id) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Package not found for this pack task.',
          });
        }
      }

      const exc = await this.repo.insertException(tx, {
        taskId: task.id,
        taskLineId: input.taskLineId ?? null,
        packageId: input.packageId ?? null,
        warehouseId: task.warehouse_id,
        exceptionType: input.exceptionType,
        affectedQtyBase: roundQty(input.affectedQtyBase),
        reason: input.reason,
        reportedBy: principal.userId,
      });

      await tx.query(
        `
        UPDATE pack_tasks
        SET status = 'exception_hold',
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [task.id],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_exception',
        entityId: exc.id,
        warehouseId: task.warehouse_id,
        action: 'pack_exception.reported',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          taskId: task.id,
          exceptionType: input.exceptionType,
          affectedQtyBase: roundQty(input.affectedQtyBase),
        },
        reason: input.reason,
      });

      return mapException(exc);
    });
  }

  async resolvePackException(
    principal: RequestPrincipal,
    exceptionId: string,
    input: ResolvePackExceptionInput,
    actor: AuditActorContext,
  ): Promise<PackException> {
    assertHasRole(principal, WH10_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const exc = await this.repo.lockExceptionById(tx, exceptionId);
      if (!exc) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Pack exception not found.',
        });
      }
      assertWarehouseScope(principal, exc.warehouse_id);

      if (exc.resolution_status !== 'open') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Pack exception is already resolved (${exc.resolution_status}).`,
        });
      }
      if (exc.reported_by === principal.userId) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Reporter cannot resolve their own packing exception.',
        });
      }

      const task = await this.repo.lockTaskById(tx, exc.task_id);
      if (!task) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack task not found.' });
      }

      const resolutionStatusMap: Record<ResolvePackExceptionInput['resolutionAction'], 'short_closed' | 'reopened' | 'cancelled'> = {
        short_close: 'short_closed',
        reopen: 'reopened',
        cancel: 'cancelled',
      };
      const nextResolutionStatus = resolutionStatusMap[input.resolutionAction];

      const updatedExcRes = await tx.query<PackExceptionRow>(
        `
        UPDATE pack_exceptions
        SET resolution_status = $2,
            resolution_action = $3,
            resolved_by = $4,
            resolved_at = CURRENT_TIMESTAMP,
            resolution_notes = $5
        WHERE id = $1
        RETURNING *
        `,
        [
          exc.id,
          nextResolutionStatus,
          input.resolutionAction,
          principal.userId,
          input.resolutionNotes,
        ],
      );

      if (input.resolutionAction === 'short_close' && exc.task_line_id) {
        await tx.query(
          `
          UPDATE pack_task_lines
          SET status = CASE WHEN status = 'packed' THEN 'packed' ELSE 'short_closed' END,
              version = version + 1,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
          `,
          [exc.task_line_id],
        );
      }

      const openExcRes = await tx.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM pack_exceptions WHERE task_id = $1 AND resolution_status = 'open'`,
        [task.id],
      );
      const remainingOpenExc = openExcRes.rows[0]?.cnt ?? 0;

      if (remainingOpenExc === 0 && task.status === 'exception_hold') {
        if (input.resolutionAction === 'cancel') {
          const lines = await this.repo.listTaskLines(tx, task.id);
          const totalPacked = lines.reduce((sum, l) => sum + Number(l.packed_base_qty), 0);
          const packages = await this.repo.listPackagesByTaskId(tx, task.id);
          if (totalPacked === 0 && !packages.some((p) => p.status !== 'voided')) {
            await tx.query(
              `
              UPDATE pack_task_lines
              SET status = 'cancelled', version = version + 1, updated_at = CURRENT_TIMESTAMP
              WHERE task_id = $1 AND status <> 'cancelled'
              `,
              [task.id],
            );
            await tx.query(
              `
              UPDATE pack_tasks
              SET status = 'cancelled',
                  cancelled_by = $2,
                  cancelled_at = CURRENT_TIMESTAMP,
                  cancel_reason = $3,
                  version = version + 1,
                  updated_at = CURRENT_TIMESTAMP
              WHERE id = $1
              `,
              [task.id, principal.userId, input.resolutionNotes],
            );
          } else {
            const fallbackStatus = task.started_at ? 'in_progress' : 'assigned';
            await tx.query(
              `UPDATE pack_tasks SET status = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
              [task.id, fallbackStatus],
            );
          }
        } else {
          const fallbackStatus = task.started_at ? 'in_progress' : 'assigned';
          await tx.query(
            `UPDATE pack_tasks SET status = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [task.id, fallbackStatus],
          );
        }
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'pack_exception',
        entityId: exc.id,
        warehouseId: exc.warehouse_id,
        action: `pack_exception.${input.resolutionAction}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh10',
        requestId: actor.requestId,
        previousValue: { resolutionStatus: exc.resolution_status },
        newValue: { resolutionStatus: nextResolutionStatus, resolutionAction: input.resolutionAction },
        reason: input.resolutionNotes,
      });

      return mapException(updatedExcRes.rows[0]!);
    });
  }

  async recommendCartons(
    principal: RequestPrincipal,
    taskId: string,
  ): Promise<CartonizationResult> {
    assertHasRole(principal, WH10_READ_ROLES);
    const task = await this.getPackTask(principal, taskId);
    const lines = task.lines ?? [];

    const activeLines = lines
      .map((l) => {
        const remaining = Math.max(0, l.pickedBaseQty - l.packedBaseQty);
        return { line: l, qty: remaining > 0 ? remaining : l.pickedBaseQty };
      })
      .filter((x) => x.qty > 0);

    const productIds = Array.from(new Set(activeLines.map((x) => x.line.productId)));
    const dimsByProduct = new Map<
      string,
      { lengthCm: number; widthCm: number; heightCm: number; weightKg: number; usedDefaultDims: boolean }
    >();

    if (productIds.length > 0) {
      const uomRes = await this.pool.query<{
        product_id: string;
        length_cm: string | null;
        width_cm: string | null;
        height_cm: string | null;
        weight_kg: string | null;
      }>(
        `SELECT product_id, length_cm::text, width_cm::text, height_cm::text, weight_kg::text
         FROM product_uoms
         WHERE product_id = ANY($1::uuid[]) AND is_base = true`,
        [productIds],
      );
      for (const r of uomRes.rows) {
        const l = r.length_cm !== null ? Number(r.length_cm) : 0;
        const w = r.width_cm !== null ? Number(r.width_cm) : 0;
        const h = r.height_cm !== null ? Number(r.height_cm) : 0;
        const wt = r.weight_kg !== null ? Number(r.weight_kg) : 0;
        const hasDims = l > 0 && w > 0 && h > 0;
        dimsByProduct.set(r.product_id, {
          lengthCm: hasDims ? l : 10,
          widthCm: hasDims ? w : 10,
          heightCm: hasDims ? h : 10,
          weightKg: wt > 0 ? wt : 0.5,
          usedDefaultDims: !hasDims,
        });
      }
    }

    const items: CartonizableItem[] = activeLines.map(({ line, qty }) => {
      const d = dimsByProduct.get(line.productId) ?? {
        lengthCm: 10,
        widthCm: 10,
        heightCm: 10,
        weightKg: 0.5,
        usedDefaultDims: true,
      };
      return {
        productId: line.productId,
        sku: line.skuCode ?? line.productId.slice(0, 8),
        productName: line.productName ?? 'Product',
        quantity: qty,
        lengthCm: d.lengthCm,
        widthCm: d.widthCm,
        heightCm: d.heightCm,
        weightKg: d.weightKg,
        usedDefaultDims: d.usedDefaultDims,
      };
    });

    const tmplRes = await this.pool.query<{
      id: string;
      name: string;
      length_cm: string;
      width_cm: string;
      height_cm: string;
      weight_kg: string | null;
    }>(
      `SELECT id, name, length_cm::text, width_cm::text, height_cm::text, weight_kg::text
       FROM packaging_templates
       WHERE is_active = true
         AND length_cm IS NOT NULL
         AND width_cm IS NOT NULL
         AND height_cm IS NOT NULL
         AND (scope = 'global' OR client_id = $1)`,
      [task.clientId],
    );

    const candidates: CartonCandidate[] = tmplRes.rows.map((t) => ({
      id: t.id,
      name: t.name,
      cartonTypeCode: t.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 24) || 'CARTON',
      lengthCm: Number(t.length_cm),
      widthCm: Number(t.width_cm),
      heightCm: Number(t.height_cm),
      maxWeightKg: 35,
      tareWeightKg: t.weight_kg !== null ? Number(t.weight_kg) : 0.4,
    }));

    return recommendCartonsForItems(items, candidates);
  }
}
