import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { EnvironmentTypeSchema, HazardClassSchema } from '../wh01/zone.contract.js';

export const SkuCodePattern = /^[A-Z0-9][A-Z0-9_-]{1,63}$/;

export const DataSourceSchema = z.enum([
  'manual',
  'csv_import',
  'erp_api',
  'manufacturer',
  'internal_generated',
  'scan_onboard',
]);
export type DataSource = z.infer<typeof DataSourceSchema>;

export const BarcodeValidationStatusSchema = z.enum(['valid', 'needs_review', 'inactive']);
export type BarcodeValidationStatus = z.infer<typeof BarcodeValidationStatusSchema>;

export const ProductBaseUomSchema = z.enum(['unit', 'kg', 'litre']);
export type ProductBaseUom = z.infer<typeof ProductBaseUomSchema>;

export const ProductUomCodeSchema = z.enum([
  'unit',
  'kg',
  'litre',
  'inner_pack',
  'carton',
  'pallet',
]);
export type ProductUomCode = z.infer<typeof ProductUomCodeSchema>;

export const ProductStatusSchema = z.enum(['draft', 'active', 'discontinued']);
export type ProductStatus = z.infer<typeof ProductStatusSchema>;

export const PickingRuleSchema = z.enum(['FIFO', 'FEFO', 'LIFO']);
export type PickingRule = z.infer<typeof PickingRuleSchema>;

export const BarcodeTypeSchema = z.enum([
  'EAN13',
  'UPC',
  'GTIN14',
  'CODE128',
  'INTERNAL',
  'ISBN',
  'SSCC',
]);
export type BarcodeType = z.infer<typeof BarcodeTypeSchema>;

function validateDimensions(
  val: {
    lengthCm?: number | null | undefined;
    widthCm?: number | null | undefined;
    heightCm?: number | null | undefined;
  },
  ctx: z.RefinementCtx,
) {
  const dims = [val.lengthCm, val.widthCm, val.heightCm];
  const present = dims.filter((d) => d != null).length;
  if (present > 0 && present < 3) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['lengthCm'],
      message: 'lengthCm, widthCm, and heightCm must all be provided together.',
    });
  }
}

