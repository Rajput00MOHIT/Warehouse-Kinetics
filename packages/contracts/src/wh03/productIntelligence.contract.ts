import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { ProductUomCodeSchema, ProductUomSchema } from './product.contract.js';

export const ProductTypeSchema = z.enum(['standard', 'variant', 'kit', 'catch_weight']);
export type ProductType = z.infer<typeof ProductTypeSchema>;

export const PackagingLevelTypeSchema = z.enum([
  'each',
  'inner_pack',
  'bundle',
  'case',
  'master_carton',
  'pallet',
  'container',
]);
export type PackagingLevelType = z.infer<typeof PackagingLevelTypeSchema>;

export const ProductPackagingLevelSchema = z.object({
  id: UuidSchema,
  productId: UuidSchema,
  clientId: UuidSchema,
  packagingLevel: PackagingLevelTypeSchema,
  parentPackagingId: UuidSchema.nullable(),
  childQty: z.number().positive(),
  totalBaseQty: z.number().positive(),
  tiPerLayer: z.number().int().positive().nullable(),
  hiLayers: z.number().int().positive().nullable(),
  lengthCm: z.number().positive().nullable(),
  widthCm: z.number().positive().nullable(),
  heightCm: z.number().positive().nullable(),
  weightKg: z.number().positive().nullable(),
  packagingMaterial: z.string().nullable(),
  barcodeValue: z.string().nullable(),
  isStackable: z.boolean(),
  keepUpright: z.boolean(),
  status: z.enum(['active', 'inactive']),
  linkedUomCode: ProductUomCodeSchema.nullable().optional(),
  uomSource: z.enum(['uom_derived', 'manual']).optional(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ProductPackagingLevel = z.infer<typeof ProductPackagingLevelSchema>;

export const CreatePackagingLevelSchema = z.object({
  packagingLevel: PackagingLevelTypeSchema,
  parentPackagingId: UuidSchema.nullable().optional(),
  linkedUomCode: ProductUomCodeSchema.nullable().optional(),
  childQty: z.coerce.number().positive().max(1000000).optional(),
  tiPerLayer: z.coerce.number().int().positive().nullable().optional(),
  hiLayers: z.coerce.number().int().positive().nullable().optional(),
  lengthCm: z.coerce.number().positive().nullable().optional(),
  widthCm: z.coerce.number().positive().nullable().optional(),
  heightCm: z.coerce.number().positive().nullable().optional(),
  weightKg: z.coerce.number().positive().nullable().optional(),
  packagingMaterial: z.string().trim().max(80).nullable().optional(),
  barcodeValue: z.string().trim().min(1).max(128).nullable().optional(),
  isStackable: z.boolean().default(true),
  keepUpright: z.boolean().default(false),
});
export type CreatePackagingLevelInput = z.infer<typeof CreatePackagingLevelSchema>;

export const UpdatePackagingLevelSchema = z.object({
  parentPackagingId: UuidSchema.nullable().optional(),
  childQty: z.coerce.number().positive().max(1000000).optional(),
  tiPerLayer: z.coerce.number().int().positive().nullable().optional(),
  hiLayers: z.coerce.number().int().positive().nullable().optional(),
  lengthCm: z.coerce.number().positive().nullable().optional(),
  widthCm: z.coerce.number().positive().nullable().optional(),
  heightCm: z.coerce.number().positive().nullable().optional(),
  weightKg: z.coerce.number().positive().nullable().optional(),
  packagingMaterial: z.string().trim().max(80).nullable().optional(),
  barcodeValue: z.string().trim().min(1).max(128).nullable().optional(),
  isStackable: z.boolean().optional(),
  keepUpright: z.boolean().optional(),
  status: z.enum(['active', 'inactive']).optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export type UpdatePackagingLevelInput = z.infer<typeof UpdatePackagingLevelSchema>;

export const ProductIntelligenceAttributesSchema = z.object({
  brand: z.string().nullable(),
  productType: ProductTypeSchema,
  parentProductId: UuidSchema.nullable(),
  variantAttributes: z.record(z.unknown()),
  externalIdentifiers: z.record(z.unknown()),
  netWeightKg: z.number().positive().nullable(),
  grossWeightKg: z.number().positive().nullable(),
  crushResistanceKg: z.number().positive().nullable(),
  isNestable: z.boolean(),
  isHeavy: z.boolean(),
  isOversized: z.boolean(),
  keepUpright: z.boolean(),
  doNotStack: z.boolean(),
  maxStackLayers: z.number().int().positive().nullable(),
  isLiquid: z.boolean(),
  isLeakSensitive: z.boolean(),
  isTemperatureSensitive: z.boolean(),
  isMoistureSensitive: z.boolean(),
  isLightSensitive: z.boolean(),
  isHighValue: z.boolean(),
  isRestrictedHandling: z.boolean(),
  storageTempMinC: z.number().nullable(),
  storageTempMaxC: z.number().nullable(),
  humidityMinPct: z.number().min(0).max(100).nullable(),
  humidityMaxPct: z.number().min(0).max(100).nullable(),
  isFoodGrade: z.boolean(),
  requiresSecureStorage: z.boolean(),
  segregationGroup: z.string().nullable(),
});
export type ProductIntelligenceAttributes = z.infer<typeof ProductIntelligenceAttributesSchema>;

export const UpdateProductIntelligenceSchema = ProductIntelligenceAttributesSchema.partial();
export type UpdateProductIntelligenceInput = z.infer<typeof UpdateProductIntelligenceSchema>;

export const QualityIssueSeveritySchema = z.enum(['blocking', 'warning', 'informational']);
export type QualityIssueSeverity = z.infer<typeof QualityIssueSeveritySchema>;

export const ProductQualityIssueSchema = z.object({
  code: z.string(),
  severity: QualityIssueSeveritySchema,
  field: z.string(),
  message: z.string(),
  expectedCorrection: z.string(),
  blocksWorkflows: z.array(z.string()),
});
export type ProductQualityIssue = z.infer<typeof ProductQualityIssueSchema>;

export const WorkflowReadinessSchema = z.object({
  master: z.boolean(),
  receiving: z.boolean(),
  scanning: z.boolean(),
  putaway: z.boolean(),
  tracking: z.boolean(),
  picking: z.boolean(),
  cartonization3D: z.boolean(),
  dispatch: z.boolean(),
});
export type WorkflowReadiness = z.infer<typeof WorkflowReadinessSchema>;

export const ProductQualityReportSchema = z.object({
  productId: UuidSchema,
  skuCode: z.string(),
  completenessScore: z.number().int().min(0).max(100),
  blockingCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  informationalCount: z.number().int().nonnegative(),
  canActivate: z.boolean(),
  canCartonize3D: z.boolean(),
  workflowReadiness: WorkflowReadinessSchema.optional(),
  issues: z.array(ProductQualityIssueSchema),
});
export type ProductQualityReport = z.infer<typeof ProductQualityReportSchema>;

export const ProductQualitySummarySchema = z.object({
  totalProducts: z.number().int().nonnegative(),
  withBlockingIssues: z.number().int().nonnegative(),
  withWarnings: z.number().int().nonnegative(),
  missingDimensionsCount: z.number().int().nonnegative(),
  missingWeightCount: z.number().int().nonnegative(),
  missingBarcodeCount: z.number().int().nonnegative(),
  avgCompletenessScore: z.number().min(0).max(100),
});
export type ProductQualitySummary = z.infer<typeof ProductQualitySummarySchema>;

export const ProductChangeHistoryItemSchema = z.object({
  id: UuidSchema,
  action: z.string(),
  actorEmail: z.string().nullable(),
  actorName: z.string().nullable(),
  beforeState: z.record(z.unknown()).nullable(),
  afterState: z.record(z.unknown()).nullable(),
  createdAt: IsoTimestampSchema,
});
export type ProductChangeHistoryItem = z.infer<typeof ProductChangeHistoryItemSchema>;

export const ProductIntelligenceBundleSchema = z.object({
  productId: UuidSchema,
  skuCode: z.string(),
  name: z.string(),
  status: z.string(),
  attributes: ProductIntelligenceAttributesSchema,
  uoms: z.array(ProductUomSchema).optional(),
  packagingLevels: z.array(ProductPackagingLevelSchema),
  qualityReport: ProductQualityReportSchema,
});
export type ProductIntelligenceBundle = z.infer<typeof ProductIntelligenceBundleSchema>;
