import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { ProductBaseUomSchema } from '../wh03/product.contract.js';
import { Wh06PostingStatusSchema } from '../wh05/putaway.contract.js';

export const StockStateSchema = z.enum(['available', 'quarantined', 'blocked', 'damaged']);
export type StockState = z.infer<typeof StockStateSchema>;

export const InventoryMovementTypeSchema = z.enum([
  'putaway_receipt',
  'state_transfer_out',
  'state_transfer_in',
  'adjustment_in',
  'adjustment_out',
  'cycle_count_variance_in',
  'cycle_count_variance_out',
  'reconciliation_adjustment',
  'reversal',
  'internal_transfer_out',
  'internal_transfer_in',
  'replenishment_out',
  'replenishment_in',
  'pick_out',
  'return_receipt',
  'return_rtv_out',
  'return_scrap_out',
]);
export type InventoryMovementType = z.infer<typeof InventoryMovementTypeSchema>;

export const InventoryBalanceSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  clientName: z.string().optional(),
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  locationId: UuidSchema,
  locationCode: z.string().optional(),
  baseUom: ProductBaseUomSchema,
  stockState: StockStateSchema,
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  onHandQtyBase: z.number().min(0),
  reservedQtyBase: z.number().min(0),
  availableQtyBase: z.number().min(0),
  firstReceivedAt: IsoTimestampSchema.nullable(),
  lastMovementAt: IsoTimestampSchema,
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type InventoryBalance = z.infer<typeof InventoryBalanceSchema>;

export const InventoryLedgerEntrySchema = z.object({
  id: UuidSchema,
  entryNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  locationId: UuidSchema,
  locationCode: z.string().optional(),
  balanceId: UuidSchema,
  baseUom: ProductBaseUomSchema,
  stockState: StockStateSchema,
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  movementType: InventoryMovementTypeSchema,
  qtyDeltaBase: z.number().refine((v) => v !== 0, 'qtyDeltaBase must be non-zero'),
  balanceAfterBase: z.number().min(0),
  sourceModule: z.string(),
  sourceEntityType: z.string(),
  sourceEntityId: UuidSchema,
  reversesEntryId: UuidSchema.nullable(),
  transferGroupId: UuidSchema.nullable(),
  reasonCode: z.string().nullable(),
  reasonNotes: z.string().nullable(),
  actorId: UuidSchema,
  actorRole: z.string(),
  createdAt: IsoTimestampSchema,
});
export type InventoryLedgerEntry = z.infer<typeof InventoryLedgerEntrySchema>;

export const PendingPutawayPlacementSchema = z.object({
  placementId: UuidSchema,
  taskId: UuidSchema,
  taskNumber: z.string(),
  receiptLineId: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string(),
  actualLocationId: UuidSchema,
  locationCode: z.string(),
  placedBaseQty: z.number().positive(),
  wh06PostingStatus: Wh06PostingStatusSchema,
  placedAt: IsoTimestampSchema,
});
export type PendingPutawayPlacement = z.infer<typeof PendingPutawayPlacementSchema>;

export const PostingFailureSchema = z.object({
  id: UuidSchema,
  placementId: UuidSchema,
  warehouseId: UuidSchema,
  attemptCount: z.number().int().positive(),
  lastError: z.string(),
  status: z.enum(['pending_retry', 'resolved']),
  lastAttemptAt: IsoTimestampSchema,
  resolvedAt: IsoTimestampSchema.nullable(),
});
export type PostingFailure = z.infer<typeof PostingFailureSchema>;

export const PostPutawayPlacementResultSchema = z.object({
  placementId: UuidSchema,
  wh06PostingStatus: Wh06PostingStatusSchema,
  wh06PostedAt: IsoTimestampSchema,
  wh06LedgerRefId: UuidSchema,
  ledgerEntriesCreated: z.number().int().min(0),
  idempotentReplay: z.boolean(),
});
export type PostPutawayPlacementResult = z.infer<typeof PostPutawayPlacementResultSchema>;

