import { randomUUID } from 'node:crypto';
import type {
  ExecuteSlottingRecommendationInput,
  ListSlottingRecommendationsQuery,
  ReviewSlottingRecommendationInput,
  SlottingAbcClass,
  SlottingAnalysisRun,
  SlottingReasonCode,
  SlottingRecommendation,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh07Service } from '../wh07/wh07.service.js';
import { RoutingService } from '../routing/routing.service.js';
import {
  mapSlottingRecommendation,
  mapSlottingRun,
  SlottingRepository,
  type SlottingRunRow,
} from './slotting.repository.js';

function resolveEffectiveWarehouseIds(
  principal: RequestPrincipal,
  requestedWarehouseId?: string,
): string[] | null {
  if (requestedWarehouseId) {
    assertWarehouseScope(principal, requestedWarehouseId);
    return [requestedWarehouseId];
  }
  return principal.hasGlobalWarehouseAccess ? null : principal.warehouseIds;
}

interface CandidateLocationRow {
  id: string;
  location_code: string;
  location_type: string;
  is_picking_eligible: boolean;
  is_putaway_eligible: boolean;
  max_units: number | null;
  max_weight: string | null;
  client_allocation_override: string;
  override_client_id: string | null;
  env_type: string;
  hazard_class: string;
  current_units: string;
}

interface BalanceAnalyzeRow {
  balance_id: string;
  client_id: string;
  product_id: string;
  sku_code: string;
  product_name: string;
  prod_env: string;
  prod_hazard: string;
  prod_weight_kg: string | null;
  location_id: string;
  location_code: string;
  location_type: string;
  is_picking_eligible: boolean;
  max_units: number | null;
  max_weight: string | null;
  loc_env: string;
  loc_hazard: string;
  stock_state: string;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: string | Date | null;
  available_qty: string;
}

function isZoneCompatible(
  prodEnv: string,
  prodHazard: string,
  locEnv: string,
  locHazard: string,
): boolean {
  return prodEnv === locEnv && prodHazard === locHazard;
}

export class SlottingService {
  private readonly repo = new SlottingRepository();
  private readonly wh07Service: Wh07Service | null;
  private readonly routingService: RoutingService | null;

