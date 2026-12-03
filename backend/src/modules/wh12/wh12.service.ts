import { createHash, randomUUID } from 'node:crypto';
import type {
  CancelRmaInput,
  CreateRmaInput,
  DispositionInspectionInput,
  InspectRmaLineInput,
  ListReturnExceptionsQuery,
  ListRmasQuery,
  ReceiveRmaLineInput,
  ReportReturnExceptionInput,
  ResolveReturnExceptionInput,
  ReturnException,
  ReturnInspection,
  ReturnOperator,
  ReturnReceipt,
  RmaLine,
  RmaRequest,
} from '@ops/contracts';
import { WH12_EXECUTE_ROLES, WH12_MANAGE_ROLES } from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06Repository } from '../wh06/wh06.repository.js';
import {
  Wh12Repository,
  type DbClient,
  type ReturnExceptionRow,
  type ReturnInspectionRow,
  type ReturnReceiptRow,
  type RmaLineRow,
  type RmaRequestRow,
} from './wh12.repository.js';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toDateOnly(value: Date | string | null): string | null {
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

function computeFingerprint(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function mapRmaLine(row: RmaLineRow): RmaLine {
  return {
    id: row.id,
    rmaId: row.rma_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    sku: row.sku ?? null,
    productName: row.product_name ?? null,
    unknownSkuDescription: row.unknown_sku_description,
    baseUom: (row.base_uom as RmaLine['baseUom']) ?? null,
    expectedBaseQty: Number(row.expected_base_qty),
    receivedBaseQty: Number(row.received_base_qty),
    inspectedBaseQty: Number(row.inspected_base_qty),
    dispositionedBaseQty: Number(row.dispositioned_base_qty),
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: toDateOnly(row.expiry_date),
    status: row.status as RmaLine['status'],
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapReturnReceipt(row: ReturnReceiptRow): ReturnReceipt {
  return {
    id: row.id,
    receiptNumber: row.receipt_number,
    rmaId: row.rma_id,
    rmaLineId: row.rma_line_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    sku: row.sku,
    productName: row.product_name,
    locationId: row.location_id,
    locationCode: row.location_code,
    baseUom: row.base_uom as ReturnReceipt['baseUom'],
    receivedQtyBase: Number(row.received_qty_base),
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: toDateOnly(row.expiry_date),
    ledgerEntryId: row.ledger_entry_id,
    receivedBy: row.received_by,
    receivedByName: row.received_by_name,
    receivedAt: toIso(row.received_at),
  };
}

function mapReturnInspection(row: ReturnInspectionRow): ReturnInspection {
  return {
    id: row.id,
    inspectionNumber: row.inspection_number,
    rmaId: row.rma_id,
    rmaLineId: row.rma_line_id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    productId: row.product_id,
    sku: row.sku,
    productName: row.product_name,
    inspectedQtyBase: Number(row.inspected_qty_base),
    grade: row.grade as ReturnInspection['grade'],
    dispositionAction: (row.disposition_action as ReturnInspection['dispositionAction']) ?? null,
    sourceLocationId: row.source_location_id,
    sourceLocationCode: row.source_location_code,
    targetLocationId: row.target_location_id,
    targetLocationCode: row.target_location_code ?? null,
    conditionNotes: row.condition_notes,
    status: row.status as ReturnInspection['status'],
    inspectedBy: row.inspected_by,
    inspectedByName: row.inspected_by_name,
    inspectedAt: toIso(row.inspected_at),
    approvedBy: row.approved_by,
    approvedByName: row.approved_by_name ?? null,
    approvedAt: row.approved_at ? toIso(row.approved_at) : null,
    dispositionLedgerEntryId: row.disposition_ledger_entry_id,
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapReturnException(row: ReturnExceptionRow): ReturnException {
  return {
    id: row.id,
    rmaId: row.rma_id,
    rmaNumber: row.rma_number,
    rmaLineId: row.rma_line_id,
    warehouseId: row.warehouse_id,
    exceptionType: row.exception_type as ReturnException['exceptionType'],
    affectedQtyBase: Number(row.affected_qty_base),
    reason: row.reason,
    resolutionStatus: row.resolution_status as ReturnException['resolutionStatus'],
    resolutionAction: (row.resolution_action as ReturnException['resolutionAction']) ?? null,
    reportedBy: row.reported_by,
    reportedByName: row.reported_by_name,
    reportedAt: toIso(row.reported_at),
    resolvedBy: row.resolved_by,
    resolvedByName: row.resolved_by_name ?? null,
    resolvedAt: row.resolved_at ? toIso(row.resolved_at) : null,
    resolutionNotes: row.resolution_notes,
    createdAt: toIso(row.created_at),
  };
}

function mapRmaRequest(
  row: RmaRequestRow,
  extras?: {
    lines?: RmaLine[];
    receipts?: ReturnReceipt[];
    inspections?: ReturnInspection[];
    exceptions?: ReturnException[];
  },
): RmaRequest {
  return {
    id: row.id,
    rmaNumber: row.rma_number,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    clientId: row.client_id,
    clientName: row.client_name,
    returnType: row.return_type as RmaRequest['returnType'],
    isUnplanned: row.is_unplanned,
    orderId: row.order_id,
    orderNumber: row.order_number ?? null,
    shipmentId: row.shipment_id,
    shipmentNumber: row.shipment_number ?? null,
    lpnCode: row.lpn_code,
    carrierName: row.carrier_name,
    trackingNumber: row.tracking_number,
    reasonCode: row.reason_code,
    notes: row.notes,
    status: row.status as RmaRequest['status'],
    assignedTo: row.assigned_to,
    assignedToName: row.assigned_to_name ?? null,
    assignedAt: row.assigned_at ? toIso(row.assigned_at) : null,
    closedAt: row.closed_at ? toIso(row.closed_at) : null,
    cancelledBy: row.cancelled_by,
    cancelledAt: row.cancelled_at ? toIso(row.cancelled_at) : null,
    cancelReason: row.cancel_reason,
    version: row.version,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    ...(extras?.lines ? { lines: extras.lines } : {}),
    ...(extras?.receipts ? { receipts: extras.receipts } : {}),
    ...(extras?.inspections ? { inspections: extras.inspections } : {}),
    ...(extras?.exceptions ? { exceptions: extras.exceptions } : {}),
  };
}

export class Wh12Service {
  private readonly repo: Wh12Repository;
  private readonly wh06Repo: Wh06Repository;

  constructor(private readonly pool: DbPool) {
    this.repo = new Wh12Repository(pool);
    this.wh06Repo = new Wh06Repository();
  }

  private async loadRmaDetail(db: DbClient, rmaId: string): Promise<RmaRequest> {
    const rma = await this.repo.findRmaById(db, rmaId);
    if (!rma) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'RMA not found.' });
    }
    const [lines, receipts, inspections, exceptions] = await Promise.all([
      this.repo.listRmaLines(db, rmaId),
      this.repo.listReceiptsByRma(db, rmaId),
      this.repo.listInspectionsByRma(db, rmaId),
      this.repo.listExceptionsByRma(db, rmaId),
    ]);
    return mapRmaRequest(rma, {
      lines: lines.map(mapRmaLine),
      receipts: receipts.map(mapReturnReceipt),
      inspections: inspections.map(mapReturnInspection),
      exceptions: exceptions.map(mapReturnException),
    });
  }

  async listRmas(
    principal: RequestPrincipal,
    query: ListRmasQuery,
  ): Promise<{ items: RmaRequest[]; total: number }> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listRmas(this.pool, {
      warehouseIds,
      clientId: query.clientId,
      status: query.status,
      returnType: query.returnType,
      search: query.search,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 25,
    });
    return { items: rows.map((r) => mapRmaRequest(r)), total };
  }

  async getRmaById(principal: RequestPrincipal, rmaId: string): Promise<RmaRequest> {
    const detail = await this.loadRmaDetail(this.pool, rmaId);
    assertWarehouseScope(principal, detail.warehouseId);
    return detail;
  }

  async createRma(
    principal: RequestPrincipal,
    input: CreateRmaInput,
    actor: AuditActorContext,
  ): Promise<RmaRequest> {
    assertHasRole(principal, WH12_EXECUTE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const rmaId = randomUUID();
    const rmaNumber = generateCode('RMA');

    await withTransaction(this.pool, async (tx) => {
      const allocRes = await tx.query<{ is_active: boolean }>(
        `SELECT is_active FROM client_warehouse_allocations WHERE client_id = $1 AND warehouse_id = $2`,
        [input.clientId, input.warehouseId],
      );
      if (!allocRes.rows[0]?.is_active) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Client is not actively allocated to this warehouse.',
        });
      }

      if (input.orderId) {
        const orderRes = await tx.query<{ id: string }>(
          `SELECT id FROM outbound_orders WHERE id = $1 AND warehouse_id = $2 AND client_id = $3`,
          [input.orderId, input.warehouseId, input.clientId],
        );
        if (!orderRes.rows[0]) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Referenced outbound order does not belong to this warehouse and client.',
          });
        }
      }

      if (input.shipmentId) {
        const shipRes = await tx.query<{ id: string; order_id: string }>(
          `SELECT id, order_id FROM shipments WHERE id = $1 AND warehouse_id = $2 AND client_id = $3`,
          [input.shipmentId, input.warehouseId, input.clientId],
        );
        if (!shipRes.rows[0]) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Referenced shipment does not belong to this warehouse and client.',
          });
        }
        if (input.orderId && shipRes.rows[0].order_id !== input.orderId) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Referenced shipment does not belong to the referenced outbound order.',
          });
        }
      }

      const hasUnknownSku = input.lines.some((line) => !line.productId);
      const initialStatus = hasUnknownSku ? 'exception_hold' : 'expected';

      await tx.query(
        `INSERT INTO rma_requests (
          id, rma_number, warehouse_id, client_id, return_type, is_unplanned,
          order_id, shipment_id, lpn_code, carrier_name, tracking_number,
          reason_code, notes, status, created_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          rmaId,
          rmaNumber,
          input.warehouseId,
          input.clientId,
          input.returnType,
          input.isUnplanned,
          input.orderId ?? null,
          input.shipmentId ?? null,
          input.lpnCode ?? null,
          input.carrierName ?? null,
          input.trackingNumber ?? null,
          input.reasonCode ?? null,
          input.notes ?? null,
          initialStatus,
          actor.actorId,
        ],
      );

      for (const line of input.lines) {
        let baseUom: string | null = null;
        if (line.productId) {
          const prodRes = await tx.query<{ base_uom: string; status: string }>(
            `SELECT base_uom, status FROM products WHERE id = $1 AND client_id = $2`,
            [line.productId, input.clientId],
          );
          if (!prodRes.rows[0] || prodRes.rows[0].status !== 'active') {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              message: `Active product ${line.productId} not found for client.`,
            });
          }
          baseUom = prodRes.rows[0].base_uom;
        }

        const lineId = randomUUID();
        await tx.query(
          `INSERT INTO rma_lines (
            id, rma_id, warehouse_id, client_id, product_id, unknown_sku_description,
            base_uom, expected_base_qty, batch_number, serial_number, expiry_date, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'expected')`,
          [
            lineId,
            rmaId,
            input.warehouseId,
            input.clientId,
            line.productId ?? null,
            line.unknownSkuDescription ?? null,
            baseUom,
            line.expectedBaseQty,
            line.batchNumber ?? null,
            line.serialNumber ?? null,
            line.expiryDate ?? null,
          ],
        );

        if (!line.productId) {
          await tx.query(
            `INSERT INTO return_exceptions (
              id, rma_id, rma_line_id, warehouse_id, exception_type,
              affected_qty_base, reason, resolution_status, reported_by
            ) VALUES ($1,$2,$3,$4,'unknown_sku',$5,$6,'open',$7)`,
            [
              randomUUID(),
              rmaId,
              lineId,
              input.warehouseId,
              Math.max(line.expectedBaseQty, 1),
              `Unknown SKU on RMA intake: ${line.unknownSkuDescription}`,
              actor.actorId,
            ],
          );
        }
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'rma_request',
        entityId: rmaId,
        warehouseId: input.warehouseId,
        action: 'rma_created',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh12',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { rmaNumber, status: initialStatus, returnType: input.returnType },
        reason: input.reasonCode ?? null,
      });
    });

    return this.loadRmaDetail(this.pool, rmaId);
  }

  async cancelRma(
    principal: RequestPrincipal,
    rmaId: string,
    input: CancelRmaInput,
    actor: AuditActorContext,
  ): Promise<RmaRequest> {
    assertHasRole(principal, WH12_MANAGE_ROLES);

    await withTransaction(this.pool, async (tx) => {
      const rma = await this.repo.findRmaById(tx, rmaId, true);
      if (!rma) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'RMA not found.' });
      }
      assertWarehouseScope(principal, rma.warehouse_id);

      if (rma.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'RMA was modified concurrently. Refresh and retry.',
        });
      }

      if (!['expected', 'exception_hold'].includes(rma.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot cancel RMA in status ${rma.status}.`,
        });
      }

      const lines = await this.repo.listRmaLines(tx, rmaId);
      if (lines.some((l) => Number(l.received_base_qty) > 0)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot cancel RMA after physical goods have been received.',
        });
      }

      await tx.query(
        `UPDATE rma_requests
         SET status = 'cancelled',
             cancelled_by = $2,
             cancelled_at = CURRENT_TIMESTAMP,
             cancel_reason = $3,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [rmaId, actor.actorId, input.reason],
      );

      await tx.query(
        `UPDATE rma_lines
         SET status = 'cancelled',
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE rma_id = $1 AND status <> 'cancelled'`,
        [rmaId],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'rma_request',
        entityId: rmaId,
        warehouseId: rma.warehouse_id,
        action: 'rma_cancelled',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh12',
        requestId: actor.requestId,
        previousValue: { status: rma.status },
        newValue: { status: 'cancelled', cancelReason: input.reason },
        reason: input.reason,
      });
    });

    return this.loadRmaDetail(this.pool, rmaId);
  }

  async receiveRmaLine(
    principal: RequestPrincipal,
    rmaId: string,
    input: ReceiveRmaLineInput,
    actor: AuditActorContext,
  ): Promise<RmaRequest> {
    assertHasRole(principal, WH12_EXECUTE_ROLES);

    const fingerprint = computeFingerprint({
      rmaId,
      rmaLineId: input.rmaLineId,
      locationId: input.locationId,
      receivedQtyBase: input.receivedQtyBase,
      batchNumber: input.batchNumber ?? null,
      serialNumber: input.serialNumber ?? null,
      expiryDate: input.expiryDate ?? null,
    });

    await withTransaction(this.pool, async (tx) => {
      const rma = await this.repo.findRmaById(tx, rmaId, true);
      if (!rma) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'RMA not found.' });
      }
      assertWarehouseScope(principal, rma.warehouse_id);

      const existing = await this.repo.findReceiptByIdempotencyKey(
        tx,
        rma.warehouse_id,
        input.idempotencyKey,
      );
      if (existing) {
        if (existing.request_fingerprint !== fingerprint) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key already used with a different receipt payload.',
          });
        }
        return;
      }

      if (rma.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'RMA was modified concurrently. Refresh and retry.',
        });
      }

      if (!['expected', 'partially_received', 'received', 'inspecting'].includes(rma.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot receive against RMA in status ${rma.status}.`,
        });
      }

      const line = await this.repo.findRmaLineById(tx, input.rmaLineId, true);
      if (!line || line.rma_id !== rmaId) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'RMA line not found.',
        });
      }

      if (!line.product_id || !line.base_uom) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot receive unknown SKU until mapped via exception resolution.',
        });
      }

      const locRes = await tx.query<{ status: string }>(
        `SELECT status FROM locations WHERE id = $1 AND warehouse_id = $2`,
        [input.locationId, rma.warehouse_id],
      );
      if (locRes.rows[0]?.status !== 'active') {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Receiving location is invalid or inactive for this warehouse.',
        });
      }

      const expectedQty = Number(line.expected_base_qty);
      const currentReceived = Number(line.received_base_qty);
      if (!rma.is_unplanned && expectedQty > 0 && currentReceived + input.receivedQtyBase > expectedQty) {
        const overageQty = Number((currentReceived + input.receivedQtyBase - expectedQty).toFixed(4));
        await tx.query(
          `INSERT INTO return_exceptions (
            id, rma_id, rma_line_id, warehouse_id, exception_type,
            affected_qty_base, reason, resolution_status, reported_by
          ) VALUES ($1,$2,$3,$4,'over_return',$5,$6,'open',$7)`,
          [
            randomUUID(),
            rmaId,
            line.id,
            rma.warehouse_id,
            overageQty,
            `Over-return detected: attempted to receive ${currentReceived + input.receivedQtyBase} against expected ${expectedQty}.`,
            actor.actorId,
          ],
        );

        await tx.query(
          `UPDATE rma_requests
           SET status = 'exception_hold',
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [rmaId],
        );

        await this.wh06Repo.insertAuditLog(tx, {
          entityType: 'rma_request',
          entityId: rmaId,
          warehouseId: rma.warehouse_id,
          action: 'rma_over_return_hold',
          actorId: actor.actorId,
          actorRole: actor.actorRole,
          sourceSystem: 'wh12',
          requestId: actor.requestId,
          previousValue: { status: rma.status },
          newValue: { status: 'exception_hold', overageQty },
          reason: 'Over-return quantity exceeds expected RMA quantity',
        });
        return;
      }

      const batchNumber = input.batchNumber ?? line.batch_number ?? null;
      const serialNumber = input.serialNumber ?? line.serial_number ?? null;
      const expiryDate = input.expiryDate ?? toDateOnly(line.expiry_date);

      if (serialNumber && input.receivedQtyBase !== 1) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Serial-tracked return receipts must have quantity equal to 1.',
        });
      }

      const receiptId = randomUUID();
      const receiptNumber = generateCode('RRC');

      const balance = await this.wh06Repo.upsertAndLockBalance(tx, {
        warehouseId: rma.warehouse_id,
        clientId: rma.client_id,
        productId: line.product_id,
        locationId: input.locationId,
        baseUom: line.base_uom as 'unit' | 'kg' | 'litre',
        stockState: 'quarantined',
        batchNumber,
        serialNumber,
        expiryDate,
        firstReceivedAt: new Date().toISOString(),
      });

      const newBalanceAfter = Number(balance.onHandQtyBase) + input.receivedQtyBase;
      const ledgerEntry = await this.wh06Repo.insertLedgerEntry(tx, {
        warehouseId: rma.warehouse_id,
        clientId: rma.client_id,
        productId: line.product_id,
        locationId: input.locationId,
        balanceId: balance.id,
        baseUom: line.base_uom as 'unit' | 'kg' | 'litre',
        stockState: 'quarantined',
        batchNumber,
        serialNumber,
        expiryDate,
        movementType: 'return_receipt',
        qtyDeltaBase: input.receivedQtyBase,
        balanceAfterBase: newBalanceAfter,
        sourceModule: 'wh12',
        sourceEntityType: 'return_receipt',
        sourceEntityId: receiptId,
        reasonCode: rma.reason_code ?? 'rma_receipt',
        reasonNotes: `Return receipt ${receiptNumber} for RMA ${rma.rma_number}`,
        idempotencyKey: `wh12:rec:${input.idempotencyKey}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
      });

      await this.wh06Repo.updateBalanceAfterMovement(tx, balance.id, newBalanceAfter);

      await tx.query(
        `INSERT INTO return_receipts (
          id, receipt_number, rma_id, rma_line_id, warehouse_id, client_id,
          product_id, location_id, base_uom, received_qty_base,
          batch_number, serial_number, expiry_date, ledger_entry_id,
          idempotency_key, request_fingerprint, received_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          receiptId,
          receiptNumber,
          rmaId,
          line.id,
          rma.warehouse_id,
          rma.client_id,
          line.product_id,
          input.locationId,
          line.base_uom,
          input.receivedQtyBase,
          batchNumber,
          serialNumber,
          expiryDate,
          ledgerEntry.id,
          input.idempotencyKey,
          fingerprint,
          actor.actorId,
        ],
      );

      const newReceived = currentReceived + input.receivedQtyBase;
      const lineStatus =
        rma.is_unplanned || expectedQty === 0 || newReceived >= expectedQty
          ? 'received'
          : 'partially_received';

      await tx.query(
        `UPDATE rma_lines
         SET received_base_qty = $2,
             status = $3,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [line.id, newReceived, lineStatus],
      );

      const allLines = await this.repo.listRmaLines(tx, rmaId);
      const nextRmaStatus = allLines.every((l) =>
        ['received', 'inspecting', 'dispositioned', 'short_closed', 'cancelled'].includes(l.status),
      )
        ? rma.status === 'inspecting'
          ? 'inspecting'
          : 'received'
        : 'partially_received';

      await tx.query(
        `UPDATE rma_requests
         SET status = $2,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [rmaId, nextRmaStatus],
      );

      // Sync linked reverse shipment arrival status with physical WH-12 receiving
      const nextArrivalStatus =
        nextRmaStatus === 'partially_received' ? 'receiving_started' : 'received';
      await tx.query(
        `UPDATE reverse_shipments
         SET warehouse_arrival_status = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE rma_id = $1
           AND booking_status IN ('draft', 'booked', 'label_ready')`,
        [rmaId, nextArrivalStatus],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'return_receipt',
        entityId: receiptId,
        warehouseId: rma.warehouse_id,
        action: 'return_received_quarantined',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh12',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          rmaId,
          rmaLineId: line.id,
          receiptNumber,
          receivedQtyBase: input.receivedQtyBase,
          ledgerEntryId: ledgerEntry.id,
        },
        reason: rma.reason_code ?? null,
      });
    });

    return this.loadRmaDetail(this.pool, rmaId);
  }

  async inspectRmaLine(
    principal: RequestPrincipal,
    rmaId: string,
    input: InspectRmaLineInput,
    actor: AuditActorContext,
  ): Promise<RmaRequest> {
    assertHasRole(principal, WH12_EXECUTE_ROLES);

    await withTransaction(this.pool, async (tx) => {
      const rma = await this.repo.findRmaById(tx, rmaId, true);
      if (!rma) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'RMA not found.' });
      }
      assertWarehouseScope(principal, rma.warehouse_id);

      if (rma.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'RMA was modified concurrently. Refresh and retry.',
        });
      }

      if (!['partially_received', 'received', 'inspecting'].includes(rma.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot inspect RMA in status ${rma.status}.`,
        });
      }

      const line = await this.repo.findRmaLineById(tx, input.rmaLineId, true);
      if (!line || line.rma_id !== rmaId || !line.product_id) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Identified RMA line not found.',
        });
      }

      const receivedQty = Number(line.received_base_qty);
      const inspectedQty = Number(line.inspected_base_qty);
      if (inspectedQty + input.inspectedQtyBase > receivedQty) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Inspected quantity cannot exceed received quantity.',
        });
      }

      if (input.grade === 'grade_a_sellable' && line.expiry_date) {
        const expDate = new Date(toDateOnly(line.expiry_date)!);
        const today = new Date(new Date().toISOString().slice(0, 10));
        if (expDate < today) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Expired stock cannot be graded as grade_a_sellable.',
          });
        }
      }

      const quarantinedBal = await this.wh06Repo.upsertAndLockBalance(tx, {
        warehouseId: rma.warehouse_id,
        clientId: rma.client_id,
        productId: line.product_id,
        locationId: input.sourceLocationId,
        baseUom: (line.base_uom as 'unit' | 'kg' | 'litre') ?? 'unit',
        stockState: 'quarantined',
        batchNumber: line.batch_number,
        serialNumber: line.serial_number,
        expiryDate: toDateOnly(line.expiry_date),
        firstReceivedAt: new Date().toISOString(),
      });

      if (Number(quarantinedBal.onHandQtyBase) < input.inspectedQtyBase) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Insufficient quarantined inventory at source location for inspection.',
        });
      }

      const inspectionId = randomUUID();
      const inspectionNumber = generateCode('RIN');

      await tx.query(
        `INSERT INTO return_inspections (
          id, inspection_number, rma_id, rma_line_id, warehouse_id, client_id,
          product_id, inspected_qty_base, grade, source_location_id,
          condition_notes, status, inspected_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'inspected',$12)`,
        [
          inspectionId,
          inspectionNumber,
          rmaId,
          line.id,
          rma.warehouse_id,
          rma.client_id,
          line.product_id,
          input.inspectedQtyBase,
          input.grade,
          input.sourceLocationId,
          input.conditionNotes ?? null,
          actor.actorId,
        ],
      );

      await tx.query(
        `UPDATE rma_lines
         SET inspected_base_qty = $2,
             status = 'inspecting',
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [line.id, inspectedQty + input.inspectedQtyBase],
      );

      await tx.query(
        `UPDATE rma_requests
         SET status = 'inspecting',
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [rmaId],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'return_inspection',
        entityId: inspectionId,
        warehouseId: rma.warehouse_id,
        action: 'return_inspected',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh12',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          rmaId,
          rmaLineId: line.id,
          inspectionNumber,
          grade: input.grade,
          inspectedQtyBase: input.inspectedQtyBase,
        },
        reason: input.conditionNotes ?? null,
      });
    });

    return this.loadRmaDetail(this.pool, rmaId);
  }

  async dispositionInspection(
    principal: RequestPrincipal,
    inspectionId: string,
    input: DispositionInspectionInput,
    actor: AuditActorContext,
  ): Promise<RmaRequest> {
    assertHasRole(principal, WH12_EXECUTE_ROLES);

    const fingerprint = computeFingerprint({
      inspectionId,
      dispositionAction: input.dispositionAction,
      targetLocationId: input.targetLocationId ?? null,
      notes: input.notes ?? null,
    });

    let rmaIdOut = '';

    await withTransaction(this.pool, async (tx) => {
      const inspection = await this.repo.findInspectionById(tx, inspectionId, true);
      if (!inspection) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Return inspection not found.',
        });
      }
      rmaIdOut = inspection.rma_id;
      assertWarehouseScope(principal, inspection.warehouse_id);

      const existingIdem = await this.repo.findInspectionByIdempotencyKey(
        tx,
        inspection.warehouse_id,
        input.idempotencyKey,
      );
      if (existingIdem) {
        if (existingIdem.request_fingerprint !== fingerprint) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key already used with a different disposition payload.',
          });
        }
        return;
      }

      if (inspection.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Inspection was modified concurrently. Refresh and retry.',
        });
      }

      if (!['inspected', 'pending_approval', 'reopened'].includes(inspection.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Inspection cannot be dispositioned in status ${inspection.status}.`,
        });
      }

      const rma = await this.repo.findRmaById(tx, inspection.rma_id, true);
      if (!rma || ['exception_hold', 'cancelled', 'dispositioned'].includes(rma.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `RMA in status ${rma?.status ?? 'unknown'} cannot be dispositioned.`,
        });
      }

      const isHighRisk = ['restock_available', 'rtv', 'scrap'].includes(input.dispositionAction);
      if (isHighRisk) {
        assertHasRole(principal, WH12_MANAGE_ROLES);
        if (actor.actorId === inspection.inspected_by) {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: 'The user who inspected this return cannot approve high-risk disposition.',
          });
        }
      }

      if (
        input.dispositionAction === 'restock_available' &&
        inspection.grade !== 'grade_a_sellable'
      ) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Only grade_a_sellable inspections can be restocked to available.',
        });
      }

      if (input.dispositionAction === 'restock_available' && !input.targetLocationId) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'targetLocationId is required when restocking to available.',
        });
      }

      const targetLocationId =
        input.dispositionAction === 'restock_available' ||
        input.dispositionAction === 'mark_damaged' ||
        input.dispositionAction === 'rework'
          ? input.targetLocationId ?? inspection.source_location_id
          : null;

      if (targetLocationId) {
        const locRes = await tx.query<{ status: string }>(
          `SELECT status FROM locations WHERE id = $1 AND warehouse_id = $2`,
          [targetLocationId, inspection.warehouse_id],
        );
        if (locRes.rows[0]?.status !== 'active') {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Target location is invalid or inactive for this warehouse.',
          });
        }
      }

      const line = await this.repo.findRmaLineById(tx, inspection.rma_line_id, true);
      if (!line || !line.base_uom) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'RMA line not found.',
        });
      }

      const qty = Number(inspection.inspected_qty_base);
      const baseUom = line.base_uom as 'unit' | 'kg' | 'litre';
      const batchNumber = line.batch_number;
      const serialNumber = line.serial_number;
      const expiryDate = toDateOnly(line.expiry_date);

      let dispositionLedgerEntryId: string | null = null;

      if (input.dispositionAction !== 'keep_quarantined') {
        const srcBal = await this.wh06Repo.upsertAndLockBalance(tx, {
          warehouseId: inspection.warehouse_id,
          clientId: inspection.client_id,
          productId: inspection.product_id,
          locationId: inspection.source_location_id,
          baseUom,
          stockState: 'quarantined',
          batchNumber,
          serialNumber,
          expiryDate,
          firstReceivedAt: new Date().toISOString(),
        });

        if (Number(srcBal.onHandQtyBase) < qty) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Insufficient quarantined inventory for disposition.',
          });
        }

        const outMovementType =
          input.dispositionAction === 'rtv'
            ? 'return_rtv_out'
            : input.dispositionAction === 'scrap'
              ? 'return_scrap_out'
              : 'state_transfer_out';

        const srcAfter = Number(srcBal.onHandQtyBase) - qty;
        const outLedger = await this.wh06Repo.insertLedgerEntry(tx, {
          warehouseId: inspection.warehouse_id,
          clientId: inspection.client_id,
          productId: inspection.product_id,
          locationId: inspection.source_location_id,
          balanceId: srcBal.id,
          baseUom,
          stockState: 'quarantined',
          batchNumber,
          serialNumber,
          expiryDate,
          movementType: outMovementType,
          qtyDeltaBase: -qty,
          balanceAfterBase: srcAfter,
          sourceModule: 'wh12',
          sourceEntityType: 'return_inspection',
          sourceEntityId: inspection.id,
          reasonCode: input.dispositionAction,
          reasonNotes: input.notes ?? `WH-12 disposition ${input.dispositionAction}`,
          idempotencyKey: `wh12:disp:out:${input.idempotencyKey}`,
          actorId: actor.actorId,
          actorRole: actor.actorRole,
        });
        await this.wh06Repo.updateBalanceAfterMovement(tx, srcBal.id, srcAfter);
        dispositionLedgerEntryId = outLedger.id;

        if (
          input.dispositionAction === 'restock_available' ||
          input.dispositionAction === 'mark_damaged' ||
          input.dispositionAction === 'rework'
        ) {
          const destState =
            input.dispositionAction === 'restock_available'
              ? 'available'
              : input.dispositionAction === 'mark_damaged'
                ? 'damaged'
                : 'blocked';

          const destBal = await this.wh06Repo.upsertAndLockBalance(tx, {
            warehouseId: inspection.warehouse_id,
            clientId: inspection.client_id,
            productId: inspection.product_id,
            locationId: targetLocationId!,
            baseUom,
            stockState: destState,
            batchNumber,
            serialNumber,
            expiryDate,
            firstReceivedAt: new Date().toISOString(),
          });

          const destAfter = Number(destBal.onHandQtyBase) + qty;
          const inLedger = await this.wh06Repo.insertLedgerEntry(tx, {
            warehouseId: inspection.warehouse_id,
            clientId: inspection.client_id,
            productId: inspection.product_id,
            locationId: targetLocationId!,
            balanceId: destBal.id,
            baseUom,
            stockState: destState,
            batchNumber,
            serialNumber,
            expiryDate,
            movementType: 'state_transfer_in',
            qtyDeltaBase: qty,
            balanceAfterBase: destAfter,
            sourceModule: 'wh12',
            sourceEntityType: 'return_inspection',
            sourceEntityId: inspection.id,
            reasonCode: input.dispositionAction,
            reasonNotes: input.notes ?? `WH-12 disposition ${input.dispositionAction}`,
            idempotencyKey: `wh12:disp:in:${input.idempotencyKey}`,
            actorId: actor.actorId,
            actorRole: actor.actorRole,
          });
          await this.wh06Repo.updateBalanceAfterMovement(tx, destBal.id, destAfter);
          dispositionLedgerEntryId = inLedger.id;
        }
      }

      await tx.query(
        `UPDATE return_inspections
         SET disposition_action = $2,
             target_location_id = $3,
             status = 'dispositioned',
             approved_by = $4,
             approved_at = $5,
             disposition_ledger_entry_id = $6,
             idempotency_key = $7,
             request_fingerprint = $8,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [
          inspection.id,
          input.dispositionAction,
          targetLocationId,
          isHighRisk ? actor.actorId : null,
          isHighRisk ? new Date() : null,
          dispositionLedgerEntryId,
          input.idempotencyKey,
          fingerprint,
        ],
      );

      const newLineDispositioned = Number(line.dispositioned_base_qty) + qty;
      const lineDone =
        newLineDispositioned >= Number(line.received_base_qty) &&
        (rma.is_unplanned ||
          Number(line.expected_base_qty) === 0 ||
          Number(line.received_base_qty) >= Number(line.expected_base_qty));

      await tx.query(
        `UPDATE rma_lines
         SET dispositioned_base_qty = $2,
             status = $3,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [line.id, newLineDispositioned, lineDone ? 'dispositioned' : line.status],
      );

      const allLines = await this.repo.listRmaLines(tx, rma.id);
      const exceptions = await this.repo.listExceptionsByRma(tx, rma.id);
      const hasOpenExceptions = exceptions.some((e) => e.resolution_status === 'open');
      const allLinesClosed = allLines.every((l) =>
        ['dispositioned', 'short_closed', 'cancelled'].includes(l.status),
      );

      if (allLinesClosed && !hasOpenExceptions) {
        await tx.query(
          `UPDATE rma_requests
           SET status = 'dispositioned',
               closed_at = CURRENT_TIMESTAMP,
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [rma.id],
        );
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'return_inspection',
        entityId: inspection.id,
        warehouseId: inspection.warehouse_id,
        action: `return_disposition_${input.dispositionAction}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh12',
        requestId: actor.requestId,
        previousValue: { status: inspection.status },
        newValue: {
          status: 'dispositioned',
          dispositionAction: input.dispositionAction,
          targetLocationId,
          dispositionLedgerEntryId,
        },
        reason: input.notes ?? null,
      });
    });

    return this.loadRmaDetail(this.pool, rmaIdOut);
  }

  async listExceptions(
    principal: RequestPrincipal,
    query: ListReturnExceptionsQuery,
  ): Promise<{ items: ReturnException[]; total: number }> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listExceptions(this.pool, {
      warehouseIds,
      rmaId: query.rmaId,
      resolutionStatus: query.resolutionStatus,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 25,
    });
    return { items: rows.map(mapReturnException), total };
  }

  async reportException(
    principal: RequestPrincipal,
    rmaId: string,
    input: ReportReturnExceptionInput,
    actor: AuditActorContext,
  ): Promise<RmaRequest> {
    assertHasRole(principal, WH12_EXECUTE_ROLES);

    await withTransaction(this.pool, async (tx) => {
      const rma = await this.repo.findRmaById(tx, rmaId, true);
      if (!rma) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'RMA not found.' });
      }
      assertWarehouseScope(principal, rma.warehouse_id);

      if (rma.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'RMA was modified concurrently. Refresh and retry.',
        });
      }

      if (['dispositioned', 'cancelled'].includes(rma.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot report exception on RMA in status ${rma.status}.`,
        });
      }

      const exceptionId = randomUUID();
      await tx.query(
        `INSERT INTO return_exceptions (
          id, rma_id, rma_line_id, warehouse_id, exception_type,
          affected_qty_base, reason, resolution_status, reported_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,'open',$8)`,
        [
          exceptionId,
          rmaId,
          input.rmaLineId ?? null,
          rma.warehouse_id,
          input.exceptionType,
          input.affectedQtyBase,
          input.reason,
          actor.actorId,
        ],
      );

      await tx.query(
        `UPDATE rma_requests
         SET status = 'exception_hold',
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [rmaId],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'return_exception',
        entityId: exceptionId,
        warehouseId: rma.warehouse_id,
        action: 'return_exception_reported',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh12',
        requestId: actor.requestId,
        previousValue: { rmaStatus: rma.status },
        newValue: {
          exceptionType: input.exceptionType,
          affectedQtyBase: input.affectedQtyBase,
          rmaStatus: 'exception_hold',
        },
        reason: input.reason,
      });
    });

    return this.loadRmaDetail(this.pool, rmaId);
  }

  async resolveException(
    principal: RequestPrincipal,
    exceptionId: string,
    input: ResolveReturnExceptionInput,
    actor: AuditActorContext,
  ): Promise<RmaRequest> {
    assertHasRole(principal, WH12_MANAGE_ROLES);

    let rmaIdOut = '';

    await withTransaction(this.pool, async (tx) => {
      const ex = await this.repo.findExceptionById(tx, exceptionId, true);
      if (!ex) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Return exception not found.',
        });
      }
      rmaIdOut = ex.rma_id;
      assertWarehouseScope(principal, ex.warehouse_id);

      if (ex.resolution_status !== 'open') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Exception is already in status ${ex.resolution_status}.`,
        });
      }

      if (actor.actorId === ex.reported_by) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'The user who reported this exception cannot resolve it.',
        });
      }

      const rma = await this.repo.findRmaById(tx, ex.rma_id, true);
      if (!rma) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'RMA not found.' });
      }

      let resolutionStatus = 'reopened';
      if (input.resolutionAction === 'map_sku') {
        if (!ex.rma_line_id || !input.mappedProductId) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Exception must reference an RMA line and mappedProductId.',
          });
        }
        const prodRes = await tx.query<{ base_uom: string; status: string }>(
          `SELECT base_uom, status FROM products WHERE id = $1 AND client_id = $2`,
          [input.mappedProductId, rma.client_id],
        );
        if (prodRes.rows[0]?.status !== 'active') {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Active mapped product not found for client.',
          });
        }
        await tx.query(
          `UPDATE rma_lines
           SET product_id = $2,
               base_uom = $3,
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [ex.rma_line_id, input.mappedProductId, prodRes.rows[0].base_uom],
        );
        resolutionStatus = 'resolved_mapped';
      } else if (input.resolutionAction === 'accept_overage') {
        if (ex.rma_line_id) {
          await tx.query(
            `UPDATE rma_lines
             SET expected_base_qty = expected_base_qty + $2,
                 version = version + 1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [ex.rma_line_id, Number(ex.affected_qty_base)],
          );
        }
        resolutionStatus = 'reopened';
      } else if (input.resolutionAction === 'cancel') {
        resolutionStatus = 'cancelled';
      }

      await tx.query(
        `UPDATE return_exceptions
         SET resolution_status = $2,
             resolution_action = $3,
             resolved_by = $4,
             resolved_at = CURRENT_TIMESTAMP,
             resolution_notes = $5
         WHERE id = $1`,
        [ex.id, resolutionStatus, input.resolutionAction, actor.actorId, input.resolutionNotes],
      );

      const remaining = await this.repo.listExceptionsByRma(tx, rma.id);
      const stillOpen = remaining.some((item) => item.resolution_status === 'open');
      if (!stillOpen && rma.status === 'exception_hold') {
        const lines = await this.repo.listRmaLines(tx, rma.id);
        let restoredStatus = 'expected';
        if (lines.every((l) => ['dispositioned', 'short_closed', 'cancelled'].includes(l.status))) {
          restoredStatus = 'dispositioned';
        } else if (lines.some((l) => Number(l.inspected_base_qty) > 0)) {
          restoredStatus = 'inspecting';
        } else if (lines.every((l) => l.status === 'received')) {
          restoredStatus = 'received';
        } else if (lines.some((l) => Number(l.received_base_qty) > 0)) {
          restoredStatus = 'partially_received';
        }

        await tx.query(
          `UPDATE rma_requests
           SET status = $2,
               closed_at = CASE WHEN $3::boolean THEN CURRENT_TIMESTAMP ELSE closed_at END,
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [rma.id, restoredStatus, restoredStatus === 'dispositioned'],
        );
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'return_exception',
        entityId: ex.id,
        warehouseId: ex.warehouse_id,
        action: `return_exception_${input.resolutionAction}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh12',
        requestId: actor.requestId,
        previousValue: { resolutionStatus: 'open' },
        newValue: {
          resolutionStatus,
          resolutionAction: input.resolutionAction,
          mappedProductId: input.mappedProductId ?? null,
        },
        reason: input.resolutionNotes,
      });
    });

    return this.loadRmaDetail(this.pool, rmaIdOut);
  }

  async listOperators(principal: RequestPrincipal, warehouseId: string): Promise<ReturnOperator[]> {
    assertWarehouseScope(principal, warehouseId);
    return this.repo.listOperators(this.pool, warehouseId, WH12_EXECUTE_ROLES);
  }
}