export const RecoverPendingPostingsInputSchema = z.object({
  warehouseId: UuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type RecoverPendingPostingsInput = z.infer<typeof RecoverPendingPostingsInputSchema>;

export const RecoverPendingPostingsResultSchema = z.object({
  attempted: z.number().int().min(0),
  posted: z.number().int().min(0),
  failed: z.number().int().min(0),
  postedPlacementIds: z.array(UuidSchema),
  failures: z.array(
    z.object({
      placementId: UuidSchema,
      error: z.string(),
    }),
  ),
});
export type RecoverPendingPostingsResult = z.infer<typeof RecoverPendingPostingsResultSchema>;

export const CreateInventoryAdjustmentSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  locationId: UuidSchema,
  stockState: StockStateSchema,
  batchNumber: z.string().trim().max(100).nullable().optional(),
  serialNumber: z.string().trim().max(128).nullable().optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  direction: z.enum(['increase', 'decrease']),
  qtyBase: z.coerce.number().positive(),
  reasonCode: z.string().trim().min(2).max(48),
  reasonNotes: z.string().trim().min(5).max(500),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});
export type CreateInventoryAdjustmentInput = z.infer<typeof CreateInventoryAdjustmentSchema>;

export const InventoryBalanceListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  productId: UuidSchema.optional(),
  locationId: UuidSchema.optional(),
  stockState: StockStateSchema.optional(),
  batchNumber: z.string().trim().min(1).max(100).optional(),
  serialNumber: z.string().trim().min(1).max(128).optional(),
  positiveOnly: z.coerce.boolean().optional(),
});
export type InventoryBalanceListQuery = z.infer<typeof InventoryBalanceListQuerySchema>;

export const InventoryLedgerListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  productId: UuidSchema.optional(),
  locationId: UuidSchema.optional(),
  stockState: StockStateSchema.optional(),
  movementType: InventoryMovementTypeSchema.optional(),
  sourceEntityId: UuidSchema.optional(),
});
export type InventoryLedgerListQuery = z.infer<typeof InventoryLedgerListQuerySchema>;

export const PendingPostingListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
});
export type PendingPostingListQuery = z.infer<typeof PendingPostingListQuerySchema>;

export const GlobalAvailabilityQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  productId: UuidSchema.optional(),
  locationId: UuidSchema.optional(),
  onlyDiscrepancies: z.coerce.boolean().optional(),
});
export type GlobalAvailabilityQuery = z.infer<typeof GlobalAvailabilityQuerySchema>;

export const GlobalAvailabilityItemSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string(),
  productName: z.string(),
  baseUom: z.string(),
  onHandQtyBase: z.number(),
  availableQtyBase: z.number(),
  reservedQtyBase: z.number(),
  blockedQtyBase: z.number(),
  damagedQtyBase: z.number(),
  expiredQtyBase: z.number(),
  qcQtyBase: z.number(),
  pickedQtyBase: z.number(),
  stagedQtyBase: z.number(),
  ledgerOnHandQtyBase: z.number(),
  ledgerVarianceBase: z.number(),
  isLedgerReconciled: z.boolean(),
});
export type GlobalAvailabilityItem = z.infer<typeof GlobalAvailabilityItemSchema>;

export const GlobalAvailabilityListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(GlobalAvailabilityItemSchema),
);

export const InventoryBalanceListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(InventoryBalanceSchema),
);
export const InventoryLedgerListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(InventoryLedgerEntrySchema),
);
export const PendingPutawayListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(PendingPutawayPlacementSchema),
);
export const PostingFailureListResponseSchema = createApiSuccessSchema(
  z.object({ items: z.array(PostingFailureSchema) }),
);
export const PostPutawayPlacementResponseSchema = createApiSuccessSchema(
  PostPutawayPlacementResultSchema,
);
export const RecoverPendingPostingsResponseSchema = createApiSuccessSchema(
  RecoverPendingPostingsResultSchema,
);

export const WH06_BLIND_OVERRIDE_ROLES = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
] as const;

