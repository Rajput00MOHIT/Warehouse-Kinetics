import type {
  AdjustmentDecisionInput,
  AdjustmentListQuery,
  CreateCycleCountSessionInput,
  CreateInventoryAdjustmentInput,
  CreateWh06ReconciliationInput,
  CycleCountLine,
  CycleCountListQuery,
  CycleCountSession,
  CycleCountSessionActionInput,
  CycleCountSessionDetail,
  GlobalAvailabilityItem,
  GlobalAvailabilityQuery,
  InventoryAdjustment,
  InventoryBalance,
  InventoryBalanceListQuery,
  InventoryLedgerEntry,
  InventoryLedgerListQuery,
  PendingPostingListQuery,
  PendingPutawayPlacement,
  PostingFailure,
  PostPutawayPlacementResult,
  ReconciliationListQuery,
  RecoverPendingPostingsInput,
  RecoverPendingPostingsResult,
  StateTransitionInput,
  StateTransitionResult,
  StockState,
  SubmitCycleCountLineInput,
  Wh06Reconciliation,
} from '@ops/contracts';
import {
  WH06_BLIND_OVERRIDE_ROLES,
  WH06_MANAGE_ROLES,
  WH06_POST_ROLES,
  WH06_READ_ROLES,
} from '@ops/contracts';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06OperationsRepository } from './wh06.operations.repository.js';
import { Wh06Repository } from './wh06.repository.js';

function assertHasRole(principal: RequestPrincipal, roles: readonly string[]): void {
  if (!principal.roles.some((r) => roles.includes(r))) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform this action.',
    });
  }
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

export async function assertLocationsNotFrozenForCount(
  tx: SqlQueryable,
  warehouseId: string,
  locationIds: string[],
): Promise<void> {
  if (locationIds.length === 0) return;
  const res = await tx.query<{ id: string }>(
    `SELECT cf.id
     FROM count_freezes cf
     LEFT JOIN locations l ON l.id = ANY($2::uuid[])
     WHERE cf.warehouse_id = $1
       AND cf.status = 'active'
       AND (
         cf.freeze_scope = 'warehouse'
         OR (cf.freeze_scope = 'zone' AND l.zone_id IS NOT NULL AND cf.zone_id = l.zone_id)
       )
     LIMIT 1`,
    [warehouseId, locationIds],
  );
  if (res.rows.length > 0) {
    throw new AppError({
      statusCode: 409,
      code: 'CONFLICT',
      message: 'Stock movement or adjustment is blocked because the warehouse or zone has an active cycle count freeze.',
    });
  }
}