  constructor(private readonly pool: DbPool | null) {
    this.wh07Service = pool ? new Wh07Service(pool) : null;
    this.routingService = pool ? new RoutingService(pool) : null;
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  public async getSummary(principal: RequestPrincipal, warehouseId?: string) {
    const pool = this.requirePool();
    const warehouseIds = resolveEffectiveWarehouseIds(principal, warehouseId);
    return this.repo.getSummary(pool, warehouseIds);
  }

  public async listRuns(principal: RequestPrincipal, warehouseId?: string) {
    const pool = this.requirePool();
    const warehouseIds = resolveEffectiveWarehouseIds(principal, warehouseId);
    return this.repo.listRuns(pool, warehouseIds);
  }

  public async listRecommendations(
    principal: RequestPrincipal,
    query: ListSlottingRecommendationsQuery,
  ) {
    const pool = this.requirePool();
    const warehouseIds = resolveEffectiveWarehouseIds(principal, query.warehouseId);
    return this.repo.listRecommendations(pool, warehouseIds, {
      ...(query.status ? { status: query.status } : {}),
      ...(query.reasonCode ? { reasonCode: query.reasonCode } : {}),
      ...(query.abcClass ? { abcClass: query.abcClass } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async getRecommendation(
    principal: RequestPrincipal,
    id: string,
  ): Promise<SlottingRecommendation> {
    const pool = this.requirePool();
    const row = await this.repo.findRecommendationById(pool, id);
    if (!row) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Slotting recommendation not found.',
      });
    }
    assertWarehouseScope(principal, row.warehouse_id);
    return mapSlottingRecommendation(row);
  }

  public async runAnalysis(
    principal: RequestPrincipal,
    warehouseId: string,
    actor: AuditActorContext,
  ): Promise<{ run: SlottingAnalysisRun; recommendations: SlottingRecommendation[] }> {
    const pool = this.requirePool();
    assertWarehouseScope(principal, warehouseId);

    // 1. Query 30-day pick frequency per product from WH-06 inventory_ledger_entries
    const pickRes = await pool.query<{ product_id: string; pick_cnt: string }>(
      `SELECT product_id, COUNT(*)::text AS pick_cnt
       FROM inventory_ledger_entries
       WHERE warehouse_id = $1
         AND movement_type = 'pick_out'
         AND created_at >= CURRENT_TIMESTAMP - INTERVAL '30 days'
       GROUP BY product_id`,
      [warehouseId],
    );
    const pickCounts = new Map<string, number>();
    for (const r of pickRes.rows) {
      pickCounts.set(r.product_id, Number(r.pick_cnt));
    }

    // 2. Query active storable locations with current total units
    const locRes = await pool.query<CandidateLocationRow>(
      `SELECT l.id, l.location_code, l.location_type, l.is_picking_eligible,
              l.is_putaway_eligible, l.max_units, l.max_weight::text,
              l.client_allocation_override, l.override_client_id,
              z.environment_type AS env_type, z.hazard_class,
              COALESCE((
                SELECT SUM(ib.on_hand_qty_base)::text
                FROM inventory_balances ib
                WHERE ib.location_id = l.id AND ib.on_hand_qty_base > 0
              ), '0') AS current_units
       FROM locations l
       JOIN zones z ON z.id = l.zone_id
       WHERE l.warehouse_id = $1
         AND l.status = 'active'
         AND l.is_leaf_storable = true
         AND l.is_putaway_eligible = true
       ORDER BY l.location_code ASC`,
      [warehouseId],
    );
    const candidateLocs = locRes.rows.map((l) => ({
      ...l,
      unitsUsed: Number(l.current_units),
    }));

    // 3. Query current available inventory balances to evaluate
    const balRes = await pool.query<BalanceAnalyzeRow>(
      `SELECT ib.id AS balance_id, ib.client_id, ib.product_id,
              p.sku_code, p.name AS product_name,
              p.environment_type AS prod_env, p.hazard_class AS prod_hazard,
              p.weight_kg::text AS prod_weight_kg,
              ib.location_id, l.location_code, l.location_type,
              l.is_picking_eligible, l.max_units, l.max_weight::text,
              z.environment_type AS loc_env, z.hazard_class AS loc_hazard,
              ib.stock_state, ib.batch_number, ib.serial_number, ib.expiry_date,
              (ib.on_hand_qty_base - ib.reserved_qty_base)::text AS available_qty
       FROM inventory_balances ib
       JOIN products p ON p.id = ib.product_id
       JOIN locations l ON l.id = ib.location_id
       JOIN zones z ON z.id = l.zone_id
       WHERE ib.warehouse_id = $1
         AND ib.stock_state = 'available'
         AND (ib.on_hand_qty_base - ib.reserved_qty_base) > 0
         AND l.status = 'active'`,
      [warehouseId],
    );

    const skuSet = new Set(balRes.rows.map((b) => b.product_id));
    const runId = randomUUID();
    const runNumber = `SLT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${runId.slice(0, 6).toUpperCase()}`;

    let overCapCount = 0;
    let incompCount = 0;
    let velCount = 0;
    let consolCount = 0;
    const createdRecIds: string[] = [];

    await withTransaction(pool, async (tx) => {
      await tx.query(
        `INSERT INTO slotting_analysis_runs (
           id, run_number, warehouse_id, status, skus_analyzed, locations_analyzed, run_by
         ) VALUES ($1, $2, $3, 'completed', $4, $5, $6)`,
        [runId, runNumber, warehouseId, skuSet.size, candidateLocs.length, principal.userId],
      );

      for (const b of balRes.rows) {
        const availQty = Number(b.available_qty);
        if (availQty <= 0) continue;

        const picks = pickCounts.get(b.product_id) ?? 0;
        const abcClass: SlottingAbcClass = picks >= 5 ? 'A' : picks >= 2 ? 'B' : 'C';

        let reasonCode: SlottingReasonCode | null = null;
        let priority: 'high' | 'medium' | 'low' = 'medium';
        let explanation = '';
        let expectedBenefit = '';
        let qtyToMove = availQty;
        let requirePickingEligible = abcClass === 'A';

        const compatible = isZoneCompatible(
          b.prod_env,
          b.prod_hazard,
          b.loc_env,
          b.loc_hazard,
        );

        if (!compatible) {
          reasonCode = 'zone_mismatch';
          priority = 'high';
          explanation = `SKU ${b.sku_code} (${b.prod_env}/${b.prod_hazard}) is stored in incompatible location ${b.location_code} (${b.loc_env}/${b.loc_hazard}).`;
          expectedBenefit = `Resolves storage compatibility violation by moving ${availQty} units to a ${b.prod_env}/${b.prod_hazard} location.`;
        } else if (b.max_units !== null && availQty > b.max_units) {
          reasonCode = 'over_capacity';
          priority = 'high';
          qtyToMove = Math.max(1, availQty - b.max_units);
          explanation = `Location ${b.location_code} holds ${availQty} available units, exceeding max_units (${b.max_units}).`;
          expectedBenefit = `Relocates ${qtyToMove} excess units to restore ${b.location_code} within unit capacity.`;
        } else if (abcClass === 'A' && !b.is_picking_eligible) {
          reasonCode = 'velocity_mismatch';
          priority = 'high';
          requirePickingEligible = true;
          explanation = `Class A fast-mover ${b.sku_code} (${picks} picks in 30d) is in non-picking location ${b.location_code}.`;
          expectedBenefit = `Moves Class A SKU into a picking-eligible forward location to reduce picker travel.`;
        }

        if (!reasonCode) continue;

        // Find best compatible destination location with available capacity
        const dest = candidateLocs.find((loc) => {
          if (loc.id === b.location_id) return false;
          if (requirePickingEligible && !loc.is_picking_eligible) return false;
          if (!isZoneCompatible(b.prod_env, b.prod_hazard, loc.env_type, loc.hazard_class)) {
            return false;
          }
          if (
            loc.client_allocation_override === 'dedicated' &&
            loc.override_client_id !== b.client_id
          ) {
            return false;
          }
          if (loc.max_units !== null && loc.unitsUsed + qtyToMove > loc.max_units) {
            return false;
          }
          return true;
        });

        if (!dest) continue;

        // Check if active recommendation already exists for this tuple
        const dupCheck = await tx.query<{ id: string }>(
          `SELECT id FROM slotting_recommendations
           WHERE warehouse_id = $1 AND product_id = $2
             AND from_location_id = $3 AND to_location_id = $4
             AND status IN ('draft', 'approved')
           LIMIT 1`,
          [warehouseId, b.product_id, b.location_id, dest.id],
        );
        if (dupCheck.rows.length > 0) continue;

        const recId = randomUUID();
        const recNum = `REC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${recId.slice(0, 6).toUpperCase()}`;

        const curDist = this.routingService
          ? await this.routingService.computeLocationRoundTripDistance(warehouseId, b.location_id)
          : null;
        const propDist = this.routingService
          ? await this.routingService.computeLocationRoundTripDistance(warehouseId, dest.id)
          : null;
        const distRed =
          curDist !== null && propDist !== null
            ? Math.round((curDist - propDist) * 1000) / 1000
            : null;

        await tx.query(
          `INSERT INTO slotting_recommendations (
             id, recommendation_number, run_id, warehouse_id, client_id, product_id,
             from_location_id, to_location_id, stock_state, batch_number, serial_number,
             expiry_date, recommended_qty_base, reason_code, abc_class, pick_count_30d,
             priority, explanation, expected_benefit, status,
             current_distance_m, proposed_distance_m, distance_reduction_m
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11,
             $12::date, $13, $14, $15, $16,
             $17, $18, $19, 'draft',
             $20, $21, $22
           )`,
          [
            recId,
            recNum,
            runId,
            warehouseId,
            b.client_id,
            b.product_id,
            b.location_id,
            dest.id,
            b.stock_state,
            b.batch_number,
            b.serial_number,
            b.expiry_date ? (b.expiry_date instanceof Date ? b.expiry_date.toISOString().slice(0, 10) : String(b.expiry_date).slice(0, 10)) : null,
            qtyToMove,
            reasonCode,
            abcClass,
            picks,
            priority,
            explanation,
            expectedBenefit,
            curDist,
            propDist,
            distRed,
          ],
        );

        dest.unitsUsed += qtyToMove;
        createdRecIds.push(recId);
        if (reasonCode === 'zone_mismatch') incompCount += 1;
        else if (reasonCode === 'over_capacity') overCapCount += 1;
        else if (reasonCode === 'velocity_mismatch') velCount += 1;
        else consolCount += 1;
      }

      await tx.query(
        `UPDATE slotting_analysis_runs
         SET recommendations_generated = $2,
             over_capacity_count = $3,
             incompatible_count = $4,
             velocity_mismatch_count = $5,
             consolidation_count = $6
         WHERE id = $1`,
        [runId, createdRecIds.length, overCapCount, incompCount, velCount, consolCount],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
         VALUES ($1, 'slotting_run', $2, $3, 'slotting_analysis_executed', $4, $5, 'slotting', $6, $7::jsonb)`,
        [
          randomUUID(),
          runId,
          warehouseId,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify({ runNumber, recommendationsGenerated: createdRecIds.length }),
        ],
      );
    });

    const runRes = await pool.query<SlottingRunRow>(
      `SELECT sar.*, w.code AS warehouse_code
       FROM slotting_analysis_runs sar
       JOIN warehouses w ON w.id = sar.warehouse_id
       WHERE sar.id = $1`,
      [runId],
    );
    const recs: SlottingRecommendation[] = [];
    for (const id of createdRecIds) {
      const r = await this.repo.findRecommendationById(pool, id);
      if (r) recs.push(mapSlottingRecommendation(r));
    }

    return {
      run: mapSlottingRun(runRes.rows[0]!),
      recommendations: recs,
    };
  }

  public async approveRecommendation(
    principal: RequestPrincipal,
    id: string,
    input: ReviewSlottingRecommendationInput,
    actor: AuditActorContext,
  ): Promise<SlottingRecommendation> {
    const pool = this.requirePool();
    const row = await this.repo.findRecommendationById(pool, id);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Recommendation not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);
    if (row.version !== input.version) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Version conflict.' });
    }
    if (row.status !== 'draft') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Only 'draft' recommendations can be approved (current: '${row.status}').`,
      });
    }

    await pool.query(
      `UPDATE slotting_recommendations
       SET status = 'approved',
           reviewed_by = $2,
           reviewed_at = CURRENT_TIMESTAMP,
           review_notes = $3,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, principal.userId, input.notes ?? null],
    );

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'slotting_recommendation', $2, $3, 'slotting_approved', $4, $5, 'slotting', $6, $7::jsonb)`,
      [
        randomUUID(),
        id,
        row.warehouse_id,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({ notes: input.notes ?? null }),
      ],
    );

    return mapSlottingRecommendation((await this.repo.findRecommendationById(pool, id))!);
  }

  public async rejectRecommendation(
    principal: RequestPrincipal,
    id: string,
    input: ReviewSlottingRecommendationInput,
    actor: AuditActorContext,
  ): Promise<SlottingRecommendation> {
    const pool = this.requirePool();
    const row = await this.repo.findRecommendationById(pool, id);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Recommendation not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);
    if (row.version !== input.version) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Version conflict.' });
    }
    if (row.status !== 'draft' && row.status !== 'approved') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot reject recommendation in status '${row.status}'.`,
      });
    }

    await pool.query(
      `UPDATE slotting_recommendations
       SET status = 'rejected',
           reviewed_by = $2,
           reviewed_at = CURRENT_TIMESTAMP,
           review_notes = $3,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, principal.userId, input.notes ?? null],
    );

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'slotting_recommendation', $2, $3, 'slotting_rejected', $4, $5, 'slotting', $6, $7::jsonb)`,
      [
        randomUUID(),
        id,
        row.warehouse_id,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({ notes: input.notes ?? null }),
      ],
    );

    return mapSlottingRecommendation((await this.repo.findRecommendationById(pool, id))!);
  }

  public async executeRecommendation(
    principal: RequestPrincipal,
    id: string,
    input: ExecuteSlottingRecommendationInput,
    actor: AuditActorContext,
  ): Promise<SlottingRecommendation> {
    const pool = this.requirePool();
    const row = await this.repo.findRecommendationById(pool, id);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Recommendation not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);

    if (row.status === 'executed') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Recommendation has already been executed.',
      });
    }
    if (row.status !== 'approved') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Recommendation must be 'approved' before execution (current: '${row.status}').`,
      });
    }
    if (row.version !== input.version) {
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Version conflict.' });
    }

    // Stale revalidation: verify available balance at source & active compatible destination
    const qtyNeeded = Number(row.recommended_qty_base);
    const balRes = await pool.query<{ avail: string }>(
      `SELECT COALESCE(SUM(on_hand_qty_base - reserved_qty_base), 0)::text AS avail
       FROM inventory_balances
       WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3
         AND location_id = $4 AND stock_state = $5`,
      [row.warehouse_id, row.client_id, row.product_id, row.from_location_id, row.stock_state],
    );
    const currentAvail = Number(balRes.rows[0]?.avail ?? 0);

    const destRes = await pool.query<{
      status: string;
      is_putaway_eligible: boolean;
      max_units: number | null;
      current_units: string;
    }>(
      `SELECT l.status, l.is_putaway_eligible, l.max_units,
              COALESCE((
                SELECT SUM(ib.on_hand_qty_base)::text
                FROM inventory_balances ib WHERE ib.location_id = l.id AND ib.on_hand_qty_base > 0
              ), '0') AS current_units
       FROM locations l WHERE l.id = $1`,
      [row.to_location_id],
    );
    const dest = destRes.rows[0];

    let staleReason: string | null = null;
    if (currentAvail < qtyNeeded) {
      staleReason = `Insufficient available stock at ${row.from_location_code} (available: ${currentAvail}, required: ${qtyNeeded}).`;
    } else if (!dest || dest.status !== 'active' || !dest.is_putaway_eligible) {
      staleReason = `Destination location ${row.to_location_code} is no longer active or putaway-eligible.`;
    } else if (dest.max_units !== null && Number(dest.current_units) + qtyNeeded > dest.max_units) {
      staleReason = `Destination location ${row.to_location_code} no longer has unit capacity (${dest.current_units}/${dest.max_units}).`;
    }

    if (staleReason) {
      await pool.query(
        `UPDATE slotting_recommendations
         SET status = 'stale',
             failure_reason = $2,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [id, staleReason],
      );
      throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Stale recommendation: ${staleReason}` });
    }

    // Authoritative WH-07 execution (posts WH-06 internal_transfer_out + internal_transfer_in)
    try {
      const exec = await this.wh07Service!.executeAdHocTransfer(
        {
          warehouseId: row.warehouse_id,
          clientId: row.client_id,
          productId: row.product_id,
          fromLocationId: row.from_location_id,
          toLocationId: row.to_location_id,
          stockState: row.stock_state as 'available',
          batchNumber: row.batch_number,
          serialNumber: row.serial_number,
          expiryDate: row.expiry_date
            ? (row.expiry_date instanceof Date ? row.expiry_date.toISOString().slice(0, 10) : String(row.expiry_date).slice(0, 10))
            : null,
          qty: qtyNeeded,
          reasonCode: 'reslotting',
          reasonNotes: `Dynamic Slotting ${row.recommendation_number}: ${row.reason_code}`,
          confirmAdvisoryCapacity: true,
          idempotencyKey: `slot-exec-${row.id}-${input.idempotencyKey}`,
        },
        principal,
        actor,
      );

      await pool.query(
        `UPDATE slotting_recommendations
         SET status = 'executed',
             executed_by = $2,
             executed_at = CURRENT_TIMESTAMP,
             movement_execution_id = $3,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [id, principal.userId, exec.id],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WH-07 movement execution failed';
      await pool.query(
        `UPDATE slotting_recommendations
         SET status = 'failed',
             failure_reason = $2,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [id, msg.slice(0, 500)],
      );
      throw err;
    }

    return mapSlottingRecommendation((await this.repo.findRecommendationById(pool, id))!);
  }
}
