import {
  WH03_GLOBAL_TEMPLATE_WRITE_ROLES,
  type ApplyPackagingTemplateItemResult,
  type ApplyPackagingTemplateRequest,
  type ApplyPackagingTemplateResult,
  type AuditLog,
  type AuditLogListQuery,
  type BarcodeLookupQuery,
  type BarcodeLookupResult,
  type BarcodeType,
  type BulkBarcodeCommitRequest,
  type BulkBarcodeCommitResult,
  type BulkBarcodePreviewRequest,
  type BulkBarcodePreviewResult,
  type CreatePackagingTemplateInput,
  type CreateProductBarcodeInput,
  type CreateProductInput,
  type CreateProductMediaInput,
  type CreateProductUomInput,
  type GenerateInternalBarcodeRequest,
  type GenerateInternalBarcodeResult,
  type PackagingTemplate,
  type PackagingTemplateListQuery,
  type Product,
  type ProductBarcode,
  type ProductDetail,
  type ProductImportCommitRequest,
  type ProductImportCommitResult,
  type ProductImportPreviewRequest,
  type ProductImportPreviewResult,
  type ProductListQuery,
  type ProductMedia,
  type ProductStatusChangeInput,
  type ProductUom,
  type ReorderProductMediaInput,
  type ScanOnboardBarcodeRequest,
  type ScanOnboardBarcodeResult,
  type UpdatePackagingTemplateInput,
  type UpdateProductBarcodeInput,
  type UpdateProductInput,
  type UpdateProductMediaInput,
  type UpdateProductUomInput,
} from '@ops/contracts';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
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
import {
  computeBulkBarcodePreviewHash,
  evaluateBulkBarcodeImport,
  executeAtomicBulkBarcodeImport,
} from './wh03.barcodes.import.js';
import {
  generateInternalBarcodeCandidate,
  renderBarcodeSvg,
  validateBarcodeFormat,
} from './wh03.barcode.utils.js';
import { Wh03IntelligenceService } from './wh03.intelligence.js';

function normalizeBarcode(value: string, barcodeType?: BarcodeType): string {
  const trimmed = value.trim();
  if (!barcodeType || barcodeType === 'CODE128' || barcodeType === 'INTERNAL') {
    return trimmed.toUpperCase();
  }
  return trimmed;
}

