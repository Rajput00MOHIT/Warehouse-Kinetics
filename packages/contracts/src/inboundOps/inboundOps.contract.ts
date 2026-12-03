import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const ContainerStatusSchema = z.enum([
  'expected',
  'arrived',
  'gate_verified',
  'dock_assigned',
  'ready_for_unloading',
  'unloading_in_progress',
  'partially_unloaded',
  'unloaded',
  'inspection_pending',
  'reconciled',
  'closed',
  'cancelled',
  'exception',
]);
export type ContainerStatus = z.infer<typeof ContainerStatusSchema>;

export const ContainerConditionSchema = z.enum([
  'good',
  'damaged',
  'wet',
  'broken_seal',
  'temperature_excursion',
]);
export type ContainerCondition = z.infer<typeof ContainerConditionSchema>;

export const InboundContainerSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  containerNumber: z.string(),
  containerType: z.string(),
  carrierRef: z.string().nullable(),
  sealNumber: z.string().nullable(),
  sealVerified: z.boolean(),
  sealDiscrepancyNotes: z.string().nullable(),
  gatePassId: UuidSchema.nullable(),
  dockLocationId: UuidSchema.nullable(),
  dockLocationCode: z.string().nullable().optional(),
  unloadingPriority: z.enum(['normal', 'high', 'urgent']),
  containerCondition: ContainerConditionSchema,
  status: ContainerStatusSchema,
  inboundOrderIds: z.array(UuidSchema),
  notes: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type InboundContainer = z.infer<typeof InboundContainerSchema>;

export const CreateInboundContainerSchema = z.object({
  warehouseId: UuidSchema,
  containerNumber: z.string().trim().min(2).max(64),
  containerType: z.string().trim().min(2).max(40).default('40ft'),
  carrierRef: z.string().trim().max(120).optional(),
  sealNumber: z.string().trim().max(64).optional(),
  gatePassId: UuidSchema.optional(),
  dockLocationId: UuidSchema.optional(),
  unloadingPriority: z.enum(['normal', 'high', 'urgent']).default('normal'),
  inboundOrderIds: z.array(UuidSchema).default([]),
  notes: z.string().max(1000).optional(),
});
export type CreateInboundContainerInput = z.infer<typeof CreateInboundContainerSchema>;

