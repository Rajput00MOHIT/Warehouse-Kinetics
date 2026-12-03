import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const PutWallStatusSchema = z.enum(['active', 'inactive', 'maintenance']);
export type PutWallStatus = z.infer<typeof PutWallStatusSchema>;

export const CompartmentStatusSchema = z.enum([
  'available',
  'assigned',
  'consolidating',
  'consolidated',
  'exception_hold',
]);
export type CompartmentStatus = z.infer<typeof CompartmentStatusSchema>;

export const PutWallItemSchema = z.object({
  id: UuidSchema,
  compartmentId: UuidSchema,
  orderId: UuidSchema,
  orderLineId: UuidSchema,
  pickTaskLineId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  expectedQtyBase: z.number().positive(),
  placedQtyBase: z.number().nonnegative(),
  status: z.enum(['pending', 'partial', 'placed', 'exception', 'released']),
});
export type PutWallItem = z.infer<typeof PutWallItemSchema>;

export const PutWallCompartmentSchema = z.object({
  id: UuidSchema,
  putWallId: UuidSchema,
  warehouseId: UuidSchema,
  compartmentCode: z.string(),
  barcodeValue: z.string(),
  status: CompartmentStatusSchema,
  currentWaveId: UuidSchema.nullable(),
  currentOrderId: UuidSchema.nullable(),
  currentOrderNumber: z.string().nullable().optional(),
  currentClientId: UuidSchema.nullable(),
  assignedAt: IsoTimestampSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
  items: z.array(PutWallItemSchema).optional(),
  version: z.number().int().positive(),
});
export type PutWallCompartment = z.infer<typeof PutWallCompartmentSchema>;

export const PutWallSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  wallCode: z.string(),
  name: z.string(),
  zoneId: UuidSchema.nullable(),
  status: PutWallStatusSchema,
  totalCompartments: z.number().int().positive(),
  compartments: z.array(PutWallCompartmentSchema).optional(),
  createdAt: IsoTimestampSchema,
});
export type PutWall = z.infer<typeof PutWallSchema>;

export const CreatePutWallRequestSchema = z.object({
  warehouseId: UuidSchema,
  wallCode: z.string().min(1).max(32),
  name: z.string().min(1).max(120),
  zoneId: UuidSchema.optional(),
  totalCompartments: z.number().int().min(1).max(200),
});
export type CreatePutWallRequest = z.infer<typeof CreatePutWallRequestSchema>;

export const AssignPutWallRequestSchema = z.object({
  waveId: UuidSchema.optional(),
  orderId: UuidSchema.optional(),
});
export type AssignPutWallRequest = z.infer<typeof AssignPutWallRequestSchema>;

export const ScanPutWallRequestSchema = z.object({
  skuOrBarcode: z.string().min(1).max(128),
  qtyBase: z.number().positive().default(1),
  exceptionType: z.enum(['shortage', 'damaged']).optional(),
  notes: z.string().max(500).optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
});
export type ScanPutWallRequest = z.infer<typeof ScanPutWallRequestSchema>;

export const CartonTypeSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable(),
  cartonCode: z.string(),
  name: z.string(),
  internalLengthCm: z.number().positive(),
  internalWidthCm: z.number().positive(),
  internalHeightCm: z.number().positive(),
  maxWeightKg: z.number().positive(),
  tareWeightKg: z.number().nonnegative(),
  bufferPercent: z.number().min(0).max(40),
  isActive: z.boolean(),
  createdAt: IsoTimestampSchema,
});
export type CartonType = z.infer<typeof CartonTypeSchema>;

export const CreateCartonTypeRequestSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema.optional(),
  cartonCode: z.string().min(1).max(48),
  name: z.string().min(1).max(120),
  internalLengthCm: z.number().positive(),
  internalWidthCm: z.number().positive(),
  internalHeightCm: z.number().positive(),
  maxWeightKg: z.number().positive(),
  tareWeightKg: z.number().nonnegative().default(0.2),
  bufferPercent: z.number().min(0).max(40).default(5),
});
export type CreateCartonTypeRequest = z.infer<typeof CreateCartonTypeRequestSchema>;

export const CartonPlacementSchema = z.object({
  productId: UuidSchema,
  skuCode: z.string(),
  x: z.number().nonnegative(),
  y: z.number().nonnegative(),
  z: z.number().nonnegative(),
  lengthCm: z.number().positive(),
  widthCm: z.number().positive(),
  heightCm: z.number().positive(),
  weightKg: z.number().positive(),
  isFragile: z.boolean(),
});
export type CartonPlacement = z.infer<typeof CartonPlacementSchema>;

export const PackedCartonResultSchema = z.object({
  cartonTypeId: UuidSchema,
  cartonCode: z.string(),
  cartonName: z.string(),
  volumetricUtilizationPct: z.number().min(0).max(100),
  packedWeightKg: z.number().nonnegative(),
  totalWeightWithTareKg: z.number().nonnegative(),
  maxWeightKg: z.number().positive(),
  itemCount: z.number().int().positive(),
  placements: z.array(CartonPlacementSchema),
});
export type PackedCartonResult = z.infer<typeof PackedCartonResultSchema>;

export const CartonRejectionReasonSchema = z.object({
  cartonCode: z.string(),
  reason: z.string(),
});
export type CartonRejectionReason = z.infer<typeof CartonRejectionReasonSchema>;

export const RecommendCartonizationRequestSchema = z.object({
  warehouseId: UuidSchema,
  orderId: UuidSchema,
  packTaskId: UuidSchema.optional(),
});
export type RecommendCartonizationRequest = z.infer<typeof RecommendCartonizationRequestSchema>;

export const CartonizationPlanSchema = z.object({
  id: UuidSchema,
  planNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable(),
  orderId: UuidSchema.nullable(),
  packTaskId: UuidSchema.nullable(),
  totalItemsCount: z.number().int().nonnegative(),
  totalWeightKg: z.number().nonnegative(),
  totalItemVolumeCm3: z.number().nonnegative(),
  recommendedCartonsCount: z.number().int().nonnegative(),
  status: z.enum(['recommended', 'accepted', 'overridden', 'failed']),
  selectedCartonCodes: z.array(z.string()),
  cartons: z.array(PackedCartonResultSchema),
  rejectionReasons: z.array(CartonRejectionReasonSchema),
  missingDimensionSkus: z.array(z.string()),
  overrideReason: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type CartonizationPlan = z.infer<typeof CartonizationPlanSchema>;

export const DecideCartonizationPlanRequestSchema = z.object({
  decision: z.enum(['accepted', 'overridden']),
  selectedCartonCodes: z.array(z.string()).optional(),
  overrideReason: z.string().max(500).optional(),
});
export type DecideCartonizationPlanRequest = z.infer<typeof DecideCartonizationPlanRequestSchema>;
