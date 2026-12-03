import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { ProductBaseUomSchema } from '../wh03/product.contract.js';

export const PackTaskStatusSchema = z.enum([
  'pending',
  'assigned',
  'in_progress',
  'packed',
  'exception_hold',
  'cancelled',
]);
export type PackTaskStatus = z.infer<typeof PackTaskStatusSchema>;

export const PackTaskPrioritySchema = z.enum(['normal', 'high', 'urgent']);
export type PackTaskPriority = z.infer<typeof PackTaskPrioritySchema>;

export const PackTaskLineStatusSchema = z.enum([
  'pending',
  'in_progress',
  'packed',
  'short_closed',
  'cancelled',
]);
export type PackTaskLineStatus = z.infer<typeof PackTaskLineStatusSchema>;

export const PackPackageStatusSchema = z.enum(['open', 'sealed', 'voided']);
export type PackPackageStatus = z.infer<typeof PackPackageStatusSchema>;

export const PackExceptionTypeSchema = z.enum([
  'damaged_at_pack',
  'missing_from_tote',
  'excess_item',
  'sku_mismatch',
  'other',
]);
export type PackExceptionType = z.infer<typeof PackExceptionTypeSchema>;

export const PackExceptionResolutionStatusSchema = z.enum([
  'open',
  'short_closed',
  'reopened',
  'cancelled',
]);
export type PackExceptionResolutionStatus = z.infer<typeof PackExceptionResolutionStatusSchema>;

export const PackExceptionResolutionActionSchema = z.enum(['short_close', 'reopen', 'cancel']);
export type PackExceptionResolutionAction = z.infer<typeof PackExceptionResolutionActionSchema>;

export const PackTaskLineSchema = z
  .object({
    id: UuidSchema,
    taskId: UuidSchema,
    pickTaskLineId: UuidSchema,
    orderAllocationId: UuidSchema,
    orderLineId: UuidSchema,
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    productId: UuidSchema,
    skuCode: z.string().optional(),
    productName: z.string().optional(),
    baseUom: ProductBaseUomSchema,
    pickedBaseQty: z.number().positive(),
    packedBaseQty: z.number().min(0),
    status: PackTaskLineStatusSchema,
    batchNumber: z.string().nullable(),
    serialNumber: z.string().nullable(),
    expiryDate: z.string().nullable(),
    version: z.number().int().positive(),
    createdAt: IsoTimestampSchema,
    updatedAt: IsoTimestampSchema,
  })
  .refine((v) => v.packedBaseQty <= v.pickedBaseQty, {
    message: 'packedBaseQty cannot exceed pickedBaseQty.',
    path: ['packedBaseQty'],
  })
  .refine((v) => v.serialNumber === null || v.pickedBaseQty === 1, {
    message: 'Serial-tracked pack line must have pickedBaseQty equal to 1.',
    path: ['pickedBaseQty'],
  });
export type PackTaskLine = z.infer<typeof PackTaskLineSchema>;

export const PackPackageItemSchema = z
  .object({
    id: UuidSchema,
    packageId: UuidSchema,
    taskId: UuidSchema,
    taskLineId: UuidSchema,
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    productId: UuidSchema,
    skuCode: z.string().optional(),
    productName: z.string().optional(),
    baseUom: ProductBaseUomSchema,
    packedQtyBase: z.number().positive(),
    batchNumber: z.string().nullable(),
    serialNumber: z.string().nullable(),
    expiryDate: z.string().nullable(),
    isVoided: z.boolean(),
    idempotencyKey: z.string().min(1).max(128),
    packedBy: UuidSchema,
    packedAt: IsoTimestampSchema,
    idempotentReplay: z.boolean().optional(),
  })
  .refine((v) => v.serialNumber === null || v.packedQtyBase === 1, {
    message: 'Serial-tracked packed item must have packedQtyBase equal to 1.',
    path: ['packedQtyBase'],
  });
export type PackPackageItem = z.infer<typeof PackPackageItemSchema>;

export const PackPackageSchema = z.object({
  id: UuidSchema,
  packageNumber: z.string(),
  lpnCode: z.string(),
  taskId: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  orderId: UuidSchema,
  cartonTypeCode: z.string().nullable(),
  status: PackPackageStatusSchema,
  weightKg: z.number().positive().nullable(),
  lengthCm: z.number().positive().nullable(),
  widthCm: z.number().positive().nullable(),
  heightCm: z.number().positive().nullable(),
  sealedBy: UuidSchema.nullable(),
  sealedAt: IsoTimestampSchema.nullable(),
  voidedBy: UuidSchema.nullable(),
  voidedAt: IsoTimestampSchema.nullable(),
  voidReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  items: z.array(PackPackageItemSchema).optional(),
});
export type PackPackage = z.infer<typeof PackPackageSchema>;

export const PackTaskSchema = z.object({
  id: UuidSchema,
  taskNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  orderId: UuidSchema,
  orderNumber: z.string().optional(),
  pickTaskId: UuidSchema,
  status: PackTaskStatusSchema,
  priority: PackTaskPrioritySchema,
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
  lines: z.array(PackTaskLineSchema).optional(),
  packages: z.array(PackPackageSchema).optional(),
  idempotentReplay: z.boolean().optional(),
});
export type PackTask = z.infer<typeof PackTaskSchema>;

