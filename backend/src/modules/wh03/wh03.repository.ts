import { randomUUID } from 'node:crypto';
import type {
  AuditLog,
  AuditLogListQuery,
  BarcodeLookupMatch,
  BarcodeType,
  PickingRule,
  Product,
  ProductBarcode,
  ProductBaseUom,
  ProductDetail,
  ProductListQuery,
  ProductMedia,
  ProductMediaType,
  ProductStatus,
  ProductUom,
  ProductUomCode,
  EnvironmentType,
  HazardClass,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';

interface ProductRow {
  id: string;
  client_id: string;
  client_code?: string;
  client_name?: string;
  sku_code: string;
  client_sku: string | null;
  name: string;
  description: string | null;
  category: string | null;
  base_uom: ProductBaseUom;
  status: ProductStatus;
  environment_type: EnvironmentType;
  hazard_class: HazardClass;
  picking_rule: PickingRule;
  track_batch: boolean;
  track_serial: boolean;
  track_expiry: boolean;
  shelf_life_days: number | null;
  min_remaining_shelf_life_days: number | null;
  weight_kg: string | number | null;
  length_cm: string | number | null;
  width_cm: string | number | null;
  height_cm: string | number | null;
  discontinuation_reason: string | null;
  primary_barcode?: string | null;
  primary_image_url?: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ProductMediaRow {
  id: string;
  product_id: string;
  client_id: string;
  media_type: ProductMediaType;
  url: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: string | number | null;
  display_order: string | number;
  is_primary: boolean;
  caption: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ProductUomRow {
  id: string;
  product_id: string;
  uom_code: ProductUomCode;
  base_quantity_multiplier: string | number;
  weight_kg: string | number | null;
  length_cm: string | number | null;
  width_cm: string | number | null;
  height_cm: string | number | null;
  is_base: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ProductBarcodeRow {
  id: string;
  product_id: string;
  client_id: string;
  uom_code: ProductUomCode;
  barcode_value: string;
  barcode_type: BarcodeType;
  is_primary: boolean;
  created_at: Date | string;
}

interface BarcodeLookupRow {
  product_id: string;
  client_id: string;
  client_code: string;
  client_name: string;
  sku_code: string;
  product_name: string;
  product_status: ProductStatus;
  base_uom: ProductBaseUom;
  uom_code: ProductUomCode;
  base_quantity_multiplier: string | number;
  barcode_id: string;
  barcode_value: string;
  barcode_type: BarcodeType;
  is_primary: boolean;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toNullableNum(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return Number(value);
}

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    clientId: row.client_id,
    ...(row.client_code !== undefined ? { clientCode: row.client_code } : {}),
    ...(row.client_name !== undefined ? { clientName: row.client_name } : {}),
    skuCode: row.sku_code,
    clientSku: row.client_sku,
    name: row.name,
    description: row.description,
    category: row.category,
    baseUom: row.base_uom,
    status: row.status,
    environmentType: row.environment_type,
    hazardClass: row.hazard_class,
    pickingRule: row.picking_rule,
    trackBatch: row.track_batch,
    trackSerial: row.track_serial,
    trackExpiry: row.track_expiry,
    shelfLifeDays: row.shelf_life_days,
    minRemainingShelfLifeDays: row.min_remaining_shelf_life_days,
    weightKg: toNullableNum(row.weight_kg),
    lengthCm: toNullableNum(row.length_cm),
    widthCm: toNullableNum(row.width_cm),
    heightCm: toNullableNum(row.height_cm),
    discontinuationReason: row.discontinuation_reason,
    ...(row.primary_barcode !== undefined ? { primaryBarcode: row.primary_barcode } : {}),
    ...(row.primary_image_url !== undefined ? { primaryImageUrl: row.primary_image_url } : {}),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapProductMedia(row: ProductMediaRow): ProductMedia {
  return {
    id: row.id,
    productId: row.product_id,
    clientId: row.client_id,
    mediaType: row.media_type,
    url: row.url,
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSizeBytes: toNullableNum(row.file_size_bytes),
    displayOrder: Number(row.display_order ?? 0),
    isPrimary: Boolean(row.is_primary),
    caption: row.caption,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapProductUom(row: ProductUomRow): ProductUom {
  return {
    id: row.id,
    productId: row.product_id,
    uomCode: row.uom_code,
    baseQuantityMultiplier: Number(row.base_quantity_multiplier),
    weightKg: toNullableNum(row.weight_kg),
    lengthCm: toNullableNum(row.length_cm),
    widthCm: toNullableNum(row.width_cm),
    heightCm: toNullableNum(row.height_cm),
    isBase: row.is_base,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapProductBarcode(row: ProductBarcodeRow): ProductBarcode {
  return {
    id: row.id,
    productId: row.product_id,
    clientId: row.client_id,
    uomCode: row.uom_code,
    barcodeValue: row.barcode_value,
    barcodeType: row.barcode_type,
    isPrimary: row.is_primary,
    createdAt: toIso(row.created_at),
  };
}

function mapPgError(err: unknown): never {
  const pgErr = err as { code?: string; constraint?: string; detail?: string; message?: string };
  if (pgErr.code === '23505') {
    if (pgErr.constraint?.includes('sku') || pgErr.detail?.includes('sku_code')) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'A product with this SKU code already exists for this client.',
      });
    }
    if (pgErr.constraint?.includes('one_primary')) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'A primary barcode is already assigned for this product and UOM.',
      });
    }
    if (pgErr.constraint?.includes('primary_image')) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'A primary image is already assigned for this product.',
      });
    }
    if (pgErr.constraint?.includes('barcode') || pgErr.detail?.includes('barcode_value')) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'This barcode is already assigned to a product for this client.',
      });
    }
    if (pgErr.constraint?.includes('product_uoms')) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'This packaging UOM level already exists for the product.',
      });
    }
    throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Duplicate product record.' });
  }
  if (pgErr.code === '23503') {
    if (pgErr.constraint?.includes('barcodes_uom') || pgErr.message?.includes('barcodes_uom')) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot remove a packaging UOM that still has barcodes assigned.',
      });
    }
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Referenced client, product, or UOM does not exist.',
    });
  }
  if (pgErr.code === '23514') {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Product record violates domain integrity constraints.',
    });
  }
  throw err;
}