export const ProductUomSchema = z.object({
  id: UuidSchema,
  productId: UuidSchema,
  uomCode: ProductUomCodeSchema,
  baseQuantityMultiplier: z.number().positive(),
  weightKg: z.number().positive().nullable(),
  lengthCm: z.number().positive().nullable(),
  widthCm: z.number().positive().nullable(),
  heightCm: z.number().positive().nullable(),
  isBase: z.boolean(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ProductUom = z.infer<typeof ProductUomSchema>;

export const CreateProductUomSchema = z
  .object({
    uomCode: z.enum(['inner_pack', 'carton', 'pallet']),
    baseQuantityMultiplier: z.coerce.number().positive().max(1000000),
    weightKg: z.coerce.number().positive().nullable().optional(),
    lengthCm: z.coerce.number().positive().nullable().optional(),
    widthCm: z.coerce.number().positive().nullable().optional(),
    heightCm: z.coerce.number().positive().nullable().optional(),
    confirmHierarchySync: z.boolean().optional(),
  })
  .superRefine(validateDimensions);
export type CreateProductUomInput = z.infer<typeof CreateProductUomSchema>;

export const UpdateProductUomSchema = z
  .object({
    baseQuantityMultiplier: z.coerce.number().positive().max(1000000).optional(),
    weightKg: z.coerce.number().positive().nullable().optional(),
    lengthCm: z.coerce.number().positive().nullable().optional(),
    widthCm: z.coerce.number().positive().nullable().optional(),
    heightCm: z.coerce.number().positive().nullable().optional(),
    confirmHierarchySync: z.boolean().optional(),
  })
  .superRefine(validateDimensions);
export type UpdateProductUomInput = z.infer<typeof UpdateProductUomSchema>;

export const ProductBarcodeSchema = z.object({
  id: UuidSchema,
  productId: UuidSchema,
  clientId: UuidSchema,
  uomCode: ProductUomCodeSchema,
  barcodeValue: z.string().min(1).max(128),
  barcodeType: BarcodeTypeSchema,
  isPrimary: z.boolean(),
  validationStatus: BarcodeValidationStatusSchema.optional(),
  validationMessage: z.string().nullable().optional(),
  dataSource: DataSourceSchema.optional(),
  createdAt: IsoTimestampSchema,
});
export type ProductBarcode = z.infer<typeof ProductBarcodeSchema>;

export const CreateProductBarcodeSchema = z.object({
  uomCode: ProductUomCodeSchema.optional(),
  barcodeValue: z.string().trim().min(1).max(128),
  barcodeType: BarcodeTypeSchema,
  isPrimary: z.boolean().default(false),
});
export type CreateProductBarcodeInput = z.infer<typeof CreateProductBarcodeSchema>;

export const UpdateProductBarcodeSchema = z.object({
  isPrimary: z.boolean().optional(),
  barcodeType: BarcodeTypeSchema.optional(),
});
export type UpdateProductBarcodeInput = z.infer<typeof UpdateProductBarcodeSchema>;

export const ProductMediaTypeSchema = z.enum(['image', 'document']);
export type ProductMediaType = z.infer<typeof ProductMediaTypeSchema>;

export const ProductMediaSchema = z.object({
  id: UuidSchema,
  productId: UuidSchema,
  clientId: UuidSchema,
  mediaType: ProductMediaTypeSchema,
  url: z.string().min(1),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(100),
  fileSizeBytes: z.number().int().positive().nullable(),
  displayOrder: z.number().int().min(0),
  isPrimary: z.boolean(),
  caption: z.string().max(255).nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ProductMedia = z.infer<typeof ProductMediaSchema>;

export const CreateProductMediaSchema = z
  .object({
    mediaType: ProductMediaTypeSchema.default('image'),
    url: z.string().trim().min(1, 'Media URL or data URI is required'),
    fileName: z.string().trim().min(1, 'File name is required').max(255),
    mimeType: z.string().trim().min(1, 'MIME type is required').max(100),
    fileSizeBytes: z.coerce.number().int().positive().nullable().optional(),
    displayOrder: z.coerce.number().int().min(0).default(0),
    isPrimary: z.boolean().default(false),
    caption: z.string().trim().max(255).nullable().optional(),
  })
  .refine((data) => !(data.mediaType === 'document' && data.isPrimary), {
    message: 'Documents cannot be set as primary. Only images can be primary.',
    path: ['isPrimary'],
  });
export type CreateProductMediaInput = z.infer<typeof CreateProductMediaSchema>;

export const UpdateProductMediaSchema = z.object({
  displayOrder: z.coerce.number().int().min(0).optional(),
  isPrimary: z.boolean().optional(),
  caption: z.string().trim().max(255).nullable().optional(),
});
export type UpdateProductMediaInput = z.infer<typeof UpdateProductMediaSchema>;

export const ReorderProductMediaSchema = z.object({
  mediaIds: z.array(UuidSchema).min(1, 'At least one media ID is required for reordering'),
});
export type ReorderProductMediaInput = z.infer<typeof ReorderProductMediaSchema>;

export const ProductSchema = z.object({
  id: UuidSchema,
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  clientName: z.string().optional(),
  skuCode: z.string().regex(SkuCodePattern),
  clientSku: z.string().max(64).nullable(),
  name: z.string().min(2).max(200),
  description: z.string().nullable(),
  category: z.string().max(80).nullable(),
  baseUom: ProductBaseUomSchema,
  status: ProductStatusSchema,
  environmentType: EnvironmentTypeSchema,
  hazardClass: HazardClassSchema,
  pickingRule: PickingRuleSchema,
  trackBatch: z.boolean(),
  trackSerial: z.boolean(),
  trackExpiry: z.boolean(),
  shelfLifeDays: z.number().int().positive().nullable(),
  minRemainingShelfLifeDays: z.number().int().min(0).nullable(),
  weightKg: z.number().positive().nullable(),
  lengthCm: z.number().positive().nullable(),
  widthCm: z.number().positive().nullable(),
  heightCm: z.number().positive().nullable(),
  discontinuationReason: z.string().nullable(),
  primaryBarcode: z.string().nullable().optional(),
  primaryImageUrl: z.string().nullable().optional(),
  dataSource: DataSourceSchema.optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type Product = z.infer<typeof ProductSchema>;

export const ProductDetailSchema = ProductSchema.extend({
  uoms: z.array(ProductUomSchema),
  barcodes: z.array(ProductBarcodeSchema),
  media: z.array(ProductMediaSchema).default([]),
});
export type ProductDetail = z.infer<typeof ProductDetailSchema>;

export const CreateProductSchema = z
  .object({
    clientId: UuidSchema,
    skuCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(SkuCodePattern, 'Uppercase alphanumeric, dash or underscore, 2-64 chars'),
    clientSku: z.string().trim().max(64).nullable().optional(),
    name: z.string().trim().min(2).max(200),
    description: z.string().trim().max(2000).nullable().optional(),
    category: z.string().trim().max(80).nullable().optional(),
    baseUom: ProductBaseUomSchema.default('unit'),
    status: z.enum(['draft', 'active']).default('draft'),
    environmentType: EnvironmentTypeSchema.default('ambient'),
    hazardClass: HazardClassSchema.default('non_hazardous'),
    pickingRule: PickingRuleSchema.default('FIFO'),
    trackBatch: z.boolean().default(false),
    trackSerial: z.boolean().default(false),
    trackExpiry: z.boolean().default(false),
    shelfLifeDays: z.coerce.number().int().positive().nullable().optional(),
    minRemainingShelfLifeDays: z.coerce.number().int().min(0).nullable().optional(),
    weightKg: z.coerce.number().positive().nullable().optional(),
    lengthCm: z.coerce.number().positive().nullable().optional(),
    widthCm: z.coerce.number().positive().nullable().optional(),
    heightCm: z.coerce.number().positive().nullable().optional(),
    primaryBarcode: z
      .object({
        barcodeValue: z.string().trim().min(1).max(128),
        barcodeType: BarcodeTypeSchema,
      })
      .optional(),
  })
  .superRefine((val, ctx) => {
    validateDimensions(val, ctx);
    if (val.trackSerial && val.baseUom !== 'unit') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['trackSerial'],
        message: 'Serial-tracked products must use baseUom "unit".',
      });
    }
    if (val.pickingRule === 'FEFO' && !val.trackExpiry) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pickingRule'],
        message: 'FEFO picking rule requires trackExpiry to be enabled.',
      });
    }
    if (!val.trackExpiry && (val.shelfLifeDays != null || val.minRemainingShelfLifeDays != null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['shelfLifeDays'],
        message: 'Shelf-life fields require trackExpiry to be enabled.',
      });
    }
    if (
      val.shelfLifeDays != null &&
      val.minRemainingShelfLifeDays != null &&
      val.minRemainingShelfLifeDays > val.shelfLifeDays
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minRemainingShelfLifeDays'],
        message: 'minRemainingShelfLifeDays cannot exceed shelfLifeDays.',
      });
    }
  });