export const UpdateContainerStatusSchema = z.object({
  status: ContainerStatusSchema,
  dockLocationId: UuidSchema.optional(),
  sealVerified: z.boolean().optional(),
  sealDiscrepancyNotes: z.string().max(500).optional(),
  containerCondition: ContainerConditionSchema.optional(),
  notes: z.string().max(1000).optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export type UpdateContainerStatusInput = z.infer<typeof UpdateContainerStatusSchema>;

export const PalletStatusSchema = z.enum([
  'open',
  'closed',
  'staged',
  'putaway_handed_off',
  'cancelled',
]);
export type PalletStatus = z.infer<typeof PalletStatusSchema>;

export const InboundPalletItemSchema = z.object({
  id: UuidSchema,
  palletId: UuidSchema,
  receiptLineId: UuidSchema.nullable(),
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  packagingLevel: z.string(),
  qtyBase: z.number().positive(),
  batchNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  serialNumber: z.string().nullable(),
});
export type InboundPalletItem = z.infer<typeof InboundPalletItemSchema>;

export const InboundPalletSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  containerId: UuidSchema.nullable(),
  receiptId: UuidSchema.nullable(),
  palletNumber: z.string(),
  ssccCode: z.string().nullable(),
  isMixedSkuAllowed: z.boolean(),
  palletCondition: z.enum(['good', 'damaged', 'wet', 'repack_required']),
  grossWeightKg: z.number().positive().nullable(),
  tareWeightKg: z.number().nonnegative().nullable(),
  stagingLocationId: UuidSchema.nullable(),
  stagingLocationCode: z.string().nullable().optional(),
  status: PalletStatusSchema,
  reopenReason: z.string().nullable(),
  items: z.array(InboundPalletItemSchema),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type InboundPallet = z.infer<typeof InboundPalletSchema>;

export const CreateInboundPalletSchema = z.object({
  warehouseId: UuidSchema,
  containerId: UuidSchema.optional(),
  receiptId: UuidSchema.optional(),
  palletNumber: z.string().trim().min(2).max(64),
  ssccCode: z.string().trim().max(64).optional(),
  isMixedSkuAllowed: z.boolean().default(true),
  palletCondition: z.enum(['good', 'damaged', 'wet', 'repack_required']).default('good'),
  grossWeightKg: z.coerce.number().positive().optional(),
  tareWeightKg: z.coerce.number().nonnegative().optional(),
  stagingLocationId: UuidSchema.optional(),
});
export type CreateInboundPalletInput = z.infer<typeof CreateInboundPalletSchema>;

export const AddPalletItemSchema = z.object({
  receiptLineId: UuidSchema.optional(),
  productId: UuidSchema,
  packagingLevel: z.string().trim().min(1).max(30).default('each'),
  qtyBase: z.coerce.number().positive(),
  batchNumber: z.string().trim().max(100).optional(),
  expiryDate: z.string().optional(),
  serialNumber: z.string().trim().max(120).optional(),
});
export type AddPalletItemInput = z.infer<typeof AddPalletItemSchema>;

export const ReopenPalletSchema = z.object({
  reason: z.string().trim().min(3).max(500),
  expectedVersion: z.number().int().positive().optional(),
});
export type ReopenPalletInput = z.infer<typeof ReopenPalletSchema>;

export const QcInspectionTypeSchema = z.enum([
  'visual',
  'packaging',
  'quantity',
  'barcode_identity',
  'physical_condition',
  'lot_batch',
  'expiry',
  'temperature',
  'product_spec',
  'documentation',
]);
export type QcInspectionType = z.infer<typeof QcInspectionTypeSchema>;

export const QcOutcomeSchema = z.enum([
  'accepted',
  'accepted_with_warning',
  'rejected',
  'partially_accepted',
  'quarantined',
  'awaiting_further_inspection',
]);
export type QcOutcome = z.infer<typeof QcOutcomeSchema>;

export const InboundQcInspectionSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  containerId: UuidSchema.nullable(),
  receiptId: UuidSchema.nullable(),
  receiptLineId: UuidSchema.nullable(),
  palletId: UuidSchema.nullable(),
  productId: UuidSchema,
  skuCode: z.string().optional(),
  inspectionType: QcInspectionTypeSchema,
  expectedValue: z.string().nullable(),
  observedValue: z.string().nullable(),
  inspectedQtyBase: z.number().nonnegative(),
  acceptedQtyBase: z.number().nonnegative(),
  rejectedQtyBase: z.number().nonnegative(),
  quarantinedQtyBase: z.number().nonnegative(),
  outcome: QcOutcomeSchema,
  reasonCode: z.string().nullable(),
  notes: z.string().nullable(),
  evidenceUrls: z.array(z.string()),
  status: z.enum(['pending', 'completed', 'approved', 'rejected']),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type InboundQcInspection = z.infer<typeof InboundQcInspectionSchema>;

export const CreateQcInspectionSchema = z.object({
  warehouseId: UuidSchema,
  containerId: UuidSchema.optional(),
  receiptId: UuidSchema.optional(),
  receiptLineId: UuidSchema.optional(),
  palletId: UuidSchema.optional(),
  productId: UuidSchema,
  inspectionType: QcInspectionTypeSchema,
  expectedValue: z.string().max(255).optional(),
  observedValue: z.string().max(255).optional(),
  inspectedQtyBase: z.coerce.number().nonnegative(),
  acceptedQtyBase: z.coerce.number().nonnegative().default(0),
  rejectedQtyBase: z.coerce.number().nonnegative().default(0),
  quarantinedQtyBase: z.coerce.number().nonnegative().default(0),
  outcome: QcOutcomeSchema,
  reasonCode: z.string().max(80).optional(),
  notes: z.string().max(1000).optional(),
  evidenceUrls: z.array(z.string().url()).default([]),
});
export type CreateQcInspectionInput = z.infer<typeof CreateQcInspectionSchema>;

export const DecideQcInspectionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  notes: z.string().max(1000).optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export type DecideQcInspectionInput = z.infer<typeof DecideQcInspectionSchema>;

export const InboundOpsOverviewSchema = z.object({
  warehouseId: UuidSchema,
  expectedContainers: z.number().int().nonnegative(),
  activeUnloadingContainers: z.number().int().nonnegative(),
  openPallets: z.number().int().nonnegative(),
  closedPallets: z.number().int().nonnegative(),
  pendingQcInspections: z.number().int().nonnegative(),
  quarantinedOrRejectedQtyBase: z.number().nonnegative(),
});
export type InboundOpsOverview = z.infer<typeof InboundOpsOverviewSchema>;
