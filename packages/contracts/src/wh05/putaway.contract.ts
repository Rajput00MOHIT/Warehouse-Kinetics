import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { ProductBaseUomSchema, ProductUomCodeSchema } from '../wh03/product.contract.js';

export const PutawayTaskStatusSchema = z.enum([
  'pending',
  'assigned',
  'in_progress',
  'exception_hold',
  'completed',
  'cancelled',
]);
export type PutawayTaskStatus = z.infer<typeof PutawayTaskStatusSchema>;

export const PutawayPrioritySchema = z.enum(['normal', 'high', 'urgent']);
export type PutawayPriority = z.infer<typeof PutawayPrioritySchema>;

export const PutawayExceptionTypeSchema = z.enum([
  'shortfall',
  'damaged_in_staging',
  'tracking_mismatch',
  'destination_blocked',
]);
export type PutawayExceptionType = z.infer<typeof PutawayExceptionTypeSchema>;

export const PutawayExceptionResolutionStatusSchema = z.enum([
  'pending',
  'reopened',
  'quarantined',
  'escalated_to_wh06',
  'rejected',
]);
export type PutawayExceptionResolutionStatus = z.infer<typeof PutawayExceptionResolutionStatusSchema>;

export const Wh06PostingStatusSchema = z.enum(['pending', 'posted']);
export type Wh06PostingStatus = z.infer<typeof Wh06PostingStatusSchema>;

export const MaterializePutawayTaskSchema = z.object({
  receiptLineId: UuidSchema,
  plannedLocationId: UuidSchema.nullable().optional(),
  priority: PutawayPrioritySchema.default('normal'),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});
export type MaterializePutawayTaskInput = z.infer<typeof MaterializePutawayTaskSchema>;

export const AssignPutawayTaskSchema = z.object({
  assignedTo: UuidSchema.nullable(),
  plannedLocationId: UuidSchema.nullable().optional(),
  priority: PutawayPrioritySchema.optional(),
  version: z.coerce.number().int().positive(),
});
export type AssignPutawayTaskInput = z.infer<typeof AssignPutawayTaskSchema>;

export const ClaimPutawayTaskSchema = z.object({
  version: z.coerce.number().int().positive(),
});
export type ClaimPutawayTaskInput = z.infer<typeof ClaimPutawayTaskSchema>;

export const StartPutawayTaskSchema = z.object({
  version: z.coerce.number().int().positive(),
});
export type StartPutawayTaskInput = z.infer<typeof StartPutawayTaskSchema>;

export const CancelPutawayTaskSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  version: z.coerce.number().int().positive(),
});
export type CancelPutawayTaskInput = z.infer<typeof CancelPutawayTaskSchema>;

export const PutawayTrackingEntryInputSchema = z.object({
  sourceTrackingId: UuidSchema.nullable().optional(),
  batchNumber: z.string().trim().max(100).nullable().optional(),
  serialNumber: z.string().trim().max(128).nullable().optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  qtyBase: z.coerce.number().positive(),
});
export type PutawayTrackingEntryInput = z.infer<typeof PutawayTrackingEntryInputSchema>;

export const RecordPutawayPlacementSchema = z.object({
  actualLocationId: UuidSchema,
  placedUomCode: ProductUomCodeSchema,
  placedQty: z.coerce.number().positive(),
  confirmAdvisoryCapacity: z.boolean().default(false),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  expectedTaskVersion: z.coerce.number().int().positive(),
  tracking: z.array(PutawayTrackingEntryInputSchema).optional(),
});
export type RecordPutawayPlacementInput = z.infer<typeof RecordPutawayPlacementSchema>;

export const ReportPutawayExceptionSchema = z.object({
  exceptionType: PutawayExceptionTypeSchema,
  affectedQtyBase: z.coerce.number().positive(),
  quarantineLocationId: UuidSchema.nullable().optional(),
  reason: z.string().trim().min(5).max(500),
  expectedTaskVersion: z.coerce.number().int().positive(),
});
export type ReportPutawayExceptionInput = z.infer<typeof ReportPutawayExceptionSchema>;

export const ResolvePutawayExceptionSchema = z.object({
  resolutionStatus: z.enum(['reopened', 'quarantined', 'escalated_to_wh06', 'rejected']),
  resolutionNotes: z.string().trim().min(5).max(500),
  quarantineLocationId: UuidSchema.nullable().optional(),
});
export type ResolvePutawayExceptionInput = z.infer<typeof ResolvePutawayExceptionSchema>;

export const PutawayPlacementTrackingSchema = z.object({
  id: UuidSchema,
  placementId: UuidSchema,
  sourceTrackingId: UuidSchema.nullable(),
  productId: UuidSchema,
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  qtyBase: z.number().positive(),
});
export type PutawayPlacementTracking = z.infer<typeof PutawayPlacementTrackingSchema>;