export type CreateProductInput = z.infer<typeof CreateProductSchema>;

export const UpdateProductSchema = z
  .object({
    clientSku: z.string().trim().max(64).nullable().optional(),
    name: z.string().trim().min(2).max(200).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    category: z.string().trim().max(80).nullable().optional(),
    environmentType: EnvironmentTypeSchema.optional(),
    hazardClass: HazardClassSchema.optional(),
    pickingRule: PickingRuleSchema.optional(),
    trackBatch: z.boolean().optional(),
    trackSerial: z.boolean().optional(),
    trackExpiry: z.boolean().optional(),
    shelfLifeDays: z.coerce.number().int().positive().nullable().optional(),
    minRemainingShelfLifeDays: z.coerce.number().int().min(0).nullable().optional(),
    weightKg: z.coerce.number().positive().nullable().optional(),
    lengthCm: z.coerce.number().positive().nullable().optional(),
    widthCm: z.coerce.number().positive().nullable().optional(),
    heightCm: z.coerce.number().positive().nullable().optional(),
    confirmHierarchySync: z.boolean().optional(),
  })
  .superRefine(validateDimensions);
export type UpdateProductInput = z.infer<typeof UpdateProductSchema>;

export const ProductStatusChangeSchema = z.object({
  status: ProductStatusSchema,
  reason: z.string().trim().min(5).max(300),
});
export type ProductStatusChangeInput = z.infer<typeof ProductStatusChangeSchema>;