export class Wh03Repository {
  public async getClientStatus(
    db: SqlQueryable,
    clientId: string,
  ): Promise<{ id: string; code: string; displayName: string; status: string } | null> {
    const res = await db.query<{
      id: string;
      code: string;
      display_name: string;
      status: string;
    }>('SELECT id, code, display_name, status FROM clients WHERE id = $1', [clientId]);
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      displayName: row.display_name,
      status: row.status,
    };
  }

  public async diagnoseClientAccess(
    db: SqlQueryable,
    clientId: string,
    principal: RequestPrincipal,
  ): Promise<'allowed' | 'no_user_warehouses' | 'client_unallocated' | 'cross_warehouse_denied'> {
    if (principal.hasGlobalWarehouseAccess) {
      return 'allowed';
    }
    if (principal.warehouseIds.length === 0) {
      return 'no_user_warehouses';
    }
    const matched = await db.query<{ ok: number }>(
      `SELECT 1 AS ok
       FROM client_warehouse_allocations
       WHERE client_id = $1
         AND is_active = true
         AND warehouse_id = ANY($2)
       LIMIT 1`,
      [clientId, principal.warehouseIds],
    );
    if (matched.rows.length > 0) {
      return 'allowed';
    }
    const anyAlloc = await db.query<{ ok: number }>(
      `SELECT 1 AS ok
       FROM client_warehouse_allocations
       WHERE client_id = $1
         AND is_active = true
       LIMIT 1`,
      [clientId],
    );
    return anyAlloc.rows.length > 0 ? 'cross_warehouse_denied' : 'client_unallocated';
  }

  public async isClientAccessible(
    db: SqlQueryable,
    clientId: string,
    principal: RequestPrincipal,
  ): Promise<boolean> {
    const verdict = await this.diagnoseClientAccess(db, clientId, principal);
    return verdict === 'allowed';
  }

  public async listProducts(
    db: SqlQueryable,
    query: ProductListQuery,
    principal: RequestPrincipal,
  ): Promise<{ items: Product[]; totalItems: number }> {
    if (!principal.hasGlobalWarehouseAccess && principal.warehouseIds.length === 0) {
      return { items: [], totalItems: 0 };
    }

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!principal.hasGlobalWarehouseAccess) {
      params.push(principal.warehouseIds);
      conditions.push(
        `p.client_id IN (
           SELECT cwa.client_id
           FROM client_warehouse_allocations cwa
           WHERE cwa.is_active = true
             AND cwa.warehouse_id = ANY($${params.length})
         )`,
      );
    }

    if (query.clientId) {
      params.push(query.clientId);
      conditions.push(`p.client_id = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      conditions.push(`p.status = $${params.length}`);
    }
    if (query.environmentType) {
      params.push(query.environmentType);
      conditions.push(`p.environment_type = $${params.length}`);
    }
    if (query.hazardClass) {
      params.push(query.hazardClass);
      conditions.push(`p.hazard_class = $${params.length}`);
    }
    if (query.trackBatch !== undefined) {
      params.push(query.trackBatch);
      conditions.push(`p.track_batch = $${params.length}`);
    }
    if (query.trackSerial !== undefined) {
      params.push(query.trackSerial);
      conditions.push(`p.track_serial = $${params.length}`);
    }
    if (query.trackExpiry !== undefined) {
      params.push(query.trackExpiry);
      conditions.push(`p.track_expiry = $${params.length}`);
    }
    if (query.search) {
      params.push(`%${query.search}%`);
      const idx = params.length;
      conditions.push(
        `(p.sku_code ILIKE $${idx} OR p.client_sku ILIKE $${idx} OR p.name ILIKE $${idx} OR p.id IN (SELECT pb.product_id FROM product_barcodes pb WHERE pb.barcode_value ILIKE $${idx}))`,
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count FROM products p ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.count ?? 0);

    const offset = (query.page - 1) * query.pageSize;
    params.push(query.pageSize, offset);

    const rowsRes = await db.query<ProductRow>(
      `SELECT p.*,
              c.code AS client_code,
              c.display_name AS client_name,
              pb_prim.barcode_value AS primary_barcode,
              pm_prim.url AS primary_image_url
       FROM products p
       JOIN clients c ON c.id = p.client_id
       LEFT JOIN product_barcodes pb_prim
         ON pb_prim.product_id = p.id
        AND pb_prim.uom_code = p.base_uom
        AND pb_prim.is_primary = true
       LEFT JOIN product_media pm_prim
         ON pm_prim.product_id = p.id
        AND pm_prim.is_primary = true
        AND pm_prim.media_type = 'image'
       ${whereClause}
       ORDER BY p.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return { items: rowsRes.rows.map(mapProduct), totalItems };
  }

  public async getProductById(db: SqlQueryable, productId: string): Promise<Product | null> {
    const res = await db.query<ProductRow>(
      `SELECT p.*,
              c.code AS client_code,
              c.display_name AS client_name,
              pb_prim.barcode_value AS primary_barcode,
              pm_prim.url AS primary_image_url
       FROM products p
       JOIN clients c ON c.id = p.client_id
       LEFT JOIN product_barcodes pb_prim
         ON pb_prim.product_id = p.id
        AND pb_prim.uom_code = p.base_uom
        AND pb_prim.is_primary = true
       LEFT JOIN product_media pm_prim
         ON pm_prim.product_id = p.id
        AND pm_prim.is_primary = true
        AND pm_prim.media_type = 'image'
       WHERE p.id = $1`,
      [productId],
    );
    return res.rows[0] ? mapProduct(res.rows[0]) : null;
  }

  public async getProductDetail(db: SqlQueryable, productId: string): Promise<ProductDetail | null> {
    const product = await this.getProductById(db, productId);
    if (!product) return null;

    const uomsRes = await db.query<ProductUomRow>(
      `SELECT * FROM product_uoms WHERE product_id = $1 ORDER BY is_base DESC, created_at ASC`,
      [productId],
    );
    const barcodesRes = await db.query<ProductBarcodeRow>(
      `SELECT * FROM product_barcodes WHERE product_id = $1 ORDER BY is_primary DESC, created_at ASC`,
      [productId],
    );
    const mediaRes = await db.query<ProductMediaRow>(
      `SELECT * FROM product_media WHERE product_id = $1 ORDER BY display_order ASC, created_at ASC`,
      [productId],
    );

    return {
      ...product,
      uoms: uomsRes.rows.map(mapProductUom),
      barcodes: barcodesRes.rows.map(mapProductBarcode),
      media: mediaRes.rows.map(mapProductMedia),
    };
  }

  public async insertProduct(
    db: SqlQueryable,
    data: {
      clientId: string;
      skuCode: string;
      clientSku: string | null;
      name: string;
      description: string | null;
      category: string | null;
      baseUom: ProductBaseUom;
      status: ProductStatus;
      environmentType: EnvironmentType;
      hazardClass: HazardClass;
      pickingRule: PickingRule;
      trackBatch: boolean;
      trackSerial: boolean;
      trackExpiry: boolean;
      shelfLifeDays: number | null;
      minRemainingShelfLifeDays: number | null;
      weightKg: number | null;
      lengthCm: number | null;
      widthCm: number | null;
      heightCm: number | null;
    },
  ): Promise<Product> {
    try {
      const id = randomUUID();
      const res = await db.query<ProductRow>(
        `INSERT INTO products (
           id, client_id, sku_code, client_sku, name, description, category, base_uom, status,
           environment_type, hazard_class, picking_rule, track_batch, track_serial, track_expiry,
           shelf_life_days, min_remaining_shelf_life_days, weight_kg, length_cm, width_cm, height_cm
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
         RETURNING *`,
        [
          id,
          data.clientId,
          data.skuCode,
          data.clientSku,
          data.name,
          data.description,
          data.category,
          data.baseUom,
          data.status,
          data.environmentType,
          data.hazardClass,
          data.pickingRule,
          data.trackBatch,
          data.trackSerial,
          data.trackExpiry,
          data.shelfLifeDays,
          data.minRemainingShelfLifeDays,
          data.weightKg,
          data.lengthCm,
          data.widthCm,
          data.heightCm,
        ],
      );
      return mapProduct(res.rows[0]!);
    } catch (err) {
      mapPgError(err);
    }
  }

  public async updateProduct(
    db: SqlQueryable,
    productId: string,
    data: {
      clientSku: string | null;
      name: string;
      description: string | null;
      category: string | null;
      environmentType: EnvironmentType;
      hazardClass: HazardClass;
      pickingRule: PickingRule;
      trackBatch: boolean;
      trackSerial: boolean;
      trackExpiry: boolean;
      shelfLifeDays: number | null;
      minRemainingShelfLifeDays: number | null;
      weightKg: number | null;
      lengthCm: number | null;
      widthCm: number | null;
      heightCm: number | null;
    },
  ): Promise<Product> {
    try {
      const res = await db.query<ProductRow>(
        `UPDATE products
         SET client_sku = $2,
             name = $3,
             description = $4,
             category = $5,
             environment_type = $6,
             hazard_class = $7,
             picking_rule = $8,
             track_batch = $9,
             track_serial = $10,
             track_expiry = $11,
             shelf_life_days = $12,
             min_remaining_shelf_life_days = $13,
             weight_kg = $14,
             length_cm = $15,
             width_cm = $16,
             height_cm = $17,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [
          productId,
          data.clientSku,
          data.name,
          data.description,
          data.category,
          data.environmentType,
          data.hazardClass,
          data.pickingRule,
          data.trackBatch,
          data.trackSerial,
          data.trackExpiry,
          data.shelfLifeDays,
          data.minRemainingShelfLifeDays,
          data.weightKg,
          data.lengthCm,
          data.widthCm,
          data.heightCm,
        ],
      );
      return mapProduct(res.rows[0]!);
    } catch (err) {
      mapPgError(err);
    }
  }

  public async updateProductStatus(
    db: SqlQueryable,
    productId: string,
    status: ProductStatus,
    discontinuationReason: string | null,
  ): Promise<Product> {
    const res = await db.query<ProductRow>(
      `UPDATE products
       SET status = $2,
           discontinuation_reason = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [productId, status, discontinuationReason],
    );
    return mapProduct(res.rows[0]!);
  }

  public async insertProductUom(
    db: SqlQueryable,
    data: {
      productId: string;
      uomCode: ProductUomCode;
      baseQuantityMultiplier: number;
      weightKg: number | null;
      lengthCm: number | null;
      widthCm: number | null;
      heightCm: number | null;
      isBase: boolean;
    },
  ): Promise<ProductUom> {
    try {
      const id = randomUUID();
      const res = await db.query<ProductUomRow>(
        `INSERT INTO product_uoms (
           id, product_id, uom_code, base_quantity_multiplier,
           weight_kg, length_cm, width_cm, height_cm, is_base
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING *`,
        [
          id,
          data.productId,
          data.uomCode,
          data.baseQuantityMultiplier,
          data.weightKg,
          data.lengthCm,
          data.widthCm,
          data.heightCm,
          data.isBase,
        ],
      );
      return mapProductUom(res.rows[0]!);
    } catch (err) {
      mapPgError(err);
    }
  }

  public async getProductUomById(db: SqlQueryable, uomId: string): Promise<ProductUom | null> {
    const res = await db.query<ProductUomRow>('SELECT * FROM product_uoms WHERE id = $1', [uomId]);
    return res.rows[0] ? mapProductUom(res.rows[0]) : null;
  }

  public async getProductUomByCode(
    db: SqlQueryable,
    productId: string,
    uomCode: ProductUomCode,
  ): Promise<ProductUom | null> {
    const res = await db.query<ProductUomRow>(
      'SELECT * FROM product_uoms WHERE product_id = $1 AND uom_code = $2',
      [productId, uomCode],
    );
    return res.rows[0] ? mapProductUom(res.rows[0]) : null;
  }

  public async updateProductUom(
    db: SqlQueryable,
    uomId: string,
    data: {
      baseQuantityMultiplier: number;
      weightKg: number | null;
      lengthCm: number | null;
      widthCm: number | null;
      heightCm: number | null;
    },
  ): Promise<ProductUom> {
    try {
      const res = await db.query<ProductUomRow>(
        `UPDATE product_uoms
         SET base_quantity_multiplier = $2,
             weight_kg = $3,
             length_cm = $4,
             width_cm = $5,
             height_cm = $6,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [
          uomId,
          data.baseQuantityMultiplier,
          data.weightKg,
          data.lengthCm,
          data.widthCm,
          data.heightCm,
        ],
      );
      return mapProductUom(res.rows[0]!);
    } catch (err) {
      mapPgError(err);
    }
  }

  public async hasBarcodesForUom(
    db: SqlQueryable,
    productId: string,
    uomCode: ProductUomCode,
  ): Promise<boolean> {
    const res = await db.query<{ ok: number }>(
      'SELECT 1 AS ok FROM product_barcodes WHERE product_id = $1 AND uom_code = $2 LIMIT 1',
      [productId, uomCode],
    );
    return res.rows.length > 0;
  }

  public async deleteProductUom(db: SqlQueryable, uomId: string): Promise<void> {
    try {
      await db.query('DELETE FROM product_uoms WHERE id = $1', [uomId]);
    } catch (err) {
      mapPgError(err);
    }
  }

  public async clearPrimaryBarcodeForUom(
    db: SqlQueryable,
    productId: string,
    uomCode: ProductUomCode,
  ): Promise<void> {
    await db.query(
      'UPDATE product_barcodes SET is_primary = false WHERE product_id = $1 AND uom_code = $2 AND is_primary = true',
      [productId, uomCode],
    );
  }

  public async insertProductBarcode(
    db: SqlQueryable,
    data: {
      productId: string;
      clientId: string;
      uomCode: ProductUomCode;
      barcodeValue: string;
      barcodeType: BarcodeType;
      isPrimary: boolean;
    },
  ): Promise<ProductBarcode> {
    try {
      const id = randomUUID();
      const res = await db.query<ProductBarcodeRow>(
        `INSERT INTO product_barcodes (
           id, product_id, client_id, uom_code, barcode_value, barcode_type, is_primary
         ) VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING *`,
        [
          id,
          data.productId,
          data.clientId,
          data.uomCode,
          data.barcodeValue,
          data.barcodeType,
          data.isPrimary,
        ],
      );
      return mapProductBarcode(res.rows[0]!);
    } catch (err) {
      mapPgError(err);
    }
  }

  public async getProductBarcodeById(
    db: SqlQueryable,
    barcodeId: string,
  ): Promise<ProductBarcode | null> {
    const res = await db.query<ProductBarcodeRow>('SELECT * FROM product_barcodes WHERE id = $1', [
      barcodeId,
    ]);
    return res.rows[0] ? mapProductBarcode(res.rows[0]) : null;
  }

  public async updateProductBarcode(
    db: SqlQueryable,
    barcodeId: string,
    data: { isPrimary: boolean; barcodeType: BarcodeType },
  ): Promise<ProductBarcode> {
    try {
      const res = await db.query<ProductBarcodeRow>(
        `UPDATE product_barcodes
         SET is_primary = $2,
             barcode_type = $3
         WHERE id = $1
         RETURNING *`,
        [barcodeId, data.isPrimary, data.barcodeType],
      );
      return mapProductBarcode(res.rows[0]!);
    } catch (err) {
      mapPgError(err);
    }
  }

  public async deleteProductBarcode(db: SqlQueryable, barcodeId: string): Promise<void> {
    await db.query('DELETE FROM product_barcodes WHERE id = $1', [barcodeId]);
  }

  public async lookupBarcode(
    db: SqlQueryable,
    barcodeValue: string,
    clientId: string | undefined,
    principal: RequestPrincipal,
  ): Promise<BarcodeLookupMatch[]> {
    if (!principal.hasGlobalWarehouseAccess && principal.warehouseIds.length === 0) {
      return [];
    }

    const params: unknown[] = [barcodeValue];
    const conditions: string[] = ['pb.barcode_value = $1'];

    if (clientId) {
      params.push(clientId);
      conditions.push(`pb.client_id = $${params.length}`);
    }

    if (!principal.hasGlobalWarehouseAccess) {
      params.push(principal.warehouseIds);
      conditions.push(
        `pb.client_id IN (
           SELECT cwa.client_id
           FROM client_warehouse_allocations cwa
           WHERE cwa.is_active = true
             AND cwa.warehouse_id = ANY($${params.length})
         )`,
      );
    }

    const res = await db.query<BarcodeLookupRow>(
      `SELECT pb.id AS barcode_id,
              pb.barcode_value,
              pb.barcode_type,
              pb.is_primary,
              pb.uom_code,
              pb.client_id,
              c.code AS client_code,
              c.display_name AS client_name,
              p.id AS product_id,
              p.sku_code,
              p.name AS product_name,
              p.status AS product_status,
              p.base_uom,
              pu.base_quantity_multiplier
       FROM product_barcodes pb
       JOIN products p ON p.id = pb.product_id
       JOIN clients c ON c.id = pb.client_id
       JOIN product_uoms pu ON pu.product_id = pb.product_id AND pu.uom_code = pb.uom_code
       WHERE ${conditions.join(' AND ')}
       ORDER BY c.code ASC, p.sku_code ASC`,
      params,
    );

    return res.rows.map((r) => ({
      productId: r.product_id,
      clientId: r.client_id,
      clientCode: r.client_code,
      clientName: r.client_name,
      skuCode: r.sku_code,
      productName: r.product_name,
      productStatus: r.product_status,
      baseUom: r.base_uom,
      uomCode: r.uom_code,
      baseQuantityMultiplier: Number(r.base_quantity_multiplier),
      barcodeId: r.barcode_id,
      barcodeValue: r.barcode_value,
      barcodeType: r.barcode_type,
      isPrimary: r.is_primary,
    }));
  }

  public async getClientsByCodes(
    db: SqlQueryable,
    codes: string[],
  ): Promise<Map<string, { id: string; code: string; displayName: string; status: string }>> {
    if (codes.length === 0) return new Map();
    const placeholders = codes.map((_, idx) => `$${idx + 1}`).join(', ');
    const res = await db.query<{
      id: string;
      code: string;
      display_name: string;
      status: string;
    }>(`SELECT id, code, display_name, status FROM clients WHERE code IN (${placeholders})`, codes);
    const map = new Map<string, { id: string; code: string; displayName: string; status: string }>();
    for (const row of res.rows) {
      map.set(row.code, {
        id: row.id,
        code: row.code,
        displayName: row.display_name,
        status: row.status,
      });
    }
    return map;
  }

  public async findExistingSkus(
    db: SqlQueryable,
    clientIds: string[],
    skuCodes: string[],
  ): Promise<Set<string>> {
    if (clientIds.length === 0 || skuCodes.length === 0) return new Set();
    const clientPlaceholders = clientIds.map((_, idx) => `$${idx + 1}`).join(', ');
    const skuPlaceholders = skuCodes.map((_, idx) => `$${clientIds.length + idx + 1}`).join(', ');
    const res = await db.query<{ client_id: string; sku_code: string }>(
      `SELECT client_id, sku_code FROM products WHERE client_id IN (${clientPlaceholders}) AND sku_code IN (${skuPlaceholders})`,
      [...clientIds, ...skuCodes],
    );
    return new Set(res.rows.map((r) => `${r.client_id}:${r.sku_code}`));
  }

  public async findExistingBarcodes(
    db: SqlQueryable,
    barcodeValues: string[],
  ): Promise<Array<{ clientId: string; clientCode: string; barcodeValue: string; skuCode: string }>> {
    if (barcodeValues.length === 0) return [];
    const placeholders = barcodeValues.map((_, idx) => `$${idx + 1}`).join(', ');
    const res = await db.query<{
      client_id: string;
      client_code: string;
      barcode_value: string;
      sku_code: string;
    }>(
      `SELECT pb.client_id, c.code AS client_code, pb.barcode_value, p.sku_code
       FROM product_barcodes pb
       JOIN clients c ON c.id = pb.client_id
       JOIN products p ON p.id = pb.product_id
       WHERE pb.barcode_value IN (${placeholders})`,
      barcodeValues,
    );
    return res.rows.map((r) => ({
      clientId: r.client_id,
      clientCode: r.client_code,
      barcodeValue: r.barcode_value,
      skuCode: r.sku_code,
    }));
  }

  public async listProductAuditLogs(
    db: SqlQueryable,
    productId: string,
    query: AuditLogListQuery,
  ): Promise<{ items: AuditLog[]; totalItems: number }> {
    const countRes = await db.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count FROM audit_logs WHERE entity_type = 'product' AND entity_id = $1`,
      [productId],
    );
    const totalItems = Number(countRes.rows[0]?.count ?? 0);
    const offset = (query.page - 1) * query.pageSize;

    const rowsRes = await db.query<{
      id: string;
      entity_type: AuditLog['entityType'];
      entity_id: string;
      warehouse_id: string | null;
      action: string;
      actor_id: string;
      actor_role: string;
      source_system: string;
      request_id: string;
      previous_value: Record<string, unknown> | null;
      new_value: Record<string, unknown> | null;
      reason: string | null;
      created_at: Date | string;
    }>(
      `SELECT * FROM audit_logs
       WHERE entity_type = 'product' AND entity_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [productId, query.pageSize, offset],
    );

    return {
      totalItems,
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        entityType: r.entity_type,
        entityId: r.entity_id,
        warehouseId: r.warehouse_id,
        action: r.action,
        actorId: r.actor_id,
        actorRole: r.actor_role,
        sourceSystem: r.source_system,
        requestId: r.request_id,
        previousValue: r.previous_value,
        newValue: r.new_value,
        reason: r.reason,
        createdAt: toIso(r.created_at),
      })),
    };
  }

  public async listProductMedia(db: SqlQueryable, productId: string): Promise<ProductMedia[]> {
    const res = await db.query<ProductMediaRow>(
      `SELECT * FROM product_media
       WHERE product_id = $1
       ORDER BY display_order ASC, created_at ASC`,
      [productId],
    );
    return res.rows.map(mapProductMedia);
  }

  public async getProductMediaById(db: SqlQueryable, mediaId: string): Promise<ProductMedia | null> {
    const res = await db.query<ProductMediaRow>(
      `SELECT * FROM product_media WHERE id = $1`,
      [mediaId],
    );
    return res.rows[0] ? mapProductMedia(res.rows[0]) : null;
  }

  public async clearPrimaryProductImage(db: SqlQueryable, productId: string): Promise<void> {
    await db.query(
      `UPDATE product_media
       SET is_primary = false, updated_at = NOW()
       WHERE product_id = $1 AND is_primary = true`,
      [productId],
    );
  }

  public async insertProductMedia(
    db: SqlQueryable,
    data: {
      productId: string;
      clientId: string;
      mediaType: ProductMediaType;
      url: string;
      fileName: string;
      mimeType: string;
      fileSizeBytes?: number | null;
      displayOrder?: number;
      isPrimary?: boolean;
      caption?: string | null;
    },
  ): Promise<ProductMedia> {
    let displayOrder = data.displayOrder;
    if (displayOrder === undefined || displayOrder === null) {
      const maxRes = await db.query<{ max_order: string | number | null }>(
        `SELECT MAX(display_order) AS max_order FROM product_media WHERE product_id = $1`,
        [data.productId],
      );
      displayOrder = maxRes.rows[0]?.max_order !== null && maxRes.rows[0]?.max_order !== undefined
        ? Number(maxRes.rows[0].max_order) + 1
        : 0;
    }

    try {
      const id = randomUUID();
      const res = await db.query<ProductMediaRow>(
        `INSERT INTO product_media (
           id,
           product_id,
           client_id,
           media_type,
           url,
           file_name,
           mime_type,
           file_size_bytes,
           display_order,
           is_primary,
           caption
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          id,
          data.productId,
          data.clientId,
          data.mediaType,
          data.url,
          data.fileName,
          data.mimeType,
          data.fileSizeBytes ?? null,
          displayOrder,
          data.isPrimary ?? false,
          data.caption ?? null,
        ],
      );
      return mapProductMedia(res.rows[0]!);
    } catch (err) {
      mapPgError(err);
    }
  }

  public async updateProductMedia(
    db: SqlQueryable,
    mediaId: string,
    updates: {
      caption?: string | null | undefined;
      displayOrder?: number | undefined;
      isPrimary?: boolean | undefined;
    },
  ): Promise<ProductMedia | null> {
    const sets: string[] = ['updated_at = NOW()'];
    const params: unknown[] = [mediaId];

    if (updates.caption !== undefined) {
      params.push(updates.caption);
      sets.push(`caption = $${params.length}`);
    }
    if (updates.displayOrder !== undefined) {
      params.push(updates.displayOrder);
      sets.push(`display_order = $${params.length}`);
    }
    if (updates.isPrimary !== undefined) {
      params.push(updates.isPrimary);
      sets.push(`is_primary = $${params.length}`);
    }

    try {
      const res = await db.query<ProductMediaRow>(
        `UPDATE product_media
         SET ${sets.join(', ')}
         WHERE id = $1
         RETURNING *`,
        params,
      );
      return res.rows[0] ? mapProductMedia(res.rows[0]) : null;
    } catch (err) {
      mapPgError(err);
    }
  }

  public async deleteProductMedia(db: SqlQueryable, mediaId: string): Promise<boolean> {
    const res = await db.query(`DELETE FROM product_media WHERE id = $1`, [mediaId]);
    return (res.rowCount ?? 0) > 0;
  }

  public async setPrimaryProductImage(
    db: SqlQueryable,
    productId: string,
    mediaId: string,
  ): Promise<ProductMedia | null> {
    await this.clearPrimaryProductImage(db, productId);
    try {
      const res = await db.query<ProductMediaRow>(
        `UPDATE product_media
         SET is_primary = true, updated_at = NOW()
         WHERE id = $1 AND product_id = $2 AND media_type = 'image'
         RETURNING *`,
        [mediaId, productId],
      );
      return res.rows[0] ? mapProductMedia(res.rows[0]) : null;
    } catch (err) {
      mapPgError(err);
    }
  }

  public async reorderProductMedia(
    db: SqlQueryable,
    productId: string,
    mediaIds: string[],
  ): Promise<ProductMedia[]> {
    for (let i = 0; i < mediaIds.length; i++) {
      await db.query(
        `UPDATE product_media
         SET display_order = $1, updated_at = NOW()
         WHERE id = $2 AND product_id = $3`,
        [i, mediaIds[i], productId],
      );
    }
    return this.listProductMedia(db, productId);
  }
}
