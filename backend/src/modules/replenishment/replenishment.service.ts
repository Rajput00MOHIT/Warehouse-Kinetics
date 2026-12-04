import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh07Service } from '../wh07/wh07.service.js';
import { RoutingService } from '../routing/routing.service.js';
import {
  type AssignReplenishmentRequest,
  type CancelReplenishmentRequest,
  type CreateReplenishmentPolicyRequest,
  type EvaluateReplenishmentRequest,
  type EvaluateReplenishmentResponse,
  type ExecuteReplenishmentRequest,
  type ReplenishmentPolicy,
  type ReplenishmentPriority,
  type ReplenishmentRecommendation,
  type ReplenishmentSummary,
  type UpdateReplenishmentPolicyRequest,
  type WaveReplenishmentCheck,
  type WaveReplenishmentShortfall,
} from '@ops/contracts';
import { ReplenishmentRepository } from './replenishment.repository.js';

interface CandidateSourceRow {
  location_id: string;
  location_code: string;
  available_qty_base: string;
  batch_number: string | null;
  expiry_date: Date | null;
  first_received_at: Date;
}

export class ReplenishmentService {
  private readonly repo = new ReplenishmentRepository();
  private readonly wh07Service: Wh07Service;
  private readonly routingService: RoutingService;

  constructor(private readonly pool: DbPool | null) {
    this.wh07Service = new Wh07Service(pool);
    this.routingService = new RoutingService(pool);
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is not configured.',
      });
    }
    return this.pool;
  }

  public async listPolicies(
    principal: RequestPrincipal,
    warehouseId?: string,
    activeOnly?: boolean,
  ): Promise<ReplenishmentPolicy[]> {
    const pool = this.requirePool();
    const scopedWarehouseId =
      warehouseId ?? (principal.warehouseIds.length === 1 ? principal.warehouseIds[0] : undefined);
    if (scopedWarehouseId) {
      assertWarehouseScope(principal, scopedWarehouseId);
    }
    return this.repo.listPolicies(pool, scopedWarehouseId, activeOnly);
  }

  public async createPolicy(
    principal: RequestPrincipal,
    input: CreateReplenishmentPolicyRequest,
    actor: AuditActorContext,
  ): Promise<ReplenishmentPolicy> {
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    if (input.maxQtyBase < input.minQtyBase) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'maxQtyBase must be greater than or equal to minQtyBase.',
      });
    }

    const locRes = await pool.query<{
      id: string;
      warehouse_id: string;
      status: string;
      is_leaf_storable: boolean;
      is_picking_eligible: boolean;
    }>(
      `SELECT id, warehouse_id, status, is_leaf_storable, is_picking_eligible
       FROM locations WHERE id = $1`,
      [input.pickLocationId],
    );
    const loc = locRes.rows[0];
    if (!loc || loc.warehouse_id !== input.warehouseId) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Pick location not found in the specified warehouse.',
      });
    }
    if (loc.status !== 'active' || !loc.is_leaf_storable || !loc.is_picking_eligible) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Pick location must be active, leaf-storable, and picking-eligible.',
      });
    }

    const prodRes = await pool.query<{ id: string; client_id: string }>(
      `SELECT id, client_id FROM products WHERE id = $1`,
      [input.productId],
    );
    const prod = prodRes.rows[0];
    if (!prod || prod.client_id !== input.clientId) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Product not found for the specified client.',
      });
    }

    const id = randomUUID();
    try {
      await pool.query(
        `INSERT INTO replenishment_policies (
           id, warehouse_id, client_id, product_id, pick_location_id,
           policy_type, min_qty_base, max_qty_base, fixed_qty_base, lead_time_hours,
           is_active, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          id,
          input.warehouseId,
          input.clientId,
          input.productId,
          input.pickLocationId,
          input.policyType,
          input.minQtyBase,
          input.maxQtyBase,
          input.fixedQtyBase ?? null,
          input.leadTimeHours,
          input.isActive,
          principal.userId,
        ],
      );
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'A replenishment policy of this type already exists for this product and pick location.',
        });
      }
      throw err;
    }

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'replenishment_policy', $2, $3, 'replenishment_policy_created', $4, $5, 'replenishment', $6, $7::jsonb)`,
      [
        randomUUID(),
        id,
        input.warehouseId,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify(input),
      ],
    );

    return (await this.repo.findPolicyById(pool, id))!;
  }

  public async updatePolicy(
    principal: RequestPrincipal,
    policyId: string,
    input: UpdateReplenishmentPolicyRequest,
    actor: AuditActorContext,
  ): Promise<ReplenishmentPolicy> {
    const pool = this.requirePool();
    const existing = await this.repo.findPolicyById(pool, policyId);
    if (!existing) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Replenishment policy not found.',
      });
    }
    assertWarehouseScope(principal, existing.warehouseId);

    const nextMin = input.minQtyBase ?? existing.minQtyBase;
    const nextMax = input.maxQtyBase ?? existing.maxQtyBase;
    if (nextMax < nextMin) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'maxQtyBase must be greater than or equal to minQtyBase.',
      });
    }

    await pool.query(
      `UPDATE replenishment_policies
       SET min_qty_base = $2,
           max_qty_base = $3,
           fixed_qty_base = $4,
           lead_time_hours = $5,
           is_active = $6,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        policyId,
        nextMin,
        nextMax,
        input.fixedQtyBase !== undefined ? input.fixedQtyBase : existing.fixedQtyBase,
        input.leadTimeHours ?? existing.leadTimeHours,
        input.isActive ?? existing.isActive,
      ],
    );

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'replenishment_policy', $2, $3, 'replenishment_policy_updated', $4, $5, 'replenishment', $6, $7::jsonb)`,
      [
        randomUUID(),
        policyId,
        existing.warehouseId,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify(input),
      ],
    );

    return (await this.repo.findPolicyById(pool, policyId))!;
  }

  public async getSummary(
    principal: RequestPrincipal,
    warehouseId: string,
  ): Promise<ReplenishmentSummary> {
    assertWarehouseScope(principal, warehouseId);
    const pool = this.requirePool();
    return this.repo.getSummary(pool, warehouseId);
  }

  public async listRecommendations(
    principal: RequestPrincipal,
    filters: {
      warehouseId?: string | undefined;
      status?: string | undefined;
      waveId?: string | undefined;
    },
  ): Promise<ReplenishmentRecommendation[]> {
    const pool = this.requirePool();
    const scopedWarehouseId =
      filters.warehouseId ??
      (principal.warehouseIds.length === 1 ? principal.warehouseIds[0] : undefined);
    if (scopedWarehouseId) {
      assertWarehouseScope(principal, scopedWarehouseId);
    }
    return this.repo.listRecommendations(pool, {
      warehouseId: scopedWarehouseId,
      status: filters.status,
      waveId: filters.waveId,
    });
  }

  /**
   * Selects the best eligible reserve source location for a product & destination bin:
   * checks available qty > 0, environment/hazard/client compatibility, FEFO/FIFO order,
   * and shortest pathway distance via WMS-ROUTE01 when spatial layout exists.
   */
  private async selectBestSourceLocation(
    pool: DbPool,
    params: {
      warehouseId: string;
      clientId: string;
      productId: string;
      destinationLocationId: string;
    },
  ): Promise<{
    locationId: string | null;
    batchNumber: string | null;
    expiryDate: string | null;
    distanceM: number | null;
    availableQtyBase: number;
  }> {
    const prodRes = await pool.query<{
      environment_type: string;
      hazard_class: string;
      picking_rule: string;
    }>(`SELECT environment_type, hazard_class, picking_rule FROM products WHERE id = $1`, [
      params.productId,
    ]);
    const prod = prodRes.rows[0];
    if (!prod) {
      return { locationId: null, batchNumber: null, expiryDate: null, distanceM: null, availableQtyBase: 0 };
    }

    const candidatesRes = await pool.query<CandidateSourceRow>(
      `SELECT ib.location_id,
              l.location_code,
              SUM(GREATEST(0, ib.on_hand_qty_base - ib.reserved_qty_base))::text AS available_qty_base,
              MIN(ib.batch_number) AS batch_number,
              MIN(ib.expiry_date) AS expiry_date,
              MIN(ib.first_received_at) AS first_received_at
       FROM inventory_balances ib
       JOIN locations l ON l.id = ib.location_id
       JOIN zones z ON z.id = l.zone_id
       WHERE ib.warehouse_id = $1
         AND ib.client_id = $2
         AND ib.product_id = $3
         AND ib.location_id <> $4
         AND ib.stock_state = 'available'
         AND (ib.on_hand_qty_base - ib.reserved_qty_base) > 0
         AND l.status = 'active'
         AND l.is_leaf_storable = true
         AND z.status = 'active'
         AND z.environment_type = $5
         AND z.hazard_class = $6
         AND (
           COALESCE(NULLIF(l.client_allocation_override, 'inherit'), z.client_allocation_mode) <> 'dedicated'
           OR COALESCE(l.override_client_id, z.default_client_id) = $2
         )
       GROUP BY ib.location_id, l.location_code
       ORDER BY
         CASE WHEN LOWER($7) = 'fefo' THEN MIN(ib.expiry_date) END ASC NULLS LAST,
         MIN(ib.first_received_at) ASC,
         SUM(ib.on_hand_qty_base - ib.reserved_qty_base) DESC,
         l.location_code ASC`,
      [
        params.warehouseId,
        params.clientId,
        params.productId,
        params.destinationLocationId,
        prod.environment_type,
        prod.hazard_class,
        prod.picking_rule,
      ],
    );

    if (candidatesRes.rows.length === 0) {
      return { locationId: null, batchNumber: null, expiryDate: null, distanceM: null, availableQtyBase: 0 };
    }

    let best = candidatesRes.rows[0]!;
    let bestDistance: number | null = null;

    // Evaluate spatial travel distance via WMS-ROUTE01 when pathway graph is configured
    for (const candidate of candidatesRes.rows) {
      try {
        const route = await this.routingService.computeRouteForWarehouseLocations(
          params.warehouseId,
          [candidate.location_id, params.destinationLocationId],
        );
        if (route.routeMode === 'spatial_optimized' && route.totalDistanceM !== null) {
          if (bestDistance === null || route.totalDistanceM < bestDistance) {
            best = candidate;
            bestDistance = route.totalDistanceM;
          }
        }
      } catch {
        // Fallback gracefully to FEFO/FIFO order if spatial graph is absent
      }
    }

    return {
      locationId: best.location_id,
      batchNumber: best.batch_number,
      expiryDate: best.expiry_date ? best.expiry_date.toISOString().slice(0, 10) : null,
      distanceM: bestDistance,
      availableQtyBase: Number(best.available_qty_base),
    };
  }

  public async evaluateReplenishment(
    principal: RequestPrincipal,
    input: EvaluateReplenishmentRequest,
    actor: AuditActorContext,
  ): Promise<EvaluateReplenishmentResponse> {
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();

    const policies = await this.repo.listPolicies(pool, input.warehouseId, true);
    const filteredPolicies = input.clientId
      ? policies.filter((p) => p.clientId === input.clientId)
      : policies;

    const createdRecommendations: ReplenishmentRecommendation[] = [];
    let skippedExistingCount = 0;

    for (const policy of filteredPolicies) {
      const openRecRes = await pool.query<{ id: string; remaining_qty_base: string }>(
        `SELECT id, remaining_qty_base::text
         FROM replenishment_recommendations
         WHERE warehouse_id = $1
           AND client_id = $2
           AND product_id = $3
           AND destination_location_id = $4
           AND status IN ('suggested', 'planned', 'assigned', 'in_progress', 'partially_completed')`,
        [policy.warehouseId, policy.clientId, policy.productId, policy.pickLocationId],
      );

      if (openRecRes.rows.length > 0) {
        skippedExistingCount += 1;
        continue;
      }

      const balRes = await pool.query<{
        on_hand: string;
        reserved: string;
      }>(
        `SELECT COALESCE(SUM(on_hand_qty_base), 0)::text AS on_hand,
                COALESCE(SUM(reserved_qty_base), 0)::text AS reserved
         FROM inventory_balances
         WHERE warehouse_id = $1
           AND client_id = $2
           AND product_id = $3
           AND location_id = $4
           AND stock_state = 'available'`,
        [policy.warehouseId, policy.clientId, policy.productId, policy.pickLocationId],
      );
      const currentPickQty = Number(balRes.rows[0]?.on_hand ?? 0);
      const reservedPickQty = Number(balRes.rows[0]?.reserved ?? 0);
      const availablePickQty = Math.max(0, currentPickQty - reservedPickQty);

      const demandRes = await pool.query<{ demand: string }>(
        `SELECT COALESCE(SUM(GREATEST(0, ool.ordered_base_qty - ool.allocated_base_qty)), 0)::text AS demand
         FROM outbound_order_lines ool
         JOIN outbound_orders oo ON oo.id = ool.order_id
         WHERE ool.warehouse_id = $1
           AND ool.client_id = $2
           AND ool.product_id = $3
           AND oo.status IN ('draft', 'submitted', 'allocated', 'partially_allocated')`,
        [policy.warehouseId, policy.clientId, policy.productId],
      );
      const outstandingDemandQty = Number(demandRes.rows[0]?.demand ?? 0);

      const velRes = await pool.query<{ pick_cnt: string; pick_qty: string }>(
        `SELECT COUNT(*)::text AS pick_cnt,
                COALESCE(SUM(ABS(qty_delta_base)), 0)::text AS pick_qty
         FROM inventory_ledger_entries
         WHERE warehouse_id = $1
           AND client_id = $2
           AND product_id = $3
           AND movement_type = 'pick_out'
           AND created_at >= CURRENT_TIMESTAMP - INTERVAL '30 days'`,
        [policy.warehouseId, policy.clientId, policy.productId],
      );
      const pickCount30d = Number(velRes.rows[0]?.pick_cnt ?? 0);
      const pickQty30d = Number(velRes.rows[0]?.pick_qty ?? 0);
      const abcClass =
        pickCount30d >= 20 || pickQty30d >= 200
          ? 'A'
          : pickCount30d >= 5 || pickQty30d >= 50
            ? 'B'
            : 'C';

      let rawNeeded = 0;
      if (policy.policyType === 'fixed_qty') {
        if (availablePickQty <= policy.minQtyBase) {
          rawNeeded = policy.fixedQtyBase ?? Math.max(0, policy.maxQtyBase - availablePickQty);
        }
      } else if (policy.policyType === 'demand_triggered' || policy.policyType === 'wave_triggered') {
        if (outstandingDemandQty > availablePickQty) {
          rawNeeded = Math.max(
            outstandingDemandQty - availablePickQty,
            policy.maxQtyBase - availablePickQty,
          );
        }
      } else {
        // min_max, priority, emergency
        const demandShortfall = Math.max(0, outstandingDemandQty - availablePickQty);
        if (availablePickQty <= policy.minQtyBase || demandShortfall > 0) {
          rawNeeded = Math.max(0, policy.maxQtyBase - availablePickQty) + demandShortfall;
        }
      }

      if (rawNeeded <= 0) {
        continue;
      }

      // Enforce destination bin max_units capacity if configured
      const destCapRes = await pool.query<{ max_units: string | null; total_on_hand: string }>(
        `SELECT l.max_units::text,
                COALESCE((SELECT SUM(on_hand_qty_base) FROM inventory_balances WHERE location_id = l.id), 0)::text AS total_on_hand
         FROM locations l WHERE l.id = $1`,
        [policy.pickLocationId],
      );
      const maxUnits =
        destCapRes.rows[0]?.max_units !== null && destCapRes.rows[0]?.max_units !== undefined
          ? Number(destCapRes.rows[0].max_units)
          : null;
      const totalAtDest = Number(destCapRes.rows[0]?.total_on_hand ?? 0);
      const capacityRemaining = maxUnits !== null ? Math.max(0, maxUnits - totalAtDest) : rawNeeded;
      const recommendedQty = Math.min(rawNeeded, capacityRemaining);

      if (recommendedQty <= 0) {
        continue;
      }

      const source = await this.selectBestSourceLocation(pool, {
        warehouseId: policy.warehouseId,
        clientId: policy.clientId,
        productId: policy.productId,
        destinationLocationId: policy.pickLocationId,
      });

      let priority: ReplenishmentPriority = 'normal';
      if (policy.policyType === 'emergency' || (availablePickQty === 0 && outstandingDemandQty > 0)) {
        priority = 'emergency';
      } else if (
        policy.policyType === 'wave_triggered' ||
        Boolean(input.waveId && outstandingDemandQty > availablePickQty) ||
        outstandingDemandQty > availablePickQty ||
        (abcClass === 'A' && availablePickQty <= policy.minQtyBase * 0.5)
      ) {
        priority = 'urgent';
      } else if (policy.policyType === 'priority' || availablePickQty === 0) {
        priority = 'high';
      }

      const recId = randomUUID();
      const recNumber = `RPL-${Date.now().toString(36).toUpperCase()}-${recId.slice(0, 4).toUpperCase()}`;
      const status = input.autoPlan ? 'planned' : 'suggested';
      const explanation =
        `Policy ${policy.policyType}: available=${availablePickQty}, min=${policy.minQtyBase}, max=${policy.maxQtyBase}, ` +
        `demand=${outstandingDemandQty}, 30d_picks=${pickCount30d} (ABC=${abcClass}). Recommended=${recommendedQty}` +
        (source.locationId
          ? ` from source=${source.locationId}${source.distanceM !== null ? ` (${source.distanceM}m)` : ''}.`
          : ' (no eligible reserve source stock found).');

      await pool.query(
        `INSERT INTO replenishment_recommendations (
           id, recommendation_number, warehouse_id, client_id, product_id, policy_id,
           destination_location_id, suggested_source_location_id, stock_state,
           batch_number, expiry_date, current_pick_qty_base, reserved_pick_qty_base,
           outstanding_demand_qty_base, pick_count_30d, abc_class,
           recommended_qty_base, moved_qty_base, remaining_qty_base,
           priority, status, source_distance_m, calculation_summary, explanation, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, 'available',
           $9, $10, $11, $12,
           $13, $14, $15,
           $16, 0, $16,
           $17, $18, $19, $20::jsonb, $21, $22
         )`,
        [
          recId,
          recNumber,
          policy.warehouseId,
          policy.clientId,
          policy.productId,
          policy.id,
          policy.pickLocationId,
          source.locationId,
          source.batchNumber,
          source.expiryDate,
          currentPickQty,
          reservedPickQty,
          outstandingDemandQty,
          pickCount30d,
          abcClass,
          recommendedQty,
          priority,
          status,
          source.distanceM,
          JSON.stringify({
            policyType: policy.policyType,
            minQtyBase: policy.minQtyBase,
            maxQtyBase: policy.maxQtyBase,
            availablePickQty,
            outstandingDemandQty,
            pickCount30d,
            pickQty30d,
            abcClass,
            capacityRemaining,
            sourceAvailableQty: source.availableQtyBase,
          }),
          explanation,
          principal.userId,
        ],
      );

      const created = await this.repo.findRecommendationById(pool, recId);
      if (created) createdRecommendations.push(created);
    }

    let evaluatedWaveLines = 0;
    if (input.waveId) {
      const waveCheck = await this.checkWaveReplenishment(principal, input.waveId);
      evaluatedWaveLines = waveCheck.shortfalls.length;
      for (const sf of waveCheck.shortfalls) {
        const openRes = await pool.query<{ id: string }>(
          `SELECT id FROM replenishment_recommendations
           WHERE warehouse_id = $1 AND product_id = $2 AND destination_location_id = $3
             AND status IN ('suggested', 'planned', 'assigned', 'in_progress', 'partially_completed')`,
          [waveCheck.warehouseId, sf.productId, sf.locationId],
        );
        if (openRes.rows.length > 0) {
          skippedExistingCount += 1;
          continue;
        }
        const prodClientRes = await pool.query<{ client_id: string }>(
          `SELECT client_id FROM products WHERE id = $1`,
          [sf.productId],
        );
        const clientId = prodClientRes.rows[0]?.client_id;
        if (!clientId) continue;

        const source = await this.selectBestSourceLocation(pool, {
          warehouseId: waveCheck.warehouseId,
          clientId,
          productId: sf.productId,
          destinationLocationId: sf.locationId,
        });
        const recId = randomUUID();
        const recNumber = `RPL-${Date.now().toString(36).toUpperCase()}-${recId.slice(0, 4).toUpperCase()}`;
        await pool.query(
          `INSERT INTO replenishment_recommendations (
             id, recommendation_number, warehouse_id, client_id, product_id, wave_id,
             destination_location_id, suggested_source_location_id, stock_state,
             batch_number, expiry_date, current_pick_qty_base, reserved_pick_qty_base,
             outstanding_demand_qty_base, pick_count_30d, abc_class,
             recommended_qty_base, moved_qty_base, remaining_qty_base,
             priority, status, source_distance_m, calculation_summary, explanation, created_by
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, 'available',
             $9, $10, $11, 0,
             $12, 0, 'A',
             $13, 0, $13,
             'urgent', $14, $15, $16::jsonb, $17, $18
           )`,
          [
            recId,
            recNumber,
            waveCheck.warehouseId,
            clientId,
            sf.productId,
            waveCheck.waveId,
            sf.locationId,
            source.locationId,
            source.batchNumber,
            source.expiryDate,
            sf.availablePickQtyBase,
            sf.requiredQtyBase,
            sf.shortfallQtyBase,
            input.autoPlan ? 'planned' : 'suggested',
            source.distanceM,
            JSON.stringify({ waveId: waveCheck.waveId, waveNumber: waveCheck.waveNumber, shortfall: sf }),
            `Wave ${waveCheck.waveNumber} forward-pick shortfall: required=${sf.requiredQtyBase}, available=${sf.availablePickQtyBase}, shortfall=${sf.shortfallQtyBase}.`,
            principal.userId,
          ],
        );
        const created = await this.repo.findRecommendationById(pool, recId);
        if (created) createdRecommendations.push(created);
      }
    }

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'replenishment_evaluation', $2, $3, 'replenishment_evaluated', $4, $5, 'replenishment', $6, $7::jsonb)`,
      [
        randomUUID(),
        input.warehouseId,
        input.warehouseId,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({
          evaluatedPolicies: filteredPolicies.length,
          evaluatedWaveLines,
          createdCount: createdRecommendations.length,
        }),
      ],
    );

    return {
      evaluatedPolicies: filteredPolicies.length,
      evaluatedWaveLines,
      createdCount: createdRecommendations.length,
      skippedExistingCount,
      recommendations: createdRecommendations,
    };
  }

  public async planRecommendation(
    principal: RequestPrincipal,
    id: string,
    actor: AuditActorContext,
  ): Promise<ReplenishmentRecommendation> {
    const pool = this.requirePool();
    const rec = await this.repo.findRecommendationById(pool, id);
    if (!rec) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Replenishment recommendation not found.' });
    }
    assertWarehouseScope(principal, rec.warehouseId);
    if (rec.status !== 'suggested') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot plan recommendation in status '${rec.status}'.`,
      });
    }
    await pool.query(
      `UPDATE replenishment_recommendations
       SET status = 'planned', version = version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id],
    );
    await this.auditTransition(pool, rec, 'replenishment_planned', actor, {});
    return (await this.repo.findRecommendationById(pool, id))!;
  }

  public async assignRecommendation(
    principal: RequestPrincipal,
    id: string,
    input: AssignReplenishmentRequest,
    actor: AuditActorContext,
  ): Promise<ReplenishmentRecommendation> {
    const pool = this.requirePool();
    const rec = await this.repo.findRecommendationById(pool, id);
    if (!rec) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Replenishment recommendation not found.' });
    }
    assertWarehouseScope(principal, rec.warehouseId);
    if (rec.status !== 'suggested' && rec.status !== 'planned') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot assign recommendation in status '${rec.status}'.`,
      });
    }
    const assignee = input.assignedTo ?? principal.userId;
    await pool.query(
      `UPDATE replenishment_recommendations
       SET status = 'assigned', assigned_to = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, assignee],
    );
    await this.auditTransition(pool, rec, 'replenishment_assigned', actor, { assignedTo: assignee });
    return (await this.repo.findRecommendationById(pool, id))!;
  }

  public async startRecommendation(
    principal: RequestPrincipal,
    id: string,
    actor: AuditActorContext,
  ): Promise<ReplenishmentRecommendation> {
    const pool = this.requirePool();
    const rec = await this.repo.findRecommendationById(pool, id);
    if (!rec) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Replenishment recommendation not found.' });
    }
    assertWarehouseScope(principal, rec.warehouseId);
    if (rec.status !== 'assigned' && rec.status !== 'planned' && rec.status !== 'suggested') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot start recommendation in status '${rec.status}'.`,
      });
    }
    await pool.query(
      `UPDATE replenishment_recommendations
       SET status = 'in_progress',
           assigned_to = COALESCE(assigned_to, $2),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, principal.userId],
    );
    await this.auditTransition(pool, rec, 'replenishment_started', actor, {});
    return (await this.repo.findRecommendationById(pool, id))!;
  }

  public async executeRecommendation(
    principal: RequestPrincipal,
    id: string,
    input: ExecuteReplenishmentRequest,
    actor: AuditActorContext,
  ): Promise<ReplenishmentRecommendation> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const locked = await this.repo.findRecommendationByIdForUpdate(tx, id);
      if (!locked) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Replenishment recommendation not found.' });
      }
      const rec = locked.rec;
      assertWarehouseScope(principal, rec.warehouseId);

      const scopedKey = input.idempotencyKey ? `${id}:${input.idempotencyKey}` : null;
      if (scopedKey && locked.idempotencyKey === scopedKey) {
        return rec;
      }

      if (rec.status === 'completed' || rec.status === 'cancelled' || rec.status === 'failed') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot execute replenishment in terminal status '${rec.status}'.`,
        });
      }

      const sourceLocationId = input.sourceLocationId ?? rec.suggestedSourceLocationId;
      const destinationLocationId = input.destinationLocationId ?? rec.destinationLocationId;
      if (!sourceLocationId) {
        await tx.query(
          `UPDATE replenishment_recommendations
           SET status = 'failed',
               failure_reason = 'No eligible source location specified or available.',
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [id],
        );
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'No eligible source location specified or available for replenishment.',
        });
      }

      // Revalidate real-time source stock availability before execution
      const availRes = await tx.query<{ avail: string }>(
        `SELECT COALESCE(SUM(GREATEST(0, on_hand_qty_base - reserved_qty_base)), 0)::text AS avail
         FROM inventory_balances
         WHERE warehouse_id = $1
           AND client_id = $2
           AND product_id = $3
           AND location_id = $4
           AND stock_state = $5`,
        [rec.warehouseId, rec.clientId, rec.productId, sourceLocationId, rec.stockState],
      );
      const sourceAvail = Number(availRes.rows[0]?.avail ?? 0);
      const requestedQty = input.qtyBase ?? rec.remainingQtyBase;
      const qtyToMove = Math.min(requestedQty, rec.remainingQtyBase);

      if (sourceAvail < qtyToMove || qtyToMove <= 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Insufficient available stock at source location: available=${sourceAvail}, requested=${qtyToMove}.`,
        });
      }

      const wh07Key = scopedKey ? `replen:${scopedKey}` : undefined;
      const execution = await this.wh07Service.executeAdHocTransfer(
        {
          warehouseId: rec.warehouseId,
          clientId: rec.clientId,
          productId: rec.productId,
          fromLocationId: sourceLocationId,
          toLocationId: destinationLocationId,
          stockState: rec.stockState as 'available',
          batchNumber: rec.batchNumber ?? undefined,
          expiryDate: rec.expiryDate ?? undefined,
          qty: qtyToMove,
          reasonCode: 'replenishment',
          reasonNotes: input.notes ?? `Replenishment ${rec.recommendationNumber}`,
          idempotencyKey: wh07Key,
        },
        principal,
        actor,
        tx,
      );

      if (execution.idempotentReplay) {
        return (await this.repo.findRecommendationById(tx, id))!;
      }

      const newMovedQty = rec.movedQtyBase + qtyToMove;
      const newRemainingQty = Math.max(0, rec.recommendedQtyBase - newMovedQty);
      const nextStatus = newRemainingQty === 0 ? 'completed' : 'partially_completed';

      await tx.query(
        `UPDATE replenishment_recommendations
         SET actual_source_location_id = $2,
             destination_location_id = $3,
             moved_qty_base = $4,
             remaining_qty_base = $5,
             status = $6,
             movement_execution_id = $7,
             idempotency_key = COALESCE($8, idempotency_key),
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [
          id,
          sourceLocationId,
          destinationLocationId,
          newMovedQty,
          newRemainingQty,
          nextStatus,
          execution.id,
          scopedKey,
        ],
      );

      await this.auditTransition(tx, rec, 'replenishment_executed', actor, {
        sourceLocationId,
        destinationLocationId,
        qtyToMove,
        newMovedQty,
        newRemainingQty,
        nextStatus,
        movementExecutionId: execution.id,
      });

      return (await this.repo.findRecommendationById(tx, id))!;
    });
  }

  public async cancelRecommendation(
    principal: RequestPrincipal,
    id: string,
    input: CancelReplenishmentRequest,
    actor: AuditActorContext,
  ): Promise<ReplenishmentRecommendation> {
    const pool = this.requirePool();
    const rec = await this.repo.findRecommendationById(pool, id);
    if (!rec) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Replenishment recommendation not found.' });
    }
    assertWarehouseScope(principal, rec.warehouseId);
    if (rec.status === 'completed' || rec.status === 'cancelled') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot cancel recommendation in status '${rec.status}'.`,
      });
    }
    await pool.query(
      `UPDATE replenishment_recommendations
       SET status = 'cancelled', cancel_reason = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, input.reason],
    );
    await this.auditTransition(pool, rec, 'replenishment_cancelled', actor, { reason: input.reason });
    return (await this.repo.findRecommendationById(pool, id))!;
  }

  /**
   * Checks whether all forward-pick locations required by a wave have sufficient on-hand stock.
   * Used by both the API readiness check and WaveService.releaseWave.
   */
  public async checkWaveReplenishment(
    principal: RequestPrincipal,
    waveId: string,
  ): Promise<WaveReplenishmentCheck> {
    const pool = this.requirePool();
    const waveRes = await pool.query<{ id: string; wave_number: string; warehouse_id: string }>(
      `SELECT id, wave_number, warehouse_id FROM pick_waves WHERE id = $1`,
      [waveId],
    );
    const wave = waveRes.rows[0];
    if (!wave) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Picking wave not found.' });
    }
    assertWarehouseScope(principal, wave.warehouse_id);

    const shortfalls: WaveReplenishmentShortfall[] = [];

    // 1. Check allocated lines against actual on-hand balance at the assigned pick location
    const allocRes = await pool.query<{
      product_id: string;
      sku_code: string;
      product_name: string;
      location_id: string;
      location_code: string;
      required_qty: string;
      on_hand_qty: string;
    }>(
      `SELECT oa.product_id,
              p.sku_code,
              p.name AS product_name,
              oa.location_id,
              l.location_code,
              SUM(GREATEST(0, oa.allocated_base_qty - oa.picked_base_qty))::text AS required_qty,
              COALESCE((
                SELECT SUM(ib.on_hand_qty_base)
                FROM inventory_balances ib
                WHERE ib.warehouse_id = oa.warehouse_id
                  AND ib.product_id = oa.product_id
                  AND ib.location_id = oa.location_id
                  AND ib.stock_state = 'available'
              ), 0)::text AS on_hand_qty
       FROM pick_wave_orders pwo
       JOIN order_allocations oa ON oa.order_id = pwo.order_id AND oa.status = 'allocated'
       JOIN products p ON p.id = oa.product_id
       JOIN locations l ON l.id = oa.location_id
       WHERE pwo.wave_id = $1 AND pwo.is_active = true
       GROUP BY oa.warehouse_id, oa.product_id, p.sku_code, p.name, oa.location_id, l.location_code`,
      [waveId],
    );

    for (const row of allocRes.rows) {
      const reqQty = Number(row.required_qty);
      const onHand = Number(row.on_hand_qty);
      if (onHand < reqQty) {
        shortfalls.push({
          productId: row.product_id,
          sku: row.sku_code,
          productName: row.product_name,
          locationId: row.location_id,
          locationCode: row.location_code,
          requiredQtyBase: reqQty,
          availablePickQtyBase: onHand,
          shortfallQtyBase: reqQty - onHand,
        });
      }
    }

    // 2. Check unallocated order lines in the wave against configured forward-pick locations
    const unallocRes = await pool.query<{
      product_id: string;
      sku_code: string;
      product_name: string;
      unallocated_qty: string;
      pick_location_id: string | null;
      pick_location_code: string | null;
      available_pick_qty: string;
    }>(
      `SELECT ool.product_id,
              p.sku_code,
              p.name AS product_name,
              SUM(GREATEST(0, ool.ordered_base_qty - ool.allocated_base_qty))::text AS unallocated_qty,
              pol.pick_location_id,
              l.location_code AS pick_location_code,
              COALESCE((
                SELECT SUM(GREATEST(0, ib.on_hand_qty_base - ib.reserved_qty_base))
                FROM inventory_balances ib
                WHERE ib.warehouse_id = ool.warehouse_id
                  AND ib.product_id = ool.product_id
                  AND ib.location_id = pol.pick_location_id
                  AND ib.stock_state = 'available'
              ), 0)::text AS available_pick_qty
       FROM pick_wave_orders pwo
       JOIN outbound_order_lines ool ON ool.order_id = pwo.order_id
       JOIN products p ON p.id = ool.product_id
       LEFT JOIN LATERAL (
         SELECT rp.pick_location_id
         FROM replenishment_policies rp
         WHERE rp.warehouse_id = ool.warehouse_id
           AND rp.client_id = ool.client_id
           AND rp.product_id = ool.product_id
           AND rp.is_active = true
         ORDER BY rp.created_at DESC
         LIMIT 1
       ) pol ON true
       LEFT JOIN locations l ON l.id = pol.pick_location_id
       WHERE pwo.wave_id = $1
         AND pwo.is_active = true
         AND ool.ordered_base_qty > ool.allocated_base_qty
       GROUP BY ool.warehouse_id, ool.product_id, p.sku_code, p.name, pol.pick_location_id, l.location_code`,
      [waveId],
    );

    for (const row of unallocRes.rows) {
      const reqQty = Number(row.unallocated_qty);
      const avail = Number(row.available_pick_qty);
      if (row.pick_location_id && row.pick_location_code && avail < reqQty) {
        shortfalls.push({
          productId: row.product_id,
          sku: row.sku_code,
          productName: row.product_name,
          locationId: row.pick_location_id,
          locationCode: row.pick_location_code,
          requiredQtyBase: reqQty,
          availablePickQtyBase: avail,
          shortfallQtyBase: reqQty - avail,
        });
      }
    }

    return {
      waveId: wave.id,
      waveNumber: wave.wave_number,
      warehouseId: wave.warehouse_id,
      readyForRelease: shortfalls.length === 0,
      shortfalls,
    };
  }

  private async auditTransition(
    pool: SqlQueryable,
    rec: ReplenishmentRecommendation,
    action: string,
    actor: AuditActorContext,
    details: Record<string, unknown>,
  ): Promise<void> {
    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
       VALUES ($1, 'replenishment_recommendation', $2, $3, $4, $5, $6, 'replenishment', $7, $8::jsonb)`,
      [
        randomUUID(),
        rec.id,
        rec.warehouseId,
        action,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify({ recommendationNumber: rec.recommendationNumber, ...details }),
      ],
    );
  }
}
