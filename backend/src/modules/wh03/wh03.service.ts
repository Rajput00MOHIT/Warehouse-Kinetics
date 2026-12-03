import type {
  AuditLog,
  AuditLogListQuery,
  BarcodeLookupQuery,
  BarcodeLookupResult,
  BarcodeType,
  CreateProductBarcodeInput,
  CreateProductInput,
  CreateProductMediaInput,
  CreateProductUomInput,
  Product,
  ProductBarcode,
  ProductDetail,
  ProductImportCommitRequest,
  ProductImportCommitResult,
  ProductImportPreviewRequest,
  ProductImportPreviewResult,
  ProductListQuery,
  ProductMedia,
  ProductStatusChangeInput,
  ProductUom,
  ReorderProductMediaInput,
  UpdateProductBarcodeInput,
  UpdateProductInput,
  UpdateProductMediaInput,
  UpdateProductUomInput,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { Wh01Repository } from '../wh01/wh01.repository.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh03Repository } from './wh03.repository.js';
import {
  computeImportPreviewHash,
  evaluateProductImport,
  executeAtomicProductImport,
} from './wh03.import.js';

function normalizeBarcode(value: string, barcodeType?: BarcodeType): string {
  const trimmed = value.trim();
  if (!barcodeType || barcodeType === 'CODE128' || barcodeType === 'INTERNAL') {
    return trimmed.toUpperCase();
  }
  return trimmed;
}

function assertTrackingInvariants(params: {
  baseUom: string;
  pickingRule: string;
  trackSerial: boolean;
  trackExpiry: boolean;
  shelfLifeDays: number | null;
  minRemainingShelfLifeDays: number | null;
}): void {
  if (params.trackSerial && params.baseUom !== 'unit') {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Serial-tracked products must use baseUom "unit".',
    });
  }
  if (params.pickingRule === 'FEFO' && !params.trackExpiry) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'FEFO picking rule requires trackExpiry to be enabled.',
    });
  }
  if (!params.trackExpiry && (params.shelfLifeDays !== null || params.minRemainingShelfLifeDays !== null)) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Shelf-life fields require trackExpiry to be enabled.',
    });
  }
  if (
    params.shelfLifeDays !== null &&
    params.minRemainingShelfLifeDays !== null &&
    params.minRemainingShelfLifeDays > params.shelfLifeDays
  ) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'minRemainingShelfLifeDays cannot exceed shelfLifeDays.',
    });
  }
}

function assertDimensionTriplet(
  lengthCm: number | null,
  widthCm: number | null,
  heightCm: number | null,
): void {
  const count = [lengthCm, widthCm, heightCm].filter((d) => d !== null).length;
  if (count > 0 && count < 3) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'lengthCm, widthCm, and heightCm must all be provided together.',
    });
  }
}

function assertSerialMultiplierInteger(trackSerial: boolean, multiplier: number): void {
  if (trackSerial && !Number.isInteger(multiplier)) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Serial-tracked products cannot use fractional packaging multipliers.',
    });
  }
}

