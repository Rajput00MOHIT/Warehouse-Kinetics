import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date');

export const RmaReturnTypeSchema = z.enum(['customer_return', 'carrier_rto']);
export type RmaReturnType = z.infer<typeof RmaReturnTypeSchema>;

export const RmaStatusSchema = z.enum([
  'expected',
  'partially_received',
  'received',
  'inspecting',
  'dispositioned',
  'exception_hold',
  'cancelled',
]);
export type RmaStatus = z.infer<typeof RmaStatusSchema>;

export const RmaLineStatusSchema = z.enum([
  'expected',
  'partially_received',
  'received',
  'inspecting',
  'dispositioned',
  'short_closed',
  'cancelled',
]);
export type RmaLineStatus = z.infer<typeof RmaLineStatusSchema>;

export const ReturnGradeSchema = z.enum([
  'grade_a_sellable',
  'grade_b_rework',
  'grade_c_damaged',
  'grade_d_scrap',
]);
export type ReturnGrade = z.infer<typeof ReturnGradeSchema>;

export const ReturnDispositionActionSchema = z.enum([
  'restock_available',
  'keep_quarantined',
  'mark_damaged',
  'rework',
  'rtv',
  'scrap',
]);
export type ReturnDispositionAction = z.infer<typeof ReturnDispositionActionSchema>;

export const ReturnInspectionStatusSchema = z.enum([
  'inspected',
  'pending_approval',
  'dispositioned',
  'reopened',
]);
export type ReturnInspectionStatus = z.infer<typeof ReturnInspectionStatusSchema>;

export const ReturnExceptionTypeSchema = z.enum([
  'unknown_sku',
  'over_return',
  'unexpected_sku',
  'batch_serial_mismatch',
  'damaged_unsafe',
  'other',
]);
export type ReturnExceptionType = z.infer<typeof ReturnExceptionTypeSchema>;

export const ReturnExceptionResolutionStatusSchema = z.enum([
  'open',
  'resolved_mapped',
  'reopened',
  'cancelled',
]);
export type ReturnExceptionResolutionStatus = z.infer<
  typeof ReturnExceptionResolutionStatusSchema
>;

export const ReturnExceptionResolutionActionSchema = z.enum([
  'map_sku',
  'accept_overage',
  'reopen',
  'cancel',
]);
export type ReturnExceptionResolutionAction = z.infer<
  typeof ReturnExceptionResolutionActionSchema
>;

