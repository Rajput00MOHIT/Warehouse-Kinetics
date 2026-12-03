import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { ProductBaseUomSchema, ProductUomCodeSchema } from '../wh03/product.contract.js';
import { StockStateSchema } from '../wh06/inventory.contract.js';

export const MovementTaskTypeSchema = z.enum(['internal_movement', 'replenishment']);
export type MovementTaskType = z.infer<typeof MovementTaskTypeSchema>;

export const MovementTaskStatusSchema = z.enum([
  'pending',
  'assigned',
  'in_progress',
  'exception_hold',
  'completed',
  'cancelled',
]);
export type MovementTaskStatus = z.infer<typeof MovementTaskStatusSchema>;

export const MovementTaskPrioritySchema = z.enum(['normal', 'high', 'urgent']);
export type MovementTaskPriority = z.infer<typeof MovementTaskPrioritySchema>;

export const MovementExecutionModeSchema = z.enum(['ad_hoc', 'task_movement', 'replenishment']);
export type MovementExecutionMode = z.infer<typeof MovementExecutionModeSchema>;

export const MovementExceptionTypeSchema = z.enum([
  'source_short',
  'destination_blocked',
  'tracking_mismatch',
  'capacity_exceeded',
  'short_reserve',
]);
export type MovementExceptionType = z.infer<typeof MovementExceptionTypeSchema>;

export const MovementExceptionResolutionStatusSchema = z.enum([
  'pending',
  'reopened',
  'resourced',
  'cancelled_remainder',
]);
export type MovementExceptionResolutionStatus = z.infer<
  typeof MovementExceptionResolutionStatusSchema
>;

export const ReplenishmentSlottingRuleSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  baseUom: ProductBaseUomSchema.optional(),
  pickLocationId: UuidSchema,
  pickLocationCode: z.string().optional(),
  minQtyBase: z.number().min(0),
  maxQtyBase: z.number().positive(),
  preferredReplenishUom: ProductUomCodeSchema.nullable(),
  isActive: z.boolean(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  updatedBy: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ReplenishmentSlottingRule = z.infer<typeof ReplenishmentSlottingRuleSchema>;

export const CreateSlottingRuleSchema = z
  .object({
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    productId: UuidSchema,
    pickLocationId: UuidSchema,
    minQtyBase: z.number().min(0),
    maxQtyBase: z.number().positive(),
    preferredReplenishUom: ProductUomCodeSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.maxQtyBase > v.minQtyBase, {
    message: 'maxQtyBase must be strictly greater than minQtyBase.',
    path: ['maxQtyBase'],
  });
export type CreateSlottingRuleInput = z.infer<typeof CreateSlottingRuleSchema>;

export const UpdateSlottingRuleSchema = z
  .object({
    minQtyBase: z.number().min(0).optional(),
    maxQtyBase: z.number().positive().optional(),
    preferredReplenishUom: ProductUomCodeSchema.nullable().optional(),
    isActive: z.boolean().optional(),
    version: z.number().int().positive(),
  })
  .refine(
    (v) =>
      v.minQtyBase === undefined ||
      v.maxQtyBase === undefined ||
      v.maxQtyBase > v.minQtyBase,
    {
      message: 'maxQtyBase must be strictly greater than minQtyBase.',
      path: ['maxQtyBase'],
    },
  );
export type UpdateSlottingRuleInput = z.infer<typeof UpdateSlottingRuleSchema>;

export const SlottingRuleListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  productId: UuidSchema.optional(),
  isActive: z.coerce.boolean().optional(),
});
export type SlottingRuleListQuery = z.infer<typeof SlottingRuleListQuerySchema>;

