import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';

export const ShipmentStatusSchema = z.enum([
  'staged',
  'loading',
  'dispatched',
  'exception_hold',
  'cancelled',
]);
export type ShipmentStatus = z.infer<typeof ShipmentStatusSchema>;

export const DispatchLoadStatusSchema = z.enum(['draft', 'loading', 'dispatched', 'cancelled']);
export type DispatchLoadStatus = z.infer<typeof DispatchLoadStatusSchema>;

export const DispatchExceptionTypeSchema = z.enum([
  'damaged_at_dock',
  'missing_package',
  'lpn_mismatch',
  'carrier_no_show',
  'failed_handover',
  'other',
]);
export type DispatchExceptionType = z.infer<typeof DispatchExceptionTypeSchema>;

export const DispatchExceptionResolutionStatusSchema = z.enum(['open', 'reopened', 'cancelled']);
export type DispatchExceptionResolutionStatus = z.infer<
  typeof DispatchExceptionResolutionStatusSchema
>;

export const DispatchExceptionResolutionActionSchema = z.enum(['reopen', 'cancel']);
export type DispatchExceptionResolutionAction = z.infer<
  typeof DispatchExceptionResolutionActionSchema
>;

export const ShipmentPackageSchema = z.object({
  id: UuidSchema,
  shipmentId: UuidSchema,
  packageId: UuidSchema,
  packageNumber: z.string().optional(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  lpnCode: z.string(),
  cartonTypeCode: z.string().nullable().optional(),
  weightKg: z.number().positive().nullable().optional(),
  isActive: z.boolean(),
  verifiedLpnCode: z.string().nullable(),
  verifiedBy: UuidSchema.nullable(),
  verifiedAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
});
export type ShipmentPackage = z.infer<typeof ShipmentPackageSchema>;

export const ShipmentSchema = z.object({
  id: UuidSchema,
  shipmentNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  orderId: UuidSchema,
  orderNumber: z.string().optional(),
  packTaskId: UuidSchema,
  loadId: UuidSchema.nullable(),
  loadNumber: z.string().nullable().optional(),
  dispatchLocationId: UuidSchema.nullable(),
  dispatchLocationCode: z.string().nullable().optional(),
  status: ShipmentStatusSchema,
  consigneeName: z.string().nullable(),
  consigneePhone: z.string().nullable(),
  consigneeEmail: z.string().nullable(),
  deliveryAddressLine1: z.string().nullable(),
  deliveryAddressLine2: z.string().nullable(),
  deliveryCity: z.string().nullable(),
  deliveryState: z.string().nullable(),
  deliveryPostalCode: z.string().nullable(),
  deliveryCountry: z.string().nullable(),
  carrierName: z.string().nullable(),
  serviceLevel: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  vehicleNumber: z.string().nullable(),
  driverName: z.string().nullable(),
  handoverNotes: z.string().nullable(),
  assignedTo: UuidSchema.nullable(),
  assignedToName: z.string().nullable().optional(),
  assignedAt: IsoTimestampSchema.nullable(),
  startedAt: IsoTimestampSchema.nullable(),
  dispatchedBy: UuidSchema.nullable(),
  dispatchedAt: IsoTimestampSchema.nullable(),
  cancelledBy: UuidSchema.nullable(),
  cancelledAt: IsoTimestampSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  packages: z.array(ShipmentPackageSchema).optional(),
  idempotentReplay: z.boolean().optional(),
});
export type Shipment = z.infer<typeof ShipmentSchema>;

export const DispatchLoadSchema = z.object({
  id: UuidSchema,
  loadNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  dispatchLocationId: UuidSchema.nullable(),
  dispatchLocationCode: z.string().nullable().optional(),
  status: DispatchLoadStatusSchema,
  carrierName: z.string().nullable(),
  serviceLevel: z.string().nullable(),
  vehicleNumber: z.string().nullable(),
  driverName: z.string().nullable(),
  trackingReference: z.string().nullable(),
  handoverNotes: z.string().nullable(),
  dispatchedBy: UuidSchema.nullable(),
  dispatchedAt: IsoTimestampSchema.nullable(),
  cancelledBy: UuidSchema.nullable(),
  cancelledAt: IsoTimestampSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  shipments: z.array(ShipmentSchema).optional(),
  idempotentReplay: z.boolean().optional(),
});
export type DispatchLoad = z.infer<typeof DispatchLoadSchema>;

export const DispatchExceptionSchema = z.object({
  id: UuidSchema,
  shipmentId: UuidSchema,
  packageId: UuidSchema.nullable(),
  warehouseId: UuidSchema,
  exceptionType: DispatchExceptionTypeSchema,
  reason: z.string(),
  resolutionStatus: DispatchExceptionResolutionStatusSchema,
  resolutionAction: DispatchExceptionResolutionActionSchema.nullable(),
  reportedBy: UuidSchema,
  reportedAt: IsoTimestampSchema,
  resolvedBy: UuidSchema.nullable(),
  resolvedAt: IsoTimestampSchema.nullable(),
  resolutionNotes: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type DispatchException = z.infer<typeof DispatchExceptionSchema>;

export const DispatchSummarySchema = z.object({
  shipmentId: UuidSchema,
  shipmentNumber: z.string(),
  orderId: UuidSchema,
  orderNumber: z.string().optional(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  status: ShipmentStatusSchema,
  packageCount: z.number().int().min(0),
  verifiedPackageCount: z.number().int().min(0),
  totalWeightKg: z.number().min(0),
  carrierName: z.string().nullable(),
  serviceLevel: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  vehicleNumber: z.string().nullable(),
  driverName: z.string().nullable(),
  consigneeName: z.string().nullable(),
  deliveryAddressLine1: z.string().nullable(),
  deliveryCity: z.string().nullable(),
  deliveryState: z.string().nullable(),
  deliveryPostalCode: z.string().nullable(),
  deliveryCountry: z.string().nullable(),
  dispatchedBy: UuidSchema.nullable(),
  dispatchedAt: IsoTimestampSchema.nullable(),
  handoverNotes: z.string().nullable(),
  packages: z.array(ShipmentPackageSchema),
});
export type DispatchSummary = z.infer<typeof DispatchSummarySchema>;

export const CreateShipmentSchema = z.object({
  orderId: UuidSchema,
  dispatchLocationId: UuidSchema.nullable().optional(),
  loadId: UuidSchema.nullable().optional(),
  consigneeName: z.string().trim().max(160).nullable().optional(),
  consigneePhone: z.string().trim().max(40).nullable().optional(),
  consigneeEmail: z.string().trim().email().max(160).nullable().optional(),
  deliveryAddressLine1: z.string().trim().max(200).nullable().optional(),
  deliveryAddressLine2: z.string().trim().max(200).nullable().optional(),
  deliveryCity: z.string().trim().max(100).nullable().optional(),
  deliveryState: z.string().trim().max(100).nullable().optional(),
  deliveryPostalCode: z.string().trim().max(32).nullable().optional(),
  deliveryCountry: z.string().trim().max(64).nullable().optional(),
  carrierName: z.string().trim().max(120).nullable().optional(),
  serviceLevel: z.string().trim().max(64).nullable().optional(),
  trackingNumber: z.string().trim().max(128).nullable().optional(),
  vehicleNumber: z.string().trim().max(64).nullable().optional(),
  driverName: z.string().trim().max(120).nullable().optional(),
});
export type CreateShipmentInput = z.infer<typeof CreateShipmentSchema>;

export const UpdateShipmentMetadataSchema = z.object({
  dispatchLocationId: UuidSchema.nullable().optional(),
  loadId: UuidSchema.nullable().optional(),
  consigneeName: z.string().trim().max(160).nullable().optional(),
  consigneePhone: z.string().trim().max(40).nullable().optional(),
  consigneeEmail: z.string().trim().email().max(160).nullable().optional(),
  deliveryAddressLine1: z.string().trim().max(200).nullable().optional(),
  deliveryAddressLine2: z.string().trim().max(200).nullable().optional(),
  deliveryCity: z.string().trim().max(100).nullable().optional(),
  deliveryState: z.string().trim().max(100).nullable().optional(),
  deliveryPostalCode: z.string().trim().max(32).nullable().optional(),
  deliveryCountry: z.string().trim().max(64).nullable().optional(),
  carrierName: z.string().trim().max(120).nullable().optional(),
  serviceLevel: z.string().trim().max(64).nullable().optional(),
  trackingNumber: z.string().trim().max(128).nullable().optional(),
  vehicleNumber: z.string().trim().max(64).nullable().optional(),
  driverName: z.string().trim().max(120).nullable().optional(),
  handoverNotes: z.string().trim().max(1000).nullable().optional(),
  version: z.number().int().positive(),
});
export type UpdateShipmentMetadataInput = z.infer<typeof UpdateShipmentMetadataSchema>;

export const ShipmentVersionSchema = z.object({
  version: z.number().int().positive(),
});
export type ShipmentVersionInput = z.infer<typeof ShipmentVersionSchema>;

export const AssignShipmentSchema = z.object({
  assignToUserId: UuidSchema,
  version: z.number().int().positive(),
});
export type AssignShipmentInput = z.infer<typeof AssignShipmentSchema>;

export const AssignShipmentPackagesSchema = z.object({
  packageIds: z.array(UuidSchema).min(1),
  version: z.number().int().positive(),
});
export type AssignShipmentPackagesInput = z.infer<typeof AssignShipmentPackagesSchema>;

export const VerifyShipmentPackageLpnSchema = z.object({
  packageId: UuidSchema,
  lpnCode: z.string().trim().min(1).max(64),
  version: z.number().int().positive(),
});
export type VerifyShipmentPackageLpnInput = z.infer<typeof VerifyShipmentPackageLpnSchema>;

export const ConfirmDispatchSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(128),
  handoverNotes: z.string().trim().max(1000).nullable().optional(),
  version: z.number().int().positive(),
});
export type ConfirmDispatchInput = z.infer<typeof ConfirmDispatchSchema>;

export const CancelShipmentSchema = z.object({
  cancelReason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type CancelShipmentInput = z.infer<typeof CancelShipmentSchema>;

export const ReportDispatchExceptionSchema = z.object({
  packageId: UuidSchema.nullable().optional(),
  exceptionType: DispatchExceptionTypeSchema,
  reason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type ReportDispatchExceptionInput = z.infer<typeof ReportDispatchExceptionSchema>;

export const ResolveDispatchExceptionSchema = z.object({
  resolutionAction: DispatchExceptionResolutionActionSchema,
  resolutionNotes: z.string().trim().min(3).max(500),
});
export type ResolveDispatchExceptionInput = z.infer<typeof ResolveDispatchExceptionSchema>;

export const CreateDispatchLoadSchema = z.object({
  warehouseId: UuidSchema,
  dispatchLocationId: UuidSchema.nullable().optional(),
  carrierName: z.string().trim().max(120).nullable().optional(),
  serviceLevel: z.string().trim().max(64).nullable().optional(),
  vehicleNumber: z.string().trim().max(64).nullable().optional(),
  driverName: z.string().trim().max(120).nullable().optional(),
  trackingReference: z.string().trim().max(120).nullable().optional(),
  handoverNotes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateDispatchLoadInput = z.infer<typeof CreateDispatchLoadSchema>;

export const ConfirmDispatchLoadSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(128),
  handoverNotes: z.string().trim().max(1000).nullable().optional(),
  version: z.number().int().positive(),
});
export type ConfirmDispatchLoadInput = z.infer<typeof ConfirmDispatchLoadSchema>;

export const CancelDispatchLoadSchema = z.object({
  cancelReason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type CancelDispatchLoadInput = z.infer<typeof CancelDispatchLoadSchema>;

export const ShipmentListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  status: ShipmentStatusSchema.optional(),
  orderId: UuidSchema.optional(),
  loadId: UuidSchema.optional(),
  assignedTo: UuidSchema.optional(),
});
export type ShipmentListQuery = z.infer<typeof ShipmentListQuerySchema>;

export const DispatchLoadListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  status: DispatchLoadStatusSchema.optional(),
});
export type DispatchLoadListQuery = z.infer<typeof DispatchLoadListQuerySchema>;

export const DispatchExceptionListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  shipmentId: UuidSchema.optional(),
  resolutionStatus: DispatchExceptionResolutionStatusSchema.optional(),
});
export type DispatchExceptionListQuery = z.infer<typeof DispatchExceptionListQuerySchema>;

export const ShipmentListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(ShipmentSchema),
);
export const DispatchLoadListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(DispatchLoadSchema),
);
export const DispatchExceptionListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(DispatchExceptionSchema),
);