const OptionalBooleanQuerySchema = z.preprocess((val) => {
  if (val === 'true' || val === true) return true;
  if (val === 'false' || val === false) return false;
  return undefined;
}, z.boolean().optional());

export const ProductListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  search: z.string().trim().max(128).optional(),
  status: ProductStatusSchema.optional(),
  environmentType: EnvironmentTypeSchema.optional(),
  hazardClass: HazardClassSchema.optional(),
  trackBatch: OptionalBooleanQuerySchema,
  trackSerial: OptionalBooleanQuerySchema,
  trackExpiry: OptionalBooleanQuerySchema,
});
export type ProductListQuery = z.infer<typeof ProductListQuerySchema>;

export const BarcodeLookupQuerySchema = z.object({
  barcode: z.string().trim().min(1).max(128),
  clientId: UuidSchema.optional(),
});
export type BarcodeLookupQuery = z.infer<typeof BarcodeLookupQuerySchema>;

export const BarcodeLookupMatchSchema = z.object({
  productId: UuidSchema,
  clientId: UuidSchema,
  clientCode: z.string(),
  clientName: z.string(),
  skuCode: z.string(),
  productName: z.string(),
  productStatus: ProductStatusSchema,
  baseUom: ProductBaseUomSchema,
  uomCode: ProductUomCodeSchema,
  baseQuantityMultiplier: z.number().positive(),
  barcodeId: UuidSchema,
  barcodeValue: z.string(),
  barcodeType: BarcodeTypeSchema,
  isPrimary: z.boolean(),
});
export type BarcodeLookupMatch = z.infer<typeof BarcodeLookupMatchSchema>;

export const BarcodeLookupResultSchema = z.object({
  resolution: z.enum(['exact', 'ambiguous', 'not_found']),
  barcode: z.string(),
  matches: z.array(BarcodeLookupMatchSchema),
});
export type BarcodeLookupResult = z.infer<typeof BarcodeLookupResultSchema>;

export const ProductResponseSchema = createApiSuccessSchema(ProductSchema);
export const ProductDetailResponseSchema = createApiSuccessSchema(ProductDetailSchema);
export const ProductListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(ProductSchema),
);
export const ProductUomResponseSchema = createApiSuccessSchema(ProductUomSchema);
export const ProductBarcodeResponseSchema = createApiSuccessSchema(ProductBarcodeSchema);
export const BarcodeLookupResponseSchema = createApiSuccessSchema(BarcodeLookupResultSchema);

export const PRODUCT_IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const PRODUCT_IMPORT_MAX_ROWS = 1000;

export const ProductImportModeSchema = z.enum(['create_only', 'create_and_update']);
export type ProductImportMode = z.infer<typeof ProductImportModeSchema>;

