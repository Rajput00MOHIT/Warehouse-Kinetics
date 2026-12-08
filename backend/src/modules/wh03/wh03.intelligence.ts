import { randomUUID } from 'node:crypto';
import type {
  CreatePackagingLevelInput,
  ProductChangeHistoryItem,
  ProductIntelligenceAttributes,
  ProductIntelligenceBundle,
  ProductPackagingLevel,
  ProductQualityIssue,
  ProductQualityReport,
  ProductQualitySummary,
  ProductUom,
  UpdatePackagingLevelInput,
  UpdateProductIntelligenceInput,
  WorkflowReadiness,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';

interface ProductRow {
  id: string;
  client_id: string;
  sku_code: string;
  client_sku: string | null;
  name: string;
  category: string | null;
  base_uom: string;
  status: string;
  environment_type: string;
  hazard_class: string;
  picking_rule: string;
  track_expiry: boolean;
  weight_kg: string | number | null;
  length_cm: string | number | null;
  width_cm: string | number | null;
  height_cm: string | number | null;
  is_fragile: boolean;
  is_stackable: boolean;
  allow_rotation: boolean;
  brand: string | null;
  product_type: 'standard' | 'variant' | 'kit' | 'catch_weight';
  parent_product_id: string | null;
  variant_attributes: Record<string, unknown> | null;
  external_identifiers: Record<string, unknown> | null;
  net_weight_kg: string | number | null;
  gross_weight_kg: string | number | null;
  crush_resistance_kg: string | number | null;
  is_nestable: boolean;
  is_heavy: boolean;
  is_oversized: boolean;
  keep_upright: boolean;
  do_not_stack: boolean;
  max_stack_layers: number | null;
  is_liquid: boolean;
  is_leak_sensitive: boolean;
  is_temperature_sensitive: boolean;
  is_moisture_sensitive: boolean;
  is_light_sensitive: boolean;
  is_high_value: boolean;
  is_restricted_handling: boolean;
  storage_temp_min_c: string | number | null;
  storage_temp_max_c: string | number | null;
  humidity_min_pct: string | number | null;
  humidity_max_pct: string | number | null;
  is_food_grade: boolean;
  requires_secure_storage: boolean;
  segregation_group: string | null;
}

interface PackagingRow {
  id: string;
  product_id: string;
  client_id: string;
  packaging_level: ProductPackagingLevel['packagingLevel'];
  parent_packaging_id: string | null;
  child_qty: string | number;
  total_base_qty: string | number;
  ti_per_layer: number | null;
  hi_layers: number | null;
  length_cm: string | number | null;
  width_cm: string | number | null;
  height_cm: string | number | null;
  weight_kg: string | number | null;
  packaging_material: string | null;
  barcode_value: string | null;
  is_stackable: boolean;
  keep_upright: boolean;
  linked_uom_code: string | null;
  uom_source: 'uom_derived' | 'manual';
  status: 'active' | 'inactive';
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

const DEFAULT_PACKAGING_TO_UOM: Record<string, string | null> = {
  inner_pack: 'inner_pack',
  case: 'carton',
  master_carton: 'carton',
  pallet: 'pallet',
  bundle: null,
};

function toNum(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function mapPackagingRow(r: PackagingRow): ProductPackagingLevel {
  return {
    id: r.id,
    productId: r.product_id,
    clientId: r.client_id,
    packagingLevel: r.packaging_level,
    parentPackagingId: r.parent_packaging_id,
    childQty: Number(r.child_qty),
    totalBaseQty: Number(r.total_base_qty),
    tiPerLayer: r.ti_per_layer,
    hiLayers: r.hi_layers,
    lengthCm: toNum(r.length_cm),
    widthCm: toNum(r.width_cm),
    heightCm: toNum(r.height_cm),
    weightKg: toNum(r.weight_kg),
    packagingMaterial: r.packaging_material,
    barcodeValue: r.barcode_value,
    isStackable: r.is_stackable,
    keepUpright: r.keep_upright,
    linkedUomCode: (r.linked_uom_code ?? null) as ProductPackagingLevel['linkedUomCode'],
    uomSource: r.uom_source ?? 'manual',
    status: r.status,
    version: r.version,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function mapAttributes(r: ProductRow): ProductIntelligenceAttributes {
  return {
    brand: r.brand,
    productType: r.product_type,
    parentProductId: r.parent_product_id,
    variantAttributes: r.variant_attributes ?? {},
    externalIdentifiers: r.external_identifiers ?? {},
    netWeightKg: toNum(r.net_weight_kg),
    grossWeightKg: toNum(r.gross_weight_kg),
    crushResistanceKg: toNum(r.crush_resistance_kg),
    isNestable: r.is_nestable,
    isHeavy: r.is_heavy,
    isOversized: r.is_oversized,
    keepUpright: r.keep_upright,
    doNotStack: r.do_not_stack,
    maxStackLayers: r.max_stack_layers,
    isLiquid: r.is_liquid,
    isLeakSensitive: r.is_leak_sensitive,
    isTemperatureSensitive: r.is_temperature_sensitive,
    isMoistureSensitive: r.is_moisture_sensitive,
    isLightSensitive: r.is_light_sensitive,
    isHighValue: r.is_high_value,
    isRestrictedHandling: r.is_restricted_handling,
    storageTempMinC: toNum(r.storage_temp_min_c),
    storageTempMaxC: toNum(r.storage_temp_max_c),
    humidityMinPct: toNum(r.humidity_min_pct),
    humidityMaxPct: toNum(r.humidity_max_pct),
    isFoodGrade: r.is_food_grade,
    requiresSecureStorage: r.requires_secure_storage,
    segregationGroup: r.segregation_group,
  };
}

export class Wh03IntelligenceService {
  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database unavailable.' });
    }
    return this.pool;
  }

  private async ensureClientScope(pool: DbPool, clientId: string, principal: RequestPrincipal): Promise<void> {
    if (principal.hasGlobalWarehouseAccess) return;
    const res = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM client_warehouse_allocations
         WHERE client_id = $1 AND warehouse_id = ANY($2::uuid[])
       ) AS exists`,
      [clientId, principal.warehouseIds],
    );
    if (!res.rows[0]?.exists) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'You do not have access to this client product.',
      });
    }
  }

  private async getProductRow(pool: DbPool, productId: string, principal: RequestPrincipal): Promise<ProductRow> {
    const res = await pool.query<ProductRow>(`SELECT * FROM products WHERE id = $1`, [productId]);
    const row = res.rows[0];
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    await this.ensureClientScope(pool, row.client_id, principal);
    return row;
  }

  async computeQualityReport(
    pool: DbPool,
    row: ProductRow,
    packagingLevels: ProductPackagingLevel[],
  ): Promise<ProductQualityReport> {
    const barcodeRes = await pool.query<{ cnt: string; needs_review_cnt: string; valid_cnt: string }>(
      `SELECT COUNT(*)::text AS cnt,
              COUNT(*) FILTER (WHERE validation_status = 'needs_review')::text AS needs_review_cnt,
              COUNT(*) FILTER (WHERE validation_status = 'valid')::text AS valid_cnt
       FROM product_barcodes
       WHERE product_id = $1`,
      [row.id],
    );
    const barcodeCount = Number(barcodeRes.rows[0]?.cnt ?? 0);
    const needsReviewCount = Number(barcodeRes.rows[0]?.needs_review_cnt ?? 0);
    const validBarcodeCount = Number(barcodeRes.rows[0]?.valid_cnt ?? 0);

    const issues: ProductQualityIssue[] = [];

    const l = toNum(row.length_cm);
    const w = toNum(row.width_cm);
    const h = toNum(row.height_cm);
    const wt = toNum(row.weight_kg);

    if (l === null || w === null || h === null) {
      issues.push({
        code: 'MISSING_DIMENSIONS',
        severity: 'warning',
        field: 'dimensions',
        message: 'Product length, width, and height (cm) are incomplete.',
        expectedCorrection: 'Provide positive lengthCm, widthCm, and heightCm values for 3D cartonization.',
        blocksWorkflows: ['cartonization_3d'],
      });
    }
    if (wt === null) {
      issues.push({
        code: 'MISSING_WEIGHT',
        severity: 'warning',
        field: 'weightKg',
        message: 'Product unit weight (kg) is missing.',
        expectedCorrection: 'Provide positive weightKg for carton weight limit checks.',
        blocksWorkflows: ['cartonization_3d'],
      });
    }
    if (barcodeCount === 0) {
      issues.push({
        code: 'MISSING_BARCODE',
        severity: 'warning',
        field: 'barcodes',
        message: 'No barcode is registered for this SKU.',
        expectedCorrection: 'Register at least one primary EAN13, UPC, GTIN14, CODE128, or INTERNAL barcode.',
        blocksWorkflows: ['scanning', 'dispatch'],
      });
    } else if (needsReviewCount > 0) {
      issues.push({
        code: 'BARCODE_NEEDS_REVIEW',
        severity: 'warning',
        field: 'barcodes',
        message: `${needsReviewCount} barcode(s) failed format or GS1 check-digit validation and require review.`,
        expectedCorrection: 'Replace invalid barcodes with valid GS1/Code128 values or generate an internal warehouse label.',
        blocksWorkflows: ['scanning'],
      });
    }

    if (row.do_not_stack && row.max_stack_layers !== null && row.max_stack_layers > 1) {
      issues.push({
        code: 'STACK_CONFLICT',
        severity: 'blocking',
        field: 'maxStackLayers',
        message: 'doNotStack is enabled while maxStackLayers is greater than 1.',
        expectedCorrection: 'Set maxStackLayers to 1 or null, or disable doNotStack.',
        blocksWorkflows: ['activation', 'putaway'],
      });
    }

    const tMin = toNum(row.storage_temp_min_c);
    const tMax = toNum(row.storage_temp_max_c);
    if (tMin !== null && tMax !== null && tMin > tMax) {
      issues.push({
        code: 'TEMP_RANGE_INVALID',
        severity: 'blocking',
        field: 'storageTempMinC',
        message: 'Minimum storage temperature exceeds maximum storage temperature.',
        expectedCorrection: 'Ensure storageTempMinC <= storageTempMaxC.',
        blocksWorkflows: ['activation', 'putaway'],
      });
    }

    if (row.is_temperature_sensitive && tMin === null && tMax === null && row.environment_type === 'ambient') {
      issues.push({
        code: 'TEMP_SENSITIVE_NO_RANGE',
        severity: 'warning',
        field: 'storageTempMinC',
        message: 'Product is marked temperature-sensitive but uses ambient environment without a temperature range.',
        expectedCorrection: 'Specify storageTempMinC/storageTempMaxC or set environmentType to chilled/frozen.',
        blocksWorkflows: [],
      });
    }

    if (!row.brand) {
      issues.push({
        code: 'MISSING_BRAND',
        severity: 'informational',
        field: 'brand',
        message: 'Brand or manufacturer is not recorded.',
        expectedCorrection: 'Add brand metadata to improve catalog search.',
        blocksWorkflows: [],
      });
    }

    if (packagingLevels.length === 0) {
      issues.push({
        code: 'NO_PACKAGING_HIERARCHY',
        severity: 'informational',
        field: 'packagingLevels',
        message: 'No multi-tier packaging hierarchy is configured.',
        expectedCorrection: 'Add inner pack, case, master carton, or pallet levels if shipped in multi-unit packs.',
        blocksWorkflows: [],
      });
    }

    const blockingCount = issues.filter((i) => i.severity === 'blocking').length;
    const warningCount = issues.filter((i) => i.severity === 'warning').length;
    const informationalCount = issues.filter((i) => i.severity === 'informational').length;

    const score = Math.max(
      0,
      100 - blockingCount * 30 - warningCount * 15 - informationalCount * 5,
    );

    const canCartonize3D = l !== null && w !== null && h !== null && wt !== null;
    const workflowReadiness: WorkflowReadiness = {
      master: Boolean(row.sku_code && row.name && row.base_uom && blockingCount === 0),
      receiving: blockingCount === 0 && Boolean(row.base_uom),
      scanning: validBarcodeCount > 0,
      putaway: blockingCount === 0 && !issues.some((i) => i.blocksWorkflows.includes('putaway')),
      tracking: blockingCount === 0,
      picking: blockingCount === 0 && Boolean(row.picking_rule),
      cartonization3D: canCartonize3D,
      dispatch: blockingCount === 0 && validBarcodeCount > 0,
    };

    return {
      productId: row.id,
      skuCode: row.sku_code,
      completenessScore: score,
      blockingCount,
      warningCount,
      informationalCount,
      canActivate: blockingCount === 0,
      canCartonize3D,
      workflowReadiness,
      issues,
    };
  }

  async getProductIntelligence(
    productId: string,
    principal: RequestPrincipal,
    dbOverride?: DbPool,
  ): Promise<ProductIntelligenceBundle> {
    const pool = dbOverride ?? this.requirePool();
    const row = await this.getProductRow(pool, productId, principal);
    const pkgRes = await pool.query<PackagingRow>(
      `SELECT * FROM product_packaging_levels WHERE product_id = $1 ORDER BY total_base_qty ASC, created_at ASC`,
      [productId],
    );
    const packagingLevels = pkgRes.rows.map(mapPackagingRow);
    const uomRes = await pool.query<{
      id: string;
      product_id: string;
      uom_code: string;
      base_quantity_multiplier: string | number;
      is_base: boolean;
      weight_kg: string | number | null;
      length_cm: string | number | null;
      width_cm: string | number | null;
      height_cm: string | number | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT id, product_id, uom_code, base_quantity_multiplier, is_base, weight_kg, length_cm, width_cm, height_cm, created_at, updated_at
       FROM product_uoms
       WHERE product_id = $1
       ORDER BY is_base DESC, base_quantity_multiplier ASC, uom_code ASC`,
      [productId],
    );
    const uoms: ProductUom[] = uomRes.rows.map((u) => ({
      id: u.id,
      productId: u.product_id,
      uomCode: u.uom_code as ProductUom['uomCode'],
      baseQuantityMultiplier: Number(u.base_quantity_multiplier),
      isBase: u.is_base,
      weightKg: toNum(u.weight_kg),
      lengthCm: toNum(u.length_cm),
      widthCm: toNum(u.width_cm),
      heightCm: toNum(u.height_cm),
      createdAt: toIso(u.created_at),
      updatedAt: toIso(u.updated_at),
    }));
    const qualityReport = await this.computeQualityReport(pool, row, packagingLevels);

    return {
      productId: row.id,
      skuCode: row.sku_code,
      name: row.name,
      status: row.status,
      attributes: mapAttributes(row),
      packagingLevels,
      uoms,
      qualityReport,
    };
  }

  async updateProductIntelligence(
    productId: string,
    input: UpdateProductIntelligenceInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductIntelligenceBundle> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const current = await this.getProductRow(tx as unknown as DbPool, productId, principal);

      if (input.parentProductId === productId) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'A product cannot be its own parent.',
        });
      }

      const nextDoNotStack = input.doNotStack ?? current.do_not_stack;
      const nextMaxLayers =
        input.maxStackLayers !== undefined ? input.maxStackLayers : current.max_stack_layers;
      if (nextDoNotStack && nextMaxLayers !== null && nextMaxLayers > 1) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'maxStackLayers cannot exceed 1 when doNotStack is enabled.',
        });
      }

      const nextTMin =
        input.storageTempMinC !== undefined ? input.storageTempMinC : toNum(current.storage_temp_min_c);
      const nextTMax =
        input.storageTempMaxC !== undefined ? input.storageTempMaxC : toNum(current.storage_temp_max_c);
      if (nextTMin !== null && nextTMax !== null && nextTMin > nextTMax) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'storageTempMinC cannot exceed storageTempMaxC.',
        });
      }

      const nextHMin =
        input.humidityMinPct !== undefined ? input.humidityMinPct : toNum(current.humidity_min_pct);
      const nextHMax =
        input.humidityMaxPct !== undefined ? input.humidityMaxPct : toNum(current.humidity_max_pct);
      if (nextHMin !== null && nextHMax !== null && nextHMin > nextHMax) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'humidityMinPct cannot exceed humidityMaxPct.',
        });
      }

      const updates: string[] = [];
      const values: unknown[] = [productId];
      const pushCol = (col: string, val: unknown) => {
        values.push(val);
        updates.push(`${col} = $${values.length}`);
      };

      if (input.brand !== undefined) pushCol('brand', input.brand);
      if (input.productType !== undefined) pushCol('product_type', input.productType);
      if (input.parentProductId !== undefined) pushCol('parent_product_id', input.parentProductId);
      if (input.variantAttributes !== undefined)
        pushCol('variant_attributes', JSON.stringify(input.variantAttributes));
      if (input.externalIdentifiers !== undefined)
        pushCol('external_identifiers', JSON.stringify(input.externalIdentifiers));
      if (input.netWeightKg !== undefined) pushCol('net_weight_kg', input.netWeightKg);
      if (input.grossWeightKg !== undefined) pushCol('gross_weight_kg', input.grossWeightKg);
      if (input.crushResistanceKg !== undefined) pushCol('crush_resistance_kg', input.crushResistanceKg);
      if (input.isNestable !== undefined) pushCol('is_nestable', input.isNestable);
      if (input.isHeavy !== undefined) pushCol('is_heavy', input.isHeavy);
      if (input.isOversized !== undefined) pushCol('is_oversized', input.isOversized);
      if (input.keepUpright !== undefined) pushCol('keep_upright', input.keepUpright);
      if (input.doNotStack !== undefined) {
        pushCol('do_not_stack', input.doNotStack);
        if (input.doNotStack) pushCol('is_stackable', false);
      }
      if (input.maxStackLayers !== undefined) pushCol('max_stack_layers', input.maxStackLayers);
      if (input.isLiquid !== undefined) pushCol('is_liquid', input.isLiquid);
      if (input.isLeakSensitive !== undefined) pushCol('is_leak_sensitive', input.isLeakSensitive);
      if (input.isTemperatureSensitive !== undefined)
        pushCol('is_temperature_sensitive', input.isTemperatureSensitive);
      if (input.isMoistureSensitive !== undefined)
        pushCol('is_moisture_sensitive', input.isMoistureSensitive);
      if (input.isLightSensitive !== undefined) pushCol('is_light_sensitive', input.isLightSensitive);
      if (input.isHighValue !== undefined) pushCol('is_high_value', input.isHighValue);
      if (input.isRestrictedHandling !== undefined)
        pushCol('is_restricted_handling', input.isRestrictedHandling);
      if (input.storageTempMinC !== undefined) pushCol('storage_temp_min_c', input.storageTempMinC);
      if (input.storageTempMaxC !== undefined) pushCol('storage_temp_max_c', input.storageTempMaxC);
      if (input.humidityMinPct !== undefined) pushCol('humidity_min_pct', input.humidityMinPct);
      if (input.humidityMaxPct !== undefined) pushCol('humidity_max_pct', input.humidityMaxPct);
      if (input.isFoodGrade !== undefined) pushCol('is_food_grade', input.isFoodGrade);
      if (input.requiresSecureStorage !== undefined)
        pushCol('requires_secure_storage', input.requiresSecureStorage);
      if (input.segregationGroup !== undefined) pushCol('segregation_group', input.segregationGroup);

      if (updates.length > 0) {
        updates.push('updated_at = now()');
        await tx.query(
          `UPDATE products SET ${updates.join(', ')} WHERE id = $1`,
          values,
        );

        await tx.query(
          `INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_id, actor_role, previous_value, new_value, request_id)
           VALUES ($1, 'product', $2, 'product.intelligence.updated', $3, $4, $5::jsonb, $6::jsonb, $7)`,
          [
            randomUUID(),
            productId,
            actor.actorId,
            actor.actorRole,
            JSON.stringify(mapAttributes(current)),
            JSON.stringify(input),
            actor.requestId,
          ],
        );
      }

      return this.getProductIntelligence(productId, principal, tx as unknown as DbPool);
    });
  }

  async addPackagingLevel(
    productId: string,
    input: CreatePackagingLevelInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductPackagingLevel> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const product = await this.getProductRow(tx as unknown as DbPool, productId, principal);

      let parentTotalBaseQty = 1;
      if (input.parentPackagingId) {
        const parentRes = await tx.query<PackagingRow>(
          `SELECT * FROM product_packaging_levels WHERE id = $1 AND product_id = $2`,
          [input.parentPackagingId, productId],
        );
        const parent = parentRes.rows[0];
        if (!parent) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'parentPackagingId must belong to the same product.',
          });
        }
        parentTotalBaseQty = Number(parent.total_base_qty);
      }

      const dupRes = await tx.query<{ id: string }>(
        `SELECT id FROM product_packaging_levels
         WHERE product_id = $1 AND packaging_level = $2 AND status = 'active'
         LIMIT 1`,
        [productId, input.packagingLevel],
      );
      if (dupRes.rows[0]) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `An active "${input.packagingLevel}" packaging level already exists for this product. Update the existing level instead.`,
        });
      }

      let linkedUomCode =
        input.linkedUomCode !== undefined
          ? input.linkedUomCode
          : (DEFAULT_PACKAGING_TO_UOM[input.packagingLevel] ?? null);
      let uomSource: 'uom_derived' | 'manual' = 'manual';
      let resolvedChildQty = input.childQty;

      if (linkedUomCode) {
        const uomRes = await tx.query<{ base_quantity_multiplier: string | number }>(
          `SELECT base_quantity_multiplier FROM product_uoms WHERE product_id = $1 AND uom_code = $2`,
          [productId, linkedUomCode],
        );
        if (uomRes.rows[0]) {
          const multiplier = Number(uomRes.rows[0].base_quantity_multiplier);
          const derivedChildQty = Number((multiplier / parentTotalBaseQty).toFixed(4));
          if (
            input.childQty !== undefined &&
            Math.abs(input.childQty - derivedChildQty) > 0.0001
          ) {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              message: `childQty (${input.childQty}) conflicts with linked UOM "${linkedUomCode}" multiplier (${multiplier}). Leave childQty blank to derive from UOM or update the UOM conversion.`,
            });
          }
          resolvedChildQty = derivedChildQty;
          uomSource = 'uom_derived';
        } else if (input.linkedUomCode !== undefined) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: `Linked UOM "${linkedUomCode}" is not configured for this product.`,
          });
        } else {
          linkedUomCode = null;
        }
      }

      if (resolvedChildQty === undefined || resolvedChildQty <= 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'childQty must be positive when no linked UOM conversion is configured.',
        });
      }

      const totalBaseQty = Number((resolvedChildQty * parentTotalBaseQty).toFixed(4));
      const id = randomUUID();

      try {
        const res = await tx.query<PackagingRow>(
          `INSERT INTO product_packaging_levels (
             id, product_id, client_id, packaging_level, parent_packaging_id,
             child_qty, total_base_qty, ti_per_layer, hi_layers,
             length_cm, width_cm, height_cm, weight_kg,
             packaging_material, barcode_value, is_stackable, keep_upright,
             linked_uom_code, uom_source
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
           RETURNING *`,
          [
            id,
            productId,
            product.client_id,
            input.packagingLevel,
            input.parentPackagingId ?? null,
            resolvedChildQty,
            totalBaseQty,
            input.tiPerLayer ?? null,
            input.hiLayers ?? null,
            input.lengthCm ?? null,
            input.widthCm ?? null,
            input.heightCm ?? null,
            input.weightKg ?? null,
            input.packagingMaterial ?? null,
            input.barcodeValue ?? null,
            input.isStackable,
            input.keepUpright,
            linkedUomCode,
            uomSource,
          ],
        );

        const created = mapPackagingRow(res.rows[0]!);
        await tx.query(
          `INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_id, actor_role, new_value, request_id)
           VALUES ($1, 'product', $2, 'product.packaging.created', $3, $4, $5::jsonb, $6)`,
          [randomUUID(), productId, actor.actorId, actor.actorRole, JSON.stringify(created), actor.requestId],
        );
        return created;
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Packaging barcode already exists for this client.',
          });
        }
        throw err;
      }
    });
  }

  async updatePackagingLevel(
    productId: string,
    levelId: string,
    input: UpdatePackagingLevelInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<ProductPackagingLevel> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      await this.getProductRow(tx as unknown as DbPool, productId, principal);

      const curRes = await tx.query<PackagingRow>(
        `SELECT * FROM product_packaging_levels WHERE id = $1 AND product_id = $2 FOR UPDATE`,
        [levelId, productId],
      );
      const current = curRes.rows[0];
      if (!current) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Packaging level not found.' });
      }
      if (input.expectedVersion !== undefined && current.version !== input.expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Packaging level was modified concurrently. Refresh and retry.',
        });
      }

      const nextParentId =
        input.parentPackagingId !== undefined ? input.parentPackagingId : current.parent_packaging_id;
      let parentTotalBaseQty = 1;

      if (nextParentId) {
        if (nextParentId === levelId) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Circular packaging hierarchy detected (self-parent).',
          });
        }
        // Walk ancestors to prevent cycles
        const allRes = await tx.query<PackagingRow>(
          `SELECT * FROM product_packaging_levels WHERE product_id = $1`,
          [productId],
        );
        const byId = new Map(allRes.rows.map((r) => [r.id, r]));
        let cursor: string | null = nextParentId;
        const visited = new Set<string>([levelId]);
        while (cursor) {
          if (visited.has(cursor)) {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              message: 'Circular packaging hierarchy detected.',
            });
          }
          visited.add(cursor);
          const node = byId.get(cursor);
          if (!node) {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              message: 'parentPackagingId must belong to the same product.',
            });
          }
          cursor = node.parent_packaging_id;
        }
        parentTotalBaseQty = Number(byId.get(nextParentId)!.total_base_qty);
      }

      const nextChildQty = input.childQty ?? Number(current.child_qty);
      const nextTotalBaseQty = Number((nextChildQty * parentTotalBaseQty).toFixed(4));

      const res = await tx.query<PackagingRow>(
        `UPDATE product_packaging_levels
         SET parent_packaging_id = $3,
             child_qty = $4,
             total_base_qty = $5,
             ti_per_layer = $6,
             hi_layers = $7,
             length_cm = $8,
             width_cm = $9,
             height_cm = $10,
             weight_kg = $11,
             packaging_material = $12,
             barcode_value = $13,
             is_stackable = $14,
             keep_upright = $15,
             status = $16,
             version = version + 1,
             updated_at = now()
         WHERE id = $1 AND product_id = $2
         RETURNING *`,
        [
          levelId,
          productId,
          nextParentId,
          nextChildQty,
          nextTotalBaseQty,
          input.tiPerLayer !== undefined ? input.tiPerLayer : current.ti_per_layer,
          input.hiLayers !== undefined ? input.hiLayers : current.hi_layers,
          input.lengthCm !== undefined ? input.lengthCm : current.length_cm,
          input.widthCm !== undefined ? input.widthCm : current.width_cm,
          input.heightCm !== undefined ? input.heightCm : current.height_cm,
          input.weightKg !== undefined ? input.weightKg : current.weight_kg,
          input.packagingMaterial !== undefined ? input.packagingMaterial : current.packaging_material,
          input.barcodeValue !== undefined ? input.barcodeValue : current.barcode_value,
          input.isStackable ?? current.is_stackable,
          input.keepUpright ?? current.keep_upright,
          input.status ?? current.status,
        ],
      );

      const updated = mapPackagingRow(res.rows[0]!);
      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_id, actor_role, previous_value, new_value, request_id)
         VALUES ($1, 'product', $2, 'product.packaging.updated', $3, $4, $5::jsonb, $6::jsonb, $7)`,
        [
          randomUUID(),
          productId,
          actor.actorId,
          actor.actorRole,
          JSON.stringify(mapPackagingRow(current)),
          JSON.stringify(updated),
          actor.requestId,
        ],
      );
      return updated;
    });
  }

  async deletePackagingLevel(
    productId: string,
    levelId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<void> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      await this.getProductRow(tx as unknown as DbPool, productId, principal);

      const childCheck = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM product_packaging_levels WHERE parent_packaging_id = $1`,
        [levelId],
      );
      if (Number(childCheck.rows[0]?.cnt ?? 0) > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot delete packaging level while child packaging levels reference it.',
        });
      }

      const del = await tx.query(
        `DELETE FROM product_packaging_levels WHERE id = $1 AND product_id = $2 RETURNING id`,
        [levelId, productId],
      );
      if (del.rowCount === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Packaging level not found.' });
      }

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_id, actor_role, previous_value, request_id)
         VALUES ($1, 'product', $2, 'product.packaging.deleted', $3, $4, $5::jsonb, $6)`,
        [randomUUID(), productId, actor.actorId, actor.actorRole, JSON.stringify({ levelId }), actor.requestId],
      );
    });
  }

  async getQualitySummary(principal: RequestPrincipal, clientId?: string): Promise<ProductQualitySummary> {
    const pool = this.requirePool();
    if (clientId) {
      await this.ensureClientScope(pool, clientId, principal);
    }

    const params: unknown[] = [];
    const conditions: string[] = [];
    if (clientId) {
      params.push(clientId);
      conditions.push(`p.client_id = $${params.length}`);
    } else if (!principal.hasGlobalWarehouseAccess) {
      params.push(principal.warehouseIds);
      conditions.push(
        `EXISTS (SELECT 1 FROM client_warehouse_allocations cwa WHERE cwa.client_id = p.client_id AND cwa.warehouse_id = ANY($${params.length}::uuid[]))`,
      );
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const res = await pool.query<ProductRow>(`SELECT p.* FROM products p ${where} ORDER BY p.created_at DESC LIMIT 500`, params);
    let withBlockingIssues = 0;
    let withWarnings = 0;
    let missingDimensionsCount = 0;
    let missingWeightCount = 0;
    let missingBarcodeCount = 0;
    let scoreSum = 0;

    for (const row of res.rows) {
      const report = await this.computeQualityReport(pool, row, []);
      if (report.blockingCount > 0) withBlockingIssues++;
      if (report.warningCount > 0) withWarnings++;
      if (report.issues.some((i) => i.code === 'MISSING_DIMENSIONS')) missingDimensionsCount++;
      if (report.issues.some((i) => i.code === 'MISSING_WEIGHT')) missingWeightCount++;
      if (report.issues.some((i) => i.code === 'MISSING_BARCODE')) missingBarcodeCount++;
      scoreSum += report.completenessScore;
    }

    return {
      totalProducts: res.rows.length,
      withBlockingIssues,
      withWarnings,
      missingDimensionsCount,
      missingWeightCount,
      missingBarcodeCount,
      avgCompletenessScore:
        res.rows.length > 0 ? Math.round((scoreSum / res.rows.length) * 10) / 10 : 100,
    };
  }

  async getProductChangeHistory(
    productId: string,
    principal: RequestPrincipal,
  ): Promise<ProductChangeHistoryItem[]> {
    const pool = this.requirePool();
    await this.getProductRow(pool, productId, principal);

    const res = await pool.query<{
      id: string;
      action: string;
      actor_id: string | null;
      previous_value: Record<string, unknown> | null;
      new_value: Record<string, unknown> | null;
      created_at: Date | string;
      email: string | null;
      full_name: string | null;
    }>(
      `SELECT al.id, al.action, al.actor_id, al.previous_value, al.new_value, al.created_at,
              u.email, u.full_name
       FROM audit_logs al
       LEFT JOIN users u ON u.id::text = al.actor_id
       WHERE al.entity_type = 'product' AND al.entity_id = $1
       ORDER BY al.created_at DESC
       LIMIT 100`,
      [productId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      action: r.action,
      actorEmail: r.email,
      actorName: r.full_name,
      beforeState: r.previous_value,
      afterState: r.new_value,
      createdAt: toIso(r.created_at),
    }));
  }

  async exportProductsCsv(principal: RequestPrincipal, clientId?: string): Promise<string> {
    const pool = this.requirePool();
    if (clientId) {
      await this.ensureClientScope(pool, clientId, principal);
    }

    const params: unknown[] = [];
    const conditions: string[] = [];
    if (clientId) {
      params.push(clientId);
      conditions.push(`p.client_id = $${params.length}`);
    } else if (!principal.hasGlobalWarehouseAccess) {
      params.push(principal.warehouseIds);
      conditions.push(
        `EXISTS (SELECT 1 FROM client_warehouse_allocations cwa WHERE cwa.client_id = p.client_id AND cwa.warehouse_id = ANY($${params.length}::uuid[]))`,
      );
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pool.query<ProductRow>(`SELECT p.* FROM products p ${where} ORDER BY p.sku_code ASC`, params);

    const header = [
      'skuCode',
      'name',
      'brand',
      'productType',
      'category',
      'baseUom',
      'status',
      'lengthCm',
      'widthCm',
      'heightCm',
      'weightKg',
      'isFragile',
      'doNotStack',
      'keepUpright',
      'isLiquid',
      'isTemperatureSensitive',
      'storageTempMinC',
      'storageTempMaxC',
      'isFoodGrade',
    ].join(',');

    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };

    const lines = res.rows.map((r) =>
      [
        r.sku_code,
        r.name,
        r.brand,
        r.product_type,
        r.category,
        r.base_uom,
        r.status,
        r.length_cm,
        r.width_cm,
        r.height_cm,
        r.weight_kg,
        r.is_fragile,
        r.do_not_stack,
        r.keep_upright,
        r.is_liquid,
        r.is_temperature_sensitive,
        r.storage_temp_min_c,
        r.storage_temp_max_c,
        r.is_food_grade,
      ]
        .map(esc)
        .join(','),
    );

    return [header, ...lines].join('\n');
  }
}
