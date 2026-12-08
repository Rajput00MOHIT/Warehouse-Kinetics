import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  ApplyPackagingTemplateRequestSchema,
  AuditLogListQuerySchema,
  BarcodeLookupQuerySchema,
  BulkBarcodeCommitRequestSchema,
  BulkBarcodePreviewRequestSchema,
  CreatePackagingLevelSchema,
  CreatePackagingTemplateSchema,
  CreateProductBarcodeSchema,
  CreateProductMediaSchema,
  CreateProductSchema,
  CreateProductUomSchema,
  GenerateInternalBarcodeRequestSchema,
  PackagingTemplateListQuerySchema,
  ProductImportCommitRequestSchema,
  ProductImportPreviewRequestSchema,
  ProductListQuerySchema,
  ProductStatusChangeSchema,
  ReorderProductMediaSchema,
  ScanOnboardBarcodeRequestSchema,
  UpdatePackagingLevelSchema,
  UpdatePackagingTemplateSchema,
  UpdateProductBarcodeSchema,
  UpdateProductIntelligenceSchema,
  UpdateProductMediaSchema,
  UpdateProductSchema,
  UpdateProductUomSchema,
  UuidSchema,
  WH03_IMPORT_ROLES,
  WH03_READ_ROLES,
  WH03_STATUS_ROLES,
  WH03_WRITE_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh03IntelligenceService } from './wh03.intelligence.js';
import { Wh03Service } from './wh03.service.js';

function getActor(request: FastifyRequest): AuditActorContext {
  return {
    actorId: request.principal?.userId ?? 'unknown',
    actorRole: request.principal?.roles[0] ?? 'unknown',
    requestId: request.id,
  };
}

function buildMeta(request: FastifyRequest) {
  return {
    requestId: request.id,
    timestamp: new Date().toISOString(),
  };
}