export const ProductImportColumnMappingSchema = z.record(
  z.string().trim().min(1),
  z.string().trim().min(1),
);
export type ProductImportColumnMapping = z.infer<typeof ProductImportColumnMappingSchema>;

export const ProductImportPreviewRequestSchema = z.object({
  clientId: UuidSchema.optional(),
  mode: ProductImportModeSchema.default('create_only'),
  columnMapping: ProductImportColumnMappingSchema.optional(),
  csvContent: z
    .string()
    .min(1, 'CSV content is required.')
    .refine(
      (val) => Buffer.byteLength(val, 'utf8') <= PRODUCT_IMPORT_MAX_BYTES,
      `CSV payload exceeds maximum size of ${PRODUCT_IMPORT_MAX_BYTES} bytes (2 MiB).`,
    ),
});
export type ProductImportPreviewRequest = z.infer<typeof ProductImportPreviewRequestSchema>;

export const ProductImportCommitRequestSchema = ProductImportPreviewRequestSchema.extend({
  previewHash: z.string().regex(/^[a-f0-9]{64}$/, 'Valid SHA-256 previewHash is required.'),
});
export type ProductImportCommitRequest = z.infer<typeof ProductImportCommitRequestSchema>;

export const ProductImportIssueSchema = z.object({
  rowNumber: z.number().int().positive(),
  skuCode: z.string().nullable(),
  field: z.string().nullable(),
  code: z.string(),
  message: z.string(),
});
export type ProductImportIssue = z.infer<typeof ProductImportIssueSchema>;

export const ProductImportFieldChangeSchema = z.object({
  field: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
});
export type ProductImportFieldChange = z.infer<typeof ProductImportFieldChangeSchema>;

export const ProductImportRowActionSchema = z.enum([
  'create',
  'update',
  'unchanged',
  'skip',
  'error',
]);
export type ProductImportRowAction = z.infer<typeof ProductImportRowActionSchema>;

export const ProductImportRowResultSchema = z.object({
  rowNumber: z.number().int().positive(),
  clientCode: z.string().nullable(),
  skuCode: z.string().nullable(),
  name: z.string().nullable(),
  status: z.enum(['valid', 'invalid']),
  action: ProductImportRowActionSchema.optional(),
  fieldChanges: z.array(ProductImportFieldChangeSchema).optional(),
  errors: z.array(ProductImportIssueSchema),
  warnings: z.array(ProductImportIssueSchema),
});
export type ProductImportRowResult = z.infer<typeof ProductImportRowResultSchema>;

export const ProductImportClientSummarySchema = z.object({
  clientId: UuidSchema.nullable(),
  clientCode: z.string(),
  clientName: z.string(),
  totalRows: z.number().int().min(0),
  totalProducts: z.number().int().min(0),
  newProducts: z.number().int().min(0),
  existingProducts: z.number().int().min(0),
  updatedProducts: z.number().int().min(0),
  unchangedProducts: z.number().int().min(0),
  skippedProducts: z.number().int().min(0),
  errorCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
});
export type ProductImportClientSummary = z.infer<typeof ProductImportClientSummarySchema>;

export const ProductImportPreviewResultSchema = z.object({
  previewHash: z.string(),
  mode: ProductImportModeSchema.optional(),
  eligibleForCommit: z.boolean(),
  totalRows: z.number().int().min(0),
  validRows: z.number().int().min(0),
  invalidRows: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  productCount: z.number().int().min(0),
  clientSummaries: z.array(ProductImportClientSummarySchema).optional(),
  rows: z.array(ProductImportRowResultSchema),
  errors: z.array(ProductImportIssueSchema),
  warnings: z.array(ProductImportIssueSchema),
});
export type ProductImportPreviewResult = z.infer<typeof ProductImportPreviewResultSchema>;

