import { randomUUID } from 'node:crypto';
import type {
  AssignPickWaveInput,
  CancelPickWaveInput,
  ConfirmWaveBatchPickInput,
  CreatePickWaveInput,
  ListPickWavesQuery,
  PickWave,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh09Service } from '../wh09/wh09.service.js';
import { RoutingService } from '../routing/routing.service.js';
import { ReplenishmentService } from '../replenishment/replenishment.service.js';
import { mapPickWave, WaveRepository } from './wave.repository.js';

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

export class WaveService {
  private readonly repo = new WaveRepository();
  private readonly wh09Service: Wh09Service | null;
  private readonly routingService: RoutingService | null;
  private readonly replenishmentService: ReplenishmentService | null;

  constructor(private readonly pool: DbPool | null) {
    this.wh09Service = pool ? new Wh09Service(pool) : null;
    this.routingService = pool ? new RoutingService(pool) : null;
    this.replenishmentService = pool ? new ReplenishmentService(pool) : null;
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

  public async listWaves(principal: RequestPrincipal, query: ListPickWavesQuery) {
    const pool = this.requirePool();
    const warehouseIds = resolveEffectiveWarehouseIds(principal, query.warehouseId);
    return this.repo.listWaves(pool, warehouseIds, {
      ...(query.status ? { status: query.status } : {}),
      ...(query.waveType ? { waveType: query.waveType } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async getWaveDetail(principal: RequestPrincipal, waveId: string): Promise<PickWave> {
    const pool = this.requirePool();
    const row = await this.repo.findById(pool, waveId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Picking wave not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);
    const orders = await this.repo.listWaveOrders(pool, waveId);
    let consolidatedLines = await this.repo.listConsolidatedLines(pool, waveId);
    const snapshot = row.route_snapshot;
    if (snapshot?.orderedLocationIds && snapshot.orderedLocationIds.length > 0) {
      const rank = new Map<string, number>();
      snapshot.orderedLocationIds.forEach((locId, idx) => rank.set(locId, idx));
      consolidatedLines = [...consolidatedLines].sort((a, b) => {
        const ra = rank.get(a.locationId) ?? 999999;
        const rb = rank.get(b.locationId) ?? 999999;
        if (ra !== rb) return ra - rb;
        return a.locationCode.localeCompare(b.locationCode);
      });
    }
    return mapPickWave(row, orders, consolidatedLines);
  }

  public async createWave(
    principal: RequestPrincipal,
    input: CreatePickWaveInput,
    actor: AuditActorContext,
  ): Promise<PickWave> {
    const pool = this.requirePool();
    assertWarehouseScope(principal, input.warehouseId);

    const uniqueOrderIds = Array.from(new Set(input.orders.map((o) => o.orderId)));
    if (uniqueOrderIds.length !== input.orders.length) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Duplicate orderIds in wave creation request.',
      });
    }

    const waveId = randomUUID();
    const waveNumber = `WAV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${waveId.slice(0, 6).toUpperCase()}`;

    await withTransaction(pool, async (tx) => {
      const ordRes = await tx.query<{
        id: string;
        order_number: string;
        warehouse_id: string;
        client_id: string;
        status: string;
      }>(
        `SELECT id, order_number, warehouse_id, client_id, status
         FROM outbound_orders
         WHERE id = ANY($1::uuid[])`,
        [uniqueOrderIds],
      );

      if (ordRes.rows.length !== uniqueOrderIds.length) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'One or more outbound orders were not found.',
        });
      }

      const orderMap = new Map(ordRes.rows.map((o) => [o.id, o]));
      for (const item of input.orders) {
        const ord = orderMap.get(item.orderId)!;
        if (ord.warehouse_id !== input.warehouseId) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: `Order ${ord.order_number} belongs to a different warehouse.`,
          });
        }
        if (ord.status !== 'released_to_picking') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Order ${ord.order_number} has status '${ord.status}'; only 'released_to_picking' orders can join a wave.`,
          });
        }
      }

      const activeWaveCheck = await tx.query<{ order_id: string }>(
        `SELECT order_id FROM pick_wave_orders WHERE order_id = ANY($1::uuid[]) AND is_active = true`,
        [uniqueOrderIds],
      );
      if (activeWaveCheck.rows.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'One or more orders are already assigned to an active picking wave.',
        });
      }

      await tx.query(
        `INSERT INTO pick_waves (
           id, wave_number, warehouse_id, wave_type, status, priority, cutoff_at, notes, created_by
         ) VALUES ($1, $2, $3, $4, 'draft', $5, $6::timestamptz, $7, $8)`,
        [
          waveId,
          waveNumber,
          input.warehouseId,
          input.waveType,
          input.priority,
          input.cutoffAt ?? null,
          input.notes ?? null,
          principal.userId,
        ],
      );

      for (const item of input.orders) {
        const ord = orderMap.get(item.orderId)!;
        await tx.query(
          `INSERT INTO pick_wave_orders (
             id, wave_id, order_id, warehouse_id, client_id, tote_code, is_active
           ) VALUES ($1, $2, $3, $4, $5, $6, true)`,
          [
            randomUUID(),
            waveId,
            ord.id,
            ord.warehouse_id,
            ord.client_id,
            item.toteCode ?? null,
          ],
        );
      }

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
         VALUES ($1, 'pick_wave', $2, $3, 'pick_wave_created', $4, $5, 'wh09', $6, $7::jsonb)`,
        [
          randomUUID(),
          waveId,
          input.warehouseId,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify({ waveNumber, waveType: input.waveType, orderCount: uniqueOrderIds.length }),
        ],
      );
    });

    return this.getWaveDetail(principal, waveId);
  }

  public async releaseWave(
    principal: RequestPrincipal,
    waveId: string,
    actor: AuditActorContext,
  ): Promise<PickWave> {
    const pool = this.requirePool();
    const row = await this.repo.findById(pool, waveId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Picking wave not found.' });
    }
    assertWarehouseScope(principal, row.warehouse_id);

    if (row.status === 'released' || row.status === 'in_progress') {
      return this.getWaveDetail(principal, waveId);
    }
    if (row.status !== 'draft') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Cannot release wave in status '${row.status}'.`,
      });
    }

    if (this.replenishmentService) {
      const readiness = await this.replenishmentService.checkWaveReplenishment(principal, waveId);
      if (!readiness.readyForRelease) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot release wave ${readiness.waveNumber}: forward-pick stock is insufficient for ${readiness.shortfalls.length} line(s).`,
          details: readiness.shortfalls.map((s) => ({
            field: s.locationCode,
            message: `${s.sku}: required ${s.requiredQtyBase}, available ${s.availablePickQtyBase}, shortfall ${s.shortfallQtyBase}`,
          })),
        });
      }
    }

    const waveOrders = await this.repo.listWaveOrders(pool, waveId);
    for (const wo of waveOrders) {
      // Check if an active pick task already exists for this order
      const existingTaskRes = await pool.query<{ id: string }>(
        `SELECT id FROM pick_tasks WHERE order_id = $1 AND status <> 'cancelled' LIMIT 1`,
        [wo.orderId],
      );
      let pickTaskId = existingTaskRes.rows[0]?.id;
      if (!pickTaskId) {
        const createdTask = await this.wh09Service!.materializePickTask(
          principal,
          { orderId: wo.orderId },
          actor,
        );
        pickTaskId = createdTask.id;
      }

      await pool.query(
        `UPDATE pick_tasks SET wave_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [pickTaskId, waveId],
      );
      await pool.query(
        `UPDATE pick_wave_orders SET pick_task_id = $2 WHERE id = $1`,
        [wo.id, pickTaskId],
      );
    }

    // Compute and freeze spatial route snapshot at release time so active waves are never silently altered by later layout edits
    const linesForRoute = await this.repo.listConsolidatedLines(pool, waveId);
    const uniqueLocIds = Array.from(new Set(linesForRoute.map((l) => l.locationId)));
    const route =
      uniqueLocIds.length > 0 && this.routingService
        ? await this.routingService.computeRouteForWarehouseLocations(
            row.warehouse_id,
            uniqueLocIds,
          )
        : null;

    await pool.query(
      `UPDATE pick_waves
       SET status = 'released',
           released_by = $2,
           released_at = CURRENT_TIMESTAMP,
           route_mode = $3,
           route_distance_m = $4,
           route_snapshot = $5::jsonb,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        waveId,
        principal.userId,
        route?.routeMode ?? 'fallback_code_order',
        route?.totalDistanceM ?? null,
        route
          ? JSON.stringify({
              orderedLocationIds: route.orderedLocationIds,
              missingLocationCodes: route.missingLocationCodes,
              unreachableLocationCodes: route.unreachableLocationCodes,
            })
          : null,
      ],
    );

    return this.getWaveDetail(principal, waveId);
  }

  public async assignWave(
    principal: RequestPrincipal,
    waveId: string,
    input: AssignPickWaveInput,
    actor: AuditActorContext,
  ): Promise<PickWave> {
    const pool = this.requirePool();
    await withTransaction(pool, async (tx) => {
      const lockRes = await tx.query<{ warehouse_id: string; status: string }>(
        `SELECT warehouse_id, status FROM pick_waves WHERE id = $1 FOR UPDATE`,
        [waveId],
      );
      const row = lockRes.rows[0];
      if (!row) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Picking wave not found.' });
      }
      assertWarehouseScope(principal, row.warehouse_id);

      if (row.status === 'cancelled' || row.status === 'completed') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot assign wave in status '${row.status}'.`,
        });
      }

      await tx.query(
        `UPDATE pick_waves
         SET assigned_to = $2,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [waveId, input.assignToUserId],
      );

      const waveOrders = await this.repo.listWaveOrders(tx, waveId);
      for (const wo of waveOrders) {
        if (wo.pickTaskId && wo.pickTaskStatus === 'pending') {
          const taskRes = await tx.query<{ version: number; wave_id: string | null }>(
            `SELECT version, wave_id FROM pick_tasks WHERE id = $1`,
            [wo.pickTaskId],
          );
          if (taskRes.rows[0]?.wave_id !== waveId) continue;
          const ver = taskRes.rows[0].version ?? 1;
          await this.wh09Service!.assignPickTask(
            principal,
            wo.pickTaskId,
            { assignToUserId: input.assignToUserId, version: ver },
            actor,
          );
        }
      }
    });

    return this.getWaveDetail(principal, waveId);
  }

  public async confirmBatchPick(
    principal: RequestPrincipal,
    waveId: string,
    input: ConfirmWaveBatchPickInput,
    actor: AuditActorContext,
  ): Promise<PickWave> {
    const pool = this.requirePool();
    await withTransaction(pool, async (tx) => {
      const lockRes = await tx.query<{ warehouse_id: string; status: string }>(
        `SELECT warehouse_id, status FROM pick_waves WHERE id = $1 FOR UPDATE`,
        [waveId],
      );
      const row = lockRes.rows[0];
      if (!row) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Picking wave not found.' });
      }
      assertWarehouseScope(principal, row.warehouse_id);

      if (row.status !== 'released' && row.status !== 'in_progress') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Wave must be 'released' or 'in_progress' to execute batch picks (current: '${row.status}').`,
        });
      }

      // Idempotent replay check before any state mutation or distribution
      const idemRes = await tx.query<{
        wave_id: string | null;
        location_id: string;
        product_id: string;
        batch_number: string | null;
        picked_qty_base: string | number;
      }>(
        `SELECT pt.wave_id, pe.location_id, pe.product_id, pe.batch_number, pe.picked_qty_base
         FROM pick_executions pe
         JOIN pick_tasks pt ON pt.id = pe.task_id
         WHERE pe.warehouse_id = $1
           AND pe.idempotency_key LIKE $2`,
        [row.warehouse_id, `${input.idempotencyKey}-l%`],
      );
      if (idemRes.rows.length > 0) {
        const sumPicked =
          Math.round(idemRes.rows.reduce((s, r) => s + Number(r.picked_qty_base), 0) * 10000) / 10000;
        const allMatch =
          idemRes.rows.every(
            (r) =>
              r.wave_id === waveId &&
              r.location_id === input.locationId &&
              r.product_id === input.productId &&
              (r.batch_number ?? null) === (input.batchNumber ?? null),
          ) && Math.abs(sumPicked - input.pickedQtyBase) < 0.0001;
        if (!allMatch) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key already used with a different batch pick payload.',
          });
        }
        return;
      }

      const lines = await this.repo.listConsolidatedLines(tx, waveId);
      const targetGroup = lines.find(
        (g) =>
          g.locationId === input.locationId &&
          g.productId === input.productId &&
          (g.batchNumber ?? null) === (input.batchNumber ?? null),
      );

      if (!targetGroup || targetGroup.remainingQty <= 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'No remaining pickable quantity for the specified location and SKU in this wave.',
        });
      }

      if (input.pickedQtyBase > targetGroup.remainingQty) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Picked quantity (${input.pickedQtyBase}) exceeds wave remaining quantity (${targetGroup.remainingQty}).`,
        });
      }

      let remainingToDistribute = input.pickedQtyBase;
      let idx = 0;

      for (const alloc of targetGroup.allocations) {
        if (remainingToDistribute <= 0) break;
        if (alloc.remainingQty <= 0) continue;

        const qtyForLine = Math.min(remainingToDistribute, alloc.remainingQty);
        remainingToDistribute = Math.round((remainingToDistribute - qtyForLine) * 10000) / 10000;
        idx += 1;

        const taskStateRes = await tx.query<{ status: string; version: number }>(
          `SELECT status, version FROM pick_tasks WHERE id = $1`,
          [alloc.pickTaskId],
        );
        let taskStatus = taskStateRes.rows[0]?.status;
        let taskVersion = taskStateRes.rows[0]?.version ?? 1;

        if (taskStatus === 'pending') {
          const claimed = await this.wh09Service!.claimPickTask(
            principal,
            alloc.pickTaskId,
            { version: taskVersion },
            actor,
            tx,
          );
          taskStatus = claimed.status;
          taskVersion = claimed.version;
        }
        if (taskStatus === 'assigned') {
          const started = await this.wh09Service!.startPickTask(
            principal,
            alloc.pickTaskId,
            { version: taskVersion },
            actor,
            tx,
          );
          taskStatus = started.status;
          taskVersion = started.version;
        }

        await this.wh09Service!.confirmPick(
          principal,
          alloc.pickTaskId,
          {
            taskLineId: alloc.pickTaskLineId,
            locationId: input.locationId,
            productId: input.productId,
            pickedQtyBase: qtyForLine,
            batchNumber: input.batchNumber ?? null,
            idempotencyKey: `${input.idempotencyKey}-l${idx}`,
            version: taskVersion,
          },
          actor,
          tx,
        );
      }

      // Recompute wave status from underlying pick_tasks
      const tasksRes = await tx.query<{ status: string }>(
        `SELECT pt.status
         FROM pick_wave_orders pwo
         JOIN pick_tasks pt ON pt.id = pwo.pick_task_id
         WHERE pwo.wave_id = $1 AND pwo.is_active = true AND pt.status <> 'cancelled'`,
        [waveId],
      );
      const allCompleted =
        tasksRes.rows.length > 0 &&
        tasksRes.rows.every((t) => t.status === 'completed' || t.status === 'short_closed');

      await tx.query(
        `UPDATE pick_waves
         SET status = $2::varchar,
             completed_at = CASE WHEN $2::varchar = 'completed' THEN CURRENT_TIMESTAMP ELSE completed_at END,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [waveId, allCompleted ? 'completed' : 'in_progress'],
      );
    });

    return this.getWaveDetail(principal, waveId);
  }

  public async cancelWave(
    principal: RequestPrincipal,
    waveId: string,
    input: CancelPickWaveInput,
    actor: AuditActorContext,
  ): Promise<PickWave> {
    const pool = this.requirePool();

    await withTransaction(pool, async (tx) => {
      const lockRes = await tx.query<{ warehouse_id: string; status: string }>(
        `SELECT warehouse_id, status FROM pick_waves WHERE id = $1 FOR UPDATE`,
        [waveId],
      );
      const row = lockRes.rows[0];
      if (!row) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Picking wave not found.' });
      }
      assertWarehouseScope(principal, row.warehouse_id);

      if (row.status === 'in_progress' || row.status === 'completed' || row.status === 'cancelled') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot cancel wave in status '${row.status}'.`,
        });
      }

      const activeTaskRes = await tx.query<{ id: string }>(
        `SELECT pt.id
         FROM pick_wave_orders pwo
         JOIN pick_tasks pt ON pt.id = pwo.pick_task_id
         WHERE pwo.wave_id = $1
           AND pwo.is_active = true
           AND pt.status IN ('in_progress', 'completed', 'short_closed')
         LIMIT 1`,
        [waveId],
      );
      if (activeTaskRes.rows.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot cancel wave while pick tasks are in progress or completed.',
        });
      }

      await tx.query(
        `UPDATE pick_waves
         SET status = 'cancelled',
             cancelled_by = $2,
             cancelled_at = CURRENT_TIMESTAMP,
             cancel_reason = $3,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [waveId, principal.userId, input.reason],
      );

      await tx.query(
        `UPDATE pick_wave_orders SET is_active = false WHERE wave_id = $1`,
        [waveId],
      );

      await tx.query(
        `UPDATE pick_tasks SET wave_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE wave_id = $1`,
        [waveId],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, source_system, request_id, new_value)
         VALUES ($1, 'pick_wave', $2, $3, 'pick_wave_cancelled', $4, $5, 'wh09', $6, $7::jsonb)`,
        [
          randomUUID(),
          waveId,
          row.warehouse_id,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify({ reason: input.reason }),
        ],
      );
    });

    return this.getWaveDetail(principal, waveId);
  }
}
