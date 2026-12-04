import { createHash, randomUUID } from 'node:crypto';
import { Wh09Service } from '../wh09/wh09.service.js';
import type {
  AllocateOrderResult,
  ApproveShelfLifeOverrideInput,
  CancelOutboundOrderInput,
  CreateOutboundOrderInput,
  CreateOutboundOrderLineInput,
  OrderAllocation,
  OrderVersionInput,
  OutboundOrder,
  OutboundOrderLine,
  OutboundOrderListQuery,
  RequestShelfLifeOverrideInput,
  ReservationEvent,
  ReservationEventListQuery,
  UpdateOutboundOrderInput,
} from '@ops/contracts';
import { WH08_APPROVE_ROLES, WH08_MANAGE_ROLES, WH08_READ_ROLES } from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06Repository } from '../wh06/wh06.repository.js';
import {
  Wh08Repository,
  type CandidateBalanceRow,
  type DbClient,
  type OrderAllocationRow,
  type OutboundOrderLineRow,
  type OutboundOrderRow,
  type ReservationEventRow,
} from './wh08.repository.js';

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

function mapOrder(row: OutboundOrderRow, idempotentReplay?: boolean): OutboundOrder {
  const mapped: OutboundOrder = {
    id: row.id,
    orderNumber: row.order_number,
    orderReference: row.order_reference,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    status: row.status,
    priority: row.priority,
    allowPartialAllocation: row.allow_partial_allocation,
    shippingNotes: row.shipping_notes,
    cancelReason: row.cancel_reason,
    cancelledBy: row.cancelled_by,
    cancelledAt: row.cancelled_at ? toIso(row.cancelled_at) : null,
    releasedBy: row.released_by,
    releasedAt: row.released_at ? toIso(row.released_at) : null,
    version: row.version,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
  if (row.warehouse_code !== undefined) mapped.warehouseCode = row.warehouse_code;
  if (row.client_code !== undefined) mapped.clientCode = row.client_code;
  if (idempotentReplay !== undefined) mapped.idempotentReplay = idempotentReplay;
  return mapped;
}

function mapLine(row: OutboundOrderLineRow): OutboundOrderLine {
  const mapped: OutboundOrderLine = {
    id: row.id,
    orderId: row.order_id,
    lineNumber: row.line_number,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    orderedUomCode: row.ordered_uom_code,
    uomMultiplierSnapshot: Number(row.uom_multiplier_snapshot),
    orderedQty: Number(row.ordered_qty),
    orderedBaseQty: Number(row.ordered_base_qty),
    allocatedBaseQty: Number(row.allocated_base_qty),
    requestedBatchNumber: row.requested_batch_number,
    requestedSerialNumber: row.requested_serial_number,
    lineStatus: row.line_status,
    shelfLifeOverrideRequestedBy: row.shelf_life_override_requested_by,
    shelfLifeOverrideRequestedAt: row.shelf_life_override_requested_at
      ? toIso(row.shelf_life_override_requested_at)
      : null,
    shelfLifeOverrideApprovedBy: row.shelf_life_override_approved_by,
    shelfLifeOverrideApprovedAt: row.shelf_life_override_approved_at
      ? toIso(row.shelf_life_override_approved_at)
      : null,
    shelfLifeOverrideReason: row.shelf_life_override_reason,
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
  if (row.sku_code !== undefined) mapped.skuCode = row.sku_code;
  if (row.product_name !== undefined) mapped.productName = row.product_name;
  if (row.base_uom !== undefined) mapped.baseUom = row.base_uom;
  return mapped;
}

function mapAllocation(row: OrderAllocationRow): OrderAllocation {
  const mapped: OrderAllocation = {
    id: row.id,
    orderId: row.order_id,
    orderLineId: row.order_line_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    locationId: row.location_id,
    balanceId: row.balance_id,
    stockState: row.stock_state,
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: toDateStr(row.expiry_date),
    allocatedBaseQty: Number(row.allocated_base_qty),
    pickedBaseQty: Number(row.picked_base_qty),
    status: row.status,
    allocatedBy: row.allocated_by,
    allocatedAt: toIso(row.allocated_at),
    releasedBy: row.released_by,
    releasedAt: row.released_at ? toIso(row.released_at) : null,
  };
  if (row.location_code !== undefined) mapped.locationCode = row.location_code;
  return mapped;
}

function mapReservationEvent(row: ReservationEventRow): ReservationEvent {
  return {
    id: row.id,
    eventNumber: row.event_number,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    locationId: row.location_id,
    balanceId: row.balance_id,
    orderId: row.order_id,
    orderLineId: row.order_line_id,
    allocationId: row.allocation_id,
    eventType: row.event_type,
    qtyDeltaBase: Number(row.qty_delta_base),
    reservedAfterBase: Number(row.reserved_after_base),
    reasonNotes: row.reason_notes,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    createdAt: toIso(row.created_at),
  };
}

function getTodayDateStr(timeZone: string | null | undefined, now: Date): string {
  const tz = timeZone && timeZone.trim().length > 0 ? timeZone : 'UTC';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function daysUntilExpiry(expiryDate: Date | string | null, todayStr: string): number | null {
  if (!expiryDate) return null;
  const dateStr = toDateStr(expiryDate);
  if (!dateStr) return null;
  const expiryMs = Date.parse(`${dateStr}T00:00:00.000Z`);
  const todayMs = Date.parse(`${todayStr}T00:00:00.000Z`);
  return Math.floor((expiryMs - todayMs) / (1000 * 60 * 60 * 24));
}

function sortCandidatesByRule(
  candidates: CandidateBalanceRow[],
  pickingRule: 'FIFO' | 'FEFO' | 'LIFO',
): CandidateBalanceRow[] {
  return [...candidates].sort((a, b) => {
    if (pickingRule === 'FEFO') {
      const aExp = toDateStr(a.expiry_date) ?? '9999-12-31';
      const bExp = toDateStr(b.expiry_date) ?? '9999-12-31';
      if (aExp !== bExp) return aExp.localeCompare(bExp);
    }
    const aTime = a.first_received_at ? new Date(a.first_received_at).getTime() : new Date(a.created_at).getTime();
    const bTime = b.first_received_at ? new Date(b.first_received_at).getTime() : new Date(b.created_at).getTime();
    if (aTime !== bTime) {
      return pickingRule === 'LIFO' ? bTime - aTime : aTime - bTime;
    }
    return a.id.localeCompare(b.id);
  });
}

export class Wh08Service {
  private readonly repo = new Wh08Repository();
  private readonly wh06Repo = new Wh06Repository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection pool is not available.',
      });
    }
    return this.pool;
  }

  private async validateOrderLineInput(
    db: DbClient,
    clientId: string,
    line: CreateOutboundOrderLineInput,
  ): Promise<{
    uomCode: OutboundOrderLineRow['ordered_uom_code'];
    multiplier: number;
    orderedBaseQty: number;
  }> {
    const prod = await this.repo.findProductWithUom(db, clientId, line.productId, line.orderedUomCode);
    if (!prod) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Product ${line.productId} or UOM ${line.orderedUomCode ?? 'base'} not found for client.`,
      });
    }
    if (prod.status !== 'active') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Product ${prod.sku_code} is not active (status: ${prod.status}).`,
      });
    }
    const multiplier = Number(prod.base_quantity_multiplier);
    const orderedBaseQty = roundQty(line.orderedQty * multiplier);
    if (orderedBaseQty <= 0) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Ordered base quantity must be positive.',
      });
    }
    if (line.requestedSerialNumber && orderedBaseQty !== 1) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Serial-specific order lines must have a base quantity of 1.',
      });
    }
    if (prod.track_serial && !Number.isInteger(orderedBaseQty)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Serial-tracked products require integer base quantities.',
      });
    }
    return {
      uomCode: prod.uom_code,
      multiplier,
      orderedBaseQty,
    };
  }

  private async validateAndInsertLines(
    db: DbClient,
    orderId: string,
    warehouseId: string,
    clientId: string,
    lines: CreateOutboundOrderLineInput[],
  ): Promise<OutboundOrderLineRow[]> {
    const inserted: OutboundOrderLineRow[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      const validated = await this.validateOrderLineInput(db, clientId, line);
      const row = await this.repo.insertOrderLine(db, {
        id: randomUUID(),
        orderId,
        lineNumber: i + 1,
        warehouseId,
        clientId,
        productId: line.productId,
        orderedUomCode: validated.uomCode,
        uomMultiplierSnapshot: validated.multiplier,
        orderedQty: line.orderedQty,
        orderedBaseQty: validated.orderedBaseQty,
        requestedBatchNumber: line.requestedBatchNumber ?? null,
        requestedSerialNumber: line.requestedSerialNumber ?? null,
      });
      inserted.push(row);
    }
    return inserted;
  }

  private async replaceOrderLines(
    db: DbClient,
    orderId: string,
    warehouseId: string,
    clientId: string,
    lines: CreateOutboundOrderLineInput[],
  ): Promise<void> {
    const refRes = await db.query<{ order_line_id: string }>(
      `SELECT DISTINCT order_line_id FROM order_allocations WHERE order_id = $1
       UNION
       SELECT DISTINCT order_line_id FROM reservation_events WHERE order_id = $1`,
      [orderId],
    );
    const referencedIds = new Set(refRes.rows.map((r) => r.order_line_id));
    if (referencedIds.size === 0) {
      await this.repo.deleteOrderLines(db, orderId);
      await this.validateAndInsertLines(db, orderId, warehouseId, clientId, lines);
      return;
    }

    const existingLines = await this.repo.listOrderLines(db, orderId, true);
    await db.query(
      `DELETE FROM outbound_order_lines WHERE order_id = $1 AND id <> ALL($2::uuid[])`,
      [orderId, [...referencedIds]],
    );
    await db.query(
      `UPDATE outbound_order_lines SET line_number = line_number + 10000 WHERE order_id = $1`,
      [orderId],
    );

    const usedReferencedIds = new Set<string>();
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      const validated = await this.validateOrderLineInput(db, clientId, line);
      const reusable = existingLines.find(
        (ex) =>
          referencedIds.has(ex.id) &&
          !usedReferencedIds.has(ex.id) &&
          ex.product_id === line.productId,
      );
      if (reusable) {
        usedReferencedIds.add(reusable.id);
        await db.query(
          `UPDATE outbound_order_lines
           SET line_number = $2,
               ordered_uom_code = $3,
               uom_multiplier_snapshot = $4,
               ordered_qty = $5,
               ordered_base_qty = $6,
               requested_batch_number = $7,
               requested_serial_number = $8,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [
            reusable.id,
            i + 1,
            validated.uomCode,
            validated.multiplier,
            line.orderedQty,
            validated.orderedBaseQty,
            line.requestedBatchNumber ?? null,
            line.requestedSerialNumber ?? null,
          ],
        );
      } else {
        await this.repo.insertOrderLine(db, {
          id: randomUUID(),
          orderId,
          lineNumber: i + 1,
          warehouseId,
          clientId,
          productId: line.productId,
          orderedUomCode: validated.uomCode,
          uomMultiplierSnapshot: validated.multiplier,
          orderedQty: line.orderedQty,
          orderedBaseQty: validated.orderedBaseQty,
          requestedBatchNumber: line.requestedBatchNumber ?? null,
          requestedSerialNumber: line.requestedSerialNumber ?? null,
        });
      }
    }

    for (const refId of referencedIds) {
      if (!usedReferencedIds.has(refId)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot remove an order line that has historic allocation or reservation records.',
        });
      }
    }
  }

  private async releaseReservedAllocations(
    db: DbClient,
    order: OutboundOrderRow,
    allocations: OrderAllocationRow[],
    reasonNotes: string,
    actor: AuditActorContext,
  ): Promise<void> {
    const reservedAllocs = allocations.filter((a) => a.status === 'reserved');
    if (reservedAllocs.length === 0) return;

    const balanceIds = Array.from(new Set(reservedAllocs.map((a) => a.balance_id)));
    await this.repo.lockBalancesByIds(db, balanceIds);

    const now = new Date();
    for (const alloc of reservedAllocs) {
      const qty = Number(alloc.allocated_base_qty);
      const reservedAfter = await this.repo.adjustBalanceReservedQty(db, alloc.balance_id, -qty);
      if (reservedAfter === null) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot release reserved quantity ${qty} for balance ${alloc.balance_id}.`,
        });
      }
      await this.repo.updateOrderAllocationStatus(db, alloc.id, {
        status: 'unreserved',
        releasedBy: actor.actorId,
        releasedAt: now,
      });
      const eventNumber = await this.repo.nextEventNumber(db, order.warehouse_id);
      await this.repo.insertReservationEvent(db, {
        id: randomUUID(),
        eventNumber,
        warehouseId: order.warehouse_id,
        clientId: order.client_id,
        productId: alloc.product_id,
        locationId: alloc.location_id,
        balanceId: alloc.balance_id,
        orderId: order.id,
        orderLineId: alloc.order_line_id,
        allocationId: alloc.id,
        eventType: 'release',
        qtyDeltaBase: -qty,
        reservedAfterBase: reservedAfter,
        reasonNotes,
        idempotencyKey: `wh08-unres-${alloc.id}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
      });
    }
  }

  async listOrders(
    query: OutboundOrderListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: OutboundOrder[]; totalItems: number }> {
    assertHasRole(principal, WH08_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const filters: {
      warehouseIds?: string[];
      clientId?: string;
      status?: string;
      priority?: string;
      search?: string;
    } = {};
    if (warehouseIds !== undefined) filters.warehouseIds = warehouseIds;
    if (query.clientId !== undefined) filters.clientId = query.clientId;
    if (query.status !== undefined) filters.status = query.status;
    if (query.priority !== undefined) filters.priority = query.priority;
    if (query.search !== undefined) filters.search = query.search;

    const { rows, total } = await this.repo.listOrders(this.requirePool(), filters, pageSize, (page - 1) * pageSize);
    return { items: rows.map((r) => mapOrder(r)), totalItems: total };
  }

  async getOrder(
    orderId: string,
    principal: RequestPrincipal,
  ): Promise<{ order: OutboundOrder; lines: OutboundOrderLine[]; allocations: OrderAllocation[] }> {
    assertHasRole(principal, WH08_READ_ROLES);
    const pool = this.requirePool();
    const order = await this.repo.findOrderById(pool, orderId);
    if (!order) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
    }
    assertWarehouseScope(principal, order.warehouse_id);
    const [lines, allocations] = await Promise.all([
      this.repo.listOrderLines(pool, orderId),
      this.repo.listOrderAllocations(pool, orderId),
    ]);
    return {
      order: mapOrder(order),
      lines: lines.map(mapLine),
      allocations: allocations.map(mapAllocation),
    };
  }

  async createOrder(
    input: CreateOutboundOrderInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ order: OutboundOrder; lines: OutboundOrderLine[] }> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    const fingerprint = computeFingerprint({
      warehouseId: input.warehouseId,
      clientId: input.clientId,
      orderReference: input.orderReference,
      priority: input.priority ?? 'normal',
      allowPartialAllocation: input.allowPartialAllocation ?? true,
      shippingNotes: input.shippingNotes ?? null,
      lines: input.lines,
    });

    return withTransaction(pool, async (tx) => {
      if (input.idempotencyKey) {
        await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
          `wh08:create:${input.warehouseId}:${input.idempotencyKey}`,
        ]);
        const existing = await this.repo.findOrderByIdempotencyKey(tx, input.warehouseId, input.idempotencyKey);
        if (existing) {
          if (existing.request_fingerprint !== fingerprint) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Idempotency key already used with a different order payload.',
            });
          }
          const existingLines = await this.repo.listOrderLines(tx, existing.id);
          return {
            order: mapOrder(existing, true),
            lines: existingLines.map(mapLine),
          };
        }
      }

      const ctx = await this.repo.findContext(tx, input.warehouseId, input.clientId);
      if (!ctx || ctx.warehouse_status !== 'active' || ctx.client_status !== 'active' || ctx.allocation_active !== true) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Warehouse, client, or client-warehouse allocation is not active.',
        });
      }

      const orderId = randomUUID();
      const orderNumber = await this.repo.nextOrderNumber(tx, input.warehouseId);
      try {
        await this.repo.insertOrder(tx, {
          id: orderId,
          orderNumber,
          orderReference: input.orderReference,
          warehouseId: input.warehouseId,
          clientId: input.clientId,
          status: 'draft',
          priority: input.priority ?? 'normal',
          allowPartialAllocation: input.allowPartialAllocation ?? true,
          shippingNotes: input.shippingNotes ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          requestFingerprint: input.idempotencyKey ? fingerprint : null,
          createdBy: actor.actorId,
        });
      } catch (err: unknown) {
        const pgErr = err as { code?: string; constraint?: string };
        if (pgErr.code === '23505' && pgErr.constraint === 'uq_outbound_orders_wh_client_ref') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Order reference '${input.orderReference}' already exists for this client and warehouse.`,
          });
        }
        throw err;
      }

      await this.validateAndInsertLines(tx, orderId, input.warehouseId, input.clientId, input.lines);

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'outbound_order',
        entityId: orderId,
        warehouseId: input.warehouseId,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh08',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          orderNumber,
          orderReference: input.orderReference,
          status: 'draft',
          lineCount: input.lines.length,
        },
        reason: null,
      });

      const fullOrder = (await this.repo.findOrderById(tx, orderId))!;
      const fullLines = await this.repo.listOrderLines(tx, orderId);
      return { order: mapOrder(fullOrder, false), lines: fullLines.map(mapLine) };
    });
  }

  async updateOrder(
    orderId: string,
    input: UpdateOutboundOrderInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ order: OutboundOrder; lines: OutboundOrderLine[] }> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const order = await this.repo.findOrderById(tx, orderId, true);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouse_id);
      if (order.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Order version mismatch.' });
      }
      if (order.status !== 'draft' && order.status !== 'confirmed') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot edit order in '${order.status}' status. Unallocate first or create a new order.`,
        });
      }

      const patch: Parameters<Wh08Repository['updateOrder']>[2] = {};
      if (input.priority !== undefined) patch.priority = input.priority;
      if (input.allowPartialAllocation !== undefined) patch.allowPartialAllocation = input.allowPartialAllocation;
      if (input.shippingNotes !== undefined) patch.shippingNotes = input.shippingNotes;

      await this.repo.updateOrder(tx, orderId, patch);
      if (input.lines !== undefined) {
        await this.replaceOrderLines(tx, orderId, order.warehouse_id, order.client_id, input.lines);
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'outbound_order',
        entityId: orderId,
        warehouseId: order.warehouse_id,
        action: 'update',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh08',
        requestId: actor.requestId,
        previousValue: { priority: order.priority, allowPartialAllocation: order.allow_partial_allocation },
        newValue: {
          priority: input.priority ?? order.priority,
          allowPartialAllocation: input.allowPartialAllocation ?? order.allow_partial_allocation,
          linesReplaced: input.lines !== undefined,
        },
        reason: null,
      });

      const updatedOrder = (await this.repo.findOrderById(tx, orderId))!;
      const updatedLines = await this.repo.listOrderLines(tx, orderId);
      return { order: mapOrder(updatedOrder), lines: updatedLines.map(mapLine) };
    });
  }

  async confirmOrder(
    orderId: string,
    input: OrderVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<OutboundOrder> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const order = await this.repo.findOrderById(tx, orderId, true);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouse_id);
      if (order.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Order version mismatch.' });
      }
      if (order.status !== 'draft') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only draft orders can be confirmed (current status: ${order.status}).`,
        });
      }

      await this.repo.updateOrder(tx, orderId, { status: 'confirmed' });
      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'outbound_order',
        entityId: orderId,
        warehouseId: order.warehouse_id,
        action: 'confirm',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh08',
        requestId: actor.requestId,
        previousValue: { status: order.status },
        newValue: { status: 'confirmed' },
        reason: null,
      });
      return mapOrder((await this.repo.findOrderById(tx, orderId))!);
    });
  }

  async requestShelfLifeOverride(
    orderId: string,
    lineId: string,
    input: RequestShelfLifeOverrideInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<OutboundOrderLine> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const order = await this.repo.findOrderById(tx, orderId, true);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouse_id);
      if (order.status === 'released_to_picking' || order.status === 'cancelled') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot request shelf-life override for order in '${order.status}' status.`,
        });
      }

      const line = await this.repo.findOrderLineById(tx, orderId, lineId, true);
      if (!line) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order line not found.' });
      }

      await this.repo.updateOrderLine(tx, lineId, {
        shelfLifeOverrideRequestedBy: actor.actorId,
        shelfLifeOverrideRequestedAt: new Date(),
        shelfLifeOverrideApprovedBy: null,
        shelfLifeOverrideApprovedAt: null,
        shelfLifeOverrideReason: input.reason,
      });

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'outbound_order_line',
        entityId: lineId,
        warehouseId: order.warehouse_id,
        action: 'request_shelf_life_override',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh08',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { orderId, lineId, requestedBy: actor.actorId },
        reason: input.reason,
      });

      return mapLine((await this.repo.findOrderLineById(tx, orderId, lineId))!);
    });
  }

  async approveShelfLifeOverride(
    orderId: string,
    lineId: string,
    input: ApproveShelfLifeOverrideInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<OutboundOrderLine> {
    assertHasRole(principal, WH08_APPROVE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const order = await this.repo.findOrderById(tx, orderId, true);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouse_id);
      if (order.status === 'released_to_picking' || order.status === 'cancelled') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot approve shelf-life override for order in '${order.status}' status.`,
        });
      }

      const line = await this.repo.findOrderLineById(tx, orderId, lineId, true);
      if (!line) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order line not found.' });
      }
      if (!line.shelf_life_override_requested_by) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'No shelf-life override has been requested for this line.',
        });
      }
      if (line.shelf_life_override_requested_by === actor.actorId) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Non-self approval required: you cannot approve your own shelf-life override request.',
        });
      }

      await this.repo.updateOrderLine(tx, lineId, {
        shelfLifeOverrideApprovedBy: actor.actorId,
        shelfLifeOverrideApprovedAt: new Date(),
        shelfLifeOverrideReason: input.reason,
      });

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'outbound_order_line',
        entityId: lineId,
        warehouseId: order.warehouse_id,
        action: 'approve_shelf_life_override',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh08',
        requestId: actor.requestId,
        previousValue: { requestedBy: line.shelf_life_override_requested_by },
        newValue: { approvedBy: actor.actorId },
        reason: input.reason,
      });

      return mapLine((await this.repo.findOrderLineById(tx, orderId, lineId))!);
    });
  }

  async allocateOrder(
    orderId: string,
    input: OrderVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<AllocateOrderResult> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const order = await this.repo.findOrderById(tx, orderId, true);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouse_id);
      if (order.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Order version mismatch.' });
      }
      if (!['confirmed', 'partially_allocated', 'backordered'].includes(order.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot allocate order in '${order.status}' status.`,
        });
      }

      const lines = await this.repo.listOrderLines(tx, orderId, true);
      const now = new Date();
      const whTzRes = await tx.query<{ timezone: string | null }>(
        `SELECT timezone FROM warehouses WHERE id = $1`,
        [order.warehouse_id],
      );
      const todayInWh = getTodayDateStr(whTzRes.rows[0]?.timezone, now);
      const plannedAllocations: Array<{
        line: OutboundOrderLineRow;
        balance: CandidateBalanceRow;
        qty: number;
      }> = [];
      const plannedByBalance = new Map<string, number>();
      const needsReplenishment: AllocateOrderResult['needsReplenishment'] = [];
      const lineAllocatedTotals = new Map<string, number>();

      for (const line of lines) {
        const currentAllocated = Number(line.allocated_base_qty);
        lineAllocatedTotals.set(line.id, currentAllocated);
        const remainingNeeded = roundQty(Number(line.ordered_base_qty) - currentAllocated);
        if (remainingNeeded <= 0) continue;

        const prod = await this.repo.findProductWithUom(tx, order.client_id, line.product_id, line.ordered_uom_code);
        if (!prod) {
          throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Line product not found.' });
        }

        const rawCandidates = await this.repo.lockCandidateBalancesForAllocation(tx, {
          warehouseId: order.warehouse_id,
          clientId: order.client_id,
          productId: line.product_id,
          requestedBatchNumber: line.requested_batch_number,
          requestedSerialNumber: line.requested_serial_number,
        });

        const hasOverride = Boolean(line.shelf_life_override_approved_by);
        let effectiveMinDays: number | null = prod.min_remaining_shelf_life_days;
        let allowMissingExpiry = false;
        if (prod.track_expiry && !hasOverride) {
          const ruleRes = await tx.query<{
            min_remaining_shelf_life_days: number | null;
            min_remaining_shelf_life_pct: number | null;
            allow_missing_expiry: boolean;
            shelf_life_days: number | null;
          }>(
            `SELECT r.min_remaining_shelf_life_days, r.min_remaining_shelf_life_pct,
                    r.allow_missing_expiry, p.shelf_life_days
             FROM client_shelf_life_rules r
             JOIN products p ON p.id = $3
             WHERE r.warehouse_id = $1 AND r.client_id = $2 AND r.is_active = true
               AND (r.product_id = $3 OR r.product_id IS NULL)
             ORDER BY r.product_id NULLS LAST
             LIMIT 1`,
            [order.warehouse_id, order.client_id, line.product_id],
          );
          const rule = ruleRes.rows[0];
          if (rule) {
            allowMissingExpiry = Boolean(rule.allow_missing_expiry);
            let ruleDays =
              rule.min_remaining_shelf_life_days !== null ? Number(rule.min_remaining_shelf_life_days) : null;
            if (rule.min_remaining_shelf_life_pct !== null && rule.shelf_life_days && Number(rule.shelf_life_days) > 0) {
              const pctDays = Math.ceil((Number(rule.min_remaining_shelf_life_pct) / 100) * Number(rule.shelf_life_days));
              ruleDays = ruleDays !== null ? Math.max(ruleDays, pctDays) : pctDays;
            }
            if (ruleDays !== null) {
              effectiveMinDays = effectiveMinDays !== null ? Math.max(effectiveMinDays, ruleDays) : ruleDays;
            }
          }
        }

        const eligibleCandidates = rawCandidates.filter((bal) => {
          if (!prod.track_expiry || hasOverride) return true;
          const remainingDays = daysUntilExpiry(bal.expiry_date, todayInWh);
          if (remainingDays === null) {
            return effectiveMinDays === null || allowMissingExpiry;
          }
          if (effectiveMinDays !== null) {
            return remainingDays >= effectiveMinDays;
          }
          return remainingDays >= 0;
        });

        const sorted = sortCandidatesByRule(eligibleCandidates, prod.picking_rule);
        let stillNeeded = remainingNeeded;

        for (const bal of sorted) {
          if (stillNeeded <= 0) break;
          const alreadyPlanned = plannedByBalance.get(bal.id) ?? 0;
          const avail = roundQty(Number(bal.on_hand_qty_base) - Number(bal.reserved_qty_base) - alreadyPlanned);
          if (avail <= 0) continue;

          let takeQty = Math.min(avail, stillNeeded);
          if (bal.serial_number) {
            if (stillNeeded < 1 || avail < 1) continue;
            takeQty = 1;
          }
          takeQty = roundQty(takeQty);
          if (takeQty <= 0) continue;

          plannedAllocations.push({ line, balance: bal, qty: takeQty });
          plannedByBalance.set(bal.id, roundQty(alreadyPlanned + takeQty));
          stillNeeded = roundQty(stillNeeded - takeQty);
        }

        if (stillNeeded > 0) {
          needsReplenishment.push({
            orderLineId: line.id,
            productId: line.product_id,
            shortQtyBase: stillNeeded,
          });
        }
      }

      const abortPartial = !order.allow_partial_allocation && needsReplenishment.length > 0;
      if (!abortPartial) {
        for (const plan of plannedAllocations) {
          const reservedAfter = await this.repo.adjustBalanceReservedQty(tx, plan.balance.id, plan.qty);
          if (reservedAfter === null) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: `Insufficient available stock on balance ${plan.balance.id}.`,
            });
          }
          const allocationId = randomUUID();
          await this.repo.insertOrderAllocation(tx, {
            id: allocationId,
            orderId: order.id,
            orderLineId: plan.line.id,
            warehouseId: order.warehouse_id,
            clientId: order.client_id,
            productId: plan.line.product_id,
            locationId: plan.balance.location_id,
            balanceId: plan.balance.id,
            batchNumber: plan.balance.batch_number,
            serialNumber: plan.balance.serial_number,
            expiryDate: plan.balance.expiry_date,
            allocatedBaseQty: plan.qty,
            allocatedBy: actor.actorId,
          });
          const eventNumber = await this.repo.nextEventNumber(tx, order.warehouse_id);
          await this.repo.insertReservationEvent(tx, {
            id: randomUUID(),
            eventNumber,
            warehouseId: order.warehouse_id,
            clientId: order.client_id,
            productId: plan.line.product_id,
            locationId: plan.balance.location_id,
            balanceId: plan.balance.id,
            orderId: order.id,
            orderLineId: plan.line.id,
            allocationId,
            eventType: 'allocate',
            qtyDeltaBase: plan.qty,
            reservedAfterBase: reservedAfter,
            reasonNotes: `Allocated for order ${order.order_number}`,
            idempotencyKey: `wh08-alloc-${allocationId}`,
            actorId: actor.actorId,
            actorRole: actor.actorRole,
          });

          const prevTotal = lineAllocatedTotals.get(plan.line.id) ?? 0;
          lineAllocatedTotals.set(plan.line.id, roundQty(prevTotal + plan.qty));
        }
      }

      let allLinesFull = true;
      let anyLineAllocated = false;
      for (const line of lines) {
        const newAllocated = lineAllocatedTotals.get(line.id) ?? Number(line.allocated_base_qty);
        const orderedBase = Number(line.ordered_base_qty);
        if (newAllocated > 0) anyLineAllocated = true;
        if (newAllocated < orderedBase) allLinesFull = false;

        const nextLineStatus: OutboundOrderLineRow['line_status'] =
          newAllocated >= orderedBase
            ? 'allocated'
            : newAllocated > 0
              ? 'partially_allocated'
              : 'backordered';

        await this.repo.updateOrderLine(tx, line.id, {
          allocatedBaseQty: newAllocated,
          lineStatus: nextLineStatus,
        });
      }

      const nextOrderStatus: OutboundOrderRow['status'] = allLinesFull
        ? 'allocated'
        : anyLineAllocated && !abortPartial
          ? 'partially_allocated'
          : 'backordered';

      await this.repo.updateOrder(tx, orderId, { status: nextOrderStatus });

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'outbound_order',
        entityId: orderId,
        warehouseId: order.warehouse_id,
        action: 'allocate',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh08',
        requestId: actor.requestId,
        previousValue: { status: order.status },
        newValue: {
          status: nextOrderStatus,
          createdAllocations: abortPartial ? 0 : plannedAllocations.length,
          shortLineCount: needsReplenishment.length,
        },
        reason: null,
      });

      const [updatedOrder, updatedLines, allocations] = await Promise.all([
        this.repo.findOrderById(tx, orderId),
        this.repo.listOrderLines(tx, orderId),
        this.repo.listOrderAllocations(tx, orderId),
      ]);

      return {
        order: mapOrder(updatedOrder!),
        lines: updatedLines.map(mapLine),
        allocations: allocations.map(mapAllocation),
        needsReplenishment,
      };
    });
  }

  async unallocateOrder(
    orderId: string,
    input: OrderVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ order: OutboundOrder; lines: OutboundOrderLine[]; allocations: OrderAllocation[] }> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const order = await this.repo.findOrderById(tx, orderId, true);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouse_id);
      if (order.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Order version mismatch.' });
      }
      if (!['allocated', 'partially_allocated', 'backordered'].includes(order.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot unallocate order in '${order.status}' status.`,
        });
      }

      const lines = await this.repo.listOrderLines(tx, orderId, true);
      const allocations = await this.repo.listOrderAllocations(tx, orderId, true);

      await this.releaseReservedAllocations(
        tx,
        order,
        allocations,
        `Unallocated order ${order.order_number}`,
        actor,
      );

      for (const line of lines) {
        if (line.line_status !== 'cancelled') {
          await this.repo.updateOrderLine(tx, line.id, {
            allocatedBaseQty: 0,
            lineStatus: 'open',
          });
        }
      }

      await this.repo.updateOrder(tx, orderId, { status: 'confirmed' });
      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'outbound_order',
        entityId: orderId,
        warehouseId: order.warehouse_id,
        action: 'unallocate',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh08',
        requestId: actor.requestId,
        previousValue: { status: order.status },
        newValue: { status: 'confirmed' },
        reason: null,
      });

      const [updatedOrder, updatedLines, updatedAllocations] = await Promise.all([
        this.repo.findOrderById(tx, orderId),
        this.repo.listOrderLines(tx, orderId),
        this.repo.listOrderAllocations(tx, orderId),
      ]);
      return {
        order: mapOrder(updatedOrder!),
        lines: updatedLines.map(mapLine),
        allocations: updatedAllocations.map(mapAllocation),
      };
    });
  }

  async releaseToPicking(
    orderId: string,
    input: OrderVersionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ order: OutboundOrder; lines: OutboundOrderLine[]; allocations: OrderAllocation[] }> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    const pool = this.requirePool();
    const result = await withTransaction(pool, async (tx) => {
      const order = await this.repo.findOrderById(tx, orderId, true);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouse_id);
      if (order.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Order version mismatch.' });
      }
      const canRelease =
        order.status === 'allocated' ||
        (order.status === 'partially_allocated' && order.allow_partial_allocation);
      if (!canRelease) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Order in '${order.status}' status cannot be released to picking.`,
        });
      }

      const lines = await this.repo.listOrderLines(tx, orderId, true);
      const allocations = await this.repo.listOrderAllocations(tx, orderId, true);
      const reservedAllocs = allocations.filter((a) => a.status === 'reserved');
      if (reservedAllocs.length === 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Order has no reserved allocations to release to picking.',
        });
      }

      for (const alloc of reservedAllocs) {
        await this.repo.updateOrderAllocationStatus(tx, alloc.id, { status: 'released_to_picking' });
      }
      for (const line of lines) {
        if (Number(line.allocated_base_qty) > 0) {
          await this.repo.updateOrderLine(tx, line.id, { lineStatus: 'released' });
        }
      }

      await this.repo.updateOrder(tx, orderId, {
        status: 'released_to_picking',
        releasedBy: actor.actorId,
        releasedAt: new Date(),
      });

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'outbound_order',
        entityId: orderId,
        warehouseId: order.warehouse_id,
        action: 'release_to_picking',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh08',
        requestId: actor.requestId,
        previousValue: { status: order.status },
        newValue: { status: 'released_to_picking', releasedAllocations: reservedAllocs.length },
        reason: null,
      });

      const [updatedOrder, updatedLines, updatedAllocations] = await Promise.all([
        this.repo.findOrderById(tx, orderId),
        this.repo.listOrderLines(tx, orderId),
        this.repo.listOrderAllocations(tx, orderId),
      ]);
      return {
        order: mapOrder(updatedOrder!),
        lines: updatedLines.map(mapLine),
        allocations: updatedAllocations.map(mapAllocation),
      };
    });

    // Auto-create pick task on order release
    try {
      const wh09Service = new Wh09Service(pool);
      const autoPrincipal: RequestPrincipal = {
        ...principal,
        roles: ['warehouse_admin'],
        hasGlobalWarehouseAccess: true,
      };
      await wh09Service.materializePickTask(autoPrincipal, { orderId }, actor);
    } catch {
      // Best-effort auto-materialization
    }

    return result;
  }

  async cancelOrder(
    orderId: string,
    input: CancelOutboundOrderInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<OutboundOrder> {
    assertHasRole(principal, WH08_MANAGE_ROLES);
    return withTransaction(this.requirePool(), async (tx) => {
      const order = await this.repo.findOrderById(tx, orderId, true);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouse_id);
      if (order.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Order version mismatch.' });
      }
      if (order.status === 'released_to_picking') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Direct cancellation is blocked after released_to_picking. Use controlled WH-09 cancellation.',
        });
      }
      if (order.status === 'cancelled') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Order is already cancelled.' });
      }

      const lines = await this.repo.listOrderLines(tx, orderId, true);
      const allocations = await this.repo.listOrderAllocations(tx, orderId, true);

      await this.releaseReservedAllocations(
        tx,
        order,
        allocations,
        `Cancelled order ${order.order_number}: ${input.cancelReason}`,
        actor,
      );

      for (const line of lines) {
        await this.repo.updateOrderLine(tx, line.id, {
          allocatedBaseQty: 0,
          lineStatus: 'cancelled',
        });
      }

      await this.repo.updateOrder(tx, orderId, {
        status: 'cancelled',
        cancelReason: input.cancelReason,
        cancelledBy: actor.actorId,
        cancelledAt: new Date(),
      });

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'outbound_order',
        entityId: orderId,
        warehouseId: order.warehouse_id,
        action: 'cancel',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh08',
        requestId: actor.requestId,
        previousValue: { status: order.status },
        newValue: { status: 'cancelled' },
        reason: input.cancelReason,
      });

      return mapOrder((await this.repo.findOrderById(tx, orderId))!);
    });
  }

  async listReservationEvents(
    query: ReservationEventListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: ReservationEvent[]; totalItems: number }> {
    assertHasRole(principal, WH08_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const filters: {
      warehouseIds?: string[];
      orderId?: string;
      balanceId?: string;
    } = {};
    if (warehouseIds !== undefined) filters.warehouseIds = warehouseIds;
    if (query.orderId !== undefined) filters.orderId = query.orderId;
    if (query.balanceId !== undefined) filters.balanceId = query.balanceId;

    const { rows, total } = await this.repo.listReservationEvents(
      this.requirePool(),
      filters,
      pageSize,
      (page - 1) * pageSize,
    );
    return { items: rows.map(mapReservationEvent), totalItems: total };
  }
}
