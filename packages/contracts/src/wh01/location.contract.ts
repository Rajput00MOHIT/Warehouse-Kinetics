import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { CodePattern, OptionalGlnSchema } from './warehouse.contract.js';
import { ClientAllocationModeSchema } from './zone.contract.js';

export const LocationLevelTypeSchema = z.enum([
  'zone_area',
  'aisle',
  'rack',
  'shelf',
  'bin',
  'floor_bay',
  'dock',
  'staging_bay',
]);
export type LocationLevelType = z.infer<typeof LocationLevelTypeSchema>;

export const STRUCTURAL_LEVEL_TYPES: readonly LocationLevelType[] = [
  'zone_area',
  'aisle',
  'rack',
  'shelf',
];

export const PERMITTED_PARENT_LEVELS: Record<LocationLevelType, readonly (LocationLevelType | null)[]> = {
  zone_area: [null],
  aisle: [null],
  rack: ['aisle'],
  shelf: ['rack'],
  bin: ['shelf'],
  floor_bay: [null, 'zone_area'],
  dock: [null, 'zone_area'],
  staging_bay: [null, 'zone_area'],
};

export const LocationTypeSchema = z.enum([
  'storage',
  'picking',
  'receiving',
  'staging',
  'quarantine',
  'dispatch',
  'dock',
  'yard',
]);
export type LocationType = z.infer<typeof LocationTypeSchema>;

export const CapacityEnforcementSchema = z.enum(['strict', 'advisory', 'none']);
export type CapacityEnforcement = z.infer<typeof CapacityEnforcementSchema>;

export const WeightUnitSchema = z.enum(['kg', 'g', 'lb']);
export const VolumeUnitSchema = z.enum(['cbm', 'cft', 'l']);
export const UnitOfMeasureSchema = z.enum(['unit', 'carton', 'pallet']);
export const DimensionUnitSchema = z.enum(['cm', 'm', 'in']);

export const ClientAllocationOverrideSchema = z.enum(['inherit', 'shared', 'dedicated']);
export type ClientAllocationOverride = z.infer<typeof ClientAllocationOverrideSchema>;

export const LocationStatusSchema = z.enum(['active', 'blocked', 'inactive']);
export type LocationStatus = z.infer<typeof LocationStatusSchema>;

export const LocationCapacityInputSchema = z
  .object({
    capacityEnforcement: CapacityEnforcementSchema.default('advisory'),
    maxWeight: z.coerce.number().positive().nullable().optional(),
    weightUnit: WeightUnitSchema.nullable().optional(),
    maxVolume: z.coerce.number().positive().nullable().optional(),
    volumeUnit: VolumeUnitSchema.nullable().optional(),
    maxUnits: z.coerce.number().int().positive().nullable().optional(),
    unitOfMeasure: UnitOfMeasureSchema.nullable().optional(),
    lengthVal: z.coerce.number().positive().nullable().optional(),
    widthVal: z.coerce.number().positive().nullable().optional(),
    heightVal: z.coerce.number().positive().nullable().optional(),
    dimensionUnit: DimensionUnitSchema.nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.maxWeight != null && !val.weightUnit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['weightUnit'],
        message: 'weightUnit is required when maxWeight is specified.',
      });
    }
    if (val.maxVolume != null && !val.volumeUnit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['volumeUnit'],
        message: 'volumeUnit is required when maxVolume is specified.',
      });
    }
    if (val.maxUnits != null && !val.unitOfMeasure) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['unitOfMeasure'],
        message: 'unitOfMeasure is required when maxUnits is specified.',
      });
    }
    const dimFields = [val.lengthVal, val.widthVal, val.heightVal, val.dimensionUnit];
    const presentCount = dimFields.filter((f) => f != null).length;
    if (presentCount > 0 && presentCount < 4) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dimensionUnit'],
        message: 'All dimensions (length, width, height) and dimensionUnit must be provided together.',
      });
    }
  });

