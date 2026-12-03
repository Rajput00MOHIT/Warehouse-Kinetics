import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { ProductBaseUomSchema, ProductUomCodeSchema } from '../wh03/product.contract.js';

export const InboundReferenceTypeSchema = z.enum(['PO', 'ASN', 'transfer', 'manual']);
export type InboundReferenceType = z.infer<typeof InboundReferenceTypeSchema>;

export const InboundStatusSchema = z.enum([
  'draft',
  'expected',
  'arrived',
  'receiving',
  'partially_received',
  'closed_short',
  'completed',
  'cancelled',
]);
export type InboundStatus = z.infer<typeof InboundStatusSchema>;

export const InboundLineStatusSchema = z.enum([
  'open',
  'partially_received',
  'received',
  'closed_short',
]);
export type InboundLineStatus = z.infer<typeof InboundLineStatusSchema>;

export const ReceiptStatusSchema = z.enum([
  'in_progress',
  'pending_approval',
  'completed',
  'cancelled',
]);
export type ReceiptStatus = z.infer<typeof ReceiptStatusSchema>;

export const ReceiptDispositionSchema = z.enum(['accepted', 'damaged', 'rejected']);
export type ReceiptDisposition = z.infer<typeof ReceiptDispositionSchema>;

export const PutawayHandoffStatusSchema = z.enum([
  'none',
  'awaiting_putaway',
  'putaway_completed',
]);
export type PutawayHandoffStatus = z.infer<typeof PutawayHandoffStatusSchema>;

export const DiscrepancyTypeSchema = z.enum([
  'shortage',
  'overage',
  'damaged',
  'wrong_product',
  'unexpected_sku',
  'shelf_life_override',
]);
export type DiscrepancyType = z.infer<typeof DiscrepancyTypeSchema>;

export const DiscrepancyResolutionStatusSchema = z.enum(['pending', 'approved', 'rejected']);
export type DiscrepancyResolutionStatus = z.infer<typeof DiscrepancyResolutionStatusSchema>;

export const InboundLineInputSchema = z.object({
  productId: UuidSchema,
  expectedUomCode: ProductUomCodeSchema,
  expectedQty: z.coerce.number().positive(),
});
export type InboundLineInput = z.infer<typeof InboundLineInputSchema>;

export const CreateInboundOrderSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  referenceType: InboundReferenceTypeSchema,
  referenceNumber: z.string().trim().min(1).max(80),
  supplierName: z.string().trim().max(160).nullable().optional(),
  expectedArrivalAt: IsoTimestampSchema.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(InboundLineInputSchema).optional(),
});
export type CreateInboundOrderInput = z.infer<typeof CreateInboundOrderSchema>;

export const UpdateInboundOrderSchema = z.object({
  referenceType: InboundReferenceTypeSchema.optional(),
  referenceNumber: z.string().trim().min(1).max(80).optional(),
  supplierName: z.string().trim().max(160).nullable().optional(),
  expectedArrivalAt: IsoTimestampSchema.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  version: z.coerce.number().int().positive(),
});
export type UpdateInboundOrderInput = z.infer<typeof UpdateInboundOrderSchema>;

export const CheckInInboundSchema = z.object({
  carrierName: z.string().trim().max(120).nullable().optional(),
  vehicleNumber: z.string().trim().max(48).nullable().optional(),
  arrivedAt: IsoTimestampSchema.optional(),
  version: z.coerce.number().int().positive(),
});
export type CheckInInboundInput = z.infer<typeof CheckInInboundSchema>;

export const CloseShortInboundSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  version: z.coerce.number().int().positive(),
});
export type CloseShortInboundInput = z.infer<typeof CloseShortInboundSchema>;

export const CancelInboundSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  version: z.coerce.number().int().positive(),
});
export type CancelInboundInput = z.infer<typeof CancelInboundSchema>;

