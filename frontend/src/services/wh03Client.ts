import type {
  ApplyPackagingTemplateRequest,
  ApplyPackagingTemplateResult,
  AuditLog,
  BarcodeLookupQuery,
  BarcodeLookupResult,
  BulkBarcodeCommitRequest,
  BulkBarcodeCommitResult,
  BulkBarcodePreviewRequest,
  BulkBarcodePreviewResult,
  CreatePackagingLevelInput,
  CreatePackagingTemplateInput,
  CreateProductBarcodeInput,
  CreateProductInput,
  CreateProductMediaInput,
  CreateProductUomInput,
  GenerateInternalBarcodeRequest,
  GenerateInternalBarcodeResult,
  PackagingTemplate,
  PackagingTemplateListQuery,
  PaginationMeta,
  Product,
  ProductBarcode,
  ProductChangeHistoryItem,
  ProductDetail,
  ProductImportCommitRequest,
  ProductImportCommitResult,
  ProductImportPreviewRequest,
  ProductImportPreviewResult,
  ProductIntelligenceBundle,
  ProductListQuery,
  ProductMedia,
  ProductPackagingLevel,
  ProductQualitySummary,
  ProductStatusChangeInput,
  ProductUom,
  ReorderProductMediaInput,
  UpdatePackagingLevelInput,
  UpdateProductBarcodeInput,
  UpdateProductInput,
  UpdateProductIntelligenceInput,
  UpdateProductMediaInput,
  UpdateProductUomInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listProducts(
  query: Partial<ProductListQuery> = {},
): Promise<{ items: Product[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.search) qs.set('search', query.search);
  if (query.status) qs.set('status', query.status);
  if (query.environmentType) qs.set('environmentType', query.environmentType);
  if (query.hazardClass) qs.set('hazardClass', query.hazardClass);
  if (query.trackBatch !== undefined) qs.set('trackBatch', String(query.trackBatch));
  if (query.trackSerial !== undefined) qs.set('trackSerial', String(query.trackSerial));
  if (query.trackExpiry !== undefined) qs.set('trackExpiry', String(query.trackExpiry));
  return apiFetch(`/api/v1/products?${qs.toString()}`);
}

export async function getProductDetail(productId: string): Promise<ProductDetail> {
  return apiFetch(`/api/v1/products/${productId}`);
}

export async function createProduct(input: CreateProductInput): Promise<ProductDetail> {
  return apiFetch('/api/v1/products', { method: 'POST', body: JSON.stringify(input) });
}

export async function updateProduct(
  productId: string,
  input: UpdateProductInput,
): Promise<Product> {
  return apiFetch(`/api/v1/products/${productId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function changeProductStatus(
  productId: string,
  input: ProductStatusChangeInput,
): Promise<Product> {
  return apiFetch(`/api/v1/products/${productId}/status`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function addProductUom(
  productId: string,
  input: CreateProductUomInput,
): Promise<ProductUom> {
  return apiFetch(`/api/v1/products/${productId}/uoms`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateProductUom(
  productId: string,
  uomId: string,
  input: UpdateProductUomInput,
): Promise<ProductUom> {
  return apiFetch(`/api/v1/products/${productId}/uoms/${uomId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteProductUom(
  productId: string,
  uomId: string,
): Promise<{ deleted: boolean }> {
  return apiFetch(`/api/v1/products/${productId}/uoms/${uomId}`, { method: 'DELETE' });
}

export async function addProductBarcode(
  productId: string,
  input: CreateProductBarcodeInput,
): Promise<ProductBarcode> {
  return apiFetch(`/api/v1/products/${productId}/barcodes`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateProductBarcode(
  productId: string,
  barcodeId: string,
  input: UpdateProductBarcodeInput,
): Promise<ProductBarcode> {
  return apiFetch(`/api/v1/products/${productId}/barcodes/${barcodeId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteProductBarcode(
  productId: string,
  barcodeId: string,
): Promise<{ deleted: boolean }> {
  return apiFetch(`/api/v1/products/${productId}/barcodes/${barcodeId}`, { method: 'DELETE' });
}

export async function lookupBarcode(query: BarcodeLookupQuery): Promise<BarcodeLookupResult> {
  const qs = new URLSearchParams();
  qs.set('barcode', query.barcode);
  if (query.clientId) qs.set('clientId', query.clientId);
  return apiFetch(`/api/v1/products/lookup/barcode?${qs.toString()}`);
}

export async function listProductAuditLogs(
  productId: string,
  page = 1,
  pageSize = 25,
): Promise<{ items: AuditLog[]; pagination: PaginationMeta }> {
  return apiFetch(`/api/v1/products/${productId}/audit-logs?page=${page}&pageSize=${pageSize}`);
}

export async function previewProductImport(
  input: ProductImportPreviewRequest,
): Promise<ProductImportPreviewResult> {
  return apiFetch('/api/v1/products/import/preview', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function commitProductImport(
  input: ProductImportCommitRequest,
): Promise<ProductImportCommitResult> {
  return apiFetch('/api/v1/products/import/commit', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listProductMedia(productId: string): Promise<ProductMedia[]> {
  return apiFetch(`/api/v1/products/${productId}/media`);
}

export async function addProductMedia(
  productId: string,
  input: CreateProductMediaInput,
): Promise<ProductMedia> {
  return apiFetch(`/api/v1/products/${productId}/media`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateProductMedia(
  productId: string,
  mediaId: string,
  input: UpdateProductMediaInput,
): Promise<ProductMedia> {
  return apiFetch(`/api/v1/products/${productId}/media/${mediaId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteProductMedia(
  productId: string,
  mediaId: string,
): Promise<{ deleted: boolean }> {
  return apiFetch(`/api/v1/products/${productId}/media/${mediaId}`, {
    method: 'DELETE',
  });
}

export async function setPrimaryProductImage(
  productId: string,
  mediaId: string,
): Promise<ProductMedia> {
  return apiFetch(`/api/v1/products/${productId}/media/${mediaId}/set-primary`, {
    method: 'POST',
  });
}

export async function reorderProductMedia(
  productId: string,
  input: ReorderProductMediaInput,
): Promise<ProductMedia[]> {
  return apiFetch(`/api/v1/products/${productId}/media/reorder`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getProductIntelligence(
  productId: string,
): Promise<ProductIntelligenceBundle> {
  return apiFetch(`/api/v1/products/${productId}/intelligence`);
}

export async function updateProductIntelligence(
  productId: string,
  input: UpdateProductIntelligenceInput,
): Promise<ProductIntelligenceBundle> {
  return apiFetch(`/api/v1/products/${productId}/intelligence`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function addPackagingLevel(
  productId: string,
  input: CreatePackagingLevelInput,
): Promise<ProductPackagingLevel> {
  return apiFetch(`/api/v1/products/${productId}/packaging`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updatePackagingLevel(
  productId: string,
  levelId: string,
  input: UpdatePackagingLevelInput,
): Promise<ProductPackagingLevel> {
  return apiFetch(`/api/v1/products/${productId}/packaging/${levelId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deletePackagingLevel(
  productId: string,
  levelId: string,
): Promise<{ deleted: boolean }> {
  return apiFetch(`/api/v1/products/${productId}/packaging/${levelId}`, {
    method: 'DELETE',
  });
}

export async function getProductQualitySummary(
  clientId?: string,
): Promise<ProductQualitySummary> {
  const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
  return apiFetch(`/api/v1/products/quality/summary${qs}`);
}

export async function getProductChangeHistory(
  productId: string,
): Promise<ProductChangeHistoryItem[]> {
  return apiFetch(`/api/v1/products/${productId}/history`);
}

export async function listPackagingTemplates(
  query: Partial<PackagingTemplateListQuery> = {},
): Promise<{ items: PackagingTemplate[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 50));
  if (query.scope) qs.set('scope', query.scope);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.isActive !== undefined) qs.set('isActive', String(query.isActive));
  return apiFetch(`/api/v1/products/packaging-templates?${qs.toString()}`);
}

export async function createPackagingTemplate(
  input: CreatePackagingTemplateInput,
): Promise<PackagingTemplate> {
  return apiFetch('/api/v1/products/packaging-templates', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deletePackagingTemplate(templateId: string): Promise<{ deleted: boolean }> {
  return apiFetch(`/api/v1/products/packaging-templates/${templateId}`, { method: 'DELETE' });
}

export async function applyPackagingTemplate(
  templateId: string,
  input: ApplyPackagingTemplateRequest,
): Promise<ApplyPackagingTemplateResult> {
  return apiFetch(`/api/v1/products/packaging-templates/${templateId}/apply`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function previewBulkBarcodeImport(
  input: BulkBarcodePreviewRequest,
): Promise<BulkBarcodePreviewResult> {
  return apiFetch('/api/v1/products/barcodes/import/preview', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function commitBulkBarcodeImport(
  input: BulkBarcodeCommitRequest,
): Promise<BulkBarcodeCommitResult> {
  return apiFetch('/api/v1/products/barcodes/import/commit', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function generateInternalBarcode(
  productId: string,
  input: GenerateInternalBarcodeRequest,
): Promise<GenerateInternalBarcodeResult> {
  return apiFetch(`/api/v1/products/${productId}/barcodes/generate-internal`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getBarcodeLabel(
  productId: string,
  barcodeId: string,
): Promise<{ svgMarkup: string; barcode: ProductBarcode }> {
  return apiFetch(`/api/v1/products/${productId}/barcodes/${barcodeId}/label`);
}