export const LocationSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  zoneId: UuidSchema,
  parentLocationId: UuidSchema.nullable(),
  locationCode: z.string().regex(CodePattern),
  barcodeValue: z.string().min(2).max(128),
  qrPayload: z.string().min(4).max(256),
  levelType: LocationLevelTypeSchema,
  locationType: LocationTypeSchema,
  isLeafStorable: z.boolean(),
  isPutawayEligible: z.boolean(),
  isPickingEligible: z.boolean(),
  isReplenishmentEligible: z.boolean(),
  isReceivingEligible: z.boolean(),
  isDispatchEligible: z.boolean(),
  capacityEnforcement: CapacityEnforcementSchema,
  maxWeight: z.number().nullable(),
  weightUnit: WeightUnitSchema.nullable(),
  maxVolume: z.number().nullable(),
  volumeUnit: VolumeUnitSchema.nullable(),
  maxUnits: z.number().int().nullable(),
  unitOfMeasure: UnitOfMeasureSchema.nullable(),
  lengthVal: z.number().nullable(),
  widthVal: z.number().nullable(),
  heightVal: z.number().nullable(),
  dimensionUnit: DimensionUnitSchema.nullable(),
  clientAllocationOverride: ClientAllocationOverrideSchema,
  overrideClientId: UuidSchema.nullable(),
  overrideClientCode: z.string().nullable().optional(),
  effectiveClientMode: ClientAllocationModeSchema,
  effectiveClientId: UuidSchema.nullable(),
  effectiveClientCode: z.string().nullable().optional(),
  status: LocationStatusSchema,
  blockReason: z.string().nullable(),
  buildingCode: z.string().nullable().optional(),
  floorCode: z.string().nullable().optional(),
  gln: z.string().nullable().optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type Location = z.infer<typeof LocationSchema>;

export const CreateLocationSchema = z
  .object({
    zoneId: UuidSchema,
    parentLocationId: UuidSchema.nullable().optional(),
    locationCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(CodePattern, 'Uppercase alphanumeric, 2-48 chars'),
    barcodeValue: z.string().trim().toUpperCase().min(2).max(128).optional(),
    levelType: LocationLevelTypeSchema,
    locationType: LocationTypeSchema.default('storage'),
    isPutawayEligible: z.boolean().optional(),
    isPickingEligible: z.boolean().optional(),
    isReplenishmentEligible: z.boolean().optional(),
    isReceivingEligible: z.boolean().optional(),
    isDispatchEligible: z.boolean().optional(),
    capacity: LocationCapacityInputSchema.optional(),
    clientAllocationOverride: ClientAllocationOverrideSchema.default('inherit'),
    overrideClientId: UuidSchema.nullable().optional(),
    buildingCode: z.string().trim().toUpperCase().max(32).nullable().optional(),
    floorCode: z.string().trim().toUpperCase().max(32).nullable().optional(),
    gln: OptionalGlnSchema,
  })
  .superRefine((val, ctx) => {
    if (val.clientAllocationOverride === 'dedicated' && !val.overrideClientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['overrideClientId'],
        message: 'overrideClientId is required when clientAllocationOverride is dedicated.',
      });
    }
    if (val.clientAllocationOverride !== 'dedicated' && val.overrideClientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['overrideClientId'],
        message: 'overrideClientId must be empty unless clientAllocationOverride is dedicated.',
      });
    }
  });
export type CreateLocationInput = z.infer<typeof CreateLocationSchema>;

export const UpdateLocationSchema = z
  .object({
    parentLocationId: UuidSchema.nullable().optional(),
    barcodeValue: z.string().trim().toUpperCase().min(2).max(128).optional(),
    locationType: LocationTypeSchema.optional(),
    isPutawayEligible: z.boolean().optional(),
    isPickingEligible: z.boolean().optional(),
    isReplenishmentEligible: z.boolean().optional(),
    isReceivingEligible: z.boolean().optional(),
    isDispatchEligible: z.boolean().optional(),
    capacity: LocationCapacityInputSchema.optional(),
    capacityChangeReason: z.string().trim().min(5).max(300).optional(),
    clientAllocationOverride: ClientAllocationOverrideSchema.optional(),
    overrideClientId: UuidSchema.nullable().optional(),
    buildingCode: z.string().trim().toUpperCase().max(32).nullable().optional(),
    floorCode: z.string().trim().toUpperCase().max(32).nullable().optional(),
    gln: OptionalGlnSchema,
  })
  .superRefine((val, ctx) => {
    if (val.clientAllocationOverride === 'dedicated' && !val.overrideClientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['overrideClientId'],
        message: 'overrideClientId is required when clientAllocationOverride is dedicated.',
      });
    }
    if (val.capacity && !val.capacityChangeReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['capacityChangeReason'],
        message: 'capacityChangeReason is required when updating capacity limits.',
      });
    }
  });
export type UpdateLocationInput = z.infer<typeof UpdateLocationSchema>;

