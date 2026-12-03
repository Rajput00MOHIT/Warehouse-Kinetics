import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { ProductBaseUomSchema } from '../wh03/product.contract.js';

export const PickTaskStatusSchema = z.enum([
  'pending',
  'assigned',
  'in_progress',
  'completed',
  'exception_hold',
  'short_closed',
  'cancelled',
]);
export type PickTaskStatus = z.infer<typeof PickTaskStatusSchema>;

export const PickTaskPrioritySchema = z.enum(['normal', 'high', 'urgent']);
export type PickTaskPriority = z.infer<typeof PickTaskPrioritySchema>;

export const PickTaskLineStatusSchema = z.enum([
  'pending',
  'in_progress',
  'picked',
  'short_closed',
  'cancelled',
]);
export type PickTaskLineStatus = z.infer<typeof PickTaskLineStatusSchema>;

export const PickExceptionTypeSchema = z.enum([
  'stock_short',
  'damaged_stock',
  'expired_stock',
  'wrong_sku',
  'bin_blocked',
  'other',
]);
export type PickExceptionType = z.infer<typeof PickExceptionTypeSchema>;

export const PickExceptionResolutionStatusSchema = z.enum([
  'open',
  'short_closed',
  'reopened',
  'cancelled',
]);
export type PickExceptionResolutionStatus = z.infer<typeof PickExceptionResolutionStatusSchema>;

export const PickExceptionResolutionActionSchema = z.enum([
  'short_close',
  'reopen',
  'cancel',
]);
export type PickExceptionResolutionAction = z.infer<typeof PickExceptionResolutionActionSchema>;

export const PickTaskLineSchema = z
  .object({
    id: UuidSchema,
    taskId: UuidSchema,
    orderAllocationId: UuidSchema,
    orderLineId: UuidSchema,
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    productId: UuidSchema,
    skuCode: z.string().optional(),
    productName: z.string().optional(),
    locationId: UuidSchema,
    locationCode: z.string().optional(),
    baseUom: ProductBaseUomSchema,
    targetBaseQty: z.number().positive(),
    pickedBaseQty: z.number().min(0),
    status: PickTaskLineStatusSchema,
    batchNumber: z.string().nullable(),
    serialNumber: z.string().nullable(),
    expiryDate: z.string().nullable(),
    version: z.number().int().positive(),
    createdAt: IsoTimestampSchema,
    updatedAt: IsoTimestampSchema,
  })
  .refine((v) => v.pickedBaseQty <= v.targetBaseQty, {
    message: 'pickedBaseQty cannot exceed targetBaseQty.',
    path: ['pickedBaseQty'],
  })
  .refine((v) => v.serialNumber === null || v.targetBaseQty === 1, {
    message: 'Serial-tracked pick line must have targetBaseQty equal to 1.',
    path: ['targetBaseQty'],
  });
export type PickTaskLine = z.infer<typeof PickTaskLineSchema>;

export const PickTaskSchema = z.object({
  id: UuidSchema,
  taskNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  orderId: UuidSchema,
  orderNumber: z.string().optional(),
  status: PickTaskStatusSchema,
  priority: PickTaskPrioritySchema,
  stagingLocationId: UuidSchema.nullable(),
  stagingLocationCode: z.string().nullable().optional(),
  assignedTo: UuidSchema.nullable(),
  assignedToName: z.string().nullable().optional(),
  assignedAt: IsoTimestampSchema.nullable(),
  startedAt: IsoTimestampSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
  cancelledBy: UuidSchema.nullable(),
  cancelledAt: IsoTimestampSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  lines: z.array(PickTaskLineSchema).optional(),
  idempotentReplay: z.boolean().optional(),
});
export type PickTask = z.infer<typeof PickTaskSchema>;

export const PickExecutionSchema = z
  .object({
    id: UuidSchema,
    executionNumber: z.string(),
    taskLineId: UuidSchema,
    taskId: UuidSchema,
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    productId: UuidSchema,
    locationId: UuidSchema,
    orderAllocationId: UuidSchema,
    baseUom: ProductBaseUomSchema,
    pickedQtyBase: z.number().positive(),
    batchNumber: z.string().nullable(),
    serialNumber: z.string().nullable(),
    expiryDate: z.string().nullable(),
    idempotencyKey: z.string().min(1).max(128),
    wh06LedgerRefId: UuidSchema,
    resEventRefId: UuidSchema,
    pickedBy: UuidSchema,
    pickedAt: IsoTimestampSchema,
    idempotentReplay: z.boolean().optional(),
  })
  .refine((v) => v.serialNumber === null || v.pickedQtyBase === 1, {
    message: 'Serial-tracked pick execution must have pickedQtyBase equal to 1.',
    path: ['pickedQtyBase'],
  });