export const ProductImportCommitResultSchema = z.object({
  importRef: z.string(),
  mode: ProductImportModeSchema.optional(),
  productsCreated: z.number().int().min(0),
  productsUpdated: z.number().int().min(0).optional(),
  productsUnchanged: z.number().int().min(0).optional(),
  uomsCreated: z.number().int().min(0),
  barcodesCreated: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  productIds: z.array(UuidSchema),
});
export type ProductImportCommitResult = z.infer<typeof ProductImportCommitResultSchema>;

export const ProductImportPreviewResponseSchema = createApiSuccessSchema(
  ProductImportPreviewResultSchema,
);
export const ProductImportCommitResponseSchema = createApiSuccessSchema(
  ProductImportCommitResultSchema,
);

// --- Packaging UOM Templates (Step 1) ---

export const PackagingTemplateScopeSchema = z.enum(['global', 'client']);
export type PackagingTemplateScope = z.infer<typeof PackagingTemplateScopeSchema>;

export const PackagingTemplateUomCodeSchema = z.enum(['inner_pack', 'carton', 'pallet']);
export type PackagingTemplateUomCode = z.infer<typeof PackagingTemplateUomCodeSchema>;

export const PackagingTemplateSchema = z.object({
  id: UuidSchema,
  scope: PackagingTemplateScopeSchema,
  clientId: UuidSchema.nullable(),
  clientCode: z.string().nullable().optional(),
  clientName: z.string().nullable().optional(),
  name: z.string().min(2).max(80),
  description: z.string().max(240).nullable(),
  uomCode: PackagingTemplateUomCodeSchema,
  baseQuantityMultiplier: z.number().positive(),
  weightKg: z.number().positive().nullable(),
  lengthCm: z.number().positive().nullable(),
  widthCm: z.number().positive().nullable(),
  heightCm: z.number().positive().nullable(),
  isActive: z.boolean(),
  createdBy: UuidSchema.nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type PackagingTemplate = z.infer<typeof PackagingTemplateSchema>;

export const CreatePackagingTemplateSchema = z
  .object({
    scope: PackagingTemplateScopeSchema.default('client'),
    clientId: UuidSchema.nullable().optional(),
    name: z.string().trim().min(2, 'Template name must be at least 2 characters.').max(80),
    description: z.string().trim().max(240).nullable().optional(),
    uomCode: PackagingTemplateUomCodeSchema,
    baseQuantityMultiplier: z.coerce.number().positive().max(1000000),
    weightKg: z.coerce.number().positive().nullable().optional(),
    lengthCm: z.coerce.number().positive().nullable().optional(),
    widthCm: z.coerce.number().positive().nullable().optional(),
    heightCm: z.coerce.number().positive().nullable().optional(),
    confirmHierarchySync: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    validateDimensions(val, ctx);
    if (val.scope === 'global' && val.clientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['clientId'],
        message: 'Global packaging templates cannot specify a clientId.',
      });
    }
    if (val.scope === 'client' && !val.clientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['clientId'],
        message: 'clientId is required for client-scoped packaging templates.',
      });
    }
  });
export type CreatePackagingTemplateInput = z.infer<typeof CreatePackagingTemplateSchema>;

export const UpdatePackagingTemplateSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(240).nullable().optional(),
    uomCode: PackagingTemplateUomCodeSchema.optional(),
    baseQuantityMultiplier: z.coerce.number().positive().max(1000000).optional(),
    weightKg: z.coerce.number().positive().nullable().optional(),
    lengthCm: z.coerce.number().positive().nullable().optional(),
    widthCm: z.coerce.number().positive().nullable().optional(),
    heightCm: z.coerce.number().positive().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine(validateDimensions);
export type UpdatePackagingTemplateInput = z.infer<typeof UpdatePackagingTemplateSchema>;

export const PackagingTemplateListQuerySchema = PaginationQuerySchema.extend({
  scope: PackagingTemplateScopeSchema.optional(),
  clientId: UuidSchema.optional(),
  isActive: OptionalBooleanQuerySchema,
});
export type PackagingTemplateListQuery = z.infer<typeof PackagingTemplateListQuerySchema>;

