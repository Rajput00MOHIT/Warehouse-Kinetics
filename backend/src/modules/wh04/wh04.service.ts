import { Wh05Service } from '../wh05/wh05.service.js';
import type {
  CancelInboundInput,
  CancelReceiptInput,
  CheckInInboundInput,
  CloseShortInboundInput,
  CompleteReceiptInput,
  CreateInboundOrderInput,
  InboundLine,
  InboundListQuery,
  InboundOrder,
  InboundOrderDetail,
  Receipt,
  ReceiptDetail,
  ReceiptDiscrepancy,
  ReceiptListQuery,
  RecordReceiptLineInput,
  ResolveDiscrepancyInput,
  StartReceiptInput,
  UpdateInboundOrderInput,
} from '@ops/contracts';
import {
  WH04_APPROVE_ROLES,
  WH04_BLIND_ROLES,
  WH04_PLAN_ROLES,
  WH04_READ_ROLES,
  WH04_RECEIVE_ROLES,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh04Repository } from './wh04.repository.js';

// ─────────────────────────── Helpers ─────────────────────────────────────

function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) return;
  if (principal.warehouseIds.length === 0) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You have no warehouse access assigned.',
    });
  }
  if (!principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have access to this warehouse.',
    });
  }
}

function assertHasRole(principal: RequestPrincipal, roles: readonly string[]): void {
  const hasRole = principal.roles.some((r) => roles.includes(r));
  if (!hasRole) {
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
  if (requestedWarehouseId) {
    if (!principal.warehouseIds.includes(requestedWarehouseId)) return [];
  }
  return principal.warehouseIds.length > 0 ? principal.warehouseIds : [];
}

function roundQty(v: number): number {
  return Math.round(v * 10000) / 10000;
}

// ─────────────────────────── Service class ───────────────────────────────

export class Wh04Service {
  private readonly repo = new Wh04Repository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured. Set DATABASE_URL to use WH-04 endpoints.',
      });
    }
    return this.pool;
  }

  // ── Inbound Orders ──────────────────────────────────────────────────────

  async createInboundOrder(
    input: CreateInboundOrderInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundOrderDetail> {
    assertHasRole(principal, WH04_PLAN_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      // Verify active client-warehouse allocation
      const isActive = await this.repo.isClientAllocationActive(
        tx,
        input.clientId,
        input.warehouseId,
      );
      if (!isActive) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'No active client-warehouse allocation found for the specified client and warehouse.',
        });
      }

      const order = await this.repo.insertInboundOrder(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        referenceType: input.referenceType,
        referenceNumber: input.referenceNumber,
        supplierName: input.supplierName ?? null,
        expectedArrivalAt: input.expectedArrivalAt ?? null,
        notes: input.notes ?? null,
        createdBy: principal.userId,
      });

      const lines: InboundLine[] = [];

      if (input.lines && input.lines.length > 0) {
        for (const lineInput of input.lines) {
          const product = await this.repo.getProductForReceiving(
            tx,
            lineInput.productId,
            input.clientId,
          );
          if (!product) {
            throw new AppError({
              statusCode: 404,
              code: 'NOT_FOUND',
              message: `Product ${lineInput.productId} not found for this client.`,
            });
          }
          if (product.status !== 'active') {
            throw new AppError({
              statusCode: 409,
          code: 'CONFLICT',
              message: `Product ${lineInput.productId} is not active.`,
            });
          }

          const uom = await this.repo.getProductUom(
            tx,
            lineInput.productId,
            lineInput.expectedUomCode,
          );
          if (!uom) {
            throw new AppError({
              statusCode: 409,
          code: 'CONFLICT',
              message: `UOM "${lineInput.expectedUomCode}" is not configured for product ${lineInput.productId}.`,
            });
          }

          const multiplier = typeof uom.base_quantity_multiplier === 'string'
            ? parseFloat(uom.base_quantity_multiplier)
            : uom.base_quantity_multiplier;

          const line = await this.repo.insertInboundLine(tx, {
            inboundOrderId: order.id,
            clientId: input.clientId,
            productId: lineInput.productId,
            expectedUomCode: lineInput.expectedUomCode,
            expectedQty: lineInput.expectedQty,
            uomMultiplierSnapshot: multiplier,
            expectedBaseQty: roundQty(lineInput.expectedQty * multiplier),
          });
          lines.push(line);
        }
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'inbound_order',
        entityId: order.id,
        warehouseId: order.warehouseId,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { status: order.status, referenceNumber: order.referenceNumber },
        reason: null,
      });

      return { ...order, lines, receipts: [] };
    });
  }

  async updateInboundOrder(
    id: string,
    input: UpdateInboundOrderInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundOrder> {
    assertHasRole(principal, WH04_PLAN_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getInboundOrderById(tx, id);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inbound order not found.' });
      }
      assertWarehouseScope(principal, existing.warehouseId);

      if (existing.status !== 'draft') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Inbound order can only be updated in draft status. Current status: ${existing.status}.`,
        });
      }

      const updated = await this.repo.updateInboundOrder(
        tx,
        id,
        {
          referenceType: input.referenceType,
          referenceNumber: input.referenceNumber,
          supplierName: input.supplierName,
          expectedArrivalAt: input.expectedArrivalAt,
          notes: input.notes,
        },
        input.version,
      );

      await this.repo.insertAuditLog(tx, {
        entityType: 'inbound_order',
        entityId: id,
        warehouseId: existing.warehouseId,
        action: 'update',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: existing.status, version: existing.version } as unknown as Record<string, unknown>,
        newValue: { status: updated.status, version: updated.version } as unknown as Record<string, unknown>,
        reason: null,
      });

      return updated;
    });
  }

  async addInboundLine(
    inboundOrderId: string,
    input: { productId: string; expectedUomCode: string; expectedQty: number },
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundLine> {
    assertHasRole(principal, WH04_PLAN_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const order = await this.repo.getInboundOrderById(tx, inboundOrderId);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouseId);

      if (!['draft', 'expected'].includes(order.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Lines can only be added to draft or expected inbound orders. Current status: ${order.status}.`,
        });
      }

      const product = await this.repo.getProductForReceiving(tx, input.productId, order.clientId);
      if (!product) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found for this client.' });
      }
      if (product.status !== 'active') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Product is not active.',
        });
      }

      const uom = await this.repo.getProductUom(tx, input.productId, input.expectedUomCode);
      if (!uom) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `UOM "${input.expectedUomCode}" is not configured for this product.`,
        });
      }

      const multiplier = typeof uom.base_quantity_multiplier === 'string'
        ? parseFloat(uom.base_quantity_multiplier)
        : uom.base_quantity_multiplier;

      const line = await this.repo.insertInboundLine(tx, {
        inboundOrderId,
        clientId: order.clientId,
        productId: input.productId,
        expectedUomCode: input.expectedUomCode,
        expectedQty: input.expectedQty,
        uomMultiplierSnapshot: multiplier,
        expectedBaseQty: roundQty(input.expectedQty * multiplier),
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'inbound_order',
        entityId: inboundOrderId,
        warehouseId: order.warehouseId,
        action: 'line_add',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { lineId: line.id, productId: line.productId, expectedQty: line.expectedQty } as unknown as Record<string, unknown>,
        reason: null,
      });

      return line;
    });
  }

  async releaseInboundOrder(
    id: string,
    version: number,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundOrder> {
    assertHasRole(principal, WH04_PLAN_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const order = await this.repo.getInboundOrderById(tx, id);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouseId);

      if (order.status !== 'draft') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only draft orders can be released. Current status: ${order.status}.`,
        });
      }
      if (order.lines.length === 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Inbound order must have at least one line before release.',
        });
      }

      const updated = await this.repo.transitionInboundStatus(tx, id, 'expected', version, {
        releasedBy: principal.userId,
        releasedAt: new Date().toISOString(),
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'inbound_order',
        entityId: id,
        warehouseId: order.warehouseId,
        action: 'release',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'draft' } as unknown as Record<string, unknown>,
        newValue: { status: 'expected' } as unknown as Record<string, unknown>,
        reason: null,
      });

      return updated;
    });
  }

  async checkInInbound(
    id: string,
    input: CheckInInboundInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundOrder> {
    assertHasRole(principal, WH04_PLAN_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const order = await this.repo.getInboundOrderById(tx, id);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouseId);

      if (!['expected', 'partially_received'].includes(order.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only expected or partially_received orders can be checked in. Current status: ${order.status}.`,
        });
      }

      const updated = await this.repo.transitionInboundStatus(tx, id, 'arrived', input.version, {
        checkedInBy: principal.userId,
        arrivedAt: input.arrivedAt ?? new Date().toISOString(),
        carrierName: input.carrierName ?? null,
        vehicleNumber: input.vehicleNumber ?? null,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'inbound_order',
        entityId: id,
        warehouseId: order.warehouseId,
        action: 'check_in',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'expected' } as unknown as Record<string, unknown>,
        newValue: { status: 'arrived', arrivedAt: updated.arrivedAt } as unknown as Record<string, unknown>,
        reason: null,
      });

      return updated;
    });
  }

  async closeShortInbound(
    id: string,
    input: CloseShortInboundInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundOrder> {
    assertHasRole(principal, WH04_PLAN_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const order = await this.repo.getInboundOrderById(tx, id);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouseId);

      if (order.status !== 'partially_received') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only partially_received orders can be closed short. Current status: ${order.status}.`,
        });
      }

      const updated = await this.repo.transitionInboundStatus(tx, id, 'closed_short', input.version, {
        closedShort: true,
        closeShortReason: input.reason,
        closedShortBy: principal.userId,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'inbound_order',
        entityId: id,
        warehouseId: order.warehouseId,
        action: 'close_short',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'partially_received' } as unknown as Record<string, unknown>,
        newValue: { status: 'closed_short', closedShort: true, reason: input.reason } as unknown as Record<string, unknown>,
        reason: input.reason,
      });

      return updated;
    });
  }

  async completeInboundOrder(
    id: string,
    version: number,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundOrder> {
    assertHasRole(principal, WH04_PLAN_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const order = await this.repo.getInboundOrderById(tx, id);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouseId);

      if (order.status !== 'closed_short') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only closed_short inbound orders can be manually completed. Current status: ${order.status}.`,
        });
      }

      const completedAt = new Date().toISOString();
      const updated = await this.repo.transitionInboundStatus(tx, id, 'completed', version, {
        completedAt,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'inbound_order',
        entityId: id,
        warehouseId: order.warehouseId,
        action: 'complete',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'closed_short' } as unknown as Record<string, unknown>,
        newValue: { status: 'completed', closedShort: order.closedShort, completedAt } as unknown as Record<string, unknown>,
        reason: order.closeShortReason,
      });

      return updated;
    });
  }

  async cancelInbound(
    id: string,
    input: CancelInboundInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InboundOrder> {
    assertHasRole(principal, WH04_PLAN_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const order = await this.repo.getInboundOrderById(tx, id);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouseId);

      if (['completed', 'cancelled'].includes(order.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot cancel an order in ${order.status} status.`,
        });
      }

      const hasCompleted = await this.repo.hasCompletedReceipts(tx, id);
      if (hasCompleted) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot cancel an inbound order that has completed receipts.',
        });
      }

      const updated = await this.repo.transitionInboundStatus(tx, id, 'cancelled', input.version, {
        cancelReason: input.reason,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'inbound_order',
        entityId: id,
        warehouseId: order.warehouseId,
        action: 'cancel',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: order.status } as unknown as Record<string, unknown>,
        newValue: { status: 'cancelled', cancelReason: input.reason } as unknown as Record<string, unknown>,
        reason: input.reason,
      });

      return updated;
    });
  }

  async getInboundOrderDetail(
    id: string,
    principal: RequestPrincipal,
  ): Promise<InboundOrderDetail> {
    assertHasRole(principal, WH04_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal);

    const order = await this.repo.getInboundOrderById(pool, id, warehouseIds);
    if (!order) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inbound order not found.' });
    }

    // Blind receiving: hide expected quantities only when blind-receiving workflow applies
    // and the actor is not authorized for blind receiving
    const hasBlindSession = order.receipts.some((r) => r.isBlindReceiving);
    const isBlindAuthorized = WH04_BLIND_ROLES.some((r) => principal.roles.includes(r as never));

    if (hasBlindSession && !isBlindAuthorized) {
      return {
        ...order,
        lines: order.lines.map((line) => ({
          ...line,
          expectedQty: 0,
          expectedBaseQty: 0,
          uomMultiplierSnapshot: 0,
        })),
      };
    }

    return order;
  }

  async listInboundOrders(
    query: InboundListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: InboundOrder[]; totalItems: number }> {
    assertHasRole(principal, WH04_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);

    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      return { items: [], totalItems: 0 };
    }

    return this.repo.listInboundOrders(pool, query, warehouseIds);
  }

  // ── Receiving Sessions (Receipts) ─────────────────────────────────────

  async startReceivingSession(
    input: StartReceiptInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<Receipt> {
    assertHasRole(principal, WH04_RECEIVE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      // Blind receiving requires elevated role
      if (input.isBlindReceiving) {
        assertHasRole(principal, WH04_BLIND_ROLES);
      }

      // Blind receiving requires no inboundOrderId
      if (input.isBlindReceiving && input.inboundOrderId) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Blind receiving sessions cannot be linked to an inbound order.',
        });
      }

      // Non-blind requires inbound order
      if (!input.isBlindReceiving && !input.inboundOrderId) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'A non-blind receiving session must be linked to an inbound order.',
        });
      }

      assertWarehouseScope(principal, input.warehouseId);

      const isActive = await this.repo.isClientAllocationActive(
        tx,
        input.clientId,
        input.warehouseId,
      );
      if (!isActive) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'No active client-warehouse allocation found.',
        });
      }

      // Validate inbound order state if linked (lock row to serialize concurrent session starts)
      if (input.inboundOrderId) {
        const order = await this.repo.lockInboundOrderForUpdate(tx, input.inboundOrderId);
        if (!order) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inbound order not found.' });
        }
        if (order.warehouseId !== input.warehouseId) {
          throw new AppError({
            statusCode: 409,
          code: 'CONFLICT',
            message: 'Inbound order does not belong to the specified warehouse.',
          });
        }
        if (order.clientId !== input.clientId) {
          throw new AppError({
            statusCode: 409,
          code: 'CONFLICT',
            message: 'Inbound order does not belong to the specified client.',
          });
        }
        if (!['arrived', 'receiving', 'partially_received'].includes(order.status)) {
          throw new AppError({
            statusCode: 409,
          code: 'CONFLICT',
            message: `Inbound order must be in arrived/receiving/partially_received status to start a session. Current: ${order.status}.`,
          });
        }

        // Advance inbound to 'receiving' if arrived
        if (order.status === 'arrived') {
          await this.repo.transitionInboundStatus(tx, order.id, 'receiving', order.version, {});
        }
      }

      // Validate receiving location
      const loc = await this.repo.getLocationForReceiving(
        tx,
        input.receivingLocationId,
        input.warehouseId,
      );
      if (!loc) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Receiving location not found in this warehouse.',
        });
      }
      if (loc.status !== 'active') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Receiving location is not active.',
        });
      }
      if (!loc.is_receiving_eligible) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'This location is not eligible for receiving.',
        });
      }

      // Validate quarantine location if provided
      if (input.quarantineLocationId) {
        const qLoc = await this.repo.getLocationForReceiving(
          tx,
          input.quarantineLocationId,
          input.warehouseId,
        );
        if (!qLoc) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Quarantine location not found in this warehouse.',
          });
        }
        if (qLoc.status !== 'active') {
          throw new AppError({
            statusCode: 409,
          code: 'CONFLICT',
            message: 'Quarantine location is not active.',
          });
        }
        if (qLoc.location_type !== 'quarantine') {
          throw new AppError({
            statusCode: 409,
          code: 'CONFLICT',
            message: 'Quarantine location must be of type "quarantine".',
          });
        }
      }

      const receipt = await this.repo.insertReceipt(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        inboundOrderId: input.inboundOrderId ?? null,
        receivingLocationId: input.receivingLocationId,
        quarantineLocationId: input.quarantineLocationId ?? null,
        isBlindReceiving: input.isBlindReceiving ?? false,
        carrierName: input.carrierName ?? null,
        vehicleNumber: input.vehicleNumber ?? null,
        arrivedAt: input.arrivedAt ?? null,
        receivedBy: principal.userId,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'receipt',
        entityId: receipt.id,
        warehouseId: receipt.warehouseId,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { grnNumber: receipt.grnNumber, isBlindReceiving: receipt.isBlindReceiving } as unknown as Record<string, unknown>,
        reason: null,
      });

      return receipt;
    });
  }

  async recordReceiptLine(
    receiptId: string,
    input: RecordReceiptLineInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ line: ReturnType<Wh04Repository['insertReceiptLine']> extends Promise<infer R> ? R : never }> {
    assertHasRole(principal, WH04_RECEIVE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      // Lock receipt
      const receipt = await this.repo.lockReceiptForUpdate(tx, receiptId);
      if (!receipt) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt not found.' });
      }
      assertWarehouseScope(principal, receipt.warehouseId);

      if (receipt.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Receipt lines can only be added to in_progress receipts. Current status: ${receipt.status}.`,
        });
      }
      if (receipt.version !== input.expectedReceiptVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Receipt was modified concurrently. Refresh and retry.',
        });
      }

      // Idempotency check (reject if key reused with a different payload)
      if (input.idempotencyKey) {
        const existing = await this.repo.findReceiptLineByIdempotencyKey(
          tx,
          receiptId,
          input.idempotencyKey,
        );
        if (existing) {
          const samePayload =
            existing.productId === input.productId &&
            existing.countedUomCode === input.countedUomCode &&
            existing.countedQty === input.countedQty &&
            existing.acceptedQty === input.acceptedQty &&
            existing.damagedQty === (input.damagedQty ?? 0) &&
            existing.rejectedQty === (input.rejectedQty ?? 0) &&
            existing.inboundLineId === (input.inboundLineId ?? null);
          if (!samePayload) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Idempotency key was already used with a different payload.',
            });
          }
          return { line: existing } as never;
        }
      }

      if ((input.damagedQty ?? 0) > 0 && !receipt.quarantineLocationId) {
        const fallbackQRes = await tx.query<{ id: string }>(
          `SELECT id
           FROM locations
           WHERE warehouse_id = $1
             AND location_type = 'quarantine'
             AND status = 'active'
           ORDER BY location_code ASC
           LIMIT 1`,
          [receipt.warehouseId],
        );
        const fallbackQId = fallbackQRes.rows[0]?.id;
        if (fallbackQId) {
          await tx.query(
            `UPDATE receipts
             SET quarantine_location_id = $2,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [receipt.id, fallbackQId],
          );
          receipt.quarantineLocationId = fallbackQId;
        } else {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message:
              'No active Quarantine location is configured for this warehouse. Create a Quarantine location in Warehouses → Locations first.',
          });
        }
      }

      // Validate product
      const product = await this.repo.getProductForReceiving(tx, input.productId, receipt.clientId);
      if (!product) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found for this client.' });
      }
      if (product.status !== 'active') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Product is not active.',
        });
      }

      // Validate UOM
      const uom = await this.repo.getProductUom(tx, input.productId, input.countedUomCode);
      if (!uom) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `UOM "${input.countedUomCode}" is not configured for this product.`,
        });
      }

      const multiplier = typeof uom.base_quantity_multiplier === 'string'
        ? parseFloat(uom.base_quantity_multiplier)
        : uom.base_quantity_multiplier;

      // Validate qty sum: countedQty = acceptedQty + damagedQty + rejectedQty
      const summedQty = roundQty(input.acceptedQty + (input.damagedQty ?? 0) + (input.rejectedQty ?? 0));
      if (Math.abs(summedQty - input.countedQty) > 0.0001) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: `countedQty (${input.countedQty}) must equal acceptedQty + damagedQty + rejectedQty (${summedQty}).`,
        });
      }

      // Validate tracking: batch required
      if (product.track_batch) {
        const hasAllBatch = input.tracking?.every((t) => t.batchNumber) ?? false;
        if (!input.tracking || input.tracking.length === 0 || !hasAllBatch) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Product requires batch number for all tracking entries.',
          });
        }
      }

      // Validate tracking: serial required
      if (product.track_serial) {
        const hasAllSerial = input.tracking?.every((t) => t.serialNumber) ?? false;
        if (!input.tracking || input.tracking.length === 0 || !hasAllSerial) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Product requires serial number for all tracking entries.',
          });
        }
        // Each serial entry must have qty=1 and be unique within the line
        const seenSerials = new Set<string>();
        for (const te of input.tracking ?? []) {
          if (te.qtyBase !== 1) {
            throw new AppError({
              statusCode: 422,
              code: 'VALIDATION_ERROR',
              message: `Serial-tracked items must have qtyBase = 1. Got ${te.qtyBase}.`,
            });
          }
          const serial = te.serialNumber!.trim();
          if (seenSerials.has(serial)) {
            throw new AppError({
              statusCode: 422,
              code: 'VALIDATION_ERROR',
              message: `Duplicate serial number "${serial}" in receipt line tracking.`,
            });
          }
          seenSerials.add(serial);
        }
      }

      // Validate expiry & shelf life
      if (product.track_expiry) {
        if (!input.tracking || input.tracking.length === 0) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Product requires expiry date for all tracking entries.',
          });
        }
        for (const te of input.tracking) {
          if (!te.expiryDate) {
            throw new AppError({
              statusCode: 422,
              code: 'VALIDATION_ERROR',
              message: 'Product requires expiry date for all tracking entries.',
            });
          }
          // Check min remaining shelf life
          let hasShelfLifeOverride = false;
          if (product.min_remaining_shelf_life_days && te.expiryDate) {
            const expiryMs = new Date(te.expiryDate).getTime();
            const nowMs = Date.now();
            const remainingDays = (expiryMs - nowMs) / (1000 * 60 * 60 * 24);
            if (remainingDays < product.min_remaining_shelf_life_days) {
              if (!te.shelfLifeOverrideReason) {
                throw new AppError({
                  statusCode: 422,
                  code: 'VALIDATION_ERROR',
                  message: `Product has minimum remaining shelf life of ${product.min_remaining_shelf_life_days} days. Provide shelfLifeOverrideReason to accept.`,
                });
              }
              hasShelfLifeOverride = true;
            }
          }
          if (hasShelfLifeOverride) {
            // Recorded as discrepancy below after line insert
          }
        }
      }

      const damagedQty = input.damagedQty ?? 0;
      const rejectedQty = input.rejectedQty ?? 0;

      const acceptedBaseQty = roundQty(input.acceptedQty * multiplier);
      const damagedBaseQty = roundQty(damagedQty * multiplier);
      const rejectedBaseQty = roundQty(rejectedQty * multiplier);

      if (
        product.base_uom === 'unit' &&
        (!Number.isInteger(acceptedBaseQty) ||
          !Number.isInteger(damagedBaseQty) ||
          !Number.isInteger(rejectedBaseQty))
      ) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Base UOM "unit" requires integer base quantities.',
        });
      }

      if (product.track_batch || product.track_serial || product.track_expiry) {
        const tracking = input.tracking ?? [];
        const totalLineBaseQty = roundQty(acceptedBaseQty + damagedBaseQty);
        const trackingSum = roundQty(tracking.reduce((sum, te) => sum + te.qtyBase, 0));
        if (Math.abs(trackingSum - totalLineBaseQty) > 0.0001) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: `Tracking quantities (${trackingSum}) must equal total received base quantity (${totalLineBaseQty}).`,
          });
        }
        const acceptedTrackingSum = roundQty(
          tracking
            .filter((te) => (te.disposition ?? 'accepted') === 'accepted')
            .reduce((sum, te) => sum + te.qtyBase, 0),
        );
        const damagedTrackingSum = roundQty(
          tracking
            .filter((te) => te.disposition === 'damaged')
            .reduce((sum, te) => sum + te.qtyBase, 0),
        );
        if (
          Math.abs(acceptedTrackingSum - acceptedBaseQty) > 0.0001 ||
          Math.abs(damagedTrackingSum - damagedBaseQty) > 0.0001
        ) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: `Tracking disposition quantities (accepted=${acceptedTrackingSum}, damaged=${damagedTrackingSum}) must match line quantities (accepted=${acceptedBaseQty}, damaged=${damagedBaseQty}).`,
          });
        }
      }

      const line = await this.repo.insertReceiptLine(tx, {
        receiptId,
        inboundLineId: input.inboundLineId ?? null,
        clientId: receipt.clientId,
        productId: input.productId,
        countedUomCode: input.countedUomCode,
        uomMultiplierSnapshot: multiplier,
        countedQty: input.countedQty,
        acceptedQty: input.acceptedQty,
        damagedQty,
        rejectedQty,
        acceptedBaseQty,
        damagedBaseQty,
        rejectedBaseQty,
        idempotencyKey: input.idempotencyKey ?? null,
        recordedBy: principal.userId,
      });

      // Insert tracking entries and record shelf-life override discrepancies
      let hasNewDiscrepancy = false;
      for (const te of input.tracking ?? []) {
        await this.repo.insertReceiptLineTracking(tx, {
          receiptLineId: line.id,
          productId: input.productId,
          disposition: te.disposition ?? 'accepted',
          batchNumber: te.batchNumber ?? null,
          serialNumber: te.serialNumber ?? null,
          expiryDate: te.expiryDate ?? null,
          qtyBase: te.qtyBase,
          shelfLifeOverrideReason: te.shelfLifeOverrideReason ?? null,
        });
        if (te.shelfLifeOverrideReason) {
          await this.repo.insertReceiptDiscrepancy(tx, {
            receiptId,
            receiptLineId: line.id,
            inboundLineId: input.inboundLineId ?? null,
            discrepancyType: 'shelf_life_override',
            expectedBaseQty: 0,
            actualBaseQty: te.qtyBase,
            varianceBaseQty: te.qtyBase,
            reason: te.shelfLifeOverrideReason,
            createdBy: principal.userId,
          });
          hasNewDiscrepancy = true;
        }
      }

      // Compare vs inbound line and auto-create discrepancies
      if (input.inboundLineId) {
        const inboundLine = await this.repo.lockInboundLineForUpdate(tx, input.inboundLineId);

        if (!inboundLine || inboundLine.inboundOrderId !== receipt.inboundOrderId) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Inbound line not found on this receipt inbound order.',
          });
        }

        if (inboundLine.productId !== input.productId) {
          await this.repo.insertReceiptDiscrepancy(tx, {
            receiptId,
            receiptLineId: line.id,
            inboundLineId: input.inboundLineId,
            discrepancyType: 'wrong_product',
            expectedBaseQty: inboundLine.expectedBaseQty,
            actualBaseQty: acceptedBaseQty + damagedBaseQty,
            varianceBaseQty: acceptedBaseQty + damagedBaseQty,
            reason: 'Scanned product does not match expected inbound line product.',
            createdBy: principal.userId,
          });
          hasNewDiscrepancy = true;
        } else {
          // Update accumulated received quantities
          await this.repo.updateInboundLineAccumulatedQty(
            tx,
            input.inboundLineId,
            acceptedBaseQty,
            damagedBaseQty,
          );

          const totalReceived = roundQty(inboundLine.receivedAcceptedBaseQty + acceptedBaseQty);
          const expected = inboundLine.expectedBaseQty;

          if (totalReceived >= expected) {
            await this.repo.updateInboundLineStatus(tx, input.inboundLineId, 'received');
          } else if (totalReceived > 0) {
            await this.repo.updateInboundLineStatus(tx, input.inboundLineId, 'partially_received');
          }

          // Overage
          if (totalReceived > expected) {
            await this.repo.insertReceiptDiscrepancy(tx, {
              receiptId,
              receiptLineId: line.id,
              inboundLineId: input.inboundLineId,
              discrepancyType: 'overage',
              expectedBaseQty: expected,
              actualBaseQty: totalReceived,
              varianceBaseQty: roundQty(totalReceived - expected),
              reason: 'Received quantity exceeds expected quantity on inbound order.',
              createdBy: principal.userId,
            });
            hasNewDiscrepancy = true;
          }

          // Damage discrepancy
          if (damagedBaseQty > 0) {
            await this.repo.insertReceiptDiscrepancy(tx, {
              receiptId,
              receiptLineId: line.id,
              inboundLineId: input.inboundLineId,
              discrepancyType: 'damaged',
              expectedBaseQty: 0,
              actualBaseQty: damagedBaseQty,
              varianceBaseQty: damagedBaseQty,
              reason: input.damageReason ?? `Damaged quantity: ${damagedQty} ${input.countedUomCode}`,
              createdBy: principal.userId,
            });
            hasNewDiscrepancy = true;
          }
        }
      } else if (!receipt.isBlindReceiving) {
        // Unexpected SKU (not linked to any inbound line in a non-blind session)
        await this.repo.insertReceiptDiscrepancy(tx, {
          receiptId,
          receiptLineId: line.id,
          inboundLineId: null,
          discrepancyType: 'unexpected_sku',
          expectedBaseQty: 0,
          actualBaseQty: acceptedBaseQty + damagedBaseQty,
          varianceBaseQty: acceptedBaseQty + damagedBaseQty,
          reason: 'Product received without a matching inbound order line.',
          createdBy: principal.userId,
        });
        hasNewDiscrepancy = true;
      }

      if (hasNewDiscrepancy) {
        await this.repo.markReceiptHasDiscrepancies(tx, receiptId);
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'receipt',
        entityId: receiptId,
        warehouseId: receipt.warehouseId,
        action: 'line_record',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { lineId: line.id, productId: line.productId, countedQty: line.countedQty } as unknown as Record<string, unknown>,
        reason: null,
      });

      return { line } as never;
    });
  }

  async resolveDiscrepancy(
    receiptId: string,
    discrepancyId: string,
    input: ResolveDiscrepancyInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ReceiptDiscrepancy> {
    assertHasRole(principal, WH04_APPROVE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const receipt = await this.repo.lockReceiptForUpdate(tx, receiptId);
      if (!receipt) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt not found.' });
      }
      assertWarehouseScope(principal, receipt.warehouseId);

      // Non-self approval
      if (receipt.receivedBy === principal.userId) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'You cannot approve a discrepancy on a receipt you created.',
        });
      }

      const discrepancy = await this.repo.getDiscrepancyById(tx, discrepancyId, receiptId);
      if (!discrepancy) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Discrepancy not found.' });
      }
      if (discrepancy.createdBy === principal.userId) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'You cannot approve a discrepancy you created.',
        });
      }
      if (discrepancy.resolutionStatus !== 'pending') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Discrepancy is already resolved.',
        });
      }

      const resolved = await this.repo.resolveDiscrepancy(
        tx,
        discrepancyId,
        input.resolutionStatus,
        principal.userId,
        input.resolutionNotes ?? null,
      );

      await this.repo.insertAuditLog(tx, {
        entityType: 'receipt',
        entityId: receiptId,
        warehouseId: receipt.warehouseId,
        action: 'discrepancy_resolve',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { resolutionStatus: 'pending' } as unknown as Record<string, unknown>,
        newValue: { resolutionStatus: input.resolutionStatus, discrepancyId } as unknown as Record<string, unknown>,
        reason: input.resolutionNotes ?? null,
      });

      return resolved;
    });
  }

  async submitReceiptForApproval(
    receiptId: string,
    version: number,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<Receipt> {
    assertHasRole(principal, WH04_RECEIVE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const receipt = await this.repo.lockReceiptForUpdate(tx, receiptId);
      if (!receipt) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt not found.' });
      }
      assertWarehouseScope(principal, receipt.warehouseId);

      if (receipt.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only in_progress receipts can be submitted for approval. Current status: ${receipt.status}.`,
        });
      }

      const updated = await this.repo.transitionReceiptStatus(
        tx,
        receiptId,
        'pending_approval',
        version,
      );

      await this.repo.insertAuditLog(tx, {
        entityType: 'receipt',
        entityId: receiptId,
        warehouseId: receipt.warehouseId,
        action: 'submit_for_approval',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'in_progress' } as unknown as Record<string, unknown>,
        newValue: { status: 'pending_approval' } as unknown as Record<string, unknown>,
        reason: null,
      });

      return updated;
    });
  }

  async completeReceipt(
    receiptId: string,
    input: CompleteReceiptInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<Receipt> {
    assertHasRole(principal, WH04_RECEIVE_ROLES);
    const pool = this.requirePool();

    const updated = await withTransaction(pool, async (tx) => {
      const receipt = await this.repo.lockReceiptForUpdate(tx, receiptId);
      if (!receipt) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt not found.' });
      }
      assertWarehouseScope(principal, receipt.warehouseId);

      // Idempotency: check before status check so retries on completed receipt return safely
      if (input.completionIdempotencyKey) {
        const existingByKey = await this.repo.findReceiptByCompletionIdempotencyKey(
          tx,
          receipt.warehouseId,
          input.completionIdempotencyKey,
        );
        if (existingByKey) {
          if (existingByKey.id !== receiptId) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Completion idempotency key was already used for a different receipt.',
            });
          }
          return existingByKey;
        }
      }

      if (!['in_progress', 'pending_approval'].includes(receipt.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Receipt cannot be completed from status: ${receipt.status}.`,
        });
      }

      // If has discrepancies, need approval from someone other than receiver
      if (receipt.hasDiscrepancies) {
        // Approver must have elevated role
        assertHasRole(principal, WH04_APPROVE_ROLES);

        // Non-self: approver cannot be the receiver or the user who recorded/created the discrepancy
        if (receipt.receivedBy === principal.userId) {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: 'The receipt approver cannot be the same as the receiver.',
          });
        }
        const selfRecordedRes = await tx.query<{ id: string }>(
          `SELECT id FROM receipt_discrepancies WHERE receipt_id = $1 AND created_by = $2
           UNION ALL
           SELECT id FROM receipt_lines WHERE receipt_id = $1 AND recorded_by = $2
           LIMIT 1`,
          [receiptId, principal.userId],
        );
        if (selfRecordedRes.rows.length > 0) {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: 'The receipt approver cannot be the user who recorded lines or discrepancies on this receipt.',
          });
        }

        // Check all discrepancies are approved (neither pending nor rejected)
        const unapproved = await this.repo.getUnapprovedDiscrepancies(tx, receiptId);
        if (unapproved.length > 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Receipt has ${unapproved.length} unapproved discrepancy/discrepancies. Approve all before completing.`,
          });
        }
      }

      const now = new Date().toISOString();

      const updated = await this.repo.transitionReceiptStatus(tx, receiptId, 'completed', receipt.version, {
        approvedBy: receipt.hasDiscrepancies ? principal.userId : undefined,
        approvedAt: receipt.hasDiscrepancies ? now : undefined,
        approvalReason: receipt.hasDiscrepancies ? (input.approvalReason ?? null) : undefined,
        completedAt: now,
        completionIdempotencyKey: input.completionIdempotencyKey,
      });

      // Set accepted lines to awaiting_putaway
      await this.repo.updateReceiptLinesPutawayStatus(tx, receiptId, 'awaiting_putaway');

      // Update inbound order status if linked
      if (receipt.inboundOrderId) {
        const allFullyReceived = await this.repo.areAllInboundLinesFullyReceived(
          tx,
          receipt.inboundOrderId,
        );

        const inboundOrder = await this.repo.getInboundOrderById(tx, receipt.inboundOrderId);
        if (inboundOrder) {
          const newInboundStatus = allFullyReceived ? 'completed' : 'partially_received';
          if (!['completed', 'cancelled'].includes(inboundOrder.status)) {
            await this.repo.transitionInboundStatus(
              tx,
              receipt.inboundOrderId,
              newInboundStatus,
              inboundOrder.version,
              allFullyReceived ? { completedAt: now } : {},
            );
          }
        }
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'receipt',
        entityId: receiptId,
        warehouseId: receipt.warehouseId,
        action: 'complete',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: receipt.status } as unknown as Record<string, unknown>,
        newValue: { status: 'completed', grnNumber: receipt.grnNumber } as unknown as Record<string, unknown>,
        reason: null,
      });

      return updated;
    });

    // Auto-create putaway tasks for eligible accepted receipt lines
    try {
      const linesRes = await pool.query<{ id: string }>(
        `SELECT id
         FROM receipt_lines
         WHERE receipt_id = $1
           AND putaway_handoff_status = 'awaiting_putaway'
           AND accepted_base_qty > 0`,
        [receiptId],
      );
      if (linesRes.rows.length > 0) {
        const wh05Service = new Wh05Service(pool);
        const autoPrincipal: RequestPrincipal = {
          ...principal,
          roles: ['warehouse_admin'],
          hasGlobalWarehouseAccess: true,
        };
        for (const row of linesRes.rows) {
          await wh05Service.materializeTask(
            {
              receiptLineId: row.id,
              priority: 'normal',
              idempotencyKey: `auto-putaway:${row.id}`,
            },
            autoPrincipal,
            actor,
          );
        }
      }
    } catch {
      // Best-effort auto-materialization; supervisor can still materialize manually
    }

    return updated;
  }

  async cancelReceipt(
    receiptId: string,
    input: CancelReceiptInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<Receipt> {
    assertHasRole(principal, WH04_PLAN_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const receipt = await this.repo.lockReceiptForUpdate(tx, receiptId);
      if (!receipt) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt not found.' });
      }
      assertWarehouseScope(principal, receipt.warehouseId);

      if (receipt.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Only in_progress receipts can be cancelled. Current status: ${receipt.status}.`,
        });
      }

      // Revert inbound line quantities accumulated by this cancelled receipt
      const lineSumsRes = await tx.query<{
        inbound_line_id: string;
        sum_accepted: string | number;
        sum_damaged: string | number;
      }>(
        `SELECT inbound_line_id,
                COALESCE(SUM(accepted_base_qty), 0) AS sum_accepted,
                COALESCE(SUM(damaged_base_qty), 0) AS sum_damaged
         FROM receipt_lines
         WHERE receipt_id = $1 AND inbound_line_id IS NOT NULL
         GROUP BY inbound_line_id`,
        [receiptId],
      );
      for (const row of lineSumsRes.rows) {
        await tx.query(
          `UPDATE inbound_lines
           SET received_accepted_base_qty = GREATEST(0, received_accepted_base_qty - $2::numeric),
               received_damaged_base_qty = GREATEST(0, received_damaged_base_qty - $3::numeric),
               line_status = CASE
                 WHEN GREATEST(0, received_accepted_base_qty - $2::numeric) >= expected_base_qty THEN 'received'
                 WHEN GREATEST(0, received_accepted_base_qty - $2::numeric) > 0
                   OR GREATEST(0, received_damaged_base_qty - $3::numeric) > 0 THEN 'partially_received'
                 ELSE 'open'
               END,
               updated_at = NOW()
           WHERE id = $1`,
          [row.inbound_line_id, Number(row.sum_accepted), Number(row.sum_damaged)],
        );
      }

      const updated = await this.repo.transitionReceiptStatus(
        tx,
        receiptId,
        'cancelled',
        input.version,
        { cancelReason: input.reason },
      );

      await this.repo.insertAuditLog(tx, {
        entityType: 'receipt',
        entityId: receiptId,
        warehouseId: receipt.warehouseId,
        action: 'cancel',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'in_progress' } as unknown as Record<string, unknown>,
        newValue: { status: 'cancelled', reason: input.reason } as unknown as Record<string, unknown>,
        reason: input.reason,
      });

      return updated;
    });
  }

  async getReceiptDetail(
    receiptId: string,
    principal: RequestPrincipal,
  ): Promise<ReceiptDetail> {
    assertHasRole(principal, WH04_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal);

    const receipt = await this.repo.getReceiptById(pool, receiptId, warehouseIds);
    if (!receipt) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt not found.' });
    }

    // Blind receiving: hide per-line expected quantities for receiving_operators
    if (
      receipt.isBlindReceiving &&
      !WH04_BLIND_ROLES.some((r) => principal.roles.includes(r as never))
    ) {
      return {
        ...receipt,
        expectedLines: undefined,
      };
    }

    // Include expected lines for authorized users
    if (receipt.inboundOrderId) {
      const inboundLines = await this.repo.getInboundLines(pool, receipt.inboundOrderId);
      return { ...receipt, expectedLines: inboundLines };
    }

    return receipt;
  }

  async listReceipts(
    query: ReceiptListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: Receipt[]; totalItems: number }> {
    assertHasRole(principal, WH04_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);

    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      return { items: [], totalItems: 0 };
    }

    return this.repo.listReceipts(pool, query, warehouseIds);
  }
}