export type PickExecution = z.infer<typeof PickExecutionSchema>;

export const PickExceptionSchema = z.object({
  id: UuidSchema,
  taskId: UuidSchema,
  taskLineId: UuidSchema.nullable(),
  warehouseId: UuidSchema,
  exceptionType: PickExceptionTypeSchema,
  affectedQtyBase: z.number().positive(),
  reason: z.string(),
  resolutionStatus: PickExceptionResolutionStatusSchema,
  resolutionAction: PickExceptionResolutionActionSchema.nullable(),
  reportedBy: UuidSchema,
  reportedAt: IsoTimestampSchema,
  resolvedBy: UuidSchema.nullable(),
  resolvedAt: IsoTimestampSchema.nullable(),
  resolutionNotes: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type PickException = z.infer<typeof PickExceptionSchema>;

export const MaterializePickTaskSchema = z.object({
  orderId: UuidSchema,
  stagingLocationId: UuidSchema.nullable().optional(),
});
export type MaterializePickTaskInput = z.infer<typeof MaterializePickTaskSchema>;

export const AssignPickTaskSchema = z.object({
  assignToUserId: UuidSchema,
  version: z.number().int().positive(),
});
export type AssignPickTaskInput = z.infer<typeof AssignPickTaskSchema>;

export const PickTaskVersionSchema = z.object({
  version: z.number().int().positive(),
});
export type PickTaskVersionInput = z.infer<typeof PickTaskVersionSchema>;

export const ConfirmPickSchema = z
  .object({
    taskLineId: UuidSchema,
    pickedQtyBase: z.number().positive(),
    locationId: UuidSchema,
    productId: UuidSchema,
    batchNumber: z.string().trim().max(100).nullable().optional(),
    serialNumber: z.string().trim().max(128).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(128),
    version: z.number().int().positive(),
  })
  .refine((v) => !v.serialNumber || v.pickedQtyBase === 1, {
    message: 'Serial-tracked pick confirmation must have pickedQtyBase equal to 1.',
    path: ['pickedQtyBase'],
  });
export type ConfirmPickInput = z.infer<typeof ConfirmPickSchema>;

export const ReportPickExceptionSchema = z.object({
  taskLineId: UuidSchema.nullable().optional(),
  exceptionType: PickExceptionTypeSchema,
  affectedQtyBase: z.number().positive(),
  reason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type ReportPickExceptionInput = z.infer<typeof ReportPickExceptionSchema>;

export const ResolvePickExceptionSchema = z.object({
  resolutionAction: PickExceptionResolutionActionSchema,
  resolutionNotes: z.string().trim().min(3).max(500),
});
export type ResolvePickExceptionInput = z.infer<typeof ResolvePickExceptionSchema>;

export const CancelPickTaskSchema = z.object({
  cancelReason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type CancelPickTaskInput = z.infer<typeof CancelPickTaskSchema>;

export const PickTaskListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  status: PickTaskStatusSchema.optional(),
  priority: PickTaskPrioritySchema.optional(),
  assignedTo: UuidSchema.optional(),
  orderId: UuidSchema.optional(),
});
export type PickTaskListQuery = z.infer<typeof PickTaskListQuerySchema>;

export const PickExecutionListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  taskId: UuidSchema.optional(),
  taskLineId: UuidSchema.optional(),
});
export type PickExecutionListQuery = z.infer<typeof PickExecutionListQuerySchema>;

export const PickExceptionListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  taskId: UuidSchema.optional(),
  resolutionStatus: PickExceptionResolutionStatusSchema.optional(),
});
export type PickExceptionListQuery = z.infer<typeof PickExceptionListQuerySchema>;

export const PickTaskListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(PickTaskSchema),
);
export const PickExecutionListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(PickExecutionSchema),
);
export const PickExceptionListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(PickExceptionSchema),
);
