import { randomUUID } from 'node:crypto';
import type {
  CountFreeze,
  CountGovernanceOverview,
  CountPolicy,
  CountTriggerEvent,
  CreateCountFreezeInput,
  CreateCountPolicyInput,
  DualVerification,
  FireCountTriggerInput,
  SubmitDualCountInput,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

export class CountGovernanceService {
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

  async getOverview(
    warehouseId: string,
    principal: RequestPrincipal,
  ): Promise<CountGovernanceOverview> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = this.requirePool();

    const [pRes, fRes, tRes, dRes] = await Promise.all([
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM count_policies WHERE warehouse_id = $1 AND is_active = true`,
        [warehouseId],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM count_freezes WHERE warehouse_id = $1 AND status = 'active'`,
        [warehouseId],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM count_trigger_events WHERE warehouse_id = $1`,
        [warehouseId],
      ),
      pool.query<{ await_cnt: string; esc_cnt: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'awaiting_second_count')::text AS await_cnt,
           COUNT(*) FILTER (WHERE status = 'discrepancy_escalated')::text AS esc_cnt
         FROM count_dual_verifications WHERE warehouse_id = $1`,
        [warehouseId],
      ),
    ]);

    return {
      warehouseId,
      activePoliciesCount: Number(pRes.rows[0]?.cnt ?? 0),
      activeFreezesCount: Number(fRes.rows[0]?.cnt ?? 0),
      triggeredEventsCount: Number(tRes.rows[0]?.cnt ?? 0),
      awaitingSecondCount: Number(dRes.rows[0]?.await_cnt ?? 0),
      escalatedDiscrepancies: Number(dRes.rows[0]?.esc_cnt ?? 0),
    };
  }

  async listPolicies(warehouseId: string, principal: RequestPrincipal): Promise<CountPolicy[]> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      client_id: string | null;
      policy_name: string;
      policy_type: CountPolicy['policyType'];
      abc_class: CountPolicy['abcClass'];
      trigger_event: CountPolicy['triggerEvent'];
      frequency_days: number | null;
      is_blind: boolean;
      dual_count_required: boolean;
      variance_threshold_pct: string | number;
      variance_threshold_qty: string | number;
      is_active: boolean;
      last_run_at: Date | string | null;
      version: number;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT * FROM count_policies WHERE warehouse_id = $1 ORDER BY created_at DESC`,
      [warehouseId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      clientId: r.client_id,
      policyName: r.policy_name,
      policyType: r.policy_type,
      abcClass: r.abc_class,
      triggerEvent: r.trigger_event,
      frequencyDays: r.frequency_days,
      isBlind: r.is_blind,
      dualCountRequired: r.dual_count_required,
      varianceThresholdPct: Number(r.variance_threshold_pct),
      varianceThresholdQty: Number(r.variance_threshold_qty),
      isActive: r.is_active,
      lastRunAt: r.last_run_at ? toIso(r.last_run_at) : null,
      version: r.version,
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    }));
  }

  async createPolicy(
    input: CreateCountPolicyInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<CountPolicy> {
    this.assertWarehouseAccess(input.warehouseId, principal);
    const pool = this.requirePool();

    const id = randomUUID();
    try {
      await pool.query(
        `INSERT INTO count_policies (
           id, warehouse_id, client_id, policy_name, policy_type, abc_class,
           trigger_event, frequency_days, is_blind, dual_count_required,
           variance_threshold_pct, variance_threshold_qty, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          id,
          input.warehouseId,
          input.clientId ?? null,
          input.policyName,
          input.policyType,
          input.abcClass,
          input.triggerEvent ?? null,
          input.frequencyDays ?? null,
          input.isBlind,
          input.dualCountRequired,
          input.varianceThresholdPct,
          input.varianceThresholdQty,
          actor.actorId,
        ],
      );
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Count policy "${input.policyName}" already exists in this warehouse.`,
        });
      }
      throw err;
    }

    const list = await this.listPolicies(input.warehouseId, principal);
    return list.find((p) => p.id === id)!;
  }

  async listFreezes(
    warehouseId: string,
    principal: RequestPrincipal,
    dbOverride?: DbPool,
  ): Promise<CountFreeze[]> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = dbOverride ?? this.requirePool();
    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      zone_id: string | null;
      zone_code: string | null;
      freeze_scope: 'warehouse' | 'zone';
      reason: string;
      status: 'active' | 'released';
      frozen_at: Date | string;
      released_at: Date | string | null;
      version: number;
    }>(
      `SELECT cf.*, z.code AS zone_code
       FROM count_freezes cf
       LEFT JOIN zones z ON z.id = cf.zone_id
       WHERE cf.warehouse_id = $1
       ORDER BY cf.created_at DESC`,
      [warehouseId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      zoneId: r.zone_id,
      zoneCode: r.zone_code,
      freezeScope: r.freeze_scope,
      reason: r.reason,
      status: r.status,
      frozenAt: toIso(r.frozen_at),
      releasedAt: r.released_at ? toIso(r.released_at) : null,
      version: r.version,
    }));
  }

  async createFreeze(
    input: CreateCountFreezeInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<CountFreeze> {
    this.assertWarehouseAccess(input.warehouseId, principal);
    const pool = this.requirePool();

    if (input.freezeScope === 'zone' && !input.zoneId) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'zoneId is required when freezeScope is "zone".',
      });
    }

    return withTransaction(pool, async (tx) => {
      const dupRes = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM count_freezes
         WHERE warehouse_id = $1 AND status = 'active'
           AND (freeze_scope = 'warehouse' OR ($2::uuid IS NOT NULL AND zone_id = $2::uuid))`,
        [input.warehouseId, input.zoneId ?? null],
      );
      if (Number(dupRes.rows[0]?.cnt ?? 0) > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'An active freeze already covers this warehouse or zone.',
        });
      }

      const id = randomUUID();
      await tx.query(
        `INSERT INTO count_freezes (id, warehouse_id, zone_id, freeze_scope, reason, frozen_by)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, input.warehouseId, input.zoneId ?? null, input.freezeScope, input.reason, actor.actorId],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, reason, request_id)
         VALUES ($1, 'count_freeze', $2, $3, 'count_freeze.activated', $4, $5, $6, $7)`,
        [randomUUID(), id, input.warehouseId, actor.actorId, actor.actorRole, input.reason, actor.requestId],
      );

      const list = await this.listFreezes(input.warehouseId, principal, tx as unknown as DbPool);
      return list.find((f) => f.id === id)!;
    });
  }

  async releaseFreeze(
    freezeId: string,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<CountFreeze> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const curRes = await tx.query<{ id: string; warehouse_id: string; status: string }>(
        `SELECT id, warehouse_id, status FROM count_freezes WHERE id = $1 FOR UPDATE`,
        [freezeId],
      );
      const cur = curRes.rows[0];
      if (!cur) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Count freeze not found.' });
      }
      this.assertWarehouseAccess(cur.warehouse_id, principal);
      if (cur.status !== 'active') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Freeze is already released.' });
      }

      await tx.query(
        `UPDATE count_freezes
         SET status = 'released', released_by = $2, released_at = now(), version = version + 1, updated_at = now()
         WHERE id = $1`,
        [freezeId, actor.actorId],
      );

      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id)
         VALUES ($1, 'count_freeze', $2, $3, 'count_freeze.released', $4, $5, $6)`,
        [randomUUID(), freezeId, cur.warehouse_id, actor.actorId, actor.actorRole, actor.requestId],
      );

      const list = await this.listFreezes(cur.warehouse_id, principal, tx as unknown as DbPool);
      return list.find((f) => f.id === freezeId)!;
    });
  }

  async fireCountTrigger(
    input: FireCountTriggerInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<CountTriggerEvent> {
    this.assertWarehouseAccess(input.warehouseId, principal);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      // Find matching active event_triggered policy if present
      const polRes = await tx.query<{ id: string; is_blind: boolean }>(
        `SELECT id, is_blind FROM count_policies
         WHERE warehouse_id = $1 AND is_active = true AND policy_type = 'event_triggered' AND trigger_event = $2
         LIMIT 1`,
        [input.warehouseId, input.triggerType],
      );
      const policy = polRes.rows[0] ?? null;

      // Read all positive balance rows from authoritative WH-06 inventory_balances (preserving batch/serial/expiry per line)
      const balRes = await tx.query<{
        client_id: string;
        batch_number: string | null;
        serial_number: string | null;
        expiry_date: Date | string | null;
        on_hand_qty_base: string | number;
      }>(
        `SELECT client_id, batch_number, serial_number, expiry_date, on_hand_qty_base
         FROM inventory_balances
         WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3 AND stock_state = 'available' AND on_hand_qty_base > 0
         ORDER BY batch_number NULLS LAST, expiry_date NULLS LAST, serial_number NULLS LAST`,
        [input.warehouseId, input.productId, input.locationId],
      );
      const prodRes = await tx.query<{ client_id: string }>(
        `SELECT client_id FROM products WHERE id = $1`,
        [input.productId],
      );
      const clientId = balRes.rows[0]?.client_id ?? prodRes.rows[0]?.client_id;
      if (!clientId) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });
      }

      // Materialize blind WH-06 cycle count session + per-tracking lines
      const sessionId = randomUUID();
      const countNum = `CC-TRG-${Date.now().toString().slice(-6)}-${sessionId.slice(0, 4).toUpperCase()}`;
      await tx.query(
        `INSERT INTO cycle_count_sessions (
           id, count_number, warehouse_id, client_id, scope_type, is_blind, status, created_by
         ) VALUES ($1, $2, $3, $4, 'mixed', $5, 'draft', $6)`,
        [sessionId, countNum, input.warehouseId, clientId, policy ? policy.is_blind : true, actor.actorId],
      );

      const lineSnapshots =
        balRes.rows.length > 0
          ? balRes.rows
          : [{ client_id: clientId, batch_number: null, serial_number: null, expiry_date: null, on_hand_qty_base: 0 }];

      for (const snap of lineSnapshots) {
        await tx.query(
          `INSERT INTO cycle_count_lines (
             id, session_id, warehouse_id, client_id, product_id, location_id,
             stock_state, batch_number, serial_number, expiry_date, system_qty_snapshot, line_status
           ) VALUES ($1, $2, $3, $4, $5, $6, 'available', $7, $8, $9, $10, 'pending')`,
          [
            randomUUID(),
            sessionId,
            input.warehouseId,
            snap.client_id,
            input.productId,
            input.locationId,
            snap.batch_number,
            snap.serial_number,
            snap.expiry_date,
            Number(snap.on_hand_qty_base ?? 0),
          ],
        );
      }

      const eventId = randomUUID();
      await tx.query(
        `INSERT INTO count_trigger_events (
           id, warehouse_id, policy_id, trigger_type, product_id, location_id,
           reference_type, reference_id, cycle_count_session_id, status, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'session_created',$10)`,
        [
          eventId,
          input.warehouseId,
          policy?.id ?? null,
          input.triggerType,
          input.productId,
          input.locationId,
          input.referenceType ?? null,
          input.referenceId ?? null,
          sessionId,
          input.notes ?? `Auto-triggered ${input.triggerType}`,
        ],
      );

      const evRes = await this.listTriggers(input.warehouseId, principal, tx as unknown as DbPool);
      return evRes.find((e) => e.id === eventId)!;
    });
  }

  async listTriggers(
    warehouseId: string,
    principal: RequestPrincipal,
    dbOverride?: DbPool,
  ): Promise<CountTriggerEvent[]> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = dbOverride ?? this.requirePool();
    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      policy_id: string | null;
      trigger_type: string;
      product_id: string;
      sku_code: string;
      location_id: string;
      location_code: string;
      cycle_count_session_id: string | null;
      status: CountTriggerEvent['status'];
      notes: string | null;
      created_at: Date | string;
    }>(
      `SELECT te.*, p.sku_code, l.location_code
       FROM count_trigger_events te
       JOIN products p ON p.id = te.product_id
       JOIN locations l ON l.id = te.location_id
       WHERE te.warehouse_id = $1
       ORDER BY te.created_at DESC
       LIMIT 200`,
      [warehouseId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      policyId: r.policy_id,
      triggerType: r.trigger_type,
      productId: r.product_id,
      skuCode: r.sku_code,
      locationId: r.location_id,
      locationCode: r.location_code,
      cycleCountSessionId: r.cycle_count_session_id,
      status: r.status,
      notes: r.notes,
      createdAt: toIso(r.created_at),
    }));
  }

  async listDualVerifications(
    warehouseId: string,
    principal: RequestPrincipal,
    dbOverride?: DbPool,
  ): Promise<DualVerification[]> {
    this.assertWarehouseAccess(warehouseId, principal);
    const pool = dbOverride ?? this.requirePool();
    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      session_id: string;
      cycle_count_line_id: string;
      counter_one_id: string;
      counter_one_qty_base: string | number;
      counter_two_id: string | null;
      counter_two_qty_base: string | number | null;
      discrepancy_detected: boolean;
      reconciled_qty_base: string | number | null;
      status: DualVerification['status'];
      version: number;
      created_at: Date | string;
    }>(
      `SELECT * FROM count_dual_verifications WHERE warehouse_id = $1 ORDER BY created_at DESC LIMIT 200`,
      [warehouseId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      sessionId: r.session_id,
      cycleCountLineId: r.cycle_count_line_id,
      counterOneId: r.counter_one_id,
      counterOneQtyBase: r.status === 'awaiting_second_count' ? null : Number(r.counter_one_qty_base),
      counterTwoId: r.counter_two_id,
      counterTwoQtyBase: r.counter_two_qty_base !== null ? Number(r.counter_two_qty_base) : null,
      discrepancyDetected: r.discrepancy_detected,
      reconciledQtyBase: r.reconciled_qty_base !== null ? Number(r.reconciled_qty_base) : null,
      status: r.status,
      version: r.version,
      createdAt: toIso(r.created_at),
    }));
  }

  async submitDualCount(
    input: SubmitDualCountInput,
    principal: RequestPrincipal,
    actor: AuditActorContext,
  ): Promise<DualVerification> {
    this.assertWarehouseAccess(input.warehouseId, principal);
    const pool = this.requirePool();

    return withTransaction(pool, async (tx) => {
      const lineRes = await tx.query<{ id: string; warehouse_id: string; session_id: string }>(
        `SELECT id, warehouse_id, session_id FROM cycle_count_lines WHERE id = $1`,
        [input.cycleCountLineId],
      );
      const lineRow = lineRes.rows[0];
      if (!lineRow) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Cycle count line not found.' });
      }
      this.assertWarehouseAccess(lineRow.warehouse_id, principal);
      if (lineRow.warehouse_id !== input.warehouseId || lineRow.session_id !== input.sessionId) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Cycle count line does not belong to the specified warehouse and session.',
        });
      }

      const existingRes = await tx.query<{
        id: string;
        counter_one_id: string;
        counter_one_qty_base: string | number;
        counter_two_id: string | null;
      }>(
        `SELECT id, counter_one_id, counter_one_qty_base, counter_two_id
         FROM count_dual_verifications
         WHERE cycle_count_line_id = $1 FOR UPDATE`,
        [input.cycleCountLineId],
      );
      const existing = existingRes.rows[0];

      if (!existing) {
        const id = randomUUID();
        await tx.query(
          `INSERT INTO count_dual_verifications (
             id, warehouse_id, session_id, cycle_count_line_id, counter_one_id, counter_one_qty_base
           ) VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            id,
            input.warehouseId,
            input.sessionId,
            input.cycleCountLineId,
            actor.actorId,
            input.countedQtyBase,
          ],
        );
        const list = await this.listDualVerifications(
          input.warehouseId,
          principal,
          tx as unknown as DbPool,
        );
        return list.find((d) => d.id === id)!;
      }

      if (existing.counter_two_id) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Both independent blind counts have already been submitted for this line.',
        });
      }
      if (existing.counter_one_id === actor.actorId) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Second blind count must be performed by a different counter.',
        });
      }

      const qty1 = Number(existing.counter_one_qty_base);
      const qty2 = input.countedQtyBase;
      const matched = qty1 === qty2;

      await tx.query(
        `UPDATE count_dual_verifications
         SET counter_two_id = $2,
             counter_two_qty_base = $3,
             counter_two_at = now(),
             discrepancy_detected = $4,
             reconciled_qty_base = $5,
             status = $6,
             version = version + 1,
             updated_at = now()
         WHERE id = $1`,
        [
          existing.id,
          actor.actorId,
          qty2,
          !matched,
          matched ? qty1 : null,
          matched ? 'matched' : 'discrepancy_escalated',
        ],
      );

      const list = await this.listDualVerifications(
        input.warehouseId,
        principal,
        tx as unknown as DbPool,
      );
      return list.find((d) => d.id === existing.id)!;
    });
  }
}