export const RmaLineSchema = z.object({
  id: UuidSchema,
  rmaId: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema.nullable(),
  sku: z.string().nullable().optional(),
  productName: z.string().nullable().optional(),
  unknownSkuDescription: z.string().nullable(),
  baseUom: z.enum(['unit', 'kg', 'litre']).nullable(),
  expectedBaseQty: z.number().nonnegative(),
  receivedBaseQty: z.number().nonnegative(),
  inspectedBaseQty: z.number().nonnegative(),
  dispositionedBaseQty: z.number().nonnegative(),
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: IsoDateSchema.nullable(),
  status: RmaLineStatusSchema,
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type RmaLine = z.infer<typeof RmaLineSchema>;

export const ReturnReceiptSchema = z.object({
  id: UuidSchema,
  receiptNumber: z.string(),
  rmaId: UuidSchema,
  rmaLineId: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  sku: z.string().optional(),
  productName: z.string().optional(),
  locationId: UuidSchema,
  locationCode: z.string().optional(),
  baseUom: z.enum(['unit', 'kg', 'litre']),
  receivedQtyBase: z.number().positive(),
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: IsoDateSchema.nullable(),
  ledgerEntryId: UuidSchema,
  receivedBy: UuidSchema,
  receivedByName: z.string().optional(),
  receivedAt: IsoTimestampSchema,
});
export type ReturnReceipt = z.infer<typeof ReturnReceiptSchema>;

export const ReturnInspectionSchema = z.object({
  id: UuidSchema,
  inspectionNumber: z.string(),
  rmaId: UuidSchema,
  rmaLineId: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  sku: z.string().optional(),
  productName: z.string().optional(),
  inspectedQtyBase: z.number().positive(),
  grade: ReturnGradeSchema,
  dispositionAction: ReturnDispositionActionSchema.nullable(),
  sourceLocationId: UuidSchema,
  sourceLocationCode: z.string().optional(),
  targetLocationId: UuidSchema.nullable(),
  targetLocationCode: z.string().nullable().optional(),
  conditionNotes: z.string().nullable(),
  status: ReturnInspectionStatusSchema,
  inspectedBy: UuidSchema,
  inspectedByName: z.string().optional(),
  inspectedAt: IsoTimestampSchema,
  approvedBy: UuidSchema.nullable(),
  approvedByName: z.string().nullable().optional(),
  approvedAt: IsoTimestampSchema.nullable(),
  dispositionLedgerEntryId: UuidSchema.nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ReturnInspection = z.infer<typeof ReturnInspectionSchema>;

export const ReturnExceptionSchema = z.object({
  id: UuidSchema,
  rmaId: UuidSchema,
  rmaNumber: z.string().optional(),
  rmaLineId: UuidSchema.nullable(),
  warehouseId: UuidSchema,
  exceptionType: ReturnExceptionTypeSchema,
  affectedQtyBase: z.number().positive(),
  reason: z.string(),
  resolutionStatus: ReturnExceptionResolutionStatusSchema,
  resolutionAction: ReturnExceptionResolutionActionSchema.nullable(),
  reportedBy: UuidSchema,
  reportedByName: z.string().optional(),
  reportedAt: IsoTimestampSchema,
  resolvedBy: UuidSchema.nullable(),
  resolvedByName: z.string().nullable().optional(),
  resolvedAt: IsoTimestampSchema.nullable(),
  resolutionNotes: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type ReturnException = z.infer<typeof ReturnExceptionSchema>;

export const RmaRequestSchema = z.object({
  id: UuidSchema,
  rmaNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientName: z.string().optional(),
  returnType: RmaReturnTypeSchema,
  isUnplanned: z.boolean(),
  orderId: UuidSchema.nullable(),
  orderNumber: z.string().nullable().optional(),
  shipmentId: UuidSchema.nullable(),
  shipmentNumber: z.string().nullable().optional(),
  lpnCode: z.string().nullable(),
  carrierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  reasonCode: z.string().nullable(),
  notes: z.string().nullable(),
  status: RmaStatusSchema,
  assignedTo: UuidSchema.nullable(),
  assignedToName: z.string().nullable().optional(),
  assignedAt: IsoTimestampSchema.nullable(),
  closedAt: IsoTimestampSchema.nullable(),
  cancelledBy: UuidSchema.nullable(),
  cancelledAt: IsoTimestampSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  lines: z.array(RmaLineSchema).optional(),
  receipts: z.array(ReturnReceiptSchema).optional(),
  inspections: z.array(ReturnInspectionSchema).optional(),
  exceptions: z.array(ReturnExceptionSchema).optional(),
});
export type RmaRequest = z.infer<typeof RmaRequestSchema>;

export const CreateRmaLineInputSchema = z
  .object({
    productId: UuidSchema.nullable().optional(),
    unknownSkuDescription: z.string().trim().min(1).max(500).nullable().optional(),
    expectedBaseQty: z.number().nonnegative().default(0),
    batchNumber: z.string().trim().min(1).max(100).nullable().optional(),
    serialNumber: z.string().trim().min(1).max(128).nullable().optional(),
    expiryDate: IsoDateSchema.nullable().optional(),
  })
  .refine(
    (v) => Boolean(v.productId) || Boolean(v.unknownSkuDescription && v.unknownSkuDescription.trim().length > 0),
    { message: 'Either productId or unknownSkuDescription is required' },
  );
export type CreateRmaLineInput = z.infer<typeof CreateRmaLineInputSchema>;

export const CreateRmaSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  returnType: RmaReturnTypeSchema,
  isUnplanned: z.boolean().default(false),
  orderId: UuidSchema.nullable().optional(),
  shipmentId: UuidSchema.nullable().optional(),
  lpnCode: z.string().trim().min(1).max(64).nullable().optional(),
  carrierName: z.string().trim().min(1).max(120).nullable().optional(),
  trackingNumber: z.string().trim().min(1).max(128).nullable().optional(),
  reasonCode: z.string().trim().min(1).max(48).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  lines: z.array(CreateRmaLineInputSchema).min(1).max(100),
});
export type CreateRmaInput = z.infer<typeof CreateRmaSchema>;

export const CancelRmaSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
  version: z.number().int().positive(),
});
export type CancelRmaInput = z.infer<typeof CancelRmaSchema>;

export const ReceiveRmaLineSchema = z.object({
  rmaLineId: UuidSchema,
  locationId: UuidSchema,
  receivedQtyBase: z.number().positive(),
  batchNumber: z.string().trim().min(1).max(100).nullable().optional(),
  serialNumber: z.string().trim().min(1).max(128).nullable().optional(),
  expiryDate: IsoDateSchema.nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(128),
  version: z.number().int().positive(),
});
export type ReceiveRmaLineInput = z.infer<typeof ReceiveRmaLineSchema>;

export const InspectRmaLineSchema = z.object({
  rmaLineId: UuidSchema,
  sourceLocationId: UuidSchema,
  inspectedQtyBase: z.number().positive(),
  grade: ReturnGradeSchema,
  conditionNotes: z.string().trim().max(2000).nullable().optional(),
  version: z.number().int().positive(),
});
export type InspectRmaLineInput = z.infer<typeof InspectRmaLineSchema>;

export const DispositionInspectionSchema = z.object({
  dispositionAction: ReturnDispositionActionSchema,
  targetLocationId: UuidSchema.nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(128),
  version: z.number().int().positive(),
});
export type DispositionInspectionInput = z.infer<typeof DispositionInspectionSchema>;

export const ReportReturnExceptionSchema = z.object({
  rmaLineId: UuidSchema.nullable().optional(),
  exceptionType: ReturnExceptionTypeSchema,
  affectedQtyBase: z.number().positive(),
  reason: z.string().trim().min(1).max(1000),
  version: z.number().int().positive(),
});
export type ReportReturnExceptionInput = z.infer<typeof ReportReturnExceptionSchema>;

export const ResolveReturnExceptionSchema = z
  .object({
    resolutionAction: ReturnExceptionResolutionActionSchema,
    mappedProductId: UuidSchema.nullable().optional(),
    resolutionNotes: z.string().trim().min(1).max(1000),
  })
  .refine(
    (v) => v.resolutionAction !== 'map_sku' || Boolean(v.mappedProductId),
    { message: 'mappedProductId is required when resolutionAction is map_sku' },
  );
export type ResolveReturnExceptionInput = z.infer<typeof ResolveReturnExceptionSchema>;

export const ListRmasQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  status: RmaStatusSchema.optional(),
  returnType: RmaReturnTypeSchema.optional(),
  search: z.string().trim().min(1).max(128).optional(),
});
export type ListRmasQuery = z.infer<typeof ListRmasQuerySchema>;

export const ListReturnExceptionsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  rmaId: UuidSchema.optional(),
  resolutionStatus: ReturnExceptionResolutionStatusSchema.optional(),
});
export type ListReturnExceptionsQuery = z.infer<typeof ListReturnExceptionsQuerySchema>;

export const ReturnOperatorSchema = z.object({
  id: UuidSchema,
  fullName: z.string(),
  email: z.string(),
  role: z.string(),
});
export type ReturnOperator = z.infer<typeof ReturnOperatorSchema>;

export const RmaListResponseSchema = createPaginatedResponseSchema(RmaRequestSchema);
export const RmaDetailResponseSchema = createApiSuccessSchema(RmaRequestSchema);
export const ReturnExceptionListResponseSchema =
  createPaginatedResponseSchema(ReturnExceptionSchema);
export const ReturnOperatorsResponseSchema = createApiSuccessSchema(z.array(ReturnOperatorSchema));