export const StateTransitionInputSchema = z
  .object({
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    productId: UuidSchema,
    locationId: UuidSchema,
    fromState: StockStateSchema,
    toState: StockStateSchema,
    batchNumber: z.string().trim().max(100).nullable().optional(),
    serialNumber: z.string().trim().max(128).nullable().optional(),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    qtyBase: z.coerce.number().positive(),
    reasonCode: z.string().trim().min(2).max(48),
    reasonNotes: z.string().trim().min(5).max(500),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .refine((v) => v.fromState !== v.toState, {
    message: 'fromState and toState must be different.',
    path: ['toState'],
  });
export type StateTransitionInput = z.infer<typeof StateTransitionInputSchema>;

export const StateTransitionResultSchema = z.object({
  transferGroupId: UuidSchema,
  outLedgerEntryId: UuidSchema,
  inLedgerEntryId: UuidSchema,
  fromState: StockStateSchema,
  toState: StockStateSchema,
  qtyBase: z.number().positive(),
  idempotentReplay: z.boolean(),
});
export type StateTransitionResult = z.infer<typeof StateTransitionResultSchema>;

export const AdjustmentStatusSchema = z.enum([
  'pending_approval',
  'approved',
  'rejected',
  'cancelled',
]);
export type AdjustmentStatus = z.infer<typeof AdjustmentStatusSchema>;

export const InventoryAdjustmentSchema = z.object({
  id: UuidSchema,
  adjustmentNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  locationId: UuidSchema,
  stockState: StockStateSchema,
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  direction: z.enum(['increase', 'decrease']),
  qtyBase: z.number().positive(),
  reasonCode: z.string(),
  reasonNotes: z.string(),
  sourceCycleCountLineId: UuidSchema.nullable(),
  sourcePutawayExceptionId: UuidSchema.nullable(),
  status: AdjustmentStatusSchema,
  ledgerEntryId: UuidSchema.nullable(),
  requestedBy: UuidSchema,
  requestedAt: IsoTimestampSchema,
  approvedBy: UuidSchema.nullable(),
  approvedAt: IsoTimestampSchema.nullable(),
  rejectionReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type InventoryAdjustment = z.infer<typeof InventoryAdjustmentSchema>;

export const AdjustmentDecisionInputSchema = z.object({
  version: z.coerce.number().int().positive(),
  reason: z.string().trim().min(5).max(500).optional(),
});
export type AdjustmentDecisionInput = z.infer<typeof AdjustmentDecisionInputSchema>;

export const AdjustmentListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  status: AdjustmentStatusSchema.optional(),
});
export type AdjustmentListQuery = z.infer<typeof AdjustmentListQuerySchema>;

export const CycleCountStatusSchema = z.enum([
  'draft',
  'in_progress',
  'pending_review',
  'completed',
  'cancelled',
]);
export type CycleCountStatus = z.infer<typeof CycleCountStatusSchema>;

export const CycleCountLineStatusSchema = z.enum([
  'pending',
  'counted',
  'recount_requested',
  'approved',
  'rejected',
]);
export type CycleCountLineStatus = z.infer<typeof CycleCountLineStatusSchema>;

export const CreateCycleCountSessionSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable().optional(),
  scopeType: z.enum(['location', 'product', 'mixed']),
  isBlind: z.boolean().default(true),
  assignedTo: UuidSchema.nullable().optional(),
  locationIds: z.array(UuidSchema).optional(),
  productIds: z.array(UuidSchema).optional(),
});
export type CreateCycleCountSessionInput = z.infer<typeof CreateCycleCountSessionSchema>;

export const SubmitCycleCountLineSchema = z.object({
  countedQtyBase: z.coerce.number().min(0),
});
export type SubmitCycleCountLineInput = z.infer<typeof SubmitCycleCountLineSchema>;

export const CycleCountSessionActionSchema = z.object({
  version: z.coerce.number().int().positive(),
  reason: z.string().trim().min(5).max(500).optional(),
});
export type CycleCountSessionActionInput = z.infer<typeof CycleCountSessionActionSchema>;

