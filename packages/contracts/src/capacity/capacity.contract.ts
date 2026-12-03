import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const CompatibilityOutcomeSchema = z.enum([
  'compatible',
  'compatible_with_warning',
  'incompatible',
  'insufficient_data',
  'requires_override',
]);
export type CompatibilityOutcome = z.infer<typeof CompatibilityOutcomeSchema>;

export const CompatibilityReasonSchema = z.object({
  code: z.string(),
  severity: z.enum(['blocking', 'warning', 'info']),
  message: z.string(),
});
export type CompatibilityReason = z.infer<typeof CompatibilityReasonSchema>;

export const LocationUtilizationSchema = z.object({
  locationId: UuidSchema,
  locationCode: z.string(),
  zoneId: UuidSchema,
  zoneCode: z.string(),
  warehouseId: UuidSchema,
  capacityEnforcement: z.enum(['none', 'advisory', 'strict']),
  usableCapacityPct: z.number(),
  maxVolumeM3: z.number().nullable(),
  usableMaxVolumeM3: z.number().nullable(),
  occupiedVolumeM3: z.number(),
  pendingVolumeM3: z.number(),
  volumeUtilizationPct: z.number().nullable(),
  maxWeightKg: z.number().nullable(),
  occupiedWeightKg: z.number(),
  pendingWeightKg: z.number(),
  weightUtilizationPct: z.number().nullable(),
  maxUnits: z.number().int().nullable(),
  occupiedUnits: z.number(),
  pendingUnits: z.number(),
  unitUtilizationPct: z.number().nullable(),
  hasIncompleteProductDimensions: z.boolean(),
  isOverCapacity: z.boolean(),
});
export type LocationUtilization = z.infer<typeof LocationUtilizationSchema>;

export const WarehouseCapacityOverviewSchema = z.object({
  warehouseId: UuidSchema,
  totalLocations: z.number().int().nonnegative(),
  configuredCapacityLocations: z.number().int().nonnegative(),
  incompleteConfigLocations: z.number().int().nonnegative(),
  overCapacityLocations: z.number().int().nonnegative(),
  totalUsableVolumeM3: z.number().nonnegative(),
  totalOccupiedVolumeM3: z.number().nonnegative(),
  avgVolumeUtilizationPct: z.number().nullable(),
  totalMaxWeightKg: z.number().nonnegative(),
  totalOccupiedWeightKg: z.number().nonnegative(),
  avgWeightUtilizationPct: z.number().nullable(),
  openViolationsCount: z.number().int().nonnegative(),
});
export type WarehouseCapacityOverview = z.infer<typeof WarehouseCapacityOverviewSchema>;

export const UpdateLocationCapacityProfileSchema = z.object({
  usableCapacityPct: z.number().positive().max(100).optional(),
  maxPallets: z.number().int().positive().nullable().optional(),
  maxCases: z.number().int().positive().nullable().optional(),
  maxStackHeightCm: z.number().positive().nullable().optional(),
  maxStackLayers: z.number().int().positive().nullable().optional(),
  isMixedSkuAllowed: z.boolean().optional(),
  envTempMinC: z.number().nullable().optional(),
  envTempMaxC: z.number().nullable().optional(),
  envTargetTempC: z.number().nullable().optional(),
  envHumidityMinPct: z.number().min(0).max(100).nullable().optional(),
  envHumidityMaxPct: z.number().min(0).max(100).nullable().optional(),
  isFoodGrade: z.boolean().nullable().optional(),
  isSecureStorage: z.boolean().nullable().optional(),
  allowedSegregationGroups: z.array(z.string()).nullable().optional(),
});
export type UpdateLocationCapacityProfileInput = z.infer<typeof UpdateLocationCapacityProfileSchema>;

export const UpdateZoneEnvironmentalProfileSchema = z.object({
  envTempMinC: z.number().nullable().optional(),
  envTempMaxC: z.number().nullable().optional(),
  envTargetTempC: z.number().nullable().optional(),
  envHumidityMinPct: z.number().min(0).max(100).nullable().optional(),
  envHumidityMaxPct: z.number().min(0).max(100).nullable().optional(),
  isFoodGrade: z.boolean().optional(),
  isSecureStorage: z.boolean().optional(),
  allowedSegregationGroups: z.array(z.string()).optional(),
});
export type UpdateZoneEnvironmentalProfileInput = z.infer<typeof UpdateZoneEnvironmentalProfileSchema>;

export const CompatibilityCheckRequestSchema = z.object({
  warehouseId: UuidSchema,
  locationId: UuidSchema,
  productId: UuidSchema,
  qtyBase: z.coerce.number().positive().default(1),
});
export type CompatibilityCheckRequest = z.infer<typeof CompatibilityCheckRequestSchema>;

export const CompatibilityCheckResultSchema = z.object({
  warehouseId: UuidSchema,
  locationId: UuidSchema,
  locationCode: z.string(),
  productId: UuidSchema,
  skuCode: z.string(),
  qtyBase: z.number().positive(),
  outcome: CompatibilityOutcomeSchema,
  reasons: z.array(CompatibilityReasonSchema),
  utilization: LocationUtilizationSchema,
});
export type CompatibilityCheckResult = z.infer<typeof CompatibilityCheckResultSchema>;

export const RecordEnvironmentalReadingSchema = z.object({
  warehouseId: UuidSchema,
  zoneId: UuidSchema.optional(),
  locationId: UuidSchema.optional(),
  sourceSystem: z.string().trim().min(1).max(60).default('manual'),
  deviceId: z.string().trim().max(120).optional(),
  recordedTempC: z.number().optional(),
  recordedHumidityPct: z.number().min(0).max(100).optional(),
});
export type RecordEnvironmentalReadingInput = z.infer<typeof RecordEnvironmentalReadingSchema>;

export const EnvironmentalViolationStatusSchema = z.enum([
  'open',
  'acknowledged',
  'investigating',
  'resolved',
  'closed',
]);
export type EnvironmentalViolationStatus = z.infer<typeof EnvironmentalViolationStatusSchema>;

export const EnvironmentalViolationSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  zoneId: UuidSchema.nullable(),
  zoneCode: z.string().nullable().optional(),
  locationId: UuidSchema.nullable(),
  locationCode: z.string().nullable().optional(),
  readingId: UuidSchema,
  violationType: z.enum(['temperature_high', 'temperature_low', 'humidity_high', 'humidity_low']),
  measuredValue: z.number(),
  thresholdMin: z.number().nullable(),
  thresholdMax: z.number().nullable(),
  affectedSkuCount: z.number().int().nonnegative(),
  affectedQtyBase: z.number().nonnegative(),
  status: EnvironmentalViolationStatusSchema,
  resolutionNotes: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type EnvironmentalViolation = z.infer<typeof EnvironmentalViolationSchema>;

export const UpdateViolationStatusSchema = z.object({
  status: EnvironmentalViolationStatusSchema,
  resolutionNotes: z.string().max(500).optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export type UpdateViolationStatusInput = z.infer<typeof UpdateViolationStatusSchema>;