export const PutawayPlacementSchema = z.object({
  id: UuidSchema,
  taskId: UuidSchema,
  receiptLineId: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  sourceLocationId: UuidSchema,
  plannedLocationId: UuidSchema.nullable(),
  actualLocationId: UuidSchema,
  placedUomCode: ProductUomCodeSchema,
  uomMultiplierSnapshot: z.number().positive(),
  placedQty: z.number().positive(),
  placedBaseQty: z.number().positive(),
  capacityOverrideAdvisory: z.boolean(),
  wh06PostingStatus: Wh06PostingStatusSchema,
  wh06PostedAt: IsoTimestampSchema.nullable(),
  wh06LedgerRefId: UuidSchema.nullable(),
  placedBy: UuidSchema,
  placedAt: IsoTimestampSchema,
  tracking: z.array(PutawayPlacementTrackingSchema).optional(),
});
export type PutawayPlacement = z.infer<typeof PutawayPlacementSchema>;

export const PutawayExceptionSchema = z.object({
  id: UuidSchema,
  taskId: UuidSchema,
  warehouseId: UuidSchema,
  exceptionType: PutawayExceptionTypeSchema,
  affectedQtyBase: z.number().positive(),
  quarantineLocationId: UuidSchema.nullable(),
  reason: z.string(),
  resolutionStatus: PutawayExceptionResolutionStatusSchema,
  wh06ReconciliationRefId: UuidSchema.nullable(),
  reportedBy: UuidSchema,
  resolvedBy: UuidSchema.nullable(),
  resolvedAt: IsoTimestampSchema.nullable(),
  resolutionNotes: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type PutawayException = z.infer<typeof PutawayExceptionSchema>;

export const PutawayTaskSchema = z.object({
  id: UuidSchema,
  taskNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  receiptId: UuidSchema,
  receiptLineId: UuidSchema,
  grnNumber: z.string().optional(),
  productId: UuidSchema.optional(),
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  baseUom: ProductBaseUomSchema.optional(),
  sourceLocationId: UuidSchema,
  sourceLocationCode: z.string().optional(),
  plannedLocationId: UuidSchema.nullable(),
  plannedLocationCode: z.string().nullable().optional(),
  status: PutawayTaskStatusSchema,
  priority: PutawayPrioritySchema,
  targetQtyBase: z.number().positive(),
  placedQtyBase: z.number().min(0),
  adjustmentPendingQtyBase: z.number().min(0),
  reconciledQtyBase: z.number().min(0),
  outstandingQtyBase: z.number().min(0),
  wh06ReconciliationRefId: UuidSchema.nullable(),
  assignedTo: UuidSchema.nullable(),
  assignedToName: z.string().nullable().optional(),
  assignedAt: IsoTimestampSchema.nullable(),
  startedAt: IsoTimestampSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
  cancelledAt: IsoTimestampSchema.nullable(),
  cancelledBy: UuidSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type PutawayTask = z.infer<typeof PutawayTaskSchema>;

export const PutawayTaskDetailSchema = PutawayTaskSchema.extend({
  placements: z.array(PutawayPlacementSchema),
  exceptions: z.array(PutawayExceptionSchema),
});
export type PutawayTaskDetail = z.infer<typeof PutawayTaskDetailSchema>;

export const AwaitingPutawayLineSchema = z.object({
  receiptLineId: UuidSchema,
  receiptId: UuidSchema,
  grnNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  warehouseName: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  clientName: z.string().optional(),
  productId: UuidSchema,
  skuCode: z.string(),
  productName: z.string(),
  baseUom: ProductBaseUomSchema,
  trackBatch: z.boolean().optional(),
  trackSerial: z.boolean().optional(),
  trackExpiry: z.boolean().optional(),
  sourceLocationId: UuidSchema,
  sourceLocationCode: z.string().optional(),
  acceptedBaseQty: z.number().positive(),
  allocatedTaskQtyBase: z.number().min(0),
  remainingUnassignedBaseQty: z.number().min(0),
  completedAt: IsoTimestampSchema,
});
export type AwaitingPutawayLine = z.infer<typeof AwaitingPutawayLineSchema>;

export const PutawayOperatorSchema = z.object({
  id: UuidSchema,
  fullName: z.string(),
  roles: z.array(z.string()),
});
export type PutawayOperator = z.infer<typeof PutawayOperatorSchema>;

export const PutawayOperatorQuerySchema = z.object({
  warehouseId: UuidSchema,
});
export type PutawayOperatorQuery = z.infer<typeof PutawayOperatorQuerySchema>;

export const PutawayOperatorListResponseSchema = createApiSuccessSchema(
  z.object({
    items: z.array(PutawayOperatorSchema),
  }),
);

export const PutawayTaskListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  status: PutawayTaskStatusSchema.optional(),
  priority: PutawayPrioritySchema.optional(),
  assignedTo: UuidSchema.optional(),
});
export type PutawayTaskListQuery = z.infer<typeof PutawayTaskListQuerySchema>;

export const AwaitingPutawayListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
});
export type AwaitingPutawayListQuery = z.infer<typeof AwaitingPutawayListQuerySchema>;

export const PutawayTaskResponseSchema = createApiSuccessSchema(PutawayTaskSchema);
export const PutawayTaskDetailResponseSchema = createApiSuccessSchema(PutawayTaskDetailSchema);
export const PutawayTaskListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(PutawayTaskSchema),
);
export const AwaitingPutawayListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(AwaitingPutawayLineSchema),
);
export const PutawayPlacementResponseSchema = createApiSuccessSchema(PutawayPlacementSchema);
export const PutawayExceptionResponseSchema = createApiSuccessSchema(PutawayExceptionSchema);
