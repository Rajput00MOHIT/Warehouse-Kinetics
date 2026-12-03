import { randomUUID } from 'node:crypto';
import type { DbPool } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh07Service } from '../wh07/wh07.service.js';
import { Wh08Service } from '../wh08/wh08.service.js';
import type {
  CancelCrossDockRequest,
  CrossDockPlan,
  CrossDockSummary,
  ExecuteCrossDockStageRequest,
  MatchCrossDockRequest,
  MatchCrossDockResponse,
} from '@ops/contracts';
import { CrossDockRepository } from './crossdock.repository.js';

export class CrossDockService {
  private readonly repo = new CrossDockRepository();
  private readonly wh07Service: Wh07Service | null;
  private readonly wh08Service: Wh08Service | null;

  constructor(private readonly pool: DbPool | null) {
    this.wh07Service = pool ? new Wh07Service(pool) : null;
    this.wh08Service = pool ? new Wh08Service(pool) : null;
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

  public async getSummary(principal: RequestPrincipal, warehouseId: string): Promise<CrossDockSummary> {
    assertWarehouseScope(principal, warehouseId);
    return this.repo.getSummary(this.requirePool(), warehouseId);
  }

  public async listPlans(
    principal: RequestPrincipal,
    filters: { warehouseId?: string | undefined; status?: string | undefined; mode?: string | undefined },
  ): Promise<CrossDockPlan[]> {
    const pool = this.requirePool();
    const scopedWarehouseId =
      filters.warehouseId ??
      (principal.warehouseIds.length === 1 ? principal.warehouseIds[0] : undefined);
    if (scopedWarehouseId) {
      assertWarehouseScope(principal, scopedWarehouseId);
    }
    return this.repo.listPlans(pool, {
      warehouseId: scopedWarehouseId,
      status: filters.status,
      mode: filters.mode,
    });
  }

  public async matchCrossDock(
    principal: RequestPrincipal,
    input: MatchCrossDockRequest,
    actor: AuditActorContext,
  ): Promise<MatchCrossDockResponse> {
    assertWarehouseScope(principal, input.warehouseId);
    const pool = this.requirePool();
    const createdPlans: CrossDockPlan[] = [];
    const ineligibleReasons: string[] = [];

    // Resolve default staging location if not specified
    let defaultStagingId = input.stagingLocationId ?? null;
    if (!defaultStagingId) {
      const stgRes = await pool.query<{ id: string }>(
        `SELECT id FROM locations
         WHERE warehouse_id = $1 AND status = 'active' AND location_type = 'staging'
         ORDER BY location_code ASC LIMIT 1`,
        [input.warehouseId],
      );
      defaultStagingId = stgRes.rows[0]?.id ?? null;
    }

    if (input.mode === 'planned') {
      const inboundRes = await pool.query<{
        inbound_order_id: string;
        inbound_line_id: string;
        client_id: string;
        product_id: string;
        sku_code: string;
        open_qty: string;
      }>(
        `SELECT io.id AS inbound_order_id,
                il.id AS inbound_line_id,
                il.client_id,
                il.product_id,
                p.sku_code,
                GREATEST(0, il.expected_base_qty - il.received_accepted_base_qty - COALESCE((
                  SELECT SUM(cd.planned_qty_base)
                  FROM cross_dock_plans cd
                  WHERE cd.inbound_line_id = il.id AND cd.status NOT IN ('cancelled')
                ), 0))::text AS open_qty
         FROM inbound_lines il
         JOIN inbound_orders io ON io.id = il.inbound_order_id
         JOIN products p ON p.id = il.product_id
         WHERE io.warehouse_id = $1
           AND ($2::uuid IS NULL OR io.id = $2)
           AND io.status IN ('draft', 'expected', 'arrived', 'receiving', 'partially_received')`,
        [input.warehouseId, input.inboundOrderId ?? null],
      );

      for (const sup of inboundRes.rows) {
        let remainingSupply = Number(sup.open_qty);
        if (remainingSupply <= 0) continue;

        const outRes = await pool.query<{
          outbound_order_id: string;
          outbound_line_id: string;
          priority: string;
          demand_qty: string;
        }>(
          `SELECT oo.id AS outbound_order_id,
                  ool.id AS outbound_line_id,
                  oo.priority,
                  GREATEST(0, ool.ordered_base_qty - ool.allocated_base_qty - COALESCE((
                    SELECT SUM(cd.planned_qty_base)
                    FROM cross_dock_plans cd
                    WHERE cd.outbound_line_id = ool.id AND cd.status NOT IN ('cancelled')
                  ), 0))::text AS demand_qty
           FROM outbound_order_lines ool
           JOIN outbound_orders oo ON oo.id = ool.order_id
           WHERE ool.warehouse_id = $1
             AND ool.client_id = $2
             AND ool.product_id = $3
             AND oo.status IN ('confirmed', 'allocated', 'partially_allocated', 'backordered')
           ORDER BY
             CASE oo.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 ELSE 3 END,
             oo.created_at ASC`,
          [input.warehouseId, sup.client_id, sup.product_id],
        );

        if (outRes.rows.length === 0) {
          ineligibleReasons.push(`SKU ${sup.sku_code}: no compatible outbound demand exists.`);
          continue;
        }

        for (const dem of outRes.rows) {
          if (remainingSupply <= 0) break;
          const demandQty = Number(dem.demand_qty);
          if (demandQty <= 0) continue;

          const matchQty = Math.min(remainingSupply, demandQty);
          const eligStatus = matchQty < remainingSupply ? 'partially_eligible' : 'eligible';
          const planId = randomUUID();
          const planNumber = `XD-${Date.now().toString(36).toUpperCase()}-${planId.slice(0, 4).toUpperCase()}`;

          await pool.query(
            `INSERT INTO cross_dock_plans (
               id, plan_number, warehouse_id, client_id, product_id, mode,
               inbound_order_id, inbound_line_id, outbound_order_id, outbound_line_id,
               staging_location_id, planned_qty_base, status, eligibility_status,
               explanation, created_by
             ) VALUES (
               $1, $2, $3, $4, $5, 'planned',
               $6, $7, $8, $9,
               $10, $11, 'proposed_match', $12,
               $13, $14
             )`,
            [
              planId,
              planNumber,
              input.warehouseId,
              sup.client_id,
              sup.product_id,
              sup.inbound_order_id,
              sup.inbound_line_id,
              dem.outbound_order_id,
              dem.outbound_line_id,
              defaultStagingId,
              matchQty,
              eligStatus,
              `Planned match: ${matchQty} units of ${sup.sku_code} matched to ${dem.priority}-priority outbound demand.`,
              principal.userId,
            ],
          );

          await this.recordEvent(pool, planId, input.warehouseId, 'matched', null, 'proposed_match', matchQty, actor.actorId, 'Planned cross-dock match');
          const created = await this.repo.findById(pool, planId);
          if (created) createdPlans.push(created);
          remainingSupply -= matchQty;
        }
      }
    } else {
      // Opportunistic mode: inspect completed receipt lines & unreserved available stock
      const rcvRes = await pool.query<{
        receipt_id: string;
        receipt_line_id: string;
        inbound_order_id: string;
        inbound_line_id: string;
        client_id: string;
        product_id: string;
        sku_code: string;
        receiving_location_id: string;
        accepted_base_qty: string;
        available_unreserved: string;
      }>(
        `SELECT r.id AS receipt_id,
                rl.id AS receipt_line_id,
                r.inbound_order_id,
                rl.inbound_line_id,
                rl.client_id,
                rl.product_id,
                p.sku_code,
                r.receiving_location_id,
                rl.accepted_base_qty::text,
                COALESCE((
                  SELECT SUM(GREATEST(0, ib.on_hand_qty_base - ib.reserved_qty_base))
                  FROM inventory_balances ib
                  WHERE ib.warehouse_id = r.warehouse_id
                    AND ib.client_id = rl.client_id
                    AND ib.product_id = rl.product_id
                    AND ib.location_id = r.receiving_location_id
                    AND ib.stock_state = 'available'
                ), 0)::text AS available_unreserved
         FROM receipt_lines rl
         JOIN receipts r ON r.id = rl.receipt_id
         JOIN products p ON p.id = rl.product_id
         WHERE r.warehouse_id = $1
           AND ($2::uuid IS NULL OR r.id = $2)
           AND r.status = 'completed'
           AND rl.accepted_base_qty > 0`,
        [input.warehouseId, input.receiptId ?? null],
      );

      for (const sup of rcvRes.rows) {
        const alreadyMatchedRes = await pool.query<{ matched: string }>(
          `SELECT COALESCE(SUM(planned_qty_base), 0)::text AS matched
           FROM cross_dock_plans
           WHERE receipt_line_id = $1 AND status NOT IN ('cancelled')`,
          [sup.receipt_line_id],
        );
        const unreserved = Number(sup.available_unreserved);
        const alreadyMatched = Number(alreadyMatchedRes.rows[0]?.matched ?? 0);
        let remainingSupply = Math.min(Number(sup.accepted_base_qty) - alreadyMatched, unreserved);

        if (unreserved <= 0) {
          ineligibleReasons.push(`SKU ${sup.sku_code}: inventory is already reserved or under quality hold.`);
          continue;
        }
        if (remainingSupply <= 0) continue;

        const outRes = await pool.query<{
          outbound_order_id: string;
          outbound_line_id: string;
          priority: string;
          demand_qty: string;
        }>(
          `SELECT oo.id AS outbound_order_id,
                  ool.id AS outbound_line_id,
                  oo.priority,
                  GREATEST(0, ool.ordered_base_qty - ool.allocated_base_qty - COALESCE((
                    SELECT SUM(cd.planned_qty_base)
                    FROM cross_dock_plans cd
                    WHERE cd.outbound_line_id = ool.id AND cd.status NOT IN ('cancelled')
                  ), 0))::text AS demand_qty
           FROM outbound_order_lines ool
           JOIN outbound_orders oo ON oo.id = ool.order_id
           WHERE ool.warehouse_id = $1
             AND ool.client_id = $2
             AND ool.product_id = $3
             AND oo.status IN ('confirmed', 'allocated', 'partially_allocated', 'backordered')
           ORDER BY
             CASE oo.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 ELSE 3 END,
             oo.created_at ASC`,
          [input.warehouseId, sup.client_id, sup.product_id],
        );

        if (outRes.rows.length === 0) {
          ineligibleReasons.push(`SKU ${sup.sku_code}: no compatible outbound demand exists.`);
          continue;
        }

        for (const dem of outRes.rows) {
          if (remainingSupply <= 0) break;
          const demandQty = Number(dem.demand_qty);
          if (demandQty <= 0) continue;

          const matchQty = Math.min(remainingSupply, demandQty);
          const eligStatus = matchQty < remainingSupply ? 'partially_eligible' : 'eligible';
          const planId = randomUUID();
          const planNumber = `XD-${Date.now().toString(36).toUpperCase()}-${planId.slice(0, 4).toUpperCase()}`;

          await pool.query(
            `INSERT INTO cross_dock_plans (
               id, plan_number, warehouse_id, client_id, product_id, mode,
               inbound_order_id, inbound_line_id, receipt_id, receipt_line_id,
               outbound_order_id, outbound_line_id, source_location_id, staging_location_id,
               planned_qty_base, received_qty_base, status, eligibility_status,
               explanation, created_by
             ) VALUES (
               $1, $2, $3, $4, $5, 'opportunistic',
               $6, $7, $8, $9,
               $10, $11, $12, $13,
               $14, $14, 'proposed_match', $15,
               $16, $17
             )`,
            [
              planId,
              planNumber,
              input.warehouseId,
              sup.client_id,
              sup.product_id,
              sup.inbound_order_id,
              sup.inbound_line_id,
              sup.receipt_id,
              sup.receipt_line_id,
              dem.outbound_order_id,
              dem.outbound_line_id,
              sup.receiving_location_id,
              defaultStagingId,
              matchQty,
              eligStatus,
              `Opportunistic match: ${matchQty} received units of ${sup.sku_code} matched to ${dem.priority}-priority outbound order.`,
              principal.userId,
            ],
          );

          await this.recordEvent(pool, planId, input.warehouseId, 'matched', null, 'proposed_match', matchQty, actor.actorId, 'Opportunistic cross-dock match');
          const created = await this.repo.findById(pool, planId);
          if (created) createdPlans.push(created);
          remainingSupply -= matchQty;
        }
      }
    }

    return {
      createdCount: createdPlans.length,
      plans: createdPlans,
      ineligibleReasons,
    };
  }

  public async confirmPlan(
    principal: RequestPrincipal,
    id: string,
    actor: AuditActorContext,
  ): Promise<CrossDockPlan> {
    const pool = this.requirePool();
    const plan = await this.repo.findById(pool, id);
    if (!plan) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cross-dock plan not found.' });
    }
    assertWarehouseScope(principal, plan.warehouseId);
    if (plan.status !== 'proposed_match') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot confirm plan in status '${plan.status}'.`,
      });
    }

    await pool.query(
      `UPDATE cross_dock_plans
       SET status = 'confirmed',
           approved_by = $2,
           approved_at = CURRENT_TIMESTAMP,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, principal.userId],
    );
    await this.recordEvent(pool, id, plan.warehouseId, 'confirmed', plan.status, 'confirmed', plan.plannedQtyBase, actor.actorId, 'Plan confirmed');
    return (await this.repo.findById(pool, id))!;
  }

  public async stageAndAllocate(
    principal: RequestPrincipal,
    id: string,
    input: ExecuteCrossDockStageRequest,
    actor: AuditActorContext,
  ): Promise<CrossDockPlan> {
    const pool = this.requirePool();
    if (input.idempotencyKey) {
      const dupRes = await pool.query<{ id: string }>(
        `SELECT id FROM cross_dock_plans WHERE idempotency_key = $1`,
        [input.idempotencyKey],
      );
      if (dupRes.rows[0]) {
        return (await this.repo.findById(pool, dupRes.rows[0].id))!;
      }
    }

    const plan = await this.repo.findById(pool, id);
    if (!plan) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cross-dock plan not found.' });
    }
    assertWarehouseScope(principal, plan.warehouseId);

    if (input.expectedVersion !== undefined && input.expectedVersion !== plan.version) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Concurrent modification detected on cross-dock plan.',
      });
    }
    if (!['confirmed', 'partially_fulfilled'].includes(plan.status)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot stage cross-dock plan in status '${plan.status}'.`,
      });
    }

    let sourceLocationId = plan.sourceLocationId;
    if (!sourceLocationId) {
      const rcvLocRes = await pool.query<{ receiving_location_id: string }>(
        `SELECT receiving_location_id FROM receipts
         WHERE inbound_order_id = $1 AND status = 'completed'
         ORDER BY completed_at DESC LIMIT 1`,
        [plan.inboundOrderId],
      );
      sourceLocationId = rcvLocRes.rows[0]?.receiving_location_id ?? null;
    }

    const stagingLocationId = input.stagingLocationId ?? plan.stagingLocationId;
    if (!sourceLocationId || !stagingLocationId) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Both source receiving location and cross-dock staging location must be resolved before staging.',
      });
    }

    const stgLocRes = await pool.query<{ id: string; warehouse_id: string; status: string }>(
      `SELECT id, warehouse_id, status FROM locations WHERE id = $1`,
      [stagingLocationId],
    );
    const stgLoc = stgLocRes.rows[0];
    if (!stgLoc || stgLoc.warehouse_id !== plan.warehouseId || stgLoc.status !== 'active') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cross-dock staging location must be active and in the same warehouse.',
      });
    }

    const remainingToStage = Math.max(0, plan.plannedQtyBase - plan.stagedQtyBase);
    const qtyToStage = Math.min(input.qtyBase ?? remainingToStage, remainingToStage);
    if (qtyToStage <= 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'No remaining quantity to stage.',
      });
    }

    // Verify unreserved available stock (prevents staging quarantined or already-reserved stock)
    const availRes = await pool.query<{ avail: string }>(
      `SELECT COALESCE(SUM(GREATEST(0, on_hand_qty_base - reserved_qty_base)), 0)::text AS avail
       FROM inventory_balances
       WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3 AND location_id = $4 AND stock_state = 'available'`,
      [plan.warehouseId, plan.clientId, plan.productId, sourceLocationId],
    );
    const avail = Number(availRes.rows[0]?.avail ?? 0);
    if (avail < qtyToStage) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Insufficient unreserved available stock at receiving location: available=${avail}, requested=${qtyToStage}.`,
      });
    }

    if (!this.wh07Service || !this.wh08Service) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Dependent WH-07/WH-08 services unavailable.' });
    }

    const execution = await this.wh07Service.executeAdHocTransfer(
      {
        warehouseId: plan.warehouseId,
        clientId: plan.clientId,
        productId: plan.productId,
        fromLocationId: sourceLocationId,
        toLocationId: stagingLocationId,
        stockState: 'available',
        qty: qtyToStage,
        reasonCode: 'cross_dock',
        reasonNotes: `Cross-dock ${plan.planNumber}`,
        idempotencyKey: input.idempotencyKey,
      },
      principal,
      actor,
    );

    // Delegate outbound reservation to authoritative WH-08
    const orderVersionRes = await pool.query<{ version: number }>(
      `SELECT version FROM outbound_orders WHERE id = $1`,
      [plan.outboundOrderId],
    );
    const orderVersion = Number(orderVersionRes.rows[0]?.version ?? 1);
    await this.wh08Service.allocateOrder(plan.outboundOrderId, { version: orderVersion }, principal, actor);

    const newStaged = plan.stagedQtyBase + qtyToStage;
    const nextStatus = newStaged >= plan.plannedQtyBase ? 'ready_for_dispatch' : 'partially_fulfilled';

    await pool.query(
      `UPDATE cross_dock_plans
       SET source_location_id = $2,
           staging_location_id = $3,
           staged_qty_base = $4,
           status = $5,
           movement_execution_id = $6,
           idempotency_key = COALESCE($7, idempotency_key),
           executed_by = $8,
           executed_at = CURRENT_TIMESTAMP,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        id,
        sourceLocationId,
        stagingLocationId,
        newStaged,
        nextStatus,
        execution.id,
        input.idempotencyKey ?? null,
        principal.userId,
      ],
    );

    await this.recordEvent(pool, id, plan.warehouseId, 'staged', plan.status, nextStatus, qtyToStage, actor.actorId, `Staged ${qtyToStage} units and allocated via WH-08`);
    return (await this.repo.findById(pool, id))!;
  }

  public async cancelPlan(
    principal: RequestPrincipal,
    id: string,
    input: CancelCrossDockRequest,
    actor: AuditActorContext,
  ): Promise<CrossDockPlan> {
    const pool = this.requirePool();
    const plan = await this.repo.findById(pool, id);
    if (!plan) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cross-dock plan not found.' });
    }
    assertWarehouseScope(principal, plan.warehouseId);
    if (plan.status === 'completed' || plan.status === 'cancelled') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot cancel cross-dock plan in status '${plan.status}'.`,
      });
    }

    await pool.query(
      `UPDATE cross_dock_plans
       SET status = 'cancelled', cancel_reason = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, input.reason],
    );
    await this.recordEvent(pool, id, plan.warehouseId, 'cancelled', plan.status, 'cancelled', null, actor.actorId, input.reason);
    return (await this.repo.findById(pool, id))!;
  }

  private async recordEvent(
    pool: DbPool,
    planId: string,
    warehouseId: string,
    eventType: string,
    fromStatus: string | null,
    toStatus: string | null,
    qtyBase: number | null,
    actorId: string,
    reason: string,
  ): Promise<void> {
    await pool.query(
      `INSERT INTO cross_dock_events (id, plan_id, warehouse_id, event_type, from_status, to_status, qty_base, actor_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [randomUUID(), planId, warehouseId, eventType, fromStatus, toStatus, qtyBase, actorId, reason],
    );
  }
}