export const PackExceptionSchema = z.object({
  id: UuidSchema,
  taskId: UuidSchema,
  taskLineId: UuidSchema.nullable(),
  packageId: UuidSchema.nullable(),
  warehouseId: UuidSchema,
  exceptionType: PackExceptionTypeSchema,
  affectedQtyBase: z.number().positive(),
  reason: z.string(),
  resolutionStatus: PackExceptionResolutionStatusSchema,
  resolutionAction: PackExceptionResolutionActionSchema.nullable(),
  reportedBy: UuidSchema,
  reportedAt: IsoTimestampSchema,
  resolvedBy: UuidSchema.nullable(),
  resolvedAt: IsoTimestampSchema.nullable(),
  resolutionNotes: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type PackException = z.infer<typeof PackExceptionSchema>;

export const MaterializePackTaskSchema = z.object({
  orderId: UuidSchema,
  stagingLocationId: UuidSchema.nullable().optional(),
});
export type MaterializePackTaskInput = z.infer<typeof MaterializePackTaskSchema>;

export const AssignPackTaskSchema = z.object({
  assignToUserId: UuidSchema,
  version: z.number().int().positive(),
});
export type AssignPackTaskInput = z.infer<typeof AssignPackTaskSchema>;

export const PackTaskVersionSchema = z.object({
  version: z.number().int().positive(),
});
export type PackTaskVersionInput = z.infer<typeof PackTaskVersionSchema>;

export const CreatePackPackageSchema = z.object({
  cartonTypeCode: z.string().trim().min(1).max(48).nullable().optional(),
  weightKg: z.number().positive().nullable().optional(),
  lengthCm: z.number().positive().nullable().optional(),
  widthCm: z.number().positive().nullable().optional(),
  heightCm: z.number().positive().nullable().optional(),
  version: z.number().int().positive(),
});
export type CreatePackPackageInput = z.infer<typeof CreatePackPackageSchema>;

export const SealPackPackageSchema = z.object({
  weightKg: z.number().positive().nullable().optional(),
  lengthCm: z.number().positive().nullable().optional(),
  widthCm: z.number().positive().nullable().optional(),
  heightCm: z.number().positive().nullable().optional(),
  version: z.number().int().positive(),
});
export type SealPackPackageInput = z.infer<typeof SealPackPackageSchema>;

export const VoidPackPackageSchema = z.object({
  voidReason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type VoidPackPackageInput = z.infer<typeof VoidPackPackageSchema>;

export const PackItemSchema = z
  .object({
    packageId: UuidSchema,
    taskLineId: UuidSchema,
    productId: UuidSchema,
    packedQtyBase: z.number().positive(),
    batchNumber: z.string().trim().max(100).nullable().optional(),
    serialNumber: z.string().trim().max(128).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(128),
    version: z.number().int().positive(),
  })
  .refine((v) => !v.serialNumber || v.packedQtyBase === 1, {
    message: 'Serial-tracked pack confirmation must have packedQtyBase equal to 1.',
    path: ['packedQtyBase'],
  });
export type PackItemInput = z.infer<typeof PackItemSchema>;

export const ReportPackExceptionSchema = z.object({
  taskLineId: UuidSchema.nullable().optional(),
  packageId: UuidSchema.nullable().optional(),
  exceptionType: PackExceptionTypeSchema,
  affectedQtyBase: z.number().positive(),
  reason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type ReportPackExceptionInput = z.infer<typeof ReportPackExceptionSchema>;

export const ResolvePackExceptionSchema = z.object({
  resolutionAction: PackExceptionResolutionActionSchema,
  resolutionNotes: z.string().trim().min(3).max(500),
});
export type ResolvePackExceptionInput = z.infer<typeof ResolvePackExceptionSchema>;

export const CancelPackTaskSchema = z.object({
  cancelReason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type CancelPackTaskInput = z.infer<typeof CancelPackTaskSchema>;

export const PackTaskListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  status: PackTaskStatusSchema.optional(),
  priority: PackTaskPrioritySchema.optional(),
  assignedTo: UuidSchema.optional(),
  orderId: UuidSchema.optional(),
});
export type PackTaskListQuery = z.infer<typeof PackTaskListQuerySchema>;

export const PackPackageListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  taskId: UuidSchema.optional(),
  orderId: UuidSchema.optional(),
  status: PackPackageStatusSchema.optional(),
});
export type PackPackageListQuery = z.infer<typeof PackPackageListQuerySchema>;

export const PackExceptionListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  taskId: UuidSchema.optional(),
  resolutionStatus: PackExceptionResolutionStatusSchema.optional(),
});
export type PackExceptionListQuery = z.infer<typeof PackExceptionListQuerySchema>;

export const PackTaskListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(PackTaskSchema),
);
export const PackPackageListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(PackPackageSchema),
);
export const PackExceptionListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(PackExceptionSchema),
);