export const InboundLineSchema = z.object({
  id: UuidSchema,
  inboundOrderId: UuidSchema,
  clientId: UuidSchema,
  lineNumber: z.number().int().positive(),
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  baseUom: ProductBaseUomSchema.optional(),
  expectedUomCode: ProductUomCodeSchema,
  expectedQty: z.number().positive(),
  uomMultiplierSnapshot: z.number().positive(),
  expectedBaseQty: z.number().positive(),
  receivedAcceptedBaseQty: z.number().min(0),
  receivedDamagedBaseQty: z.number().min(0),
  lineStatus: InboundLineStatusSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type InboundLine = z.infer<typeof InboundLineSchema>;

export const InboundOrderSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  clientName: z.string().optional(),
  inboundNumber: z.string(),
  referenceType: InboundReferenceTypeSchema,
  referenceNumber: z.string(),
  supplierName: z.string().nullable(),
  carrierName: z.string().nullable(),
  vehicleNumber: z.string().nullable(),
  expectedArrivalAt: IsoTimestampSchema.nullable(),
  arrivedAt: IsoTimestampSchema.nullable(),
  status: InboundStatusSchema,
  closedShort: z.boolean(),
  closeShortReason: z.string().nullable(),
  closedShortBy: UuidSchema.nullable(),
  cancelReason: z.string().nullable(),
  notes: z.string().nullable(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  releasedBy: UuidSchema.nullable(),
  releasedAt: IsoTimestampSchema.nullable(),
  checkedInBy: UuidSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type InboundOrder = z.infer<typeof InboundOrderSchema>;

export const InboundListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  status: InboundStatusSchema.optional(),
  referenceType: InboundReferenceTypeSchema.optional(),
  search: z.string().trim().max(120).optional(),
});
export type InboundListQuery = z.infer<typeof InboundListQuerySchema>;

export const StartReceiptSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  inboundOrderId: UuidSchema.nullable().optional(),
  receivingLocationId: UuidSchema,
  quarantineLocationId: UuidSchema.nullable().optional(),
  isBlindReceiving: z.boolean().default(false),
  carrierName: z.string().trim().max(120).nullable().optional(),
  vehicleNumber: z.string().trim().max(48).nullable().optional(),
  arrivedAt: IsoTimestampSchema.optional(),
});
export type StartReceiptInput = z.infer<typeof StartReceiptSchema>;

export const ReceiptTrackingEntryInputSchema = z.object({
  disposition: ReceiptDispositionSchema.default('accepted'),
  batchNumber: z.string().trim().min(1).max(100).nullable().optional(),
  serialNumber: z.string().trim().min(1).max(128).nullable().optional(),
  expiryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date')
    .nullable()
    .optional(),
  qtyBase: z.coerce.number().positive(),
  shelfLifeOverrideReason: z.string().trim().min(5).max(300).nullable().optional(),
});
export type ReceiptTrackingEntryInput = z.infer<typeof ReceiptTrackingEntryInputSchema>;

export const RecordReceiptLineSchema = z
  .object({
    inboundLineId: UuidSchema.nullable().optional(),
    productId: UuidSchema,
    countedUomCode: ProductUomCodeSchema,
    countedQty: z.coerce.number().min(0),
    acceptedQty: z.coerce.number().min(0),
    damagedQty: z.coerce.number().min(0).default(0),
    rejectedQty: z.coerce.number().min(0).default(0),
    damageReason: z.string().trim().min(5).max(300).nullable().optional(),
    unexpectedReason: z.string().trim().min(5).max(300).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
    expectedReceiptVersion: z.coerce.number().int().positive(),
    tracking: z.array(ReceiptTrackingEntryInputSchema).optional(),
  })
  .superRefine((val, ctx) => {
    const sum = Number((val.acceptedQty + val.damagedQty + val.rejectedQty).toFixed(4));
    const counted = Number(val.countedQty.toFixed(4));
    if (sum !== counted) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['countedQty'],
        message: 'countedQty must equal acceptedQty + damagedQty + rejectedQty.',
      });
    }
    if (val.damagedQty > 0 && !val.damageReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['damageReason'],
        message: 'damageReason is required when damagedQty > 0.',
      });
    }
  });
export type RecordReceiptLineInput = z.infer<typeof RecordReceiptLineSchema>;

export const ResolveDiscrepancySchema = z.object({
  resolutionStatus: z.enum(['approved', 'rejected']),
  resolutionNotes: z.string().trim().min(5).max(500),
});
export type ResolveDiscrepancyInput = z.infer<typeof ResolveDiscrepancySchema>;

export const CompleteReceiptSchema = z.object({
  completionIdempotencyKey: z.string().trim().min(1).max(128).optional(),
  approvalReason: z.string().trim().min(5).max(500).optional(),
  version: z.coerce.number().int().positive(),
});
export type CompleteReceiptInput = z.infer<typeof CompleteReceiptSchema>;