export class Wh06Service {
  private readonly repo = new Wh06Repository();
  private readonly opsRepo = new Wh06OperationsRepository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured. Set DATABASE_URL to use WH-06 endpoints.',
      });
    }
    return this.pool;
  }

  async listBalances(
    query: InventoryBalanceListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: InventoryBalance[]; totalItems: number }> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      return { items: [], totalItems: 0 };
    }
    return this.repo.listBalances(pool, query, warehouseIds);
  }

  async listGlobalAvailability(
    query: GlobalAvailabilityQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: GlobalAvailabilityItem[]; totalItems: number }> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      return { items: [], totalItems: 0 };
    }
    return this.repo.listGlobalAvailability(pool, query, warehouseIds);
  }

  async listLedgerEntries(
    query: InventoryLedgerListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: InventoryLedgerEntry[]; totalItems: number }> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      return { items: [], totalItems: 0 };
    }
    return this.repo.listLedgerEntries(pool, query, warehouseIds);
  }

  async listPendingPlacements(
    query: PendingPostingListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: PendingPutawayPlacement[]; totalItems: number }> {
    assertHasRole(principal, WH06_POST_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      return { items: [], totalItems: 0 };
    }
    return this.repo.listPendingPlacements(pool, query, warehouseIds);
  }

  async listPostingFailures(
    warehouseId: string | undefined,
    principal: RequestPrincipal,
  ): Promise<PostingFailure[]> {
    assertHasRole(principal, WH06_POST_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      return [];
    }
    return this.repo.listPostingFailures(pool, warehouseId, warehouseIds);
  }

  async postPutawayPlacement(
    placementId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
    options: { skipRoleCheck?: boolean } = {},
  ): Promise<PostPutawayPlacementResult> {
    if (!options.skipRoleCheck) {
      assertHasRole(principal, WH06_POST_ROLES);
    }
    const pool = this.requirePool();
    let failedWarehouseId: string | null = null;

    try {
      return await withTransaction(pool, async (tx) => {
        const ctx = await this.repo.lockPlacementForPosting(tx, placementId);
        if (!ctx) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Putaway placement not found.',
          });
        }
        failedWarehouseId = ctx.warehouse_id;
        assertWarehouseScope(principal, ctx.warehouse_id);

        if (ctx.wh06_posting_status === 'posted' && ctx.wh06_ledger_ref_id && ctx.wh06_posted_at) {
          return {
            placementId: ctx.placement_id,
            wh06PostingStatus: 'posted',
            wh06PostedAt:
              ctx.wh06_posted_at instanceof Date
                ? ctx.wh06_posted_at.toISOString()
                : new Date(ctx.wh06_posted_at).toISOString(),
            wh06LedgerRefId: ctx.wh06_ledger_ref_id,
            ledgerEntriesCreated: 0,
            idempotentReplay: true,
          };
        }

        if (ctx.product_status !== 'active') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Product is not active for inventory posting.',
          });
        }
        if (!ctx.allocation_active) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Client warehouse allocation is not active.',
          });
        }
        if (ctx.location_status !== 'active' || !ctx.is_leaf_storable) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Destination location is not active and storable.',
          });
        }

        const stockState: StockState =
          ctx.location_type === 'quarantine' ? 'quarantined' : 'available';
        const placedBaseQty =
          typeof ctx.placed_base_qty === 'string'
            ? parseFloat(ctx.placed_base_qty)
            : ctx.placed_base_qty;

        const tracking = await this.repo.getPlacementTracking(tx, placementId);
        const slices =
          tracking.length > 0
            ? tracking.map((t) => ({
                batchNumber: t.batch_number,
                serialNumber: t.serial_number,
                expiryDate: t.expiry_date
                  ? t.expiry_date instanceof Date
                    ? t.expiry_date.toISOString().slice(0, 10)
                    : String(t.expiry_date).slice(0, 10)
                  : null,
                qtyBase: typeof t.qty_base === 'string' ? parseFloat(t.qty_base) : t.qty_base,
              }))
            : [
                {
                  batchNumber: null,
                  serialNumber: null,
                  expiryDate: null,
                  qtyBase: placedBaseQty,
                },
              ];

        const firstReceivedAt =
          ctx.placed_at instanceof Date ? ctx.placed_at.toISOString() : new Date(ctx.placed_at).toISOString();

        const sumSlices = roundQty(slices.reduce((s, sl) => s + sl.qtyBase, 0));
        if (slices.some((sl) => sl.qtyBase <= 0) || Math.abs(sumSlices - placedBaseQty) > 0.0001) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: `Placement tracking slice sum (${sumSlices}) must equal placedBaseQty (${placedBaseQty}).`,
          });
        }

        let primaryLedgerId: string | null = null;
        for (let i = 0; i < slices.length; i += 1) {
          const slice = slices[i]!;
          const balance = await this.repo.upsertAndLockBalance(tx, {
            warehouseId: ctx.warehouse_id,
            clientId: ctx.client_id,
            productId: ctx.product_id,
            locationId: ctx.actual_location_id,
            baseUom: ctx.base_uom,
            stockState,
            batchNumber: slice.batchNumber,
            serialNumber: slice.serialNumber,
            expiryDate: slice.expiryDate,
            firstReceivedAt,
          });

          const newOnHand = roundQty(balance.onHandQtyBase + slice.qtyBase);
          const ledgerEntry = await this.repo.insertLedgerEntry(tx, {
            warehouseId: ctx.warehouse_id,
            clientId: ctx.client_id,
            productId: ctx.product_id,
            locationId: ctx.actual_location_id,
            balanceId: balance.id,
            baseUom: ctx.base_uom,
            stockState,
            batchNumber: slice.batchNumber,
            serialNumber: slice.serialNumber,
            expiryDate: slice.expiryDate,
            movementType: 'putaway_receipt',
            qtyDeltaBase: slice.qtyBase,
            balanceAfterBase: newOnHand,
            sourceModule: 'wh05',
            sourceEntityType: i === 0 ? 'putaway_placement' : 'putaway_placement_slice',
            sourceEntityId: i === 0 ? placementId : balance.id,
            reasonCode: 'PUTAWAY_POSTING',
            reasonNotes: `Posted from WH-05 placement ${placementId}`,
            idempotencyKey: `wh05-place-${placementId}-${i}`,
            actorId: actor.actorId,
            actorRole: actor.actorRole,
          });

          await this.repo.updateBalanceAfterMovement(tx, balance.id, newOnHand);
          if (i === 0) primaryLedgerId = ledgerEntry.id;
        }

        const { wh06PostedAt } = await this.repo.markPlacementPosted(tx, placementId, primaryLedgerId!);
        await this.repo.resolvePostingFailure(tx, placementId);

        await this.repo.insertAuditLog(tx, {
          entityType: 'inventory_ledger_entry',
          entityId: primaryLedgerId!,
          warehouseId: ctx.warehouse_id,
          action: 'post_putaway_placement',
          actorId: actor.actorId,
          actorRole: actor.actorRole,
          sourceSystem: 'web_api',
          requestId: actor.requestId,
          previousValue: { wh06PostingStatus: 'pending' },
          newValue: {
            placementId,
            wh06PostingStatus: 'posted',
            wh06LedgerRefId: primaryLedgerId,
            stockState,
            placedBaseQty,
          },
          reason: null,
        });

        return {
          placementId,
          wh06PostingStatus: 'posted',
          wh06PostedAt,
          wh06LedgerRefId: primaryLedgerId!,
          ledgerEntriesCreated: slices.length,
          idempotentReplay: false,
        };
      });
    } catch (err) {
      if (failedWarehouseId && !(err instanceof AppError && err.statusCode === 403)) {
        try {
          await this.repo.recordPostingFailure(
            pool,
            placementId,
            failedWarehouseId,
            err instanceof Error ? err.message : 'Unknown posting error',
          );
        } catch {
          // Best-effort diagnostic logging must not mask the authoritative error
        }
      }
      throw err;
    }
  }

  async recoverPendingPostings(
    input: RecoverPendingPostingsInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<RecoverPendingPostingsResult> {
    assertHasRole(principal, WH06_POST_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, input.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'You do not have access to this warehouse.',
      });
    }

    const pendingIds = await this.repo.listPendingPlacementIds(
      pool,
      input.warehouseId,
      warehouseIds,
      input.limit,
    );

    const postedPlacementIds: string[] = [];
    const failures: Array<{ placementId: string; error: string }> = [];

    for (const id of pendingIds) {
      try {
        await this.postPutawayPlacement(id, principal, actor);
        postedPlacementIds.push(id);
      } catch (err) {
        failures.push({
          placementId: id,
          error: err instanceof Error ? err.message : 'Recovery posting failed',
        });
      }
    }

    return {
      attempted: pendingIds.length,
      posted: postedPlacementIds.length,
      failed: failures.length,
      postedPlacementIds,
      failures,
    };
  }

  private validateIdentityAndTracking(
    ctx: {
      base_uom: string;
      product_status: string;
      track_batch: boolean;
      track_serial: boolean;
      track_expiry: boolean;
      location_status: string;
      is_leaf_storable: boolean;
      allocation_active: boolean;
    },
    input: {
      qtyBase: number;
      batchNumber?: string | null | undefined;
      serialNumber?: string | null | undefined;
      expiryDate?: string | null | undefined;
    },
  ): void {
    if (ctx.product_status !== 'active' || !ctx.allocation_active) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Product or client warehouse allocation is not active.' });
    }
    if (ctx.location_status !== 'active' || !ctx.is_leaf_storable) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Location is not active and storable.' });
    }
    if (ctx.base_uom === 'unit' && !Number.isInteger(input.qtyBase)) {
      throw new AppError({ statusCode: 422, code: 'VALIDATION_ERROR', message: 'Base UOM "unit" requires integer quantities.' });
    }
    if (ctx.track_batch && !input.batchNumber) {
      throw new AppError({ statusCode: 422, code: 'VALIDATION_ERROR', message: 'Batch-tracked product requires batchNumber.' });
    }
    if (ctx.track_serial) {
      if (!input.serialNumber || input.qtyBase !== 1) {
        throw new AppError({ statusCode: 422, code: 'VALIDATION_ERROR', message: 'Serial-tracked product requires serialNumber and qtyBase = 1.' });
      }
    }
    if (ctx.track_expiry && !input.expiryDate) {
      throw new AppError({ statusCode: 422, code: 'VALIDATION_ERROR', message: 'Expiry-tracked product requires expiryDate.' });
    }
  }

  async transitionStockState(
    input: StateTransitionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<StateTransitionResult> {
    assertHasRole(principal, WH06_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    const assertTransferMatchesInput = (
      existing: NonNullable<Awaited<ReturnType<Wh06OperationsRepository['findTransferByIdempotency']>>>,
    ) => {
      const same =
        existing.clientId === input.clientId &&
        existing.productId === input.productId &&
        existing.locationId === input.locationId &&
        existing.fromState === input.fromState &&
        existing.toState === input.toState &&
        Number(existing.qtyBase) === Number(input.qtyBase) &&
        (existing.batchNumber ?? null) === (input.batchNumber ?? null) &&
        (existing.serialNumber ?? null) === (input.serialNumber ?? null);
      if (!same) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Idempotency key already used with a different state transition payload.',
        });
      }
      return {
        transferGroupId: existing.transferGroupId,
        outLedgerEntryId: existing.outLedgerEntryId,
        inLedgerEntryId: existing.inLedgerEntryId,
        fromState: existing.fromState,
        toState: existing.toState,
        qtyBase: existing.qtyBase,
        idempotentReplay: true,
      };
    };

    try {
      return await withTransaction(pool, async (tx) => {
        if (input.idempotencyKey) {
          const existing = await this.opsRepo.findTransferByIdempotency(
            tx,
            input.warehouseId,
            input.idempotencyKey,
          );
          if (existing) {
            return assertTransferMatchesInput(existing);
          }
        }

      const ctx = await this.opsRepo.getContext(
        tx,
        input.warehouseId,
        input.clientId,
        input.productId,
        input.locationId,
      );
      if (!ctx) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse, client allocation, product, or location not found.' });
      }
      this.validateIdentityAndTracking(ctx, input);

      const batchNumber = input.batchNumber ?? null;
      const serialNumber = input.serialNumber ?? null;
      const expiryDate = input.expiryDate ?? null;

      // Decrement source state FIRST (critical for serial active uniqueness)
      const fromBal = await this.repo.upsertAndLockBalance(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        productId: input.productId,
        locationId: input.locationId,
        baseUom: ctx.base_uom,
        stockState: input.fromState,
        batchNumber,
        serialNumber,
        expiryDate,
        firstReceivedAt: new Date().toISOString(),
      });
      if (fromBal.availableQtyBase < input.qtyBase) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Insufficient ${input.fromState} available quantity (${fromBal.availableQtyBase}) for transfer (${input.qtyBase}).`,
        });
      }
      const fromAfter = roundQty(fromBal.onHandQtyBase - input.qtyBase);
      await this.repo.updateBalanceAfterMovement(tx, fromBal.id, fromAfter);

      const toBal = await this.repo.upsertAndLockBalance(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        productId: input.productId,
        locationId: input.locationId,
        baseUom: ctx.base_uom,
        stockState: input.toState,
        batchNumber,
        serialNumber,
        expiryDate,
        firstReceivedAt: fromBal.firstReceivedAt ?? new Date().toISOString(),
      });
      const toAfter = roundQty(toBal.onHandQtyBase + input.qtyBase);
      await this.repo.updateBalanceAfterMovement(tx, toBal.id, toAfter);

      const pair = await this.opsRepo.insertStateTransferLedgerPair(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        productId: input.productId,
        locationId: input.locationId,
        baseUom: ctx.base_uom,
        batchNumber,
        serialNumber,
        expiryDate,
        fromBalanceId: fromBal.id,
        fromState: input.fromState,
        fromAfter,
        toBalanceId: toBal.id,
        toState: input.toState,
        toAfter,
        qtyBase: input.qtyBase,
        reasonCode: input.reasonCode,
        reasonNotes: input.reasonNotes,
        idempotencyKey: input.idempotencyKey ?? null,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'inventory_balance',
        entityId: toBal.id,
        warehouseId: input.warehouseId,
        action: 'state_transition',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { stockState: input.fromState, onHandQtyBase: fromBal.onHandQtyBase },
        newValue: { stockState: input.toState, qtyBase: input.qtyBase, transferGroupId: pair.transferGroupId },
        reason: input.reasonNotes,
      });

      return {
        transferGroupId: pair.transferGroupId,
        outLedgerEntryId: pair.outId,
        inLedgerEntryId: pair.inId,
        fromState: input.fromState,
        toState: input.toState,
        qtyBase: input.qtyBase,
        idempotentReplay: false,
      };
      });
    } catch (err) {
      if ((err as { code?: string })?.code === '23505' && input.idempotencyKey) {
        const existing = await this.opsRepo.findTransferByIdempotency(
          pool,
          input.warehouseId,
          input.idempotencyKey,
        );
        if (existing) {
          return assertTransferMatchesInput(existing);
        }
      }
      throw err;
    }
  }

  async listAdjustments(
    query: AdjustmentListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: InventoryAdjustment[]; totalItems: number }> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) return { items: [], totalItems: 0 };
    return this.opsRepo.listAdjustments(pool, query, warehouseIds);
  }

  async getAdjustmentDetail(
    adjustmentId: string,
    principal: RequestPrincipal,
  ): Promise<InventoryAdjustment> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    const adj = await this.opsRepo.getAdjustmentById(pool, adjustmentId);
    if (!adj) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inventory adjustment not found.' });
    assertWarehouseScope(principal, adj.warehouseId);
    return adj;
  }

  async requestAdjustment(
    input: CreateInventoryAdjustmentInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InventoryAdjustment> {
    assertHasRole(principal, WH06_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    const assertAdjustmentMatchesInput = (existing: InventoryAdjustment): InventoryAdjustment => {
      const same =
        existing.clientId === input.clientId &&
        existing.productId === input.productId &&
        existing.locationId === input.locationId &&
        existing.stockState === input.stockState &&
        existing.direction === input.direction &&
        Number(existing.qtyBase) === Number(input.qtyBase) &&
        (existing.batchNumber ?? null) === (input.batchNumber ?? null) &&
        (existing.serialNumber ?? null) === (input.serialNumber ?? null) &&
        existing.reasonCode === input.reasonCode;
      if (!same) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Idempotency key already used with a different adjustment payload.',
        });
      }
      return existing;
    };

    try {
      return await withTransaction(pool, async (tx) => {
        if (input.idempotencyKey) {
          const existing = await this.opsRepo.findAdjustmentByIdempotency(tx, input.warehouseId, input.idempotencyKey);
          if (existing) return assertAdjustmentMatchesInput(existing);
        }

      const ctx = await this.opsRepo.getContext(tx, input.warehouseId, input.clientId, input.productId, input.locationId);
      if (!ctx) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse, client allocation, product, or location not found.' });
      }
      this.validateIdentityAndTracking(ctx, input);

      const created = await this.opsRepo.insertAdjustment(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        productId: input.productId,
        locationId: input.locationId,
        stockState: input.stockState,
        batchNumber: input.batchNumber ?? null,
        serialNumber: input.serialNumber ?? null,
        expiryDate: input.expiryDate ?? null,
        direction: input.direction,
        qtyBase: input.qtyBase,
        reasonCode: input.reasonCode,
        reasonNotes: input.reasonNotes,
        requestedBy: principal.userId,
        idempotencyKey: input.idempotencyKey ?? null,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'inventory_adjustment',
        entityId: created.id,
        warehouseId: created.warehouseId,
        action: 'request',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { direction: created.direction, qtyBase: created.qtyBase, reasonCode: created.reasonCode },
        reason: created.reasonNotes,
      });

      return created;
      });
    } catch (err) {
      if ((err as { code?: string })?.code === '23505' && input.idempotencyKey) {
        const existing = await this.opsRepo.findAdjustmentByIdempotency(pool, input.warehouseId, input.idempotencyKey);
        if (existing) return assertAdjustmentMatchesInput(existing);
      }
      throw err;
    }
  }

  async approveAdjustment(
    adjustmentId: string,
    input: AdjustmentDecisionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InventoryAdjustment> {
    assertHasRole(principal, WH06_MANAGE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const adj = await this.opsRepo.lockAdjustmentForUpdate(tx, adjustmentId);
      if (!adj) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inventory adjustment not found.' });
      assertWarehouseScope(principal, adj.warehouseId);

      if (adj.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Adjustment was modified concurrently.' });
      }
      if (adj.status !== 'pending_approval') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Adjustment is already ${adj.status}.` });
      }
      if (adj.requestedBy === principal.userId) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Self-approval of inventory adjustments is not permitted.' });
      }

      const ctx = await this.opsRepo.getContext(tx, adj.warehouseId, adj.clientId, adj.productId, adj.locationId);
      if (!ctx) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Referenced master data is no longer valid.' });

      await assertLocationsNotFrozenForCount(tx, adj.warehouseId, [adj.locationId]);

      const bal = await this.repo.upsertAndLockBalance(tx, {
        warehouseId: adj.warehouseId,
        clientId: adj.clientId,
        productId: adj.productId,
        locationId: adj.locationId,
        baseUom: ctx.base_uom,
        stockState: adj.stockState,
        batchNumber: adj.batchNumber,
        serialNumber: adj.serialNumber,
        expiryDate: adj.expiryDate,
        firstReceivedAt: new Date().toISOString(),
      });

      const delta = adj.direction === 'increase' ? adj.qtyBase : -adj.qtyBase;
      const newOnHand = roundQty(bal.onHandQtyBase + delta);
      if (newOnHand < bal.reservedQtyBase || newOnHand < 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Adjustment would result in negative or below-reserved inventory (${newOnHand}).`,
        });
      }

      const ledgerEntry = await this.repo.insertLedgerEntry(tx, {
        warehouseId: adj.warehouseId,
        clientId: adj.clientId,
        productId: adj.productId,
        locationId: adj.locationId,
        balanceId: bal.id,
        baseUom: ctx.base_uom,
        stockState: adj.stockState,
        batchNumber: adj.batchNumber,
        serialNumber: adj.serialNumber,
        expiryDate: adj.expiryDate,
        movementType: adj.direction === 'increase' ? 'adjustment_in' : 'adjustment_out',
        qtyDeltaBase: delta,
        balanceAfterBase: newOnHand,
        sourceModule: 'wh06',
        sourceEntityType: 'inventory_adjustment',
        sourceEntityId: adj.id,
        reasonCode: adj.reasonCode,
        reasonNotes: adj.reasonNotes,
        idempotencyKey: `wh06-adj-${adj.id}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
      });

      await this.repo.updateBalanceAfterMovement(tx, bal.id, newOnHand);
      const updated = await this.opsRepo.updateAdjustment(tx, adj.id, adj.version, {
        status: 'approved',
        approvedBy: principal.userId,
        approvedAt: new Date().toISOString(),
        ledgerEntryId: ledgerEntry.id,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'inventory_adjustment',
        entityId: adj.id,
        warehouseId: adj.warehouseId,
        action: 'approve',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'pending_approval' },
        newValue: { status: 'approved', ledgerEntryId: ledgerEntry.id, balanceAfterBase: newOnHand },
        reason: input.reason ?? adj.reasonNotes,
      });

      return updated!;
    });
  }

  async rejectAdjustment(
    adjustmentId: string,
    input: AdjustmentDecisionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<InventoryAdjustment> {
    assertHasRole(principal, WH06_MANAGE_ROLES);
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const adj = await this.opsRepo.lockAdjustmentForUpdate(tx, adjustmentId);
      if (!adj) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inventory adjustment not found.' });
      assertWarehouseScope(principal, adj.warehouseId);
      if (adj.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Adjustment was modified concurrently.' });
      }
      if (adj.status !== 'pending_approval') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Adjustment is already ${adj.status}.` });
      }
      const updated = await this.opsRepo.updateAdjustment(tx, adj.id, adj.version, {
        status: 'rejected',
        approvedBy: principal.userId,
        approvedAt: new Date().toISOString(),
        rejectionReason: input.reason ?? 'Rejected by controller',
      });
      await this.repo.insertAuditLog(tx, {
        entityType: 'inventory_adjustment',
        entityId: adj.id,
        warehouseId: adj.warehouseId,
        action: 'reject',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'pending_approval' },
        newValue: { status: 'rejected' },
        reason: input.reason ?? 'Rejected by controller',
      });
      return updated!;
    });
  }

  async listCycleCountSessions(
    query: CycleCountListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: CycleCountSession[]; totalItems: number }> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) return { items: [], totalItems: 0 };
    return this.opsRepo.listCycleCountSessions(pool, query, warehouseIds);
  }

  private redactBlindLines(
    detail: CycleCountSessionDetail,
    principal: RequestPrincipal,
  ): CycleCountSessionDetail {
    const canSeeSnapshot = principal.roles.some((r) =>
      (WH06_BLIND_OVERRIDE_ROLES as readonly string[]).includes(r),
    );
    const isCounter = detail.assignedTo === principal.userId;
    if (!detail.isBlind || (canSeeSnapshot && !isCounter) || detail.status === 'completed') {
      return detail;
    }
    return {
      ...detail,
      lines: detail.lines.map((l) => ({
        ...l,
        systemQtySnapshot: null,
        varianceQtyBase: null,
      })),
    };
  }

  async getCycleCountSessionDetail(
    sessionId: string,
    principal: RequestPrincipal,
  ): Promise<CycleCountSessionDetail> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    const detail = await this.opsRepo.getCycleCountSessionById(pool, sessionId);
    if (!detail) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cycle count session not found.' });
    assertWarehouseScope(principal, detail.warehouseId);
    return this.redactBlindLines(detail, principal);
  }

  async createCycleCountSession(
    input: CreateCycleCountSessionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<CycleCountSessionDetail> {
    assertHasRole(principal, WH06_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    const detail = await withTransaction(pool, async (tx) => {
      const session = await this.opsRepo.insertCycleCountSession(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId ?? null,
        scopeType: input.scopeType,
        isBlind: input.isBlind,
        assignedTo: input.assignedTo ?? null,
        createdBy: principal.userId,
      });

      const balances = await this.opsRepo.snapshotBalancesForCycleCount(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId ?? null,
        locationIds: input.locationIds,
        productIds: input.productIds,
      });

      const lines: CycleCountLine[] = [];
      for (const b of balances) {
        lines.push(
          await this.opsRepo.insertCycleCountLine(tx, {
            sessionId: session.id,
            warehouseId: input.warehouseId,
            clientId: b.client_id,
            productId: b.product_id,
            locationId: b.location_id,
            stockState: b.stock_state,
            batchNumber: b.batch_number,
            serialNumber: b.serial_number,
            expiryDate: b.expiry_date
              ? b.expiry_date instanceof Date
                ? b.expiry_date.toISOString().slice(0, 10)
                : String(b.expiry_date).slice(0, 10)
              : null,
            systemQtySnapshot:
              typeof b.on_hand_qty_base === 'string' ? parseFloat(b.on_hand_qty_base) : b.on_hand_qty_base,
          }),
        );
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'cycle_count_session',
        entityId: session.id,
        warehouseId: session.warehouseId,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { lineCount: lines.length, isBlind: session.isBlind, scopeType: session.scopeType },
        reason: null,
      });

      return { ...session, lines };
    });

    return this.redactBlindLines(detail, principal);
  }

  async startCycleCountSession(
    sessionId: string,
    input: CycleCountSessionActionInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<CycleCountSession> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const s = await this.opsRepo.lockCycleCountSessionForUpdate(tx, sessionId);
      if (!s) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cycle count session not found.' });
      assertWarehouseScope(principal, s.warehouseId);
      const isManager = principal.roles.some((r) => (WH06_MANAGE_ROLES as readonly string[]).includes(r));
      if (!isManager && s.assignedTo !== principal.userId) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Not authorized to start this cycle count.' });
      }
      if (s.version !== input.version) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Session modified concurrently.' });
      if (s.status !== 'draft') throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot start session in ${s.status} status.` });

      const updated = await this.opsRepo.updateCycleCountSession(tx, s.id, s.version, { status: 'in_progress' });
      await this.repo.insertAuditLog(tx, {
        entityType: 'cycle_count_session',
        entityId: s.id,
        warehouseId: s.warehouseId,
        action: 'start',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: 'draft' },
        newValue: { status: 'in_progress' },
        reason: null,
      });
      return updated!;
    });
  }

  async submitCycleCountLine(
    sessionId: string,
    lineId: string,
    input: SubmitCycleCountLineInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<CycleCountLine> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const s = await this.opsRepo.lockCycleCountSessionForUpdate(tx, sessionId);
      if (!s) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cycle count session not found.' });
      assertWarehouseScope(principal, s.warehouseId);
      const isManager = principal.roles.some((r) => (WH06_MANAGE_ROLES as readonly string[]).includes(r));
      if (!isManager && s.assignedTo !== principal.userId) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Not authorized to submit counts for this session.' });
      }
      if (s.status !== 'in_progress') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Session must be in_progress. Current: ${s.status}.` });
      }

      const line = await this.opsRepo.lockCycleCountLineForUpdate(tx, sessionId, lineId);
      if (!line) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cycle count line not found.' });
      if (line.lineStatus !== 'pending' && line.lineStatus !== 'recount_requested') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Line already in ${line.lineStatus} status.` });
      }

      const ctx = await this.opsRepo.getContext(tx, line.warehouseId, line.clientId, line.productId, line.locationId);
      if (ctx) {
        if (ctx.base_uom === 'unit' && !Number.isInteger(input.countedQtyBase)) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Base UOM "unit" requires integer quantities.',
          });
        }
        if (ctx.track_serial && input.countedQtyBase > 1) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Serial-tracked product cannot have countedQtyBase > 1.',
          });
        }
      }

      const isRecount = line.lineStatus === 'recount_requested';
      const variance = roundQty(input.countedQtyBase - (line.systemQtySnapshot ?? 0));
      const updatedLine = await this.opsRepo.updateCycleCountLine(tx, line.id, {
        ...(isRecount ? { recountQtyBase: input.countedQtyBase } : { countedQtyBase: input.countedQtyBase }),
        finalCountedQtyBase: input.countedQtyBase,
        varianceQtyBase: variance,
        lineStatus: 'counted',
        countedBy: principal.userId,
        countedAt: new Date().toISOString(),
      });

      const statuses = await this.opsRepo.listSessionLineStatuses(tx, sessionId);
      if (statuses.every((st) => st === 'counted' || st === 'approved' || st === 'rejected')) {
        await this.opsRepo.updateCycleCountSession(tx, s.id, s.version, { status: 'pending_review' });
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'cycle_count_session',
        entityId: s.id,
        warehouseId: s.warehouseId,
        action: isRecount ? 'recount_line' : 'count_line',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { lineId: line.id, lineStatus: line.lineStatus },
        newValue: { lineId: line.id, countedQtyBase: input.countedQtyBase },
        reason: null,
      });

      return s.isBlind && s.assignedTo === principal.userId
        ? { ...updatedLine, systemQtySnapshot: null, varianceQtyBase: null }
        : updatedLine;
    });
  }

  async requestCycleCountRecount(
    sessionId: string,
    lineId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<CycleCountLine> {
    assertHasRole(principal, WH06_MANAGE_ROLES);
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const s = await this.opsRepo.lockCycleCountSessionForUpdate(tx, sessionId);
      if (!s) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cycle count session not found.' });
      assertWarehouseScope(principal, s.warehouseId);
      const line = await this.opsRepo.lockCycleCountLineForUpdate(tx, sessionId, lineId);
      if (!line) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cycle count line not found.' });
      if (line.lineStatus !== 'counted') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Only counted lines can be sent for recount.' });
      }
      const updated = await this.opsRepo.updateCycleCountLine(tx, line.id, { lineStatus: 'recount_requested' });
      if (s.status === 'pending_review') {
        await this.opsRepo.updateCycleCountSession(tx, s.id, s.version, { status: 'in_progress' });
      }
      await this.repo.insertAuditLog(tx, {
        entityType: 'cycle_count_session',
        entityId: s.id,
        warehouseId: s.warehouseId,
        action: 'request_recount',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { lineId: line.id, lineStatus: 'counted' },
        newValue: { lineId: line.id, lineStatus: 'recount_requested' },
        reason: null,
      });
      return updated;
    });
  }

  async approveCycleCountLine(
    sessionId: string,
    lineId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<CycleCountLine> {
    assertHasRole(principal, WH06_MANAGE_ROLES);
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const s = await this.opsRepo.lockCycleCountSessionForUpdate(tx, sessionId);
      if (!s) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cycle count session not found.' });
      assertWarehouseScope(principal, s.warehouseId);
      const line = await this.opsRepo.lockCycleCountLineForUpdate(tx, sessionId, lineId);
      if (!line) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cycle count line not found.' });
      if (line.lineStatus !== 'counted') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Line is already ${line.lineStatus}.` });
      }
      if (line.countedBy === principal.userId) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Non-self approval required for cycle count variance.' });
      }

      const countedQty = line.finalCountedQtyBase ?? line.countedQtyBase ?? 0;
      let adjustmentId: string | null = null;
      const now = new Date().toISOString();

      const ctx = await this.opsRepo.getContext(tx, line.warehouseId, line.clientId, line.productId, line.locationId);
      if (!ctx) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Referenced master data inactive.' });
      const bal = await this.repo.upsertAndLockBalance(tx, {
        warehouseId: line.warehouseId,
        clientId: line.clientId,
        productId: line.productId,
        locationId: line.locationId,
        baseUom: ctx.base_uom,
        stockState: line.stockState,
        batchNumber: line.batchNumber,
        serialNumber: line.serialNumber,
        expiryDate: line.expiryDate,
        firstReceivedAt: now,
      });
      const variance = roundQty(countedQty - bal.onHandQtyBase);

      if (Math.abs(variance) > 0.0001) {
        const newOnHand = roundQty(countedQty);
        if (newOnHand < bal.reservedQtyBase || newOnHand < 0) {
          throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Cycle count variance would result in negative inventory.' });
        }
        const ledgerEntry = await this.repo.insertLedgerEntry(tx, {
          warehouseId: line.warehouseId,
          clientId: line.clientId,
          productId: line.productId,
          locationId: line.locationId,
          balanceId: bal.id,
          baseUom: ctx.base_uom,
          stockState: line.stockState,
          batchNumber: line.batchNumber,
          serialNumber: line.serialNumber,
          expiryDate: line.expiryDate,
          movementType: variance > 0 ? 'cycle_count_variance_in' : 'cycle_count_variance_out',
          qtyDeltaBase: variance,
          balanceAfterBase: newOnHand,
          sourceModule: 'wh06',
          sourceEntityType: 'cycle_count_line',
          sourceEntityId: line.id,
          reasonCode: 'CYCLE_COUNT_VARIANCE',
          reasonNotes: `Approved cycle count ${s.countNumber}`,
          idempotencyKey: `wh06-cc-${line.id}`,
          actorId: actor.actorId,
          actorRole: actor.actorRole,
        });
        await this.repo.updateBalanceAfterMovement(tx, bal.id, newOnHand);
        const adj = await this.opsRepo.insertAdjustment(tx, {
          warehouseId: line.warehouseId,
          clientId: line.clientId,
          productId: line.productId,
          locationId: line.locationId,
          stockState: line.stockState,
          batchNumber: line.batchNumber,
          serialNumber: line.serialNumber,
          expiryDate: line.expiryDate,
          direction: variance > 0 ? 'increase' : 'decrease',
          qtyBase: Math.abs(variance),
          reasonCode: 'CYCLE_COUNT_VARIANCE',
          reasonNotes: `Approved variance from cycle count ${s.countNumber}`,
          sourceCycleCountLineId: line.id,
          status: 'approved',
          ledgerEntryId: ledgerEntry.id,
          requestedBy: line.countedBy ?? s.createdBy,
          approvedBy: principal.userId,
          approvedAt: now,
          idempotencyKey: `wh06-cc-adj-${line.id}`,
        });
        adjustmentId = adj.id;
      }

      const updatedLine = await this.opsRepo.updateCycleCountLine(tx, line.id, {
        lineStatus: 'approved',
        varianceQtyBase: variance,
        adjustmentId,
        reviewedBy: principal.userId,
        reviewedAt: now,
      });

      const statuses = await this.opsRepo.listSessionLineStatuses(tx, sessionId);
      if (statuses.every((st) => st === 'approved' || st === 'rejected')) {
        await this.opsRepo.updateCycleCountSession(tx, s.id, s.version, {
          status: 'completed',
          approvedBy: principal.userId,
          approvedAt: now,
        });
      }

      await this.repo.insertAuditLog(tx, {
        entityType: 'cycle_count_session',
        entityId: s.id,
        warehouseId: s.warehouseId,
        action: 'approve_line',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { lineId: line.id, lineStatus: 'counted' },
        newValue: { lineId: line.id, lineStatus: 'approved', varianceQtyBase: variance, adjustmentId },
        reason: null,
      });

      return updatedLine;
    });
  }

  async listReconciliations(
    query: ReconciliationListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: Wh06Reconciliation[]; totalItems: number }> {
    assertHasRole(principal, WH06_READ_ROLES);
    const pool = this.requirePool();
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    if (warehouseIds !== undefined && warehouseIds.length === 0) return { items: [], totalItems: 0 };
    return this.opsRepo.listReconciliations(pool, query, warehouseIds);
  }

  async reconcileWh05Exception(
    input: CreateWh06ReconciliationInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<Wh06Reconciliation> {
    assertHasRole(principal, WH06_MANAGE_ROLES);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const exc = await this.opsRepo.lockExceptionForReconciliation(tx, input.putawayExceptionId);
      if (!exc) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'WH-05 putaway exception not found.' });
      assertWarehouseScope(principal, exc.warehouse_id);

      if (exc.resolution_status !== 'escalated_to_wh06') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Exception must be in escalated_to_wh06 status. Current: ${exc.resolution_status}.`,
        });
      }

      const existing = await this.opsRepo.findPostedReconciliationByException(tx, exc.id);
      if (existing) {
        if (input.idempotencyKey) return existing;
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'WH-05 exception has already been reconciled.' });
      }

      const affectedQty =
        typeof exc.affected_qty_base === 'string' ? parseFloat(exc.affected_qty_base) : exc.affected_qty_base;
      const targetLocationId = exc.quarantine_location_id ?? exc.source_location_id;
      const stockState: StockState = input.reconciliationType === 'damaged_writeoff' ? 'damaged' : 'blocked';

      // Ensure balance row exists & record paired reconciliation entries without mutating terminal putaway_tasks
      const bal = await this.repo.upsertAndLockBalance(tx, {
        warehouseId: exc.warehouse_id,
        clientId: exc.client_id,
        productId: exc.product_id,
        locationId: targetLocationId,
        baseUom: exc.base_uom,
        stockState,
        batchNumber: null,
        serialNumber: null,
        expiryDate: null,
        firstReceivedAt: new Date().toISOString(),
      });

      const inAfter = roundQty(bal.onHandQtyBase + affectedQty);
      await this.repo.insertLedgerEntry(tx, {
        warehouseId: exc.warehouse_id,
        clientId: exc.client_id,
        productId: exc.product_id,
        locationId: targetLocationId,
        balanceId: bal.id,
        baseUom: exc.base_uom,
        stockState,
        batchNumber: null,
        serialNumber: null,
        expiryDate: null,
        movementType: 'reconciliation_adjustment',
        qtyDeltaBase: affectedQty,
        balanceAfterBase: inAfter,
        sourceModule: 'wh05',
        sourceEntityType: 'putaway_exception',
        sourceEntityId: exc.id,
        reasonCode: 'WH05_RECONCILE_IN',
        reasonNotes: input.resolutionNotes,
        idempotencyKey: `wh06-recon-${exc.id}-in`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
      });

      const writeOffEntry = await this.repo.insertLedgerEntry(tx, {
        warehouseId: exc.warehouse_id,
        clientId: exc.client_id,
        productId: exc.product_id,
        locationId: targetLocationId,
        balanceId: bal.id,
        baseUom: exc.base_uom,
        stockState,
        batchNumber: null,
        serialNumber: null,
        expiryDate: null,
        movementType: 'reconciliation_adjustment',
        qtyDeltaBase: -affectedQty,
        balanceAfterBase: bal.onHandQtyBase,
        sourceModule: 'wh05',
        sourceEntityType: 'putaway_exception',
        sourceEntityId: exc.id,
        reasonCode: 'WH05_RECONCILE_WRITEOFF',
        reasonNotes: input.resolutionNotes,
        idempotencyKey: `wh06-recon-${exc.id}-out`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
      });

      const recon = await this.opsRepo.insertReconciliation(tx, {
        warehouseId: exc.warehouse_id,
        putawayTaskId: exc.task_id,
        putawayExceptionId: exc.id,
        receiptLineId: exc.receipt_line_id,
        reconciliationType: input.reconciliationType,
        affectedQtyBase: affectedQty,
        ledgerEntryId: writeOffEntry.id,
        resolutionNotes: input.resolutionNotes,
        idempotencyKey: input.idempotencyKey ?? null,
        reconciledBy: principal.userId,
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'wh06_reconciliation',
        entityId: recon.id,
        warehouseId: exc.warehouse_id,
        action: 'reconcile_wh05_exception',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          putawayExceptionId: exc.id,
          putawayTaskId: exc.task_id,
          affectedQtyBase: affectedQty,
          ledgerEntryId: writeOffEntry.id,
        },
        reason: input.resolutionNotes,
      });

      return recon;
    });
  }
}