export const LocationStatusChangeSchema = z.object({
  status: LocationStatusSchema,
  reason: z.string().trim().min(5).max(300),
});
export type LocationStatusChangeInput = z.infer<typeof LocationStatusChangeSchema>;

export const LocationListQuerySchema = PaginationQuerySchema.extend({
  zoneId: UuidSchema.optional(),
  parentLocationId: UuidSchema.optional(),
  locationType: LocationTypeSchema.optional(),
  levelType: LocationLevelTypeSchema.optional(),
  status: LocationStatusSchema.optional(),
  search: z.string().trim().max(100).optional(),
});
export type LocationListQuery = z.infer<typeof LocationListQuerySchema>;

export const BulkLocationPreviewSchema = z.object({
  zoneId: UuidSchema,
  parentLocationId: UuidSchema.nullable().optional(),
  prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,24}$/, 'Alphanumeric prefix'),
  levelType: LocationLevelTypeSchema,
  locationType: LocationTypeSchema.default('storage'),
  rangeStart: z.coerce.number().int().min(1).max(9999),
  rangeEnd: z.coerce.number().int().min(1).max(9999),
  padWidth: z.coerce.number().int().min(1).max(4).default(2),
  capacity: LocationCapacityInputSchema.optional(),
});
export type BulkLocationPreviewInput = z.infer<typeof BulkLocationPreviewSchema>;

export const BulkLocationPreviewItemSchema = z.object({
  locationCode: z.string(),
  barcodeValue: z.string(),
  qrPayload: z.string(),
  conflict: z.boolean(),
  conflictReason: z.string().nullable(),
});

export const BulkLocationPreviewResultSchema = z.object({
  totalCount: z.number().int().min(0),
  conflictCount: z.number().int().min(0),
  items: z.array(BulkLocationPreviewItemSchema),
});
export type BulkLocationPreviewResult = z.infer<typeof BulkLocationPreviewResultSchema>;

export const BulkLocationCreateSchema = BulkLocationPreviewSchema.extend({
  skipConflicts: z.boolean().default(false),
});
export type BulkLocationCreateInput = z.infer<typeof BulkLocationCreateSchema>;

export const LocationResponseSchema = createApiSuccessSchema(LocationSchema);
export const LocationListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(LocationSchema),
);
export const BulkLocationPreviewResponseSchema = createApiSuccessSchema(BulkLocationPreviewResultSchema);
export const BulkLocationCreateResponseSchema = createApiSuccessSchema(
  z.object({
    createdCount: z.number().int().min(0),
    skippedCount: z.number().int().min(0),
    locations: z.array(LocationSchema),
  }),
);

export const MultiTierLocationPreviewSchema = z.object({
  zoneId: UuidSchema,
  buildingCode: z.string().trim().toUpperCase().max(32).nullable().optional(),
  floorCode: z.string().trim().toUpperCase().max(32).nullable().optional(),
  separator: z.string().max(4).default('-'),
  padWidth: z.coerce.number().int().min(1).max(4).default(2),
  aislePrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,8}$/).default('A'),
  aisleStart: z.coerce.number().int().min(1).max(999),
  aisleEnd: z.coerce.number().int().min(1).max(999),
  rackPrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,8}$/).default('R'),
  rackCount: z.coerce.number().int().min(1).max(100),
  shelfPrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,8}$/).default('S'),
  shelfCount: z.coerce.number().int().min(1).max(50),
  binPrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,8}$/).default('B'),
  binCount: z.coerce.number().int().min(1).max(50),
  locationType: LocationTypeSchema.default('storage'),
  capacity: LocationCapacityInputSchema.optional(),
});
export type MultiTierLocationPreviewInput = z.infer<typeof MultiTierLocationPreviewSchema>;

export const MultiTierLocationCreateSchema = MultiTierLocationPreviewSchema.extend({
  skipConflicts: z.boolean().default(false),
});
export type MultiTierLocationCreateInput = z.infer<typeof MultiTierLocationCreateSchema>;

export const MultiTierLocationPreviewResultSchema = z.object({
  aisleCount: z.number().int().min(0),
  rackCount: z.number().int().min(0),
  shelfCount: z.number().int().min(0),
  binCount: z.number().int().min(0),
  totalLocations: z.number().int().min(0),
  conflictCount: z.number().int().min(0),
  sampleCodes: z.array(z.string()),
  conflictingCodes: z.array(z.string()),
});
export type MultiTierLocationPreviewResult = z.infer<typeof MultiTierLocationPreviewResultSchema>;
