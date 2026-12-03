import { randomUUID } from 'node:crypto';
import type {
  CompatibilityCheckRequest,
  CompatibilityCheckResult,
  CompatibilityOutcome,
  CompatibilityReason,
  EnvironmentalViolation,
  LocationUtilization,
  RecordEnvironmentalReadingInput,
  UpdateLocationCapacityProfileInput,
  UpdateViolationStatusInput,
  UpdateZoneEnvironmentalProfileInput,
  WarehouseCapacityOverview,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';

interface LocRow {
  id: string;
  warehouse_id: string;
  zone_id: string;
  zone_code: string;
  location_code: string;
  status: string;
  capacity_enforcement: 'none' | 'advisory' | 'strict';
  usable_capacity_pct: string | number;
  max_weight: string | number | null;
  max_volume: string | number | null;
  max_units: number | null;
  length_val: string | number | null;
  width_val: string | number | null;
  height_val: string | number | null;
  dimension_unit: string | null;
  max_stack_layers: number | null;
  is_mixed_sku_allowed: boolean;
  env_temp_min_c: string | number | null;
  env_temp_max_c: string | number | null;
  env_humidity_min_pct: string | number | null;
  env_humidity_max_pct: string | number | null;
  is_food_grade: boolean | null;
  is_secure_storage: boolean | null;
  allowed_segregation_groups: string[] | null;
  z_temp_min_c: string | number | null;
  z_temp_max_c: string | number | null;
  z_humidity_min_pct: string | number | null;
  z_humidity_max_pct: string | number | null;
  z_food_grade: boolean;
  z_secure_storage: boolean;
  z_segregation_groups: string[] | null;
}

interface InvAggRow {
  location_id: string;
  occupied_units: string | number;
  occupied_weight_kg: string | number;
  occupied_volume_m3: string | number;
  has_missing_dims: boolean;
  distinct_products: string | number;
}

function toNum(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function deriveMaxVolumeM3(loc: LocRow): number | null {
  const mv = toNum(loc.max_volume);
  if (mv !== null && mv > 0) return mv;
  const l = toNum(loc.length_val);
  const w = toNum(loc.width_val);
  const h = toNum(loc.height_val);
  if (l && w && h) {
    const scale = loc.dimension_unit === 'm' ? 1 : 1 / 1_000_000;
    return Number((l * w * h * scale).toFixed(6));
  }
  return null;
}

export class CapacityService {
  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database unavailable.',
      });
    }
    return this.pool;
  }

  private assertWarehouseAccess(warehouseId: string, principal: RequestPrincipal): void {
    if (!principal.hasGlobalWarehouseAccess && !principal.warehouseIds.includes(warehouseId)) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'You do not have access to this warehouse.',
      });
    }
  }

  private async computeUtilizationForRows(
    pool: DbPool,
    warehouseId: string,
    locRows: LocRow[],
  ): Promise<LocationUtilization[]> {
    if (locRows.length === 0) return [];
    const locIds = locRows.map((r) => r.id);

    const invRes = await pool.query<InvAggRow>(
      `SELECT ib.location_id,
              COALESCE(SUM(ib.on_hand_qty_base), 0) AS occupied_units,
              COALESCE(SUM(ib.on_hand_qty_base * COALESCE(p.weight_kg, 0)), 0) AS occupied_weight_kg,
              COALESCE(SUM(
                ib.on_hand_qty_base *
                CASE WHEN p.length_cm IS NOT NULL AND p.width_cm IS NOT NULL AND p.height_cm IS NOT NULL
                     THEN (p.length_cm * p.width_cm * p.height_cm) / 1000000.0
                     ELSE 0 END
              ), 0) AS occupied_volume_m3,
              BOOL_OR(p.length_cm IS NULL OR p.width_cm IS NULL OR p.height_cm IS NULL OR p.weight_kg IS NULL) AS has_missing_dims,
              COUNT(DISTINCT CASE WHEN ib.on_hand_qty_base > 0 THEN ib.product_id END) AS distinct_products
       FROM inventory_balances ib
       JOIN products p ON p.id = ib.product_id
       WHERE ib.warehouse_id = $1 AND ib.location_id = ANY($2::uuid[]) AND ib.on_hand_qty_base > 0
       GROUP BY ib.location_id`,
      [warehouseId, locIds],
    );
    const invMap = new Map(invRes.rows.map((r) => [r.location_id, r]));

    const pendingRes = await pool.query<{
      location_id: string;
      pending_units: string | number;
      pending_weight_kg: string | number;
      pending_volume_m3: string | number;
    }>(
      `SELECT mt.destination_location_id AS location_id,
              COALESCE(SUM(GREATEST(0, mt.target_qty_base - mt.moved_qty_base)), 0) AS pending_units,
              COALESCE(SUM(GREATEST(0, mt.target_qty_base - mt.moved_qty_base) * COALESCE(p.weight_kg, 0)), 0) AS pending_weight_kg,
              COALESCE(SUM(
                GREATEST(0, mt.target_qty_base - mt.moved_qty_base) *
                CASE WHEN p.length_cm IS NOT NULL AND p.width_cm IS NOT NULL AND p.height_cm IS NOT NULL
                     THEN (p.length_cm * p.width_cm * p.height_cm) / 1000000.0
                     ELSE 0 END
              ), 0) AS pending_volume_m3
       FROM internal_movement_tasks mt
       JOIN products p ON p.id = mt.product_id
       WHERE mt.warehouse_id = $1
         AND mt.destination_location_id = ANY($2::uuid[])
         AND mt.status IN ('pending', 'assigned', 'in_progress')
       GROUP BY mt.destination_location_id`,
      [warehouseId, locIds],
    );
    const pendMap = new Map(pendingRes.rows.map((r) => [r.location_id, r]));

    return locRows.map((loc) => {
      const inv = invMap.get(loc.id);
      const pend = pendMap.get(loc.id);

      const usablePct = Number(loc.usable_capacity_pct ?? 100);
      const maxVolumeM3 = deriveMaxVolumeM3(loc);
      const usableMaxVolumeM3 =
        maxVolumeM3 !== null ? Number(((maxVolumeM3 * usablePct) / 100).toFixed(6)) : null;

      const occupiedVolumeM3 = Number(Number(inv?.occupied_volume_m3 ?? 0).toFixed(6));
      const pendingVolumeM3 = Number(Number(pend?.pending_volume_m3 ?? 0).toFixed(6));
      const volumeUtilizationPct =
        usableMaxVolumeM3 && usableMaxVolumeM3 > 0
          ? Number((((occupiedVolumeM3 + pendingVolumeM3) / usableMaxVolumeM3) * 100).toFixed(2))
          : null;

      const maxWeightKg = toNum(loc.max_weight);
      const occupiedWeightKg = Number(Number(inv?.occupied_weight_kg ?? 0).toFixed(4));
      const pendingWeightKg = Number(Number(pend?.pending_weight_kg ?? 0).toFixed(4));
      const weightUtilizationPct =
        maxWeightKg && maxWeightKg > 0
          ? Number((((occupiedWeightKg + pendingWeightKg) / maxWeightKg) * 100).toFixed(2))
          : null;

      const maxUnits = loc.max_units;
      const occupiedUnits = Number(inv?.occupied_units ?? 0);
      const pendingUnits = Number(pend?.pending_units ?? 0);
      const unitUtilizationPct =
        maxUnits && maxUnits > 0
          ? Number((((occupiedUnits + pendingUnits) / maxUnits) * 100).toFixed(2))
          : null;

      const isOverCapacity =
        (volumeUtilizationPct !== null && volumeUtilizationPct > 100) ||
        (weightUtilizationPct !== null && weightUtilizationPct > 100) ||
        (unitUtilizationPct !== null && unitUtilizationPct > 100);

      return {
        locationId: loc.id,
        locationCode: loc.location_code,
        zoneId: loc.zone_id,
        zoneCode: loc.zone_code,
        warehouseId: loc.warehouse_id,
        capacityEnforcement: loc.capacity_enforcement,
        usableCapacityPct: usablePct,
        maxVolumeM3,
        usableMaxVolumeM3,
        occupiedVolumeM3,
        pendingVolumeM3,
        volumeUtilizationPct,
        maxWeightKg,
        occupiedWeightKg,
        pendingWeightKg,
        weightUtilizationPct,
        maxUnits,
        occupiedUnits,
        pendingUnits,
        unitUtilizationPct,
        hasIncompleteProductDimensions: Boolean(inv?.has_missing_dims),
        isOverCapacity,
      };
    });
  }

  private async fetchLocationRows(
    pool: DbPool,
    warehouseId: string,
    filters?: { locationId?: string; zoneId?: string },
  ): Promise<LocRow[]> {
    const params: unknown[] = [warehouseId];
    const conds = ['l.warehouse_id = $1'];
    if (filters?.locationId) {
      params.push(filters.locationId);
      conds.push(`l.id = $${params.length}`);
    }
    if (filters?.zoneId) {
      params.push(filters.zoneId);
      conds.push(`l.zone_id = $${params.length}`);
    }
    const res = await pool.query<LocRow>(
      `SELECT l.id, l.warehouse_id, l.zone_id, z.code AS zone_code, l.location_code, l.status,
              l.capacity_enforcement, l.usable_capacity_pct, l.max_weight, l.max_volume, l.max_units,
              l.length_val, l.width_val, l.height_val, l.dimension_unit,
              l.max_stack_layers, l.is_mixed_sku_allowed,
              l.env_temp_min_c, l.env_temp_max_c, l.env_humidity_min_pct, l.env_humidity_max_pct,
              l.is_food_grade, l.is_secure_storage, l.allowed_segregation_groups,
              z.env_temp_min_c AS z_temp_min_c, z.env_temp_max_c AS z_temp_max_c,
              z.env_humidity_min_pct AS z_humidity_min_pct, z.env_humidity_max_pct AS z_humidity_max_pct,
              z.is_food_grade AS z_food_grade, z.is_secure_storage AS z_secure_storage,
              z.allowed_segregation_groups AS z_segregation_groups
       FROM locations l
       JOIN zones z ON z.id = l.zone_id
       WHERE ${conds.join(' AND ')}
       ORDER BY l.location_code ASC`,
      params,
    );
    return res.rows;
  }

  async listLocationUtilization(
    warehouseId: string,
    principal: RequestPrincipal,
    zoneId?: string,
  ): Promise<LocationUtilization[]> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = this.requirePool();
    const rows = await this.fetchLocationRows(pool, warehouseId, zoneId ? { zoneId } : undefined);
    return this.computeUtilizationForRows(pool, warehouseId, rows);
  }

  async getWarehouseCapacityOverview(
    warehouseId: string,
    principal: RequestPrincipal,
  ): Promise<WarehouseCapacityOverview> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = this.requirePool();
    const utils = await this.listLocationUtilization(warehouseId, principal);

    let configuredCapacityLocations = 0;
    let incompleteConfigLocations = 0;
    let overCapacityLocations = 0;
    let totalUsableVolumeM3 = 0;
    let totalOccupiedVolumeM3 = 0;
    let totalMaxWeightKg = 0;
    let totalOccupiedWeightKg = 0;

    for (const u of utils) {
      const hasAnyCap =
        u.usableMaxVolumeM3 !== null || u.maxWeightKg !== null || u.maxUnits !== null;
      if (hasAnyCap) configuredCapacityLocations++;
      else incompleteConfigLocations++;

      if (u.isOverCapacity) overCapacityLocations++;
      if (u.usableMaxVolumeM3 !== null) totalUsableVolumeM3 += u.usableMaxVolumeM3;
      totalOccupiedVolumeM3 += u.occupiedVolumeM3 + u.pendingVolumeM3;
      if (u.maxWeightKg !== null) totalMaxWeightKg += u.maxWeightKg;
      totalOccupiedWeightKg += u.occupiedWeightKg + u.pendingWeightKg;
    }

    const violRes = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM environmental_violations
       WHERE warehouse_id = $1 AND status IN ('open', 'acknowledged', 'investigating')`,
      [warehouseId],
    );

    return {
      warehouseId,
      totalLocations: utils.length,
      configuredCapacityLocations,
      incompleteConfigLocations,
      overCapacityLocations,
      totalUsableVolumeM3: Number(totalUsableVolumeM3.toFixed(4)),
      totalOccupiedVolumeM3: Number(totalOccupiedVolumeM3.toFixed(4)),
      avgVolumeUtilizationPct:
        totalUsableVolumeM3 > 0
          ? Number(((totalOccupiedVolumeM3 / totalUsableVolumeM3) * 100).toFixed(2))
          : null,
      totalMaxWeightKg: Number(totalMaxWeightKg.toFixed(2)),
      totalOccupiedWeightKg: Number(totalOccupiedWeightKg.toFixed(2)),
      avgWeightUtilizationPct:
        totalMaxWeightKg > 0
          ? Number(((totalOccupiedWeightKg / totalMaxWeightKg) * 100).toFixed(2))
          : null,
      openViolationsCount: Number(violRes.rows[0]?.cnt ?? 0),
    };
  }

  async updateLocationCapacityProfile(
    warehouseId: string,
    locationId: string,
    input: UpdateLocationCapacityProfileInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<LocationUtilization> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const rows = await this.fetchLocationRows(tx as unknown as DbPool, warehouseId, { locationId });
      const current = rows[0];
      if (!current) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Location not found.' });
      }

      const nextTMin =
        input.envTempMinC !== undefined ? input.envTempMinC : toNum(current.env_temp_min_c);
      const nextTMax =
        input.envTempMaxC !== undefined ? input.envTempMaxC : toNum(current.env_temp_max_c);
      if (nextTMin !== null && nextTMax !== null && nextTMin > nextTMax) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'envTempMinC cannot exceed envTempMaxC.',
        });
      }

      const updates: string[] = [];
      const values: unknown[] = [locationId, warehouseId];
      const pushCol = (col: string, val: unknown) => {
        values.push(val);
        updates.push(`${col} = $${values.length}`);
      };

      if (input.usableCapacityPct !== undefined) pushCol('usable_capacity_pct', input.usableCapacityPct);
      if (input.maxPallets !== undefined) pushCol('max_pallets', input.maxPallets);
      if (input.maxCases !== undefined) pushCol('max_cases', input.maxCases);
      if (input.maxStackHeightCm !== undefined) pushCol('max_stack_height_cm', input.maxStackHeightCm);
      if (input.maxStackLayers !== undefined) pushCol('max_stack_layers', input.maxStackLayers);
      if (input.isMixedSkuAllowed !== undefined) pushCol('is_mixed_sku_allowed', input.isMixedSkuAllowed);
      if (input.envTempMinC !== undefined) pushCol('env_temp_min_c', input.envTempMinC);
      if (input.envTempMaxC !== undefined) pushCol('env_temp_max_c', input.envTempMaxC);
      if (input.envTargetTempC !== undefined) pushCol('env_target_temp_c', input.envTargetTempC);
      if (input.envHumidityMinPct !== undefined) pushCol('env_humidity_min_pct', input.envHumidityMinPct);
      if (input.envHumidityMaxPct !== undefined) pushCol('env_humidity_max_pct', input.envHumidityMaxPct);
      if (input.isFoodGrade !== undefined) pushCol('is_food_grade', input.isFoodGrade);
      if (input.isSecureStorage !== undefined) pushCol('is_secure_storage', input.isSecureStorage);
      if (input.allowedSegregationGroups !== undefined) {
        pushCol(
          'allowed_segregation_groups',
          input.allowedSegregationGroups !== null
            ? JSON.stringify(input.allowedSegregationGroups)
            : null,
        );
      }

      if (updates.length > 0) {
        updates.push('updated_at = now()');
        await tx.query(
          `UPDATE locations SET ${updates.join(', ')} WHERE id = $1 AND warehouse_id = $2`,
          values,
        );
        await tx.query(
          `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, new_value, request_id)
           VALUES ($1, 'location', $2, $3, 'location.capacity_profile.updated', $4, $5, $6::jsonb, $7)`,
          [
            randomUUID(),
            locationId,
            warehouseId,
            actor.actorId,
            actor.actorRole,
            JSON.stringify(input),
            actor.requestId,
          ],
        );
      }

      const updatedRows = await this.fetchLocationRows(tx as unknown as DbPool, warehouseId, {
        locationId,
      });
      const utils = await this.computeUtilizationForRows(
        tx as unknown as DbPool,
        warehouseId,
        updatedRows,
      );
      return utils[0]!;
    });
  }

  async updateZoneEnvironmentalProfile(
    warehouseId: string,
    zoneId: string,
    input: UpdateZoneEnvironmentalProfileInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ zoneId: string; updated: boolean }> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const curRes = await tx.query<{ id: string; env_temp_min_c: string | null; env_temp_max_c: string | null }>(
        `SELECT id, env_temp_min_c, env_temp_max_c FROM zones WHERE id = $1 AND warehouse_id = $2`,
        [zoneId, warehouseId],
      );
      const cur = curRes.rows[0];
      if (!cur) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Zone not found.' });
      }

      const nextTMin = input.envTempMinC !== undefined ? input.envTempMinC : toNum(cur.env_temp_min_c);
      const nextTMax = input.envTempMaxC !== undefined ? input.envTempMaxC : toNum(cur.env_temp_max_c);
      if (nextTMin !== null && nextTMax !== null && nextTMin > nextTMax) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'envTempMinC cannot exceed envTempMaxC.',
        });
      }

      const updates: string[] = [];
      const values: unknown[] = [zoneId, warehouseId];
      const pushCol = (col: string, val: unknown) => {
        values.push(val);
        updates.push(`${col} = $${values.length}`);
      };

      if (input.envTempMinC !== undefined) pushCol('env_temp_min_c', input.envTempMinC);
      if (input.envTempMaxC !== undefined) pushCol('env_temp_max_c', input.envTempMaxC);
      if (input.envTargetTempC !== undefined) pushCol('env_target_temp_c', input.envTargetTempC);
      if (input.envHumidityMinPct !== undefined) pushCol('env_humidity_min_pct', input.envHumidityMinPct);
      if (input.envHumidityMaxPct !== undefined) pushCol('env_humidity_max_pct', input.envHumidityMaxPct);
      if (input.isFoodGrade !== undefined) pushCol('is_food_grade', input.isFoodGrade);
      if (input.isSecureStorage !== undefined) pushCol('is_secure_storage', input.isSecureStorage);
      if (input.allowedSegregationGroups !== undefined) {
        pushCol('allowed_segregation_groups', JSON.stringify(input.allowedSegregationGroups));
      }

      if (updates.length > 0) {
        updates.push('updated_at = now()');
        await tx.query(`UPDATE zones SET ${updates.join(', ')} WHERE id = $1 AND warehouse_id = $2`, values);
        await tx.query(
          `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, new_value, request_id)
           VALUES ($1, 'zone', $2, $3, 'zone.environmental_profile.updated', $4, $5, $6::jsonb, $7)`,
          [randomUUID(), zoneId, warehouseId, actor.actorId, actor.actorRole, JSON.stringify(input), actor.requestId],
        );
      }

      return { zoneId, updated: true };
    });
  }

  async evaluateCompatibility(
    input: CompatibilityCheckRequest,
    principal: RequestPrincipal,
    dbOverride?: DbPool,
  ): Promise<CompatibilityCheckResult> {
    this.assertWarehouseAccess(input.warehouseId, principal);
    const pool = dbOverride ?? this.requirePool();

    const locRows = await this.fetchLocationRows(pool, input.warehouseId, {
      locationId: input.locationId,
    });
    const loc = locRows[0];
    if (!loc) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Location not found.' });
    }

    const prodRes = await pool.query<{
      id: string;
      sku_code: string;
      weight_kg: string | number | null;
      length_cm: string | number | null;
      width_cm: string | number | null;
      height_cm: string | number | null;
      do_not_stack: boolean;
      max_stack_layers: number | null;
      is_temperature_sensitive: boolean;
      storage_temp_min_c: string | number | null;
      storage_temp_max_c: string | number | null;
      humidity_min_pct: string | number | null;
      humidity_max_pct: string | number | null;
      is_food_grade: boolean;
      requires_secure_storage: boolean;
      segregation_group: string | null;
    }>(
      `SELECT id, sku_code, weight_kg, length_cm, width_cm, height_cm,
              do_not_stack, max_stack_layers, is_temperature_sensitive,
              storage_temp_min_c, storage_temp_max_c, humidity_min_pct, humidity_max_pct,
              is_food_grade, requires_secure_storage, segregation_group
       FROM products WHERE id = $1`,
      [input.productId],
    );
    const prod = prodRes.rows[0];
    if (!prod) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }

    const utils = await this.computeUtilizationForRows(pool, input.warehouseId, [loc]);
    const util = utils[0]!;
    const reasons: CompatibilityReason[] = [];

    if (loc.status !== 'active') {
      reasons.push({
        code: 'LOCATION_INACTIVE',
        severity: 'blocking',
        message: `Location ${loc.location_code} status is "${loc.status}".`,
      });
    }

    // Effective environmental profile (location overrides zone)
    const locTMin = toNum(loc.env_temp_min_c) ?? toNum(loc.z_temp_min_c);
    const locTMax = toNum(loc.env_temp_max_c) ?? toNum(loc.z_temp_max_c);
    const prodTMin = toNum(prod.storage_temp_min_c);
    const prodTMax = toNum(prod.storage_temp_max_c);

    if (prodTMin !== null || prodTMax !== null) {
      if (locTMin === null && locTMax === null) {
        reasons.push({
          code: 'ENVIRONMENTAL_PROFILE_MISSING',
          severity: 'warning',
          message: 'Product specifies storage temperature limits, but location/zone has no temperature profile.',
        });
      } else if (
        (prodTMin !== null && locTMax !== null && locTMax < prodTMin) ||
        (prodTMax !== null && locTMin !== null && locTMin > prodTMax) ||
        (prodTMin !== null && locTMin !== null && locTMin < prodTMin) ||
        (prodTMax !== null && locTMax !== null && locTMax > prodTMax)
      ) {
        reasons.push({
          code: 'TEMPERATURE_INCOMPATIBLE',
          severity: 'blocking',
          message: `Location temp range (${locTMin ?? '-'}..${locTMax ?? '-'}°C) is outside product requirement (${prodTMin ?? '-'}..${prodTMax ?? '-'}°C).`,
        });
      }
    }

    const locHMin = toNum(loc.env_humidity_min_pct) ?? toNum(loc.z_humidity_min_pct);
    const locHMax = toNum(loc.env_humidity_max_pct) ?? toNum(loc.z_humidity_max_pct);
    const prodHMin = toNum(prod.humidity_min_pct);
    const prodHMax = toNum(prod.humidity_max_pct);

    if (prodHMin !== null || prodHMax !== null) {
      if (locHMin === null && locHMax === null) {
        reasons.push({
          code: 'ENVIRONMENTAL_PROFILE_MISSING',
          severity: 'warning',
          message: 'Product specifies humidity limits, but location/zone has no humidity profile.',
        });
      } else if (
        (prodHMin !== null && locHMin !== null && locHMin < prodHMin) ||
        (prodHMax !== null && locHMax !== null && locHMax > prodHMax)
      ) {
        reasons.push({
          code: 'HUMIDITY_INCOMPATIBLE',
          severity: 'blocking',
          message: `Location humidity (${locHMin ?? '-'}..${locHMax ?? '-'}%) is outside product requirement (${prodHMin ?? '-'}..${prodHMax ?? '-'}%).`,
        });
      }
    }

    const effectiveFoodGrade = loc.is_food_grade ?? loc.z_food_grade;
    if (prod.is_food_grade && !effectiveFoodGrade) {
      reasons.push({
        code: 'FOOD_GRADE_REQUIRED',
        severity: 'blocking',
        message: 'Product requires a food-grade storage zone/location.',
      });
    }

    const effectiveSecure = loc.is_secure_storage ?? loc.z_secure_storage;
    if (prod.requires_secure_storage && !effectiveSecure) {
      reasons.push({
        code: 'SECURE_STORAGE_REQUIRED',
        severity: 'blocking',
        message: 'Product requires secure storage.',
      });
    }

    const allowedSegs = loc.allowed_segregation_groups ?? loc.z_segregation_groups ?? [];
    if (prod.segregation_group && allowedSegs.length > 0 && !allowedSegs.includes(prod.segregation_group)) {
      reasons.push({
        code: 'SEGREGATION_CONFLICT',
        severity: 'blocking',
        message: `Segregation group "${prod.segregation_group}" is not permitted in ${loc.location_code}.`,
      });
    }

    if (prod.do_not_stack && loc.max_stack_layers !== null && loc.max_stack_layers > 1) {
      reasons.push({
        code: 'STACKING_RESTRICTION',
        severity: 'warning',
        message: `Product is marked doNotStack in a multi-layer stack location (max ${loc.max_stack_layers} layers).`,
      });
    }

    if (!loc.is_mixed_sku_allowed) {
      const mixRes = await pool.query<{ cnt: string }>(
        `SELECT COUNT(DISTINCT product_id)::text AS cnt
         FROM inventory_balances
         WHERE warehouse_id = $1 AND location_id = $2 AND on_hand_qty_base > 0 AND product_id <> $3`,
        [input.warehouseId, input.locationId, input.productId],
      );
      if (Number(mixRes.rows[0]?.cnt ?? 0) > 0) {
        reasons.push({
          code: 'MIXED_SKU_NOT_ALLOWED',
          severity: 'blocking',
          message: `Location ${loc.location_code} is dedicated-SKU and already holds another SKU.`,
        });
      }
    }

    // Incremental capacity check
    const prodWeight = toNum(prod.weight_kg);
    const l = toNum(prod.length_cm);
    const w = toNum(prod.width_cm);
    const h = toNum(prod.height_cm);
    const prodVolM3 = l && w && h ? (l * w * h) / 1_000_000 : null;

    if (util.usableMaxVolumeM3 !== null && prodVolM3 === null) {
      reasons.push({
        code: 'PRODUCT_DIMENSIONS_MISSING',
        severity: 'warning',
        message: 'Location has volume capacity configured, but product dimensions are missing.',
      });
    }

    const capSeverity =
      loc.capacity_enforcement === 'strict'
        ? 'blocking'
        : loc.capacity_enforcement === 'advisory'
          ? 'warning'
          : 'info';

    if (util.maxWeightKg !== null && prodWeight !== null) {
      const projectedWeight = util.occupiedWeightKg + util.pendingWeightKg + prodWeight * input.qtyBase;
      if (projectedWeight > util.maxWeightKg) {
        reasons.push({
          code: 'MAX_WEIGHT_EXCEEDED',
          severity: capSeverity,
          message: `Projected weight ${projectedWeight.toFixed(2)} kg exceeds max ${util.maxWeightKg} kg.`,
        });
      }
    }

    if (util.usableMaxVolumeM3 !== null && prodVolM3 !== null) {
      const projectedVol = util.occupiedVolumeM3 + util.pendingVolumeM3 + prodVolM3 * input.qtyBase;
      if (projectedVol > util.usableMaxVolumeM3) {
        reasons.push({
          code: 'MAX_VOLUME_EXCEEDED',
          severity: capSeverity,
          message: `Projected volume ${projectedVol.toFixed(4)} m³ exceeds usable ${util.usableMaxVolumeM3} m³.`,
        });
      }
    }

    if (util.maxUnits !== null) {
      const projectedUnits = util.occupiedUnits + util.pendingUnits + input.qtyBase;
      if (projectedUnits > util.maxUnits) {
        reasons.push({
          code: 'MAX_UNITS_EXCEEDED',
          severity: capSeverity,
          message: `Projected units ${projectedUnits} exceed max ${util.maxUnits}.`,
        });
      }
    }

    let outcome: CompatibilityOutcome = 'compatible';
    if (reasons.some((r) => r.severity === 'blocking')) {
      outcome = 'incompatible';
    } else if (
      reasons.some(
        (r) =>
          r.code === 'ENVIRONMENTAL_PROFILE_MISSING' || r.code === 'PRODUCT_DIMENSIONS_MISSING',
      )
    ) {
      outcome = 'insufficient_data';
    } else if (
      reasons.some(
        (r) =>
          loc.capacity_enforcement === 'advisory' &&
          (r.code === 'MAX_WEIGHT_EXCEEDED' ||
            r.code === 'MAX_VOLUME_EXCEEDED' ||
            r.code === 'MAX_UNITS_EXCEEDED'),
      )
    ) {
      outcome = 'requires_override';
    } else if (reasons.some((r) => r.severity === 'warning')) {
      outcome = 'compatible_with_warning';
    }

    return {
      warehouseId: input.warehouseId,
      locationId: input.locationId,
      locationCode: loc.location_code,
      productId: prod.id,
      skuCode: prod.sku_code,
      qtyBase: input.qtyBase,
      outcome,
      reasons,
      utilization: util,
    };
  }

  async recordEnvironmentalReading(
    input: RecordEnvironmentalReadingInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<{ readingId: string; violationsCreated: EnvironmentalViolation[] }> {
    this.assertWarehouseAccess(input.warehouseId, principal);
    const pool = this.requirePool();

    if (!input.zoneId && !input.locationId) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Either zoneId or locationId must be specified.',
      });
    }
    if (input.recordedTempC === undefined && input.recordedHumidityPct === undefined) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'At least one of recordedTempC or recordedHumidityPct must be provided.',
      });
    }

    return withTransaction(pool, async (tx) => {
      const readingId = randomUUID();
      await tx.query(
        `INSERT INTO environmental_readings (
           id, warehouse_id, zone_id, location_id, source_system, device_id,
           recorded_temp_c, recorded_humidity_pct, recorded_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          readingId,
          input.warehouseId,
          input.zoneId ?? null,
          input.locationId ?? null,
          input.sourceSystem,
          input.deviceId ?? null,
          input.recordedTempC ?? null,
          input.recordedHumidityPct ?? null,
          actor.actorId !== 'unknown' ? actor.actorId : null,
        ],
      );

      let tMin: number | null = null;
      let tMax: number | null = null;
      let hMin: number | null = null;
      let hMax: number | null = null;
      let resolvedZoneId = input.zoneId ?? null;

      if (input.locationId) {
        const locRows = await this.fetchLocationRows(tx as unknown as DbPool, input.warehouseId, {
          locationId: input.locationId,
        });
        const loc = locRows[0];
        if (!loc) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Location not found.' });
        }
        resolvedZoneId = loc.zone_id;
        tMin = toNum(loc.env_temp_min_c) ?? toNum(loc.z_temp_min_c);
        tMax = toNum(loc.env_temp_max_c) ?? toNum(loc.z_temp_max_c);
        hMin = toNum(loc.env_humidity_min_pct) ?? toNum(loc.z_humidity_min_pct);
        hMax = toNum(loc.env_humidity_max_pct) ?? toNum(loc.z_humidity_max_pct);
      } else if (input.zoneId) {
        const zRes = await tx.query<{
          env_temp_min_c: string | null;
          env_temp_max_c: string | null;
          env_humidity_min_pct: string | null;
          env_humidity_max_pct: string | null;
        }>(
          `SELECT env_temp_min_c, env_temp_max_c, env_humidity_min_pct, env_humidity_max_pct
           FROM zones WHERE id = $1 AND warehouse_id = $2`,
          [input.zoneId, input.warehouseId],
        );
        const z = zRes.rows[0];
        if (!z) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Zone not found.' });
        }
        tMin = toNum(z.env_temp_min_c);
        tMax = toNum(z.env_temp_max_c);
        hMin = toNum(z.env_humidity_min_pct);
        hMax = toNum(z.env_humidity_max_pct);
      }

      // Query affected inventory read-only (never mutate stock!)
      const affRes = await tx.query<{ sku_cnt: string; qty_sum: string }>(
        input.locationId
          ? `SELECT COUNT(DISTINCT product_id)::text AS sku_cnt, COALESCE(SUM(on_hand_qty_base), 0)::text AS qty_sum
             FROM inventory_balances WHERE warehouse_id = $1 AND location_id = $2 AND on_hand_qty_base > 0`
          : `SELECT COUNT(DISTINCT ib.product_id)::text AS sku_cnt, COALESCE(SUM(ib.on_hand_qty_base), 0)::text AS qty_sum
             FROM inventory_balances ib
             JOIN locations l ON l.id = ib.location_id
             WHERE ib.warehouse_id = $1 AND l.zone_id = $2 AND ib.on_hand_qty_base > 0`,
        [input.warehouseId, input.locationId ?? resolvedZoneId],
      );
      const affectedSkuCount = Number(affRes.rows[0]?.sku_cnt ?? 0);
      const affectedQtyBase = Number(affRes.rows[0]?.qty_sum ?? 0);

      const candidateViolations: Array<{
        type: EnvironmentalViolation['violationType'];
        measured: number;
      }> = [];

      if (input.recordedTempC !== undefined) {
        if (tMax !== null && input.recordedTempC > tMax) {
          candidateViolations.push({ type: 'temperature_high', measured: input.recordedTempC });
        }
        if (tMin !== null && input.recordedTempC < tMin) {
          candidateViolations.push({ type: 'temperature_low', measured: input.recordedTempC });
        }
      }
      if (input.recordedHumidityPct !== undefined) {
        if (hMax !== null && input.recordedHumidityPct > hMax) {
          candidateViolations.push({ type: 'humidity_high', measured: input.recordedHumidityPct });
        }
        if (hMin !== null && input.recordedHumidityPct < hMin) {
          candidateViolations.push({ type: 'humidity_low', measured: input.recordedHumidityPct });
        }
      }

      const created: EnvironmentalViolation[] = [];
      for (const v of candidateViolations) {
        const vid = randomUUID();
        const isTemp = v.type.startsWith('temperature');
        const ins = await tx.query<{
          id: string;
          warehouse_id: string;
          zone_id: string | null;
          location_id: string | null;
          reading_id: string;
          violation_type: EnvironmentalViolation['violationType'];
          measured_value: string | number;
          threshold_min: string | number | null;
          threshold_max: string | number | null;
          affected_sku_count: number;
          affected_qty_base: string | number;
          status: EnvironmentalViolation['status'];
          resolution_notes: string | null;
          version: number;
          created_at: Date | string;
          updated_at: Date | string;
        }>(
          `INSERT INTO environmental_violations (
             id, warehouse_id, zone_id, location_id, reading_id, violation_type,
             measured_value, threshold_min, threshold_max, affected_sku_count, affected_qty_base
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING *`,
          [
            vid,
            input.warehouseId,
            resolvedZoneId,
            input.locationId ?? null,
            readingId,
            v.type,
            v.measured,
            isTemp ? tMin : hMin,
            isTemp ? tMax : hMax,
            affectedSkuCount,
            affectedQtyBase,
          ],
        );
        const row = ins.rows[0]!;
        created.push({
          id: row.id,
          warehouseId: row.warehouse_id,
          zoneId: row.zone_id,
          locationId: row.location_id,
          readingId: row.reading_id,
          violationType: row.violation_type,
          measuredValue: Number(row.measured_value),
          thresholdMin: toNum(row.threshold_min),
          thresholdMax: toNum(row.threshold_max),
          affectedSkuCount: row.affected_sku_count,
          affectedQtyBase: Number(row.affected_qty_base),
          status: row.status,
          resolutionNotes: row.resolution_notes,
          version: row.version,
          createdAt: toIso(row.created_at),
          updatedAt: toIso(row.updated_at),
        });
      }

      return { readingId, violationsCreated: created };
    });
  }

  async listEnvironmentalViolations(
    warehouseId: string,
    principal: RequestPrincipal,
    status?: EnvironmentalViolation['status'],
    dbOverride?: DbPool,
  ): Promise<EnvironmentalViolation[]> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = dbOverride ?? this.requirePool();
    const params: unknown[] = [warehouseId];
    const conds = ['ev.warehouse_id = $1'];
    if (status) {
      params.push(status);
      conds.push(`ev.status = $${params.length}`);
    }
    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      zone_id: string | null;
      zone_code: string | null;
      location_id: string | null;
      location_code: string | null;
      reading_id: string;
      violation_type: EnvironmentalViolation['violationType'];
      measured_value: string | number;
      threshold_min: string | number | null;
      threshold_max: string | number | null;
      affected_sku_count: number;
      affected_qty_base: string | number;
      status: EnvironmentalViolation['status'];
      resolution_notes: string | null;
      version: number;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT ev.*, z.code AS zone_code, l.location_code
       FROM environmental_violations ev
       LEFT JOIN zones z ON z.id = ev.zone_id
       LEFT JOIN locations l ON l.id = ev.location_id
       WHERE ${conds.join(' AND ')}
       ORDER BY ev.created_at DESC
       LIMIT 200`,
      params,
    );

    return res.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      zoneId: r.zone_id,
      zoneCode: r.zone_code,
      locationId: r.location_id,
      locationCode: r.location_code,
      readingId: r.reading_id,
      violationType: r.violation_type,
      measuredValue: Number(r.measured_value),
      thresholdMin: toNum(r.threshold_min),
      thresholdMax: toNum(r.threshold_max),
      affectedSkuCount: r.affected_sku_count,
      affectedQtyBase: Number(r.affected_qty_base),
      status: r.status,
      resolutionNotes: r.resolution_notes,
      version: r.version,
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    }));
  }

  async updateViolationStatus(
    violationId: string,
    input: UpdateViolationStatusInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<EnvironmentalViolation> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const curRes = await tx.query<{
        id: string;
        warehouse_id: string;
        status: EnvironmentalViolation['status'];
        version: number;
      }>(`SELECT id, warehouse_id, status, version FROM environmental_violations WHERE id = $1 FOR UPDATE`, [
        violationId,
      ]);
      const cur = curRes.rows[0];
      if (!cur) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Violation not found.' });
      }
      this.assertWarehouseAccess(cur.warehouse_id, principal);
      if (input.expectedVersion !== undefined && cur.version !== input.expectedVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Violation was updated concurrently. Refresh and retry.',
        });
      }

      const isAck = input.status === 'acknowledged';
      const isRes = input.status === 'resolved' || input.status === 'closed';
      const actorUuid = actor.actorId !== 'unknown' ? actor.actorId : null;

      await tx.query(
        `UPDATE environmental_violations
         SET status = $2,
             resolution_notes = COALESCE($3, resolution_notes),
             acknowledged_by = CASE WHEN $4 THEN COALESCE(acknowledged_by, $5) ELSE acknowledged_by END,
             acknowledged_at = CASE WHEN $4 THEN COALESCE(acknowledged_at, now()) ELSE acknowledged_at END,
             resolved_by = CASE WHEN $6 THEN COALESCE(resolved_by, $5) ELSE resolved_by END,
             resolved_at = CASE WHEN $6 THEN COALESCE(resolved_at, now()) ELSE resolved_at END,
             version = version + 1,
             updated_at = now()
         WHERE id = $1`,
        [violationId, input.status, input.resolutionNotes ?? null, isAck, actorUuid, isRes],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, new_value, request_id)
         VALUES ($1, 'environmental_violation', $2, $3, 'environmental_violation.status_updated', $4, $5, $6::jsonb, $7)`,
        [
          randomUUID(),
          violationId,
          cur.warehouse_id,
          actor.actorId,
          actor.actorRole,
          JSON.stringify(input),
          actor.requestId,
        ],
      );

      const list = await this.listEnvironmentalViolations(
        cur.warehouse_id,
        principal,
        undefined,
        tx as unknown as DbPool,
      );
      return list.find((v) => v.id === violationId)!;
    });
  }
}