function assertValidBarcode(barcodeValue: string, barcodeType: BarcodeType): void {
  const error = validateBarcodeFormat(barcodeValue, barcodeType);
  if (error) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: error,
    });
  }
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
    if (
      query.warehouseId &&
      !principal.hasGlobalWarehouseAccess &&
      !principal.warehouseIds.includes(query.warehouseId)
    ) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'You do not have access to the selected warehouse.',
      });
    }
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
        const normPrimary = normalizeBarcode(
          input.primaryBarcode.barcodeValue,
          input.primaryBarcode.barcodeType,
        );
        assertValidBarcode(normPrimary, input.primaryBarcode.barcodeType);
        await this.repo.insertProductBarcode(tx, {
          productId: created.id,
          clientId: created.clientId,
          uomCode: created.baseUom,
          barcodeValue: normPrimary,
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
      try {
        const intelSvc = new Wh03IntelligenceService(pool);
        const intel = await intelSvc.getProductIntelligence(productId, principal, pool);
        if (!intel.qualityReport.canActivate) {
          const blockers = intel.qualityReport.issues
            .filter((i) => i.severity === 'blocking')
            .map((i) => i.message)
            .join(' ');
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Cannot activate product with blocking data quality issues: ${blockers}`,
          });
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        // Skip intelligence gate only when 0037/0053 tables/columns are absent (e.g. 0020 in-memory test harness)
        const pgCode = (err as { code?: string })?.code;
        const msg = err instanceof Error ? err.message : '';
        if (pgCode !== '42P01' && pgCode !== '42703' && !msg.includes('does not exist')) throw err;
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
      if (nextMultiplier !== existing.baseQuantityMultiplier) {
        let depRows: Array<{
          id: string;
          parent_packaging_id: string | null;
          total_base_qty: string | number;
        }> = [];
        try {
          const depRes = await tx.query<{
            id: string;
            parent_packaging_id: string | null;
            total_base_qty: string | number;
          }>(
            `SELECT id, parent_packaging_id, total_base_qty
             FROM product_packaging_levels
             WHERE product_id = $1 AND linked_uom_code = $2`,
            [productId, existing.uomCode],
          );
          depRows = depRes.rows;
        } catch (err) {
          const pgCode = (err as { code?: string })?.code;
          if (pgCode !== '42P01' && pgCode !== '42703') throw err;
        }
        if (depRows.length > 0 && !input.confirmHierarchySync) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Updating UOM "${existing.uomCode}" multiplier affects ${depRows.length} linked packaging level(s). Confirm hierarchy synchronization (confirmHierarchySync: true) to proceed.`,
          });
        }
        if (depRows.length > 0) {
          const allPkgRes = await tx.query<{
            id: string;
            parent_packaging_id: string | null;
            child_qty: string | number;
            total_base_qty: string | number;
            linked_uom_code: string | null;
          }>(
            `SELECT id, parent_packaging_id, child_qty, total_base_qty, linked_uom_code
             FROM product_packaging_levels
             WHERE product_id = $1
             FOR UPDATE`,
            [productId],
          );
          const pkgById = new Map(allPkgRes.rows.map((r) => [r.id, r]));
          for (const dep of depRows) {
            const parentTotal = dep.parent_packaging_id
              ? Number(pkgById.get(dep.parent_packaging_id)?.total_base_qty ?? 1)
              : 1;
            const newChildQty = Number((nextMultiplier / parentTotal).toFixed(4));
            await tx.query(
              `UPDATE product_packaging_levels
               SET child_qty = $2, total_base_qty = $3, version = version + 1, updated_at = now()
               WHERE id = $1`,
              [dep.id, newChildQty, nextMultiplier],
            );
            const rowRef = pkgById.get(dep.id);
            if (rowRef) {
              rowRef.child_qty = newChildQty;
              rowRef.total_base_qty = nextMultiplier;
            }
          }
          // Cascade total_base_qty top-down across all descendant packaging levels
          const childrenByParent = new Map<string, typeof allPkgRes.rows>();
          for (const pkg of allPkgRes.rows) {
            if (!pkg.parent_packaging_id) continue;
            const list = childrenByParent.get(pkg.parent_packaging_id) ?? [];
            list.push(pkg);
            childrenByParent.set(pkg.parent_packaging_id, list);
          }
          const updatedIds = new Set(depRows.map((d) => d.id));
          const queue = [...depRows.map((d) => d.id)];
          while (queue.length > 0) {
            const parentId = queue.shift()!;
            const parent = pkgById.get(parentId);
            if (!parent) continue;
            const children = childrenByParent.get(parentId) ?? [];
            for (const child of children) {
              if (updatedIds.has(child.id)) continue;
              const newTotal = Number((Number(child.child_qty) * Number(parent.total_base_qty)).toFixed(4));
              if (Math.abs(newTotal - Number(child.total_base_qty)) > 0.0001) {
                await tx.query(
                  `UPDATE product_packaging_levels
                   SET total_base_qty = $2, version = version + 1, updated_at = now()
                   WHERE id = $1`,
                  [child.id, newTotal],
                );
                child.total_base_qty = newTotal;
              }
              updatedIds.add(child.id);
              queue.push(child.id);
            }
          }
        }
      }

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
    assertValidBarcode(normalizedBarcode, input.barcodeType);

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
    assertValidBarcode(existing.barcodeValue, nextType);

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
    const expectedHash = computeImportPreviewHash(
      input.csvContent,
      input.clientId,
      input.mode,
      input.columnMapping,
    );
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

  // --- Packaging UOM Templates ---

  public async listPackagingTemplates(
    query: PackagingTemplateListQuery,
    principal: RequestPrincipal,
  ) {
    const pool = this.requirePool();
    if (query.clientId) {
      await this.assertClientAccess(pool, query.clientId, principal);
    }
    return this.repo.listPackagingTemplates(pool, query, principal);
  }

  public async createPackagingTemplate(
    input: CreatePackagingTemplateInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PackagingTemplate> {
    const pool = this.requirePool();
    if (input.scope === 'global') {
      const hasGlobalRole = principal.roles.some((r) =>
        (WH03_GLOBAL_TEMPLATE_WRITE_ROLES as readonly string[]).includes(r),
      );
      if (!hasGlobalRole) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Only warehouse_admin or warehouse_manager can create global packaging templates.',
        });
      }
    } else if (input.clientId) {
      await this.assertClientAccess(pool, input.clientId, principal);
    }

    return withTransaction(pool, async (tx) => {
      const created = await this.repo.insertPackagingTemplate(tx, {
        scope: input.scope,
        clientId: input.scope === 'global' ? null : (input.clientId ?? null),
        name: input.name,
        description: input.description ?? null,
        uomCode: input.uomCode,
        baseQuantityMultiplier: input.baseQuantityMultiplier,
        weightKg: input.weightKg ?? null,
        lengthCm: input.lengthCm ?? null,
        widthCm: input.widthCm ?? null,
        heightCm: input.heightCm ?? null,
        createdBy: actor.actorId !== 'unknown' ? actor.actorId : null,
      });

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
        newValue: created as unknown as Record<string, unknown>,
        reason: null,
      });

      return created;
    });
  }

  public async updatePackagingTemplate(
    templateId: string,
    input: UpdatePackagingTemplateInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<PackagingTemplate> {
    const pool = this.requirePool();
    const existing = await this.repo.getPackagingTemplateById(pool, templateId);
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Packaging template not found.' });
    }
    if (existing.scope === 'global') {
      const hasGlobalRole = principal.roles.some((r) =>
        (WH03_GLOBAL_TEMPLATE_WRITE_ROLES as readonly string[]).includes(r),
      );
      if (!hasGlobalRole) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Only warehouse_admin or warehouse_manager can update global packaging templates.',
        });
      }
    } else if (existing.clientId) {
      await this.assertClientAccess(pool, existing.clientId, principal);
    }

    return withTransaction(pool, async (tx) => {
      const updated = await this.repo.updatePackagingTemplate(tx, templateId, input);
      if (!updated) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Packaging template not found.' });
      }
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: templateId,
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

  public async deletePackagingTemplate(
    templateId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<void> {
    const pool = this.requirePool();
    const existing = await this.repo.getPackagingTemplateById(pool, templateId);
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Packaging template not found.' });
    }
    if (existing.scope === 'global') {
      const hasGlobalRole = principal.roles.some((r) =>
        (WH03_GLOBAL_TEMPLATE_WRITE_ROLES as readonly string[]).includes(r),
      );
      if (!hasGlobalRole) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Only warehouse_admin or warehouse_manager can delete global packaging templates.',
        });
      }
    } else if (existing.clientId) {
      await this.assertClientAccess(pool, existing.clientId, principal);
    }

    await withTransaction(pool, async (tx) => {
      await this.repo.deletePackagingTemplate(tx, templateId);
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: templateId,
        warehouseId: null,
        action: 'delete',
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

  public async applyPackagingTemplate(
    templateId: string,
    input: ApplyPackagingTemplateRequest,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ApplyPackagingTemplateResult> {
    const pool = this.requirePool();
    const template = await this.repo.getPackagingTemplateById(pool, templateId);
    if (!template) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Packaging template not found.' });
    }
    if (template.scope === 'client' && template.clientId) {
      await this.assertClientAccess(pool, template.clientId, principal);
    }

    const execute = async (db: SqlQueryable): Promise<ApplyPackagingTemplateResult> => {
      const results: ApplyPackagingTemplateItemResult[] = [];
      let createdCount = 0;
      let updatedCount = 0;
      const skippedCount = 0;
      let conflictCount = 0;

      for (const item of input.items) {
        const detail = await this.repo.getProductDetail(db, item.productId);
        if (!detail) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: `Product ${item.productId} not found.`,
          });
        }
        await this.assertClientAccess(pool, detail.clientId, principal);

        const effectiveMultiplier = item.baseQuantityMultiplier ?? template.baseQuantityMultiplier;
        const effectiveWeight = item.weightKg !== undefined ? item.weightKg : template.weightKg;
        const effectiveLen = item.lengthCm !== undefined ? item.lengthCm : template.lengthCm;
        const effectiveWid = item.widthCm !== undefined ? item.widthCm : template.widthCm;
        const effectiveHei = item.heightCm !== undefined ? item.heightCm : template.heightCm;
        const hasOverride =
          item.baseQuantityMultiplier !== undefined ||
          item.weightKg !== undefined ||
          item.lengthCm !== undefined ||
          item.widthCm !== undefined ||
          item.heightCm !== undefined;

        if (template.scope === 'client' && template.clientId !== detail.clientId) {
          conflictCount += 1;
          results.push({
            productId: detail.id,
            skuCode: detail.skuCode,
            clientCode: detail.clientCode ?? '',
            action: 'conflict',
            uomCode: template.uomCode,
            inheritedMultiplier: template.baseQuantityMultiplier,
            effectiveMultiplier,
            hasOverride,
            message: 'Client-scoped template cannot be applied to another client’s product.',
          });
          continue;
        }

        if (detail.trackSerial && !Number.isInteger(effectiveMultiplier)) {
          conflictCount += 1;
          results.push({
            productId: detail.id,
            skuCode: detail.skuCode,
            clientCode: detail.clientCode ?? '',
            action: 'conflict',
            uomCode: template.uomCode,
            inheritedMultiplier: template.baseQuantityMultiplier,
            effectiveMultiplier,
            hasOverride,
            message: 'Serial-tracked products cannot use fractional multipliers.',
          });
          continue;
        }

        const existingUom = detail.uoms.find((u) => u.uomCode === template.uomCode);
        if (existingUom && !item.confirmOverwrite) {
          conflictCount += 1;
          results.push({
            productId: detail.id,
            skuCode: detail.skuCode,
            clientCode: detail.clientCode ?? '',
            action: 'conflict',
            uomCode: template.uomCode,
            inheritedMultiplier: template.baseQuantityMultiplier,
            effectiveMultiplier,
            hasOverride,
            message: `UOM "${template.uomCode}" already exists on ${detail.skuCode}; confirm overwrite to update.`,
          });
          continue;
        }

        if (existingUom) {
          updatedCount += 1;
          if (!input.dryRun) {
            await this.repo.updateProductUom(db, existingUom.id, {
              baseQuantityMultiplier: effectiveMultiplier,
              weightKg: effectiveWeight ?? null,
              lengthCm: effectiveLen ?? null,
              widthCm: effectiveWid ?? null,
              heightCm: effectiveHei ?? null,
            });
          }
          results.push({
            productId: detail.id,
            skuCode: detail.skuCode,
            clientCode: detail.clientCode ?? '',
            action: 'update',
            uomCode: template.uomCode,
            inheritedMultiplier: template.baseQuantityMultiplier,
            effectiveMultiplier,
            hasOverride,
            message: null,
          });
        } else {
          createdCount += 1;
          if (!input.dryRun) {
            await this.repo.insertProductUom(db, {
              productId: detail.id,
              uomCode: template.uomCode,
              baseQuantityMultiplier: effectiveMultiplier,
              weightKg: effectiveWeight ?? null,
              lengthCm: effectiveLen ?? null,
              widthCm: effectiveWid ?? null,
              heightCm: effectiveHei ?? null,
              isBase: false,
            });
          }
          results.push({
            productId: detail.id,
            skuCode: detail.skuCode,
            clientCode: detail.clientCode ?? '',
            action: 'create',
            uomCode: template.uomCode,
            inheritedMultiplier: template.baseQuantityMultiplier,
            effectiveMultiplier,
            hasOverride,
            message: null,
          });
        }
      }

      if (!input.dryRun && conflictCount > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot apply packaging template: ${conflictCount} product(s) have conflicts.`,
        });
      }

      if (!input.dryRun) {
        await this.wh01Repo.insertAuditLog(db, {
          entityType: 'product',
          entityId: template.id,
          warehouseId: null,
          action: 'apply_packaging_template',
          actorId: actor.actorId,
          actorRole: actor.actorRole,
          sourceSystem: 'web_api',
          requestId: actor.requestId,
          previousValue: null,
          newValue: {
            templateId: template.id,
            templateName: template.name,
            createdCount,
            updatedCount,
            productIds: results.map((r) => r.productId),
          },
          reason: null,
        });
      }

      return {
        templateId: template.id,
        templateName: template.name,
        dryRun: input.dryRun,
        createdCount,
        updatedCount,
        skippedCount,
        conflictCount,
        items: results,
      };
    };

    return input.dryRun ? execute(pool) : withTransaction(pool, execute);
  }

  // --- Bulk Barcode Import & Internal Barcode Generation ---

  public async previewBulkBarcodeImport(
    input: BulkBarcodePreviewRequest,
    principal: RequestPrincipal,
  ): Promise<BulkBarcodePreviewResult> {
    const pool = this.requirePool();
    const plan = await evaluateBulkBarcodeImport(pool, this.repo, input, principal);
    return plan.preview;
  }

  public async commitBulkBarcodeImport(
    input: BulkBarcodeCommitRequest,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<BulkBarcodeCommitResult> {
    const pool = this.requirePool();
    const expectedHash = computeBulkBarcodePreviewHash(
      input.csvContent,
      input.clientId,
      input.mode,
      input.columnMapping,
    );
    if (input.previewHash !== expectedHash) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'previewHash does not match the submitted barcode CSV and options.',
      });
    }

    return withTransaction(pool, async (tx) => {
      const plan = await evaluateBulkBarcodeImport(tx, this.repo, input, principal);
      if (plan.hasPermissionError) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'You do not have warehouse-scoped access to one or more clients in this barcode CSV.',
        });
      }
      if (!plan.preview.eligibleForCommit) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Barcode CSV contains validation errors or conflicts and cannot be committed.',
        });
      }
      return executeAtomicBulkBarcodeImport(
        tx,
        this.repo,
        this.wh01Repo,
        plan,
        input.previewHash,
        actor,
      );
    });
  }

  public async generateInternalBarcode(
    productId: string,
    input: GenerateInternalBarcodeRequest,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<GenerateInternalBarcodeResult> {
    const pool = this.requirePool();
    const detail = await this.repo.getProductDetail(pool, productId);
    if (!detail) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, detail.clientId, principal);

    if (!detail.uoms.some((u) => u.uomCode === input.uomCode)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Product "${detail.skuCode}" does not have UOM "${input.uomCode}" configured.`,
      });
    }

    return withTransaction(pool, async (tx) => {
      const existingInternal = detail.barcodes.find(
        (b) =>
          b.barcodeType === 'INTERNAL' &&
          b.uomCode === input.uomCode &&
          b.validationStatus !== 'inactive' &&
          b.validationStatus !== 'needs_review',
      );
      if (existingInternal && !input.forceRegenerate) {
        let finalBarcode = existingInternal;
        if (input.isPrimary && !existingInternal.isPrimary) {
          await this.repo.clearPrimaryBarcodeForUom(tx, detail.id, input.uomCode);
          finalBarcode = await this.repo.updateProductBarcode(tx, existingInternal.id, {
            isPrimary: true,
            barcodeType: 'INTERNAL',
            validationStatus: 'valid',
            validationMessage: null,
          });
        }
        const svgMarkup = renderBarcodeSvg({
          value: finalBarcode.barcodeValue,
          barcodeType: 'INTERNAL',
          includeText: true,
        });
        return { barcode: finalBarcode, svgMarkup, reusedExisting: true };
      }

      let candidate = '';
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const next = generateInternalBarcodeCandidate(detail.clientCode ?? 'CL', input.uomCode);
        const existing = await this.repo.findExistingBarcodes(tx, [next]);
        if (!existing.some((eb) => eb.clientId === detail.clientId)) {
          candidate = next;
          break;
        }
      }
      if (!candidate) {
        throw new AppError({
          statusCode: 500,
          code: 'INTERNAL_ERROR',
          message: 'Unable to generate a unique internal barcode.',
        });
      }

      if (input.isPrimary) {
        await this.repo.clearPrimaryBarcodeForUom(tx, detail.id, input.uomCode);
      }

      const barcode = await this.repo.insertProductBarcode(tx, {
        productId: detail.id,
        clientId: detail.clientId,
        uomCode: input.uomCode,
        barcodeValue: candidate,
        barcodeType: 'INTERNAL',
        isPrimary: input.isPrimary,
        validationStatus: 'valid',
        validationMessage: null,
        dataSource: 'internal_generated',
      });

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: detail.id,
        warehouseId: null,
        action: 'generate_internal_barcode',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: barcode as unknown as Record<string, unknown>,
        reason: input.purpose ?? null,
      });

      const svgMarkup = renderBarcodeSvg({
        value: barcode.barcodeValue,
        barcodeType: 'INTERNAL',
        includeText: true,
      });

      return { barcode, svgMarkup, reusedExisting: false };
    });
  }

  public async getBarcodeLabelSvg(
    productId: string,
    barcodeId: string,
    principal: RequestPrincipal,
  ): Promise<{ svgMarkup: string; barcode: ProductBarcode }> {
    const pool = this.requirePool();
    const product = await this.repo.getProductById(pool, productId);
    if (!product) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.assertClientAccess(pool, product.clientId, principal);

    const barcode = await this.repo.getProductBarcodeById(pool, barcodeId);
    if (!barcode || barcode.productId !== productId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Barcode not found.' });
    }

    const svgMarkup = renderBarcodeSvg({
      value: barcode.barcodeValue,
      barcodeType: barcode.barcodeType,
      includeText: true,
    });
    return { svgMarkup, barcode };
  }

  public async scanOnboardBarcode(
    input: ScanOnboardBarcodeRequest,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ScanOnboardBarcodeResult> {
    const pool = this.requirePool();
    await this.assertClientAccess(pool, input.clientId, principal);

    const normBarcode = normalizeBarcode(input.barcodeValue, input.barcodeType);
    assertValidBarcode(normBarcode, input.barcodeType);
    const isPkgUom =
      input.uomCode === 'inner_pack' || input.uomCode === 'carton' || input.uomCode === 'pallet';

    return withTransaction(pool, async (tx) => {
      const existingBarcodes = await this.repo.findExistingBarcodes(tx, [normBarcode]);
      const clientDup = existingBarcodes.find((b) => b.clientId === input.clientId);
      if (clientDup) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Barcode "${normBarcode}" is already registered on SKU "${clientDup.skuCode}" for this client.`,
        });
      }

      let productId = '';
      if (input.action === 'link_existing') {
        const detail = await this.repo.getProductDetail(tx, input.productId!);
        if (!detail) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
        }
        if (detail.clientId !== input.clientId) {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: 'Cross-client barcode mapping is prohibited.',
          });
        }
        productId = detail.id;

        const hasUom = detail.uoms.some((u) => u.uomCode === input.uomCode);
        if (!hasUom) {
          if (!isPkgUom) {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              message: `UOM "${input.uomCode}" does not match product baseUom "${detail.baseUom}".`,
            });
          }
          if (!input.baseQuantityMultiplier) {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              message: `Packaging conversion (baseQuantityMultiplier) is required to add "${input.uomCode}".`,
            });
          }
          assertSerialMultiplierInteger(detail.trackSerial, input.baseQuantityMultiplier);
          await this.repo.insertProductUom(tx, {
            productId: detail.id,
            uomCode: input.uomCode,
            baseQuantityMultiplier: input.baseQuantityMultiplier,
            weightKg: null,
            lengthCm: null,
            widthCm: null,
            heightCm: null,
            isBase: false,
          });
        }
      } else {
        if (isPkgUom && !input.baseQuantityMultiplier) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: `Packaging conversion (baseQuantityMultiplier) is required for "${input.uomCode}".`,
          });
        }
        if (!isPkgUom && input.uomCode !== input.baseUom) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: `UOM "${input.uomCode}" must match baseUom "${input.baseUom}".`,
          });
        }

        const created = await this.repo.insertProduct(tx, {
          clientId: input.clientId,
          skuCode: input.skuCode!,
          clientSku: null,
          name: input.name!,
          description: null,
          category: null,
          baseUom: input.baseUom,
          status: 'active',
          environmentType: 'ambient',
          hazardClass: 'non_hazardous',
          pickingRule: 'FIFO',
          trackBatch: false,
          trackSerial: false,
          trackExpiry: false,
          shelfLifeDays: null,
          minRemainingShelfLifeDays: null,
          weightKg: null,
          lengthCm: null,
          widthCm: null,
          heightCm: null,
        });
        productId = created.id;

        await this.repo.insertProductUom(tx, {
          productId: created.id,
          uomCode: created.baseUom,
          baseQuantityMultiplier: 1,
          weightKg: null,
          lengthCm: null,
          widthCm: null,
          heightCm: null,
          isBase: true,
        });

        if (isPkgUom && input.baseQuantityMultiplier) {
          await this.repo.insertProductUom(tx, {
            productId: created.id,
            uomCode: input.uomCode,
            baseQuantityMultiplier: input.baseQuantityMultiplier,
            weightKg: null,
            lengthCm: null,
            widthCm: null,
            heightCm: null,
            isBase: false,
          });
        }
      }

      if (input.isPrimary) {
        await this.repo.clearPrimaryBarcodeForUom(tx, productId, input.uomCode);
      }

      const barcode = await this.repo.insertProductBarcode(tx, {
        productId,
        clientId: input.clientId,
        uomCode: input.uomCode,
        barcodeValue: normBarcode,
        barcodeType: input.barcodeType,
        isPrimary: input.isPrimary,
      });

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'product',
        entityId: productId,
        warehouseId: null,
        action: input.action === 'link_existing' ? 'scan_onboard_link' : 'scan_onboard_create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'scan_web',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          barcodeValue: barcode.barcodeValue,
          barcodeType: barcode.barcodeType,
          uomCode: barcode.uomCode,
          clientId: input.clientId,
        },
        reason: null,
      });

      const matches = await this.repo.lookupBarcode(tx, normBarcode, input.clientId, principal);
      return {
        action: input.action,
        match: matches[0]!,
      };
    });
  }
}