function buildPaginationMeta(page: number, pageSize: number, totalItems: number) {
  const totalPages = Math.max(Math.ceil(totalItems / pageSize), 1);
  return {
    page,
    pageSize,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

export function registerWh03Routes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new Wh03Service(pool);
  const intelligenceService = new Wh03IntelligenceService(pool);

  app.get('/api/v1/products', { preHandler: requireRole(WH03_READ_ROLES) }, async (request) => {
    const query = ProductListQuerySchema.parse(request.query);
    const { items, totalItems } = await service.listProducts(query, request.principal!);
    return {
      success: true,
      data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
      meta: buildMeta(request),
    };
  });

  app.post(
    '/api/v1/products',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request, reply) => {
      const body = CreateProductSchema.parse(request.body);
      const created = await service.createProduct(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/products/lookup/barcode',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request) => {
      const query = BarcodeLookupQuerySchema.parse(request.query);
      const result = await service.lookupBarcode(query, request.principal!);
      return { success: true, data: result, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/products/quality/summary',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request) => {
      const { clientId } = request.query as { clientId?: string };
      const summary = await intelligenceService.getQualitySummary(
        request.principal!,
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return { success: true, data: summary, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/products/export',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request, reply) => {
      const { clientId } = request.query as { clientId?: string };
      const csv = await intelligenceService.exportProductsCsv(
        request.principal!,
        clientId ? UuidSchema.parse(clientId) : undefined,
      );
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="products-intelligence.csv"')
        .send(csv);
    },
  );

  app.post(
    '/api/v1/products/import/preview',
    { preHandler: requireRole(WH03_IMPORT_ROLES), bodyLimit: 3 * 1024 * 1024 },
    async (request) => {
      const body = ProductImportPreviewRequestSchema.parse(request.body);
      const preview = await service.previewProductImport(body, request.principal!);
      return { success: true, data: preview, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/import/commit',
    { preHandler: requireRole(WH03_IMPORT_ROLES), bodyLimit: 3 * 1024 * 1024 },
    async (request, reply) => {
      const body = ProductImportCommitRequestSchema.parse(request.body);
      const committed = await service.commitProductImport(
        body,
        request.principal!,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: committed, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/products/:productId',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const detail = await service.getProductDetail(UuidSchema.parse(productId), request.principal!);
      return { success: true, data: detail, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/products/:productId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const body = UpdateProductSchema.parse(request.body);
      const updated = await service.updateProduct(
        UuidSchema.parse(productId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/:productId/status',
    { preHandler: requireRole(WH03_STATUS_ROLES) },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const body = ProductStatusChangeSchema.parse(request.body);
      const updated = await service.changeProductStatus(
        UuidSchema.parse(productId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/:productId/uoms',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request, reply) => {
      const { productId } = request.params as { productId: string };
      const body = CreateProductUomSchema.parse(request.body);
      const created = await service.addProductUom(
        UuidSchema.parse(productId),
        body,
        request.principal!,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/products/:productId/uoms/:uomId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId, uomId } = request.params as { productId: string; uomId: string };
      const body = UpdateProductUomSchema.parse(request.body);
      const updated = await service.updateProductUom(
        UuidSchema.parse(productId),
        UuidSchema.parse(uomId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.delete(
    '/api/v1/products/:productId/uoms/:uomId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId, uomId } = request.params as { productId: string; uomId: string };
      await service.deleteProductUom(
        UuidSchema.parse(productId),
        UuidSchema.parse(uomId),
        request.principal!,
        getActor(request),
      );
      return { success: true, data: { deleted: true }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/:productId/barcodes',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request, reply) => {
      const { productId } = request.params as { productId: string };
      const body = CreateProductBarcodeSchema.parse(request.body);
      const created = await service.addProductBarcode(
        UuidSchema.parse(productId),
        body,
        request.principal!,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/products/:productId/barcodes/:barcodeId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId, barcodeId } = request.params as {
        productId: string;
        barcodeId: string;
      };
      const body = UpdateProductBarcodeSchema.parse(request.body);
      const updated = await service.updateProductBarcode(
        UuidSchema.parse(productId),
        UuidSchema.parse(barcodeId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.delete(
    '/api/v1/products/:productId/barcodes/:barcodeId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId, barcodeId } = request.params as {
        productId: string;
        barcodeId: string;
      };
      await service.deleteProductBarcode(
        UuidSchema.parse(productId),
        UuidSchema.parse(barcodeId),
        request.principal!,
        getActor(request),
      );
      return { success: true, data: { deleted: true }, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/products/:productId/audit-logs',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const query = AuditLogListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listProductAuditLogs(
        UuidSchema.parse(productId),
        query,
        request.principal!,
      );
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/products/:productId/media',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const media = await service.listProductMedia(
        UuidSchema.parse(productId),
        request.principal!,
      );
      return { success: true, data: media, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/:productId/media',
    {
      preHandler: requireRole(WH03_WRITE_ROLES),
      bodyLimit: 5 * 1024 * 1024,
    },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const body = CreateProductMediaSchema.parse(request.body);
      const created = await service.addProductMedia(
        UuidSchema.parse(productId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: created, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/products/:productId/media/:mediaId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId, mediaId } = request.params as {
        productId: string;
        mediaId: string;
      };
      const body = UpdateProductMediaSchema.parse(request.body);
      const updated = await service.updateProductMedia(
        UuidSchema.parse(productId),
        UuidSchema.parse(mediaId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.delete(
    '/api/v1/products/:productId/media/:mediaId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId, mediaId } = request.params as {
        productId: string;
        mediaId: string;
      };
      await service.deleteProductMedia(
        UuidSchema.parse(productId),
        UuidSchema.parse(mediaId),
        request.principal!,
        getActor(request),
      );
      return { success: true, data: { deleted: true }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/:productId/media/:mediaId/set-primary',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId, mediaId } = request.params as {
        productId: string;
        mediaId: string;
      };
      const updated = await service.setPrimaryProductImage(
        UuidSchema.parse(productId),
        UuidSchema.parse(mediaId),
        request.principal!,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/:productId/media/reorder',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const body = ReorderProductMediaSchema.parse(request.body);
      const reordered = await service.reorderProductMedia(
        UuidSchema.parse(productId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: reordered, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/products/:productId/intelligence',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const bundle = await intelligenceService.getProductIntelligence(
        UuidSchema.parse(productId),
        request.principal!,
      );
      return { success: true, data: bundle, meta: buildMeta(request) };
    },
  );

  app.patch(
    '/api/v1/products/:productId/intelligence',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const body = UpdateProductIntelligenceSchema.parse(request.body);
      const updated = await intelligenceService.updateProductIntelligence(
        UuidSchema.parse(productId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/:productId/packaging',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request, reply) => {
      const { productId } = request.params as { productId: string };
      const body = CreatePackagingLevelSchema.parse(request.body);
      const created = await intelligenceService.addPackagingLevel(
        UuidSchema.parse(productId),
        body,
        request.principal!,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/products/:productId/packaging/:levelId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId, levelId } = request.params as { productId: string; levelId: string };
      const body = UpdatePackagingLevelSchema.parse(request.body);
      const updated = await intelligenceService.updatePackagingLevel(
        UuidSchema.parse(productId),
        UuidSchema.parse(levelId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.delete(
    '/api/v1/products/:productId/packaging/:levelId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { productId, levelId } = request.params as { productId: string; levelId: string };
      await intelligenceService.deletePackagingLevel(
        UuidSchema.parse(productId),
        UuidSchema.parse(levelId),
        request.principal!,
        getActor(request),
      );
      return { success: true, data: { deleted: true }, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/products/:productId/history',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const history = await intelligenceService.getProductChangeHistory(
        UuidSchema.parse(productId),
        request.principal!,
      );
      return { success: true, data: history, meta: buildMeta(request) };
    },
  );

  // Packaging UOM Templates
  app.get(
    '/api/v1/products/packaging-templates',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request) => {
      const query = PackagingTemplateListQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listPackagingTemplates(query, request.principal!);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.post(
    '/api/v1/products/packaging-templates',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request, reply) => {
      const body = CreatePackagingTemplateSchema.parse(request.body);
      const created = await service.createPackagingTemplate(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: created, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/products/packaging-templates/:templateId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { templateId } = request.params as { templateId: string };
      const body = UpdatePackagingTemplateSchema.parse(request.body);
      const updated = await service.updatePackagingTemplate(
        UuidSchema.parse(templateId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: updated, meta: buildMeta(request) };
    },
  );

  app.delete(
    '/api/v1/products/packaging-templates/:templateId',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { templateId } = request.params as { templateId: string };
      await service.deletePackagingTemplate(
        UuidSchema.parse(templateId),
        request.principal!,
        getActor(request),
      );
      return { success: true, data: { deleted: true }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/packaging-templates/:templateId/apply',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request) => {
      const { templateId } = request.params as { templateId: string };
      const body = ApplyPackagingTemplateRequestSchema.parse(request.body);
      const result = await service.applyPackagingTemplate(
        UuidSchema.parse(templateId),
        body,
        request.principal!,
        getActor(request),
      );
      return { success: true, data: result, meta: buildMeta(request) };
    },
  );

  // Bulk Barcode Import & Internal Barcode Generation
  app.post(
    '/api/v1/products/barcodes/import/preview',
    { preHandler: requireRole(WH03_IMPORT_ROLES) },
    async (request) => {
      const body = BulkBarcodePreviewRequestSchema.parse(request.body);
      const preview = await service.previewBulkBarcodeImport(body, request.principal!);
      return { success: true, data: preview, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/products/barcodes/import/commit',
    { preHandler: requireRole(WH03_IMPORT_ROLES) },
    async (request, reply) => {
      const body = BulkBarcodeCommitRequestSchema.parse(request.body);
      const result = await service.commitBulkBarcodeImport(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: result, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/products/:productId/barcodes/generate-internal',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request, reply) => {
      const { productId } = request.params as { productId: string };
      const body = GenerateInternalBarcodeRequestSchema.parse(request.body);
      const result = await service.generateInternalBarcode(
        UuidSchema.parse(productId),
        body,
        request.principal!,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data: result, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/products/:productId/barcodes/:barcodeId/label.svg',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request, reply) => {
      const { productId, barcodeId } = request.params as { productId: string; barcodeId: string };
      const { svgMarkup } = await service.getBarcodeLabelSvg(
        UuidSchema.parse(productId),
        UuidSchema.parse(barcodeId),
        request.principal!,
      );
      return reply.type('image/svg+xml; charset=utf-8').send(svgMarkup);
    },
  );

  app.get(
    '/api/v1/products/:productId/barcodes/:barcodeId/label',
    { preHandler: requireRole(WH03_READ_ROLES) },
    async (request, reply) => {
      const { productId, barcodeId } = request.params as { productId: string; barcodeId: string };
      const result = await service.getBarcodeLabelSvg(
        UuidSchema.parse(productId),
        UuidSchema.parse(barcodeId),
        request.principal!,
      );
      return reply.send({ success: true, data: result, meta: buildMeta(request) });
    },
  );

  app.post(
    '/api/v1/products/scan-onboard',
    { preHandler: requireRole(WH03_WRITE_ROLES) },
    async (request, reply) => {
      const body = ScanOnboardBarcodeRequestSchema.parse(request.body);
      const result = await service.scanOnboardBarcode(body, request.principal!, getActor(request));
      return reply.status(201).send({ success: true, data: result, meta: buildMeta(request) });
    },
  );
}