export const CycleCountLineSchema = z.object({
  id: UuidSchema,
  sessionId: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  locationId: UuidSchema,
  stockState: StockStateSchema,
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  systemQtySnapshot: z.number().min(0).nullable(),
  countedQtyBase: z.number().min(0).nullable(),
  recountQtyBase: z.number().min(0).nullable(),
  finalCountedQtyBase: z.number().min(0).nullable(),
  varianceQtyBase: z.number().nullable(),
  lineStatus: CycleCountLineStatusSchema,
  adjustmentId: UuidSchema.nullable(),
  countedBy: UuidSchema.nullable(),
  countedAt: IsoTimestampSchema.nullable(),
  reviewedBy: UuidSchema.nullable(),
  reviewedAt: IsoTimestampSchema.nullable(),
});
export type CycleCountLine = z.infer<typeof CycleCountLineSchema>;

export const CycleCountSessionSchema = z.object({
  id: UuidSchema,
  countNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable(),
  scopeType: z.enum(['location', 'product', 'mixed']),
  isBlind: z.boolean(),
  status: CycleCountStatusSchema,
  assignedTo: UuidSchema.nullable(),
  createdBy: UuidSchema,
  approvedBy: UuidSchema.nullable(),
  approvedAt: IsoTimestampSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type CycleCountSession = z.infer<typeof CycleCountSessionSchema>;

export const CycleCountSessionDetailSchema = CycleCountSessionSchema.extend({
  lines: z.array(CycleCountLineSchema),
});
export type CycleCountSessionDetail = z.infer<typeof CycleCountSessionDetailSchema>;

export const CycleCountListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  status: CycleCountStatusSchema.optional(),
});
export type CycleCountListQuery = z.infer<typeof CycleCountListQuerySchema>;

export const ReconciliationTypeSchema = z.enum([
  'shortfall_writeoff',
  'damaged_writeoff',
  'placement_recovery',
  'manual_reconciliation',
]);
export type ReconciliationType = z.infer<typeof ReconciliationTypeSchema>;

export const CreateWh06ReconciliationSchema = z.object({
  putawayExceptionId: UuidSchema,
  reconciliationType: ReconciliationTypeSchema.default('shortfall_writeoff'),
  resolutionNotes: z.string().trim().min(5).max(500),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});
export type CreateWh06ReconciliationInput = z.infer<typeof CreateWh06ReconciliationSchema>;

export const Wh06ReconciliationSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  putawayTaskId: UuidSchema.nullable(),
  putawayExceptionId: UuidSchema.nullable(),
  putawayPlacementId: UuidSchema.nullable(),
  receiptLineId: UuidSchema.nullable(),
  reconciliationType: ReconciliationTypeSchema,
  status: z.enum(['pending', 'posted', 'failed']),
  affectedQtyBase: z.number().positive(),
  ledgerEntryId: UuidSchema.nullable(),
  resolutionNotes: z.string(),
  reconciledBy: UuidSchema,
  reconciledAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
});
export type Wh06Reconciliation = z.infer<typeof Wh06ReconciliationSchema>;

export const ReconciliationListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  status: z.enum(['pending', 'posted', 'failed']).optional(),
});
export type ReconciliationListQuery = z.infer<typeof ReconciliationListQuerySchema>;

export const StateTransitionResponseSchema = createApiSuccessSchema(StateTransitionResultSchema);
export const InventoryAdjustmentResponseSchema = createApiSuccessSchema(InventoryAdjustmentSchema);
export const InventoryAdjustmentListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(InventoryAdjustmentSchema),
);
export const CycleCountSessionResponseSchema = createApiSuccessSchema(CycleCountSessionSchema);
export const CycleCountSessionDetailResponseSchema = createApiSuccessSchema(
  CycleCountSessionDetailSchema,
);
export const CycleCountSessionListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(CycleCountSessionSchema),
);
export const CycleCountLineResponseSchema = createApiSuccessSchema(CycleCountLineSchema);
export const Wh06ReconciliationResponseSchema = createApiSuccessSchema(Wh06ReconciliationSchema);
export const Wh06ReconciliationListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(Wh06ReconciliationSchema),
);