export const ApplyPackagingTemplateItemSchema = z
  .object({
    productId: UuidSchema,
    baseQuantityMultiplier: z.coerce.number().positive().max(1000000).optional(),
    weightKg: z.coerce.number().positive().nullable().optional(),
    lengthCm: z.coerce.number().positive().nullable().optional(),
    widthCm: z.coerce.number().positive().nullable().optional(),
    heightCm: z.coerce.number().positive().nullable().optional(),
    confirmOverwrite: z.boolean().default(false),
  })
  .superRefine(validateDimensions);
export type ApplyPackagingTemplateItem = z.infer<typeof ApplyPackagingTemplateItemSchema>;

export const ApplyPackagingTemplateRequestSchema = z.object({
  items: z.array(ApplyPackagingTemplateItemSchema).min(1).max(200),
  dryRun: z.boolean().default(true),
});
export type ApplyPackagingTemplateRequest = z.infer<typeof ApplyPackagingTemplateRequestSchema>;

export const ApplyPackagingTemplateItemResultSchema = z.object({
  productId: UuidSchema,
  skuCode: z.string(),
  clientCode: z.string(),
  action: z.enum(['create', 'update', 'skip', 'conflict']),
  uomCode: PackagingTemplateUomCodeSchema,
  inheritedMultiplier: z.number().positive(),
  effectiveMultiplier: z.number().positive(),
  hasOverride: z.boolean(),
  message: z.string().nullable(),
});
export type ApplyPackagingTemplateItemResult = z.infer<typeof ApplyPackagingTemplateItemResultSchema>;

export const ApplyPackagingTemplateResultSchema = z.object({
  templateId: UuidSchema,
  templateName: z.string(),
  dryRun: z.boolean(),
  createdCount: z.number().int().min(0),
  updatedCount: z.number().int().min(0),
  skippedCount: z.number().int().min(0),
  conflictCount: z.number().int().min(0),
  items: z.array(ApplyPackagingTemplateItemResultSchema),
});
export type ApplyPackagingTemplateResult = z.infer<typeof ApplyPackagingTemplateResultSchema>;

// --- Bulk Barcode Mapping & Internal Barcode Generation (Step 1) ---

export const BulkBarcodeImportModeSchema = z.enum(['add_only', 'upsert_primary']);
export type BulkBarcodeImportMode = z.infer<typeof BulkBarcodeImportModeSchema>;

export const BulkBarcodePreviewRequestSchema = z.object({
  clientId: UuidSchema.optional(),
  mode: BulkBarcodeImportModeSchema.default('add_only'),
  columnMapping: ProductImportColumnMappingSchema.optional(),
  csvContent: z
    .string()
    .min(1, 'CSV content is required.')
    .refine(
      (val) => Buffer.byteLength(val, 'utf8') <= PRODUCT_IMPORT_MAX_BYTES,
      `CSV payload exceeds maximum size of ${PRODUCT_IMPORT_MAX_BYTES} bytes (2 MiB).`,
    ),
});
export type BulkBarcodePreviewRequest = z.infer<typeof BulkBarcodePreviewRequestSchema>;

export const BulkBarcodeCommitRequestSchema = BulkBarcodePreviewRequestSchema.extend({
  previewHash: z.string().regex(/^[a-f0-9]{64}$/, 'Valid SHA-256 previewHash is required.'),
});
export type BulkBarcodeCommitRequest = z.infer<typeof BulkBarcodeCommitRequestSchema>;

