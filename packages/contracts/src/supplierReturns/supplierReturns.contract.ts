import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const SupplierReturnStatusSchema = z.enum([
  'draft',
  'approved',
  'shipped',
  'debit_issued',
  'settled',
  'cancelled',
]);
export type SupplierReturnStatus = z.infer<typeof SupplierReturnStatusSchema>;

export const SupplierReturnLineSchema = z.object({
  id: UuidSchema,
  supplierReturnId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string().optional(),
  locationId: UuidSchema,
  locationCode: z.string().optional(),
  stockState: z.enum(['available', 'quarantined', 'blocked', 'damaged']),
  batchNumber: z.string().nullable(),
  qtyBase: z.number().positive(),
  unitCost: z.number().nonnegative(),
  lineDebitAmount: z.number().nonnegative(),
  ledgerEntryId: UuidSchema.nullable(),
  reasonNotes: z.string().nullable(),
});
export type SupplierReturnLine = z.infer<typeof SupplierReturnLineSchema>;

export const SupplierReturnOrderSchema = z.object({
  id: UuidSchema,
  returnNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  supplierName: z.string(),
  sourceInboundOrderId: UuidSchema.nullable(),
  sourceDamageIncidentId: UuidSchema.nullable(),
  status: SupplierReturnStatusSchema,
  reasonCode: z.string(),
  notes: z.string().nullable(),
  totalQtyBase: z.number().nonnegative(),
  totalDebitAmount: z.number().nonnegative(),
  currency: z.string(),
  debitNoteNumber: z.string().nullable(),
  requestedBy: UuidSchema,
  approvedBy: UuidSchema.nullable(),
  approvedAt: IsoTimestampSchema.nullable(),
  shippedBy: UuidSchema.nullable(),
  shippedAt: IsoTimestampSchema.nullable(),
  debitIssuedBy: UuidSchema.nullable(),
  debitIssuedAt: IsoTimestampSchema.nullable(),
  settledBy: UuidSchema.nullable(),
  settledAt: IsoTimestampSchema.nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  lines: z.array(SupplierReturnLineSchema).optional(),
});
export type SupplierReturnOrder = z.infer<typeof SupplierReturnOrderSchema>;

export const CreateSupplierReturnSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  supplierName: z.string().trim().min(2).max(160),
  sourceInboundOrderId: UuidSchema.optional(),
  sourceDamageIncidentId: UuidSchema.optional(),
  reasonCode: z.string().trim().min(2).max(48).default('defective_inbound'),
  currency: z.string().trim().length(3).default('INR'),
  notes: z.string().trim().max(500).optional(),
  lines: z
    .array(
      z.object({
        productId: UuidSchema,
        locationId: UuidSchema,
        stockState: z.enum(['available', 'quarantined', 'blocked', 'damaged']).default('quarantined'),
        batchNumber: z.string().trim().max(100).optional(),
        qtyBase: z.coerce.number().positive(),
        unitCost: z.coerce.number().nonnegative().default(0),
        reasonNotes: z.string().trim().max(300).optional(),
      }),
    )
    .min(1),
});
export type CreateSupplierReturnInput = z.infer<typeof CreateSupplierReturnSchema>;

export const SupplierReturnVersionSchema = z.object({
  version: z.coerce.number().int().positive(),
  debitNoteNumber: z.string().trim().min(2).max(48).optional(),
});
export type SupplierReturnVersionInput = z.infer<typeof SupplierReturnVersionSchema>;