export const InternalMovementTaskSchema = z.object({
  id: UuidSchema,
  taskNumber: z.string(),
  taskType: MovementTaskTypeSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  baseUom: ProductBaseUomSchema.optional(),
  slottingRuleId: UuidSchema.nullable(),
  sourceLocationId: UuidSchema.nullable(),
  sourceLocationCode: z.string().nullable().optional(),
  suggestedSourceLocationId: UuidSchema.nullable(),
  suggestedSourceLocationCode: z.string().nullable().optional(),
  sourceOverrideReason: z.string().nullable(),
  destinationLocationId: UuidSchema,
  destinationLocationCode: z.string().optional(),
  stockState: StockStateSchema,
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  targetQtyBase: z.number().positive(),
  movedQtyBase: z.number().min(0),
  shortageQtyBase: z.number().min(0),
  remainingQtyBase: z.number().min(0),
  status: MovementTaskStatusSchema,
  priority: MovementTaskPrioritySchema,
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
export type InternalMovementTask = z.infer<typeof InternalMovementTaskSchema>;

export const CreateMovementTaskSchema = z
  .object({
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    productId: UuidSchema,
    sourceLocationId: UuidSchema,
    destinationLocationId: UuidSchema,
    stockState: StockStateSchema.default('available'),
    batchNumber: z.string().trim().max(100).nullable().optional(),
    serialNumber: z.string().trim().max(128).nullable().optional(),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    targetQtyBase: z.number().positive(),
    priority: MovementTaskPrioritySchema.optional(),
    assignedTo: UuidSchema.nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .refine((v) => v.sourceLocationId !== v.destinationLocationId, {
    message: 'Source and destination locations must be distinct.',
    path: ['destinationLocationId'],
  });
export type CreateMovementTaskInput = z.infer<typeof CreateMovementTaskSchema>;

export const MovementTaskListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  taskType: MovementTaskTypeSchema.optional(),
  status: MovementTaskStatusSchema.optional(),
  assignedTo: UuidSchema.optional(),
});
export type MovementTaskListQuery = z.infer<typeof MovementTaskListQuerySchema>;

export const AssignMovementTaskSchema = z.object({
  assignedTo: UuidSchema,
  version: z.number().int().positive(),
});
export type AssignMovementTaskInput = z.infer<typeof AssignMovementTaskSchema>;

export const TaskVersionInputSchema = z.object({
  version: z.number().int().positive(),
});
export type TaskVersionInput = z.infer<typeof TaskVersionInputSchema>;

export const CancelMovementTaskSchema = z.object({
  cancelReason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type CancelMovementTaskInput = z.infer<typeof CancelMovementTaskSchema>;

export const ExecuteMovementTaskSchema = z.object({
  fromLocationId: UuidSchema,
  toLocationId: UuidSchema,
  uomCode: ProductUomCodeSchema.optional(),
  qty: z.number().positive(),
  sourceOverrideReason: z.string().trim().min(3).max(500).optional(),
  confirmAdvisoryCapacity: z.boolean().optional(),
  reasonNotes: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  version: z.number().int().positive(),
});
export type ExecuteMovementTaskInput = z.infer<typeof ExecuteMovementTaskSchema>;

export const AdHocTransferSchema = z
  .object({
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    productId: UuidSchema,
    fromLocationId: UuidSchema,
    toLocationId: UuidSchema,
    stockState: StockStateSchema,
    batchNumber: z.string().trim().max(100).nullable().optional(),
    serialNumber: z.string().trim().max(128).nullable().optional(),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    uomCode: ProductUomCodeSchema.optional(),
    qty: z.number().positive(),
    reasonCode: z.string().trim().min(2).max(48),
    reasonNotes: z.string().trim().max(500).optional(),
    confirmAdvisoryCapacity: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .refine((v) => v.fromLocationId !== v.toLocationId, {
    message: 'Source and destination locations must be distinct.',
    path: ['toLocationId'],
  });
export type AdHocTransferInput = z.infer<typeof AdHocTransferSchema>;

export const InternalMovementExecutionSchema = z.object({
  id: UuidSchema,
  executionNumber: z.string(),
  executionMode: MovementExecutionModeSchema,
  taskId: UuidSchema.nullable(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string().optional(),
  fromLocationId: UuidSchema,
  fromLocationCode: z.string().optional(),
  toLocationId: UuidSchema,
  toLocationCode: z.string().optional(),
  stockState: StockStateSchema,
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  movedUomCode: ProductUomCodeSchema,
  uomMultiplierSnapshot: z.number().positive(),
  movedQty: z.number().positive(),
  movedBaseQty: z.number().positive(),
  capacityOverrideAdvisory: z.boolean(),
  reasonCode: z.string().nullable(),
  reasonNotes: z.string().nullable(),
  transferGroupId: UuidSchema,
  outLedgerEntryId: UuidSchema,
  inLedgerEntryId: UuidSchema,
  executedBy: UuidSchema,
  executedAt: IsoTimestampSchema,
  idempotentReplay: z.boolean().optional(),
});
export type InternalMovementExecution = z.infer<typeof InternalMovementExecutionSchema>;

export const MovementExecutionListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  taskId: UuidSchema.optional(),
  executionMode: MovementExecutionModeSchema.optional(),
});
export type MovementExecutionListQuery = z.infer<typeof MovementExecutionListQuerySchema>;

export const EvaluateReplenishmentSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema.optional(),
  productId: UuidSchema.optional(),
  pickLocationId: UuidSchema.optional(),
  priority: MovementTaskPrioritySchema.optional(),
});
export type EvaluateReplenishmentInput = z.infer<typeof EvaluateReplenishmentSchema>;

export const ReplenishmentShortageAlertSchema = z.object({
  slottingRuleId: UuidSchema,
  productId: UuidSchema,
  pickLocationId: UuidSchema,
  deficitQtyBase: z.number().positive(),
  plannedQtyBase: z.number().min(0),
  shortageQtyBase: z.number().positive(),
});
export type ReplenishmentShortageAlert = z.infer<typeof ReplenishmentShortageAlertSchema>;

export const EvaluateReplenishmentResultSchema = z.object({
  rulesEvaluated: z.number().int().min(0),
  tasksCreated: z.array(InternalMovementTaskSchema),
  shortageAlerts: z.array(ReplenishmentShortageAlertSchema),
});
export type EvaluateReplenishmentResult = z.infer<typeof EvaluateReplenishmentResultSchema>;

export const ReportMovementExceptionSchema = z.object({
  exceptionType: MovementExceptionTypeSchema,
  affectedQtyBase: z.number().positive(),
  reason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type ReportMovementExceptionInput = z.infer<typeof ReportMovementExceptionSchema>;

export const ResolveMovementExceptionSchema = z.object({
  resolutionStatus: z.enum(['reopened', 'resourced', 'cancelled_remainder']),
  resolutionNotes: z.string().trim().min(3).max(500),
  newSourceLocationId: UuidSchema.optional(),
});
export type ResolveMovementExceptionInput = z.infer<typeof ResolveMovementExceptionSchema>;

export const InternalMovementExceptionSchema = z.object({
  id: UuidSchema,
  taskId: UuidSchema,
  warehouseId: UuidSchema,
  exceptionType: MovementExceptionTypeSchema,
  affectedQtyBase: z.number().positive(),
  reason: z.string(),
  resolutionStatus: MovementExceptionResolutionStatusSchema,
  reportedBy: UuidSchema,
  resolvedBy: UuidSchema.nullable(),
  resolvedAt: IsoTimestampSchema.nullable(),
  resolutionNotes: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type InternalMovementException = z.infer<typeof InternalMovementExceptionSchema>;

export const SlottingRuleListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(ReplenishmentSlottingRuleSchema),
);
export const MovementTaskListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(InternalMovementTaskSchema),
);
export const MovementExecutionListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(InternalMovementExecutionSchema),
);