export class Wh03Service {
  private readonly repo = new Wh03Repository();
  private readonly wh01Repo = new Wh01Repository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured. Set DATABASE_URL to use WH-03 endpoints.',
      });
    }
    return this.pool;
  }

  private async assertClientAccess(
    pool: DbPool,
    clientId: string,
    principal: RequestPrincipal,
  ): Promise<void> {
    const verdict = await this.repo.diagnoseClientAccess(pool, clientId, principal);
    if (verdict === 'no_user_warehouses') {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message:
          'You do not have any warehouse assignments. Contact an administrator in Employee & Access Management (/users) to assign warehouse access.',
      });
    }
    if (verdict === 'client_unallocated') {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message:
          'This client is not allocated to any active warehouse. Allocate the client to an authorized warehouse in Client & Contract Management (/clients) first.',
      });
    }
    if (verdict === 'cross_warehouse_denied') {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message:
          'You do not have warehouse-scoped access to this client catalog. The client is not allocated to your assigned warehouse(s).',
      });
    }
  }

  public async listProducts(query: ProductListQuery, principal: RequestPrincipal) {
    const pool = this.requirePool();
    if (query.clientId) {
      await this.assertClientAccess(pool, query.clientId, principal);
    }
    return this.repo.listProducts(pool, query, principal);
  }

  public async getProductDetail(
    productId: string,
    principal: RequestPrincipal,
  ): Promise<ProductDetail> {
    const pool = this.requirePool();
    const detail = await this.repo.getProductDetail(pool, productId);
    if (!detail) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, detail.clientId, principal);
    return detail;
  }

  public async createProduct(
    input: CreateProductInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductDetail> {
    const pool = this.requirePool();
    const client = await this.repo.getClientStatus(pool, input.clientId);
    if (!client) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Client not found.' });
    }
    await this.assertClientAccess(pool, input.clientId, principal);
    if (client.status === 'offboarded') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot create products for an offboarded client.',
      });
    }

    return withTransaction(pool, async (tx) => {
      const created = await this.repo.insertProduct(tx, {
        clientId: input.clientId,
        skuCode: input.skuCode,
        clientSku: input.clientSku ?? null,
        name: input.name,
        description: input.description ?? null,
        category: input.category ?? null,
        baseUom: input.baseUom,
        status: input.status,
        environmentType: input.environmentType,
        hazardClass: input.hazardClass,
        pickingRule: input.pickingRule,
        trackBatch: input.trackBatch,
        trackSerial: input.trackSerial,
        trackExpiry: input.trackExpiry,
        shelfLifeDays: input.shelfLifeDays ?? null,
        minRemainingShelfLifeDays: input.minRemainingShelfLifeDays ?? null,
        weightKg: input.weightKg ?? null,
        lengthCm: input.lengthCm ?? null,
        widthCm: input.widthCm ?? null,
        heightCm: input.heightCm ?? null,
      });

      await this.repo.insertProductUom(tx, {
        productId: created.id,
        uomCode: created.baseUom,
        baseQuantityMultiplier: 1,
        weightKg: created.weightKg,
        lengthCm: created.lengthCm,
        widthCm: created.widthCm,
        heightCm: created.heightCm,
        isBase: true,
      });

      if (input.primaryBarcode) {
        await this.repo.insertProductBarcode(tx, {
          productId: created.id,
          clientId: created.clientId,
          uomCode: created.baseUom,
          barcodeValue: normalizeBarcode(
            input.primaryBarcode.barcodeValue,
            input.primaryBarcode.barcodeType,
          ),
          barcodeType: input.primaryBarcode.barcodeType,
          isPrimary: true,
        });
      }

      const detail = (await this.repo.getProductDetail(tx, created.id))!;

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: created.id,
        warehouseId: null,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: detail as unknown as Record<string, unknown>,
        reason: null,
      });

      return detail;
    });
  }

  public async updateProduct(
    productId: string,
    input: UpdateProductInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<Product> {
    const pool = this.requirePool();
    const existing = await this.repo.getProductById(pool, productId);
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, existing.clientId, principal);

    const next = {
      clientSku: input.clientSku !== undefined ? input.clientSku : existing.clientSku,
      name: input.name ?? existing.name,
      description: input.description !== undefined ? input.description : existing.description,
      category: input.category !== undefined ? input.category : existing.category,
      environmentType: input.environmentType ?? existing.environmentType,
      hazardClass: input.hazardClass ?? existing.hazardClass,
      pickingRule: input.pickingRule ?? existing.pickingRule,
      trackBatch: input.trackBatch ?? existing.trackBatch,
      trackSerial: input.trackSerial ?? existing.trackSerial,
      trackExpiry: input.trackExpiry ?? existing.trackExpiry,
      shelfLifeDays:
        input.shelfLifeDays !== undefined ? input.shelfLifeDays : existing.shelfLifeDays,
      minRemainingShelfLifeDays:
        input.minRemainingShelfLifeDays !== undefined
          ? input.minRemainingShelfLifeDays
          : existing.minRemainingShelfLifeDays,
      weightKg: input.weightKg !== undefined ? input.weightKg : existing.weightKg,
      lengthCm: input.lengthCm !== undefined ? input.lengthCm : existing.lengthCm,
      widthCm: input.widthCm !== undefined ? input.widthCm : existing.widthCm,
      heightCm: input.heightCm !== undefined ? input.heightCm : existing.heightCm,
    };

    assertTrackingInvariants({
      baseUom: existing.baseUom,
      pickingRule: next.pickingRule,
      trackSerial: next.trackSerial,
      trackExpiry: next.trackExpiry,
      shelfLifeDays: next.shelfLifeDays,
      minRemainingShelfLifeDays: next.minRemainingShelfLifeDays,
    });
    assertDimensionTriplet(next.lengthCm, next.widthCm, next.heightCm);

    if (next.trackSerial && !existing.trackSerial) {
      const detail = await this.repo.getProductDetail(pool, productId);
      for (const uom of detail?.uoms ?? []) {
        assertSerialMultiplierInteger(true, uom.baseQuantityMultiplier);
      }
    }

    return withTransaction(pool, async (tx) => {
      const updated = await this.repo.updateProduct(tx, productId, next);
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'update',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
        reason: null,
      });
      return updated;
    });
  }

  public async changeProductStatus(
    productId: string,
    input: ProductStatusChangeInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<Product> {
    const pool = this.requirePool();
    const existing = await this.repo.getProductById(pool, productId);
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, existing.clientId, principal);

    if (existing.status === input.status) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Product is already in status ${input.status}.`,
      });
    }
    if (existing.status === 'active' && input.status === 'draft') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Active products cannot revert to draft; discontinue instead.',
      });
    }
    if (existing.status === 'discontinued' && input.status === 'draft') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Discontinued products cannot revert to draft; reactivate to active instead.',
      });
    }
    if (input.status === 'active') {
      const client = await this.repo.getClientStatus(pool, existing.clientId);
      if (!client || client.status === 'offboarded') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot activate a product belonging to an offboarded client.',
        });
      }
    }

    const reasonText = input.status === 'discontinued' ? input.reason : null;

    return withTransaction(pool, async (tx) => {
      const updated = await this.repo.updateProductStatus(tx, productId, input.status, reasonText);
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'status_change',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: existing.status },
        newValue: { status: updated.status },
        reason: input.reason,
      });
      return updated;
    });
  }

  public async addProductUom(
    productId: string,
    input: CreateProductUomInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductUom> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);
    assertSerialMultiplierInteger(product.trackSerial, input.baseQuantityMultiplier);

    return withTransaction(pool, async (tx) => {
      const created = await this.repo.insertProductUom(tx, {
        productId,
        uomCode: input.uomCode,
        baseQuantityMultiplier: input.baseQuantityMultiplier,
        weightKg: input.weightKg ?? null,
        lengthCm: input.lengthCm ?? null,
        widthCm: input.widthCm ?? null,
        heightCm: input.heightCm ?? null,
        isBase: false,
      });

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'uom_add',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: created as unknown as Record<string, unknown>,
        reason: null,
      });

      return created;
    });
  }

  public async updateProductUom(
    productId: string,
    uomId: string,
    input: UpdateProductUomInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductUom> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    const existing = await this.repo.getProductUomById(pool, uomId);
    if (!existing || existing.productId !== productId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product UOM not found.' });
    }
    if (
      existing.isBase &&
      input.baseQuantityMultiplier !== undefined &&
      input.baseQuantityMultiplier !== 1
    ) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Base UOM multiplier must remain 1.',
      });
    }

    const nextMultiplier = input.baseQuantityMultiplier ?? existing.baseQuantityMultiplier;
    assertSerialMultiplierInteger(product.trackSerial, nextMultiplier);

    const nextLength = input.lengthCm !== undefined ? input.lengthCm : existing.lengthCm;
    const nextWidth = input.widthCm !== undefined ? input.widthCm : existing.widthCm;
    const nextHeight = input.heightCm !== undefined ? input.heightCm : existing.heightCm;
    assertDimensionTriplet(nextLength, nextWidth, nextHeight);

    return withTransaction(pool, async (tx) => {
      const updated = await this.repo.updateProductUom(tx, uomId, {
        baseQuantityMultiplier: nextMultiplier,
        weightKg: input.weightKg !== undefined ? input.weightKg : existing.weightKg,
        lengthCm: nextLength,
        widthCm: nextWidth,
        heightCm: nextHeight,
      });

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'uom_update',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
        reason: null,
      });

      return updated;
    });
  }

  public async deleteProductUom(
    productId: string,
    uomId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<void> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    const existing = await this.repo.getProductUomById(pool, uomId);
    if (!existing || existing.productId !== productId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product UOM not found.' });
    }
    if (existing.isBase) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot delete the base UOM of a product.',
      });
    }
    if (await this.repo.hasBarcodesForUom(pool, productId, existing.uomCode)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot remove a packaging UOM that still has barcodes assigned.',
      });
    }

    await withTransaction(pool, async (tx) => {
      await this.repo.deleteProductUom(tx, uomId);
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'uom_delete',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: null,
        reason: null,
      });
    });
  }

  public async addProductBarcode(
    productId: string,
    input: CreateProductBarcodeInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductBarcode> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    const targetUom = input.uomCode ?? product.baseUom;
    const uom = await this.repo.getProductUomByCode(pool, productId, targetUom);
    if (!uom) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Packaging UOM "${targetUom}" is not configured for this product.`,
      });
    }

    const normalizedBarcode = normalizeBarcode(input.barcodeValue, input.barcodeType);

    return withTransaction(pool, async (tx) => {
      if (input.isPrimary) {
        await this.repo.clearPrimaryBarcodeForUom(tx, productId, targetUom);
      }
      const created = await this.repo.insertProductBarcode(tx, {
        productId,
        clientId: product.clientId,
        uomCode: targetUom,
        barcodeValue: normalizedBarcode,
        barcodeType: input.barcodeType,
        isPrimary: input.isPrimary,
      });

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'barcode_add',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: created as unknown as Record<string, unknown>,
        reason: null,
      });

      return created;
    });
  }

  public async updateProductBarcode(
    productId: string,
    barcodeId: string,
    input: UpdateProductBarcodeInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductBarcode> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    const existing = await this.repo.getProductBarcodeById(pool, barcodeId);
    if (!existing || existing.productId !== productId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Barcode not found.' });
    }

    const nextPrimary = input.isPrimary ?? existing.isPrimary;
    const nextType = input.barcodeType ?? existing.barcodeType;

    return withTransaction(pool, async (tx) => {
      if (nextPrimary && !existing.isPrimary) {
        await this.repo.clearPrimaryBarcodeForUom(tx, productId, existing.uomCode);
      }
      const updated = await this.repo.updateProductBarcode(tx, barcodeId, {
        isPrimary: nextPrimary,
        barcodeType: nextType,
      });

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'barcode_update',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
        reason: null,
      });

      return updated;
    });
  }

  public async deleteProductBarcode(
    productId: string,
    barcodeId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<void> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    const existing = await this.repo.getProductBarcodeById(pool, barcodeId);
    if (!existing || existing.productId !== productId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Barcode not found.' });
    }

    await withTransaction(pool, async (tx) => {
      await this.repo.deleteProductBarcode(tx, barcodeId);
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'barcode_delete',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: null,
        reason: null,
      });
    });
  }

  public async lookupBarcode(
    query: BarcodeLookupQuery,
    principal: RequestPrincipal,
  ): Promise<BarcodeLookupResult> {
    const pool = this.requirePool();
    if (query.clientId) {
      await this.assertClientAccess(pool, query.clientId, principal);
    }
    const normalized = query.barcode.trim();
    const matches = await this.repo.lookupBarcode(pool, normalized, query.clientId, principal);

    if (matches.length === 0) {
      return { resolution: 'not_found', barcode: normalized, matches: [] };
    }
    if (matches.length === 1) {
      return { resolution: 'exact', barcode: normalized, matches };
    }
    return { resolution: 'ambiguous', barcode: normalized, matches };
  }

  public async listProductAuditLogs(
    productId: string,
    query: AuditLogListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: AuditLog[]; totalItems: number }> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    return this.repo.listProductAuditLogs(pool, productId, query);
  }

  public async previewProductImport(
    input: ProductImportPreviewRequest,
    principal: RequestPrincipal,
  ): Promise<ProductImportPreviewResult> {
    const pool = this.requirePool();
    const plan = await evaluateProductImport(pool, this.repo, input, principal);
    return plan.preview;
  }

  public async commitProductImport(
    input: ProductImportCommitRequest,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductImportCommitResult> {
    const pool = this.requirePool();
    const expectedHash = computeImportPreviewHash(input.csvContent, input.clientId);
    if (input.previewHash !== expectedHash) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'previewHash does not match the submitted CSV content and client scope.',
      });
    }

    return withTransaction(pool, async (tx) => {
      const plan = await evaluateProductImport(tx, this.repo, input, principal);
      if (plan.hasPermissionError) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'You do not have warehouse-scoped access to one or more clients in this CSV.',
        });
      }
      if (plan.hasDbConflict) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message:
            'Import conflicts with existing products or barcodes in the database. Re-run preview to inspect conflicts.',
        });
      }
      if (!plan.preview.eligibleForCommit) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'CSV import contains validation errors and cannot be committed.',
          details: plan.preview.errors.slice(0, 20).map((e) => ({
            field: e.field ? `row.${e.rowNumber}.${e.field}` : `row.${e.rowNumber}`,
            message: e.message,
            code: e.code,
          })),
        });
      }

      return executeAtomicProductImport(
        tx,
        this.repo,
        this.wh01Repo,
        plan,
        input.previewHash,
        actor,
      );
    });
  }

  public async listProductMedia(
    productId: string,
    principal: RequestPrincipal,
  ): Promise<ProductMedia[]> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);
    return this.repo.listProductMedia(pool, productId);
  }

  public async addProductMedia(
    productId: string,
    input: CreateProductMediaInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductMedia> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    return withTransaction(pool, async (tx) => {
      if (input.isPrimary && input.mediaType === 'image') {
        await this.repo.clearPrimaryProductImage(tx, productId);
      }

      const media = await this.repo.insertProductMedia(tx, {
        productId,
        clientId: product.clientId,
        mediaType: input.mediaType,
        url: input.url,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes ?? null,
        displayOrder: input.displayOrder,
        isPrimary: input.isPrimary ?? false,
        caption: input.caption ?? null,
      });

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'media_added',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: media as unknown as Record<string, unknown>,
        reason: null,
      });

      return media;
    });
  }

  public async updateProductMedia(
    productId: string,
    mediaId: string,
    input: UpdateProductMediaInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductMedia> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    const existing = await this.repo.getProductMediaById(pool, mediaId);
    if (!existing || existing.productId !== productId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
    }

    return withTransaction(pool, async (tx) => {
      if (input.isPrimary && existing.mediaType === 'image' && !existing.isPrimary) {
        await this.repo.clearPrimaryProductImage(tx, productId);
      }

      const updated = await this.repo.updateProductMedia(tx, mediaId, input);
      if (!updated) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
      }

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'media_updated',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
        reason: null,
      });

      return updated;
    });
  }

  public async deleteProductMedia(
    productId: string,
    mediaId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ success: true }> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    const existing = await this.repo.getProductMediaById(pool, mediaId);
    if (!existing || existing.productId !== productId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
    }

    return withTransaction(pool, async (tx) => {
      await this.repo.deleteProductMedia(tx, mediaId);

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'media_deleted',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: null,
        reason: null,
      });

      return { success: true };
    });
  }

  public async setPrimaryProductImage(
    productId: string,
    mediaId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductMedia> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    const existing = await this.repo.getProductMediaById(pool, mediaId);
    if (!existing || existing.productId !== productId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
    }
    if (existing.mediaType !== 'image') {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Only images can be set as primary.',
      });
    }

    return withTransaction(pool, async (tx) => {
      const updated = await this.repo.setPrimaryProductImage(tx, productId, mediaId);
      if (!updated) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
      }

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'media_primary_set',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
        reason: null,
      });

      return updated;
    });
  }

  public async reorderProductMedia(
    productId: string,
    input: ReorderProductMediaInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductMedia[]> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    return withTransaction(pool, async (tx) => {
      const reordered = await this.repo.reorderProductMedia(tx, productId, input.mediaIds);

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: 'media_reordered',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { mediaIds: input.mediaIds } as Record<string, unknown>,
        reason: null,
      });

      return reordered;
    });
  }
}