export const BulkBarcodePreviewRowSchema = z.object({
  rowNumber: z.number().int().positive(),
  clientCode: z.string().nullable(),
  skuCode: z.string().nullable(),
  uomCode: ProductUomCodeSchema.nullable(),
  barcodeValue: z.string().nullable(),
  barcodeType: BarcodeTypeSchema.nullable(),
  isPrimary: z.boolean(),
  status: z.enum(['valid', 'invalid']),
  action: z.enum(['add', 'promote_primary', 'skip', 'error']),
  errors: z.array(ProductImportIssueSchema),
  warnings: z.array(ProductImportIssueSchema),
});
export type BulkBarcodePreviewRow = z.infer<typeof BulkBarcodePreviewRowSchema>;

export const BulkBarcodePreviewResultSchema = z.object({
  previewHash: z.string(),
  mode: BulkBarcodeImportModeSchema,
  eligibleForCommit: z.boolean(),
  totalRows: z.number().int().min(0),
  validRows: z.number().int().min(0),
  invalidRows: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  rows: z.array(BulkBarcodePreviewRowSchema),
  errors: z.array(ProductImportIssueSchema),
  warnings: z.array(ProductImportIssueSchema),
});
export type BulkBarcodePreviewResult = z.infer<typeof BulkBarcodePreviewResultSchema>;

export const BulkBarcodeCommitResultSchema = z.object({
  importRef: z.string(),
  mode: BulkBarcodeImportModeSchema,
  barcodesCreated: z.number().int().min(0),
  primariesUpdated: z.number().int().min(0),
  skippedCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
});
export type BulkBarcodeCommitResult = z.infer<typeof BulkBarcodeCommitResultSchema>;

export const GenerateInternalBarcodeRequestSchema = z.object({
  uomCode: ProductUomCodeSchema,
  isPrimary: z.boolean().default(false),
  forceRegenerate: z.boolean().default(false),
  purpose: z.string().trim().max(80).optional(),
  labelFormat: z.enum(['svg']).default('svg'),
});
export type GenerateInternalBarcodeRequest = z.infer<typeof GenerateInternalBarcodeRequestSchema>;

export const GenerateInternalBarcodeResultSchema = z.object({
  barcode: ProductBarcodeSchema,
  svgMarkup: z.string(),
  reusedExisting: z.boolean().optional(),
});
export type GenerateInternalBarcodeResult = z.infer<typeof GenerateInternalBarcodeResultSchema>;

// --- Mobile Scan-to-Onboard (Step 5) ---

export const ScanOnboardBarcodeRequestSchema = z
  .object({
    action: z.enum(['link_existing', 'create_product']),
    clientId: UuidSchema,
    barcodeValue: z.string().trim().min(2).max(128),
    barcodeType: BarcodeTypeSchema.default('CODE128'),
    uomCode: ProductUomCodeSchema.default('unit'),
    isPrimary: z.boolean().default(false),
    baseQuantityMultiplier: z.coerce.number().positive().max(1000000).optional(),
    productId: UuidSchema.optional(),
    skuCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(SkuCodePattern, 'Uppercase alphanumeric, 2-64 chars')
      .optional(),
    name: z.string().trim().min(1).max(200).optional(),
    baseUom: ProductBaseUomSchema.default('unit'),
  })
  .superRefine((val, ctx) => {
    if (val.action === 'link_existing' && !val.productId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['productId'],
        message: 'productId is required when linking to an existing product.',
      });
    }
    if (val.action === 'create_product') {
      if (!val.skuCode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['skuCode'],
          message: 'skuCode is required when creating a new product.',
        });
      }
      if (!val.name) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['name'],
          message: 'name is required when creating a new product.',
        });
      }
    }
  });
export type ScanOnboardBarcodeRequest = z.infer<typeof ScanOnboardBarcodeRequestSchema>;

export const ScanOnboardBarcodeResultSchema = z.object({
  action: z.enum(['link_existing', 'create_product']),
  match: BarcodeLookupMatchSchema,
});
export type ScanOnboardBarcodeResult = z.infer<typeof ScanOnboardBarcodeResultSchema>;