export const CancelReceiptSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  version: z.coerce.number().int().positive(),
});
export type CancelReceiptInput = z.infer<typeof CancelReceiptSchema>;

export const ReceiptLineTrackingSchema = z.object({
  id: UuidSchema,
  receiptLineId: UuidSchema,
  productId: UuidSchema,
  disposition: ReceiptDispositionSchema,
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  qtyBase: z.number().positive(),
  shelfLifeOverrideReason: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type ReceiptLineTracking = z.infer<typeof ReceiptLineTrackingSchema>;

export const ReceiptLineSchema = z.object({
  id: UuidSchema,
  receiptId: UuidSchema,
  inboundLineId: UuidSchema.nullable(),
  clientId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  baseUom: ProductBaseUomSchema.optional(),
  countedUomCode: ProductUomCodeSchema,
  uomMultiplierSnapshot: z.number().positive(),
  countedQty: z.number().min(0),
  acceptedQty: z.number().min(0),
  damagedQty: z.number().min(0),
  rejectedQty: z.number().min(0),
  acceptedBaseQty: z.number().min(0),
  damagedBaseQty: z.number().min(0),
  rejectedBaseQty: z.number().min(0),
  putawayHandoffStatus: PutawayHandoffStatusSchema,
  version: z.number().int().positive(),
  recordedBy: UuidSchema,
  tracking: z.array(ReceiptLineTrackingSchema).optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ReceiptLine = z.infer<typeof ReceiptLineSchema>;

export const ReceiptDiscrepancySchema = z.object({
  id: UuidSchema,
  receiptId: UuidSchema,
  receiptLineId: UuidSchema.nullable(),
  inboundLineId: UuidSchema.nullable(),
  discrepancyType: DiscrepancyTypeSchema,
  expectedBaseQty: z.number(),
  actualBaseQty: z.number(),
  varianceBaseQty: z.number(),
  reason: z.string(),
  resolutionStatus: DiscrepancyResolutionStatusSchema,
  resolvedBy: UuidSchema.nullable(),
  resolvedAt: IsoTimestampSchema.nullable(),
  resolutionNotes: z.string().nullable(),
  createdBy: UuidSchema,
  createdAt: IsoTimestampSchema,
});
export type ReceiptDiscrepancy = z.infer<typeof ReceiptDiscrepancySchema>;

export const ReceiptSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  inboundOrderId: UuidSchema.nullable(),
  grnNumber: z.string(),
  receivingLocationId: UuidSchema,
  quarantineLocationId: UuidSchema.nullable(),
  isBlindReceiving: z.boolean(),
  carrierName: z.string().nullable(),
  vehicleNumber: z.string().nullable(),
  arrivedAt: IsoTimestampSchema.nullable(),
  status: ReceiptStatusSchema,
  hasDiscrepancies: z.boolean(),
  receivedBy: UuidSchema,
  approvedBy: UuidSchema.nullable(),
  approvedAt: IsoTimestampSchema.nullable(),
  approvalReason: z.string().nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  completedAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type Receipt = z.infer<typeof ReceiptSchema>;

export const InboundOrderDetailSchema = InboundOrderSchema.extend({
  lines: z.array(InboundLineSchema),
  receipts: z.array(ReceiptSchema),
});
export type InboundOrderDetail = z.infer<typeof InboundOrderDetailSchema>;

export const ReceiptDetailSchema = ReceiptSchema.extend({
  lines: z.array(ReceiptLineSchema),
  discrepancies: z.array(ReceiptDiscrepancySchema),
  expectedLines: z.array(InboundLineSchema).optional(),
});
export type ReceiptDetail = z.infer<typeof ReceiptDetailSchema>;

export const ReceiptListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  inboundOrderId: UuidSchema.optional(),
  status: ReceiptStatusSchema.optional(),
});
export type ReceiptListQuery = z.infer<typeof ReceiptListQuerySchema>;

export const InboundOrderResponseSchema = createApiSuccessSchema(InboundOrderSchema);
export const InboundOrderDetailResponseSchema = createApiSuccessSchema(InboundOrderDetailSchema);
export const InboundOrderListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(InboundOrderSchema),
);
export const ReceiptResponseSchema = createApiSuccessSchema(ReceiptSchema);
export const ReceiptDetailResponseSchema = createApiSuccessSchema(ReceiptDetailSchema);
export const ReceiptListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(ReceiptSchema),
);
