import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { EnvironmentTypeSchema, HazardClassSchema } from '../wh01/zone.contract.js';

export const SkuCodePattern = /^[A-Z0-9][A-Z0-9_-]{1,63}$/;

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

export const ProductImportPreviewRequestSchema = z.object({
  clientId: UuidSchema.optional(),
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

export const ProductImportRowResultSchema = z.object({
  rowNumber: z.number().int().positive(),
  clientCode: z.string().nullable(),
  skuCode: z.string().nullable(),
  name: z.string().nullable(),
  status: z.enum(['valid', 'invalid']),
  errors: z.array(ProductImportIssueSchema),
  warnings: z.array(ProductImportIssueSchema),
});
export type ProductImportRowResult = z.infer<typeof ProductImportRowResultSchema>;

export const ProductImportPreviewResultSchema = z.object({
  previewHash: z.string(),
  eligibleForCommit: z.boolean(),
  totalRows: z.number().int().min(0),
  validRows: z.number().int().min(0),
  invalidRows: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  productCount: z.number().int().min(0),
  rows: z.array(ProductImportRowResultSchema),
  errors: z.array(ProductImportIssueSchema),
  warnings: z.array(ProductImportIssueSchema),
});
export type ProductImportPreviewResult = z.infer<typeof ProductImportPreviewResultSchema>;

export const ProductImportCommitResultSchema = z.object({
  importRef: z.string(),
  productsCreated: z.number().int().min(0),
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
