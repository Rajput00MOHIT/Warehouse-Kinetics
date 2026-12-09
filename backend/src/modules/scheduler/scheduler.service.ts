import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from '../../config/env.js';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { ReplenishmentService } from '../replenishment/replenishment.service.js';
import { CarrierService } from '../carrier/carrier.service.js';
import { OrderPromiseService } from '../orderPromise/orderPromise.service.js';
import { SlottingService } from '../slotting/slotting.service.js';
import { WaveService } from '../wave/wave.service.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh13Service } from '../wh13/wh13.service.js';
import { Wh15Service } from '../wh15/wh15.service.js';

export interface ScheduledJobRecord {
  jobKey: string;
  description: string;
  intervalMs: number;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastStatus: 'succeeded' | 'failed' | null;
  lastError: string | null;
  lastDurationMs: number | null;
  lastResult: Record<string, unknown> | null;
  runCount: number;
}

interface ScheduledJobRow {
  job_key: string;
  description: string;
  interval_ms: number;
  enabled: boolean;
  next_run_at: Date | string;
  last_run_at: Date | string | null;
  last_status: 'succeeded' | 'failed' | null;
  last_error: string | null;
  last_duration_ms: number | null;
  last_result: Record<string, unknown> | null;
  run_count: number;
}

const SYSTEM_PRINCIPAL: RequestPrincipal = {
  userId: '00000000-0000-0000-0000-000000000000',
  email: 'scheduler@ops.local',
  fullName: 'System Scheduler',
  roles: ['warehouse_admin'],
  hasGlobalWarehouseAccess: true,
  warehouseIds: [],
  mustChangePassword: false,
};

function makeSystemActor(jobKey: string): AuditActorContext {
  return {
    actorId: SYSTEM_PRINCIPAL.userId,
    actorRole: 'warehouse_admin',
    requestId: `scheduler:${jobKey}:${randomUUID()}`,
  };
}

function mapJobRow(row: ScheduledJobRow): ScheduledJobRecord {
  return {
    jobKey: row.job_key,
    description: row.description,
    intervalMs: Number(row.interval_ms),
    enabled: Boolean(row.enabled),
    nextRunAt: new Date(row.next_run_at).toISOString(),
    lastRunAt: row.last_run_at ? new Date(row.last_run_at).toISOString() : null,
    lastStatus: row.last_status,
    lastError: row.last_error,
    lastDurationMs: row.last_duration_ms !== null ? Number(row.last_duration_ms) : null,
    lastResult: row.last_result ?? null,
    runCount: Number(row.run_count),
  };
}

export class SchedulerService {
  private readonly workerId = `scheduler-${process.pid}-${randomUUID().slice(0, 8)}`;
  private readonly wh15Service: Wh15Service;
  private readonly wh13Service: Wh13Service;
  private readonly replenishmentService: ReplenishmentService;
  private readonly orderPromiseService: OrderPromiseService;
  private readonly waveService: WaveService;
  private readonly slottingService: SlottingService;
  private readonly carrierService: CarrierService;
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(
    private readonly pool: DbPool,
    config: Pick<AppConfig, 'NODE_ENV' | 'INTEGRATION_SECRET_KEY'> & {
      OUTBOUND_DELIVERY_TIMEOUT_MS?: number;
    },
    private readonly logger?: FastifyBaseLogger,
  ) {
    this.wh15Service = new Wh15Service(pool, config);
    this.wh13Service = new Wh13Service(pool);
    this.replenishmentService = new ReplenishmentService(pool);
    this.orderPromiseService = new OrderPromiseService(pool);
    this.waveService = new WaveService(pool);
    this.slottingService = new SlottingService(pool);
    this.carrierService = new CarrierService(pool, config);
  }

  public start(tickMs = 30_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.ticking) return;
      this.ticking = true;
      void this.runDueJobs()
        .catch((err) => {
          this.logger?.error({ err }, 'Scheduler tick failed');
        })
        .finally(() => {
          this.ticking = false;
        });
    }, tickMs);
    this.timer.unref();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async listJobs(): Promise<ScheduledJobRecord[]> {
    const res = await this.pool.query<ScheduledJobRow>(
      `SELECT job_key, description, interval_ms, enabled, next_run_at, last_run_at,
              last_status, last_error, last_duration_ms, last_result, run_count
       FROM scheduled_jobs
       ORDER BY job_key ASC`,
    );
    return res.rows.map(mapJobRow);
  }

  public async updateJobConfig(
    jobKey: string,
    patch: { enabled?: boolean | undefined; intervalMs?: number | undefined },
  ): Promise<ScheduledJobRecord> {
    const res = await this.pool.query<ScheduledJobRow>(
      `UPDATE scheduled_jobs
       SET enabled = COALESCE($2, enabled),
           interval_ms = COALESCE($3, interval_ms),
           updated_at = NOW()
       WHERE job_key = $1
       RETURNING job_key, description, interval_ms, enabled, next_run_at, last_run_at,
                 last_status, last_error, last_duration_ms, last_result, run_count`,
      [jobKey, patch.enabled ?? null, patch.intervalMs ?? null],
    );
    if (!res.rows[0]) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Scheduled job '${jobKey}' not found.`,
      });
    }
    return mapJobRow(res.rows[0]);
  }

  public async runJobNow(jobKey: string): Promise<ScheduledJobRecord> {
    const claimed = await withTransaction(this.pool, async (tx) => {
      const res = await tx.query<ScheduledJobRow>(
        `SELECT job_key, description, interval_ms, enabled, next_run_at, last_run_at,
                last_status, last_error, last_duration_ms, last_result, run_count
         FROM scheduled_jobs
         WHERE job_key = $1
           AND (locked_until IS NULL OR locked_until < NOW())
         FOR UPDATE SKIP LOCKED`,
        [jobKey],
      );
      if (!res.rows[0]) {
        const exists = await tx.query<{ job_key: string }>(
          `SELECT job_key FROM scheduled_jobs WHERE job_key = $1`,
          [jobKey],
        );
        if (!exists.rows[0]) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: `Scheduled job '${jobKey}' not found.`,
          });
        }
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Scheduled job '${jobKey}' is currently locked by another worker.`,
        });
      }
      await tx.query(
        `UPDATE scheduled_jobs
         SET locked_by = $2, locked_until = NOW() + INTERVAL '5 minutes', updated_at = NOW()
         WHERE job_key = $1`,
        [jobKey, this.workerId],
      );
      return res.rows[0];
    });

    return this.executeClaimedJob(claimed);
  }

  public async runDueJobs(limit = 10): Promise<ScheduledJobRecord[]> {
    const claimedJobs = await withTransaction(this.pool, async (tx) => {
      const res = await tx.query<ScheduledJobRow>(
        `SELECT job_key, description, interval_ms, enabled, next_run_at, last_run_at,
                last_status, last_error, last_duration_ms, last_result, run_count
         FROM scheduled_jobs
         WHERE enabled = true
           AND next_run_at <= NOW()
           AND (locked_until IS NULL OR locked_until < NOW())
         ORDER BY next_run_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED`,
        [limit],
      );
      if (res.rows.length > 0) {
        const keys = res.rows.map((r) => r.job_key);
        await tx.query(
          `UPDATE scheduled_jobs
           SET locked_by = $2, locked_until = NOW() + INTERVAL '5 minutes', updated_at = NOW()
           WHERE job_key = ANY($1::text[])`,
          [keys, this.workerId],
        );
      }
      return res.rows;
    });

    const results: ScheduledJobRecord[] = [];
    for (const job of claimedJobs) {
      results.push(await this.executeClaimedJob(job));
    }
    return results;
  }

  private async executeClaimedJob(job: ScheduledJobRow): Promise<ScheduledJobRecord> {
    const startedAt = Date.now();
    let status: 'succeeded' | 'failed' = 'succeeded';
    let errorMessage: string | null = null;
    let resultPayload: Record<string, unknown> = {};

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error(`Scheduled job '${job.job_key}' timed out after 240000ms.`));
        }, 240_000);
      });
      resultPayload = await Promise.race([this.dispatchHandler(job.job_key), timeoutPromise]);
    } catch (err: unknown) {
      status = 'failed';
      errorMessage = err instanceof Error ? err.message : String(err);
      this.logger?.error({ err, jobKey: job.job_key }, 'Scheduled job execution failed');
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }

    const durationMs = Date.now() - startedAt;
    const updated = await this.pool.query<ScheduledJobRow>(
      `UPDATE scheduled_jobs
       SET last_run_at = NOW(),
           last_status = $2,
           last_error = $3,
           last_duration_ms = $4,
           last_result = $5::jsonb,
           next_run_at = NOW() + ($6::integer * INTERVAL '1 millisecond'),
           locked_by = NULL,
           locked_until = NULL,
           run_count = run_count + 1,
           updated_at = NOW()
       WHERE job_key = $1
       RETURNING job_key, description, interval_ms, enabled, next_run_at, last_run_at,
                 last_status, last_error, last_duration_ms, last_result, run_count`,
      [
        job.job_key,
        status,
        errorMessage,
        durationMs,
        JSON.stringify(resultPayload),
        job.interval_ms,
      ],
    );
    return mapJobRow(updated.rows[0]!);
  }

  private async dispatchHandler(jobKey: string): Promise<Record<string, unknown>> {
    const actor = makeSystemActor(jobKey);

    switch (jobKey) {
      case 'wh15.outbox_dispatch': {
        const res = await this.wh15Service.processOutboxBatch(this.workerId, 50);
        return { processed: res.processed };
      }

      case 'wh13.storage_snapshot': {
        const allocs = await this.pool.query<{ client_id: string; warehouse_id: string }>(
          `SELECT DISTINCT cwa.client_id, cwa.warehouse_id
           FROM client_warehouse_allocations cwa
           JOIN warehouses w ON w.id = cwa.warehouse_id
           WHERE cwa.is_active = true AND w.status = 'active'`,
        );
        let captured = 0;
        for (const row of allocs.rows) {
          const snaps = await this.wh13Service.captureStorageSnapshots(
            SYSTEM_PRINCIPAL,
            {
              clientId: row.client_id,
              warehouseId: row.warehouse_id,
              snapshotDateUtc: new Date().toISOString().slice(0, 10),
            },
            actor,
          );
          captured += snaps.length;
        }
        return { allocationsChecked: allocs.rows.length, snapshotsCaptured: captured };
      }

      case 'wh07.replenishment_scan': {
        const whs = await this.pool.query<{ id: string }>(
          `SELECT id FROM warehouses WHERE status = 'active'`,
        );
        let created = 0;
        for (const wh of whs.rows) {
          const res = await this.replenishmentService.evaluateReplenishment(
            SYSTEM_PRINCIPAL,
            { warehouseId: wh.id, includeDemandTriggered: true, autoPlan: false },
            actor,
          );
          created += res.createdCount;
        }
        return { warehousesScanned: whs.rows.length, recommendationsCreated: created };
      }

      case 'wh06.count_policy_check': {
        const [activeRes, dueRes] = await Promise.all([
          this.pool.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt
             FROM count_policies
             WHERE is_active = true`,
          ),
          this.pool.query<{ id: string }>(
            `SELECT id
             FROM count_policies
             WHERE is_active = true
               AND frequency_days IS NOT NULL
               AND (last_run_at IS NULL OR last_run_at <= NOW() - (frequency_days * INTERVAL '1 day'))`,
          ),
        ]);
        return {
          activePolicies: Number(activeRes.rows[0]?.cnt ?? 0),
          duePolicies: dueRes.rows.length,
          duePolicyIds: dueRes.rows.map((r) => r.id),
        };
      }

      case 'gate.dwell_alerts': {
        const res = await this.pool.query<{ id: string; warehouse_id: string; pass_number: string }>(
          `SELECT id, warehouse_id, pass_number
           FROM gate_passes
           WHERE status IN ('checked_in', 'at_dock', 'loading')
             AND checked_in_at IS NOT NULL
             AND checked_in_at <= NOW() - INTERVAL '4 hours'`,
        );
        return { overdueGatePasses: res.rows.length, passNumbers: res.rows.map((r) => r.pass_number) };
      }

      case 'wh05.expiry_warnings': {
        const res = await this.pool.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt
           FROM inventory_balances
           WHERE on_hand_qty_base > 0
             AND expiry_date IS NOT NULL
             AND expiry_date <= CURRENT_DATE + INTERVAL '30 days'`,
        );
        return { expiringLotsCount: Number(res.rows[0]?.cnt ?? 0) };
      }

      case 'wh13.overdue_invoice_reminders': {
        return this.wh13Service.processOverdueStatementReminders(actor);
      }

      case 'wh13.auto_rerate_held': {
        return this.wh13Service.rerateAllHeldEvents(SYSTEM_PRINCIPAL, {}, actor);
      }

      case 'wh13.auto_billing_run': {
        return this.wh13Service.runScheduledMonthlyBilling(actor);
      }

      case 'wh08.auto_promise_eval': {
        const whs = await this.pool.query<{ id: string }>(
          `SELECT id FROM warehouses WHERE status = 'active'`,
        );
        let evaluatedTotal = 0;
        let readyTotal = 0;
        for (const wh of whs.rows) {
          try {
            const res = await this.orderPromiseService.reEvaluateDeferredOrders(
              wh.id,
              SYSTEM_PRINCIPAL,
              actor,
            );
            evaluatedTotal += res.evaluatedCount;
            readyTotal += res.readyCount;
          } catch {
            // Continue remaining warehouses
          }
        }
        return { warehousesScanned: whs.rows.length, evaluatedTotal, readyTotal };
      }

      case 'wh09.auto_wave_release': {
        const whs = await this.pool.query<{ id: string }>(
          `SELECT id FROM warehouses WHERE status = 'active'`,
        );
        const waveNumbers: string[] = [];
        for (const wh of whs.rows) {
          const eligibleOrders = await this.pool.query<{ id: string }>(
            `SELECT o.id
             FROM outbound_orders o
             WHERE o.warehouse_id = $1
               AND o.status = 'allocated'
               AND NOT EXISTS (
                 SELECT 1 FROM pick_wave_orders pwo
                 JOIN pick_waves pw ON pw.id = pwo.wave_id
                 WHERE pwo.order_id = o.id AND pw.status <> 'cancelled'
               )
             ORDER BY o.priority_score DESC NULLS LAST, o.created_at ASC
             LIMIT 25`,
            [wh.id],
          );
          if (eligibleOrders.rows.length < 2) continue;
          try {
            const wave = await this.waveService.createWave(
              SYSTEM_PRINCIPAL,
              {
                warehouseId: wh.id,
                waveType: 'batch',
                priority: 'normal',
                notes: 'Auto-created by wh09.auto_wave_release scheduler',
                orders: eligibleOrders.rows.map((r) => ({ orderId: r.id })),
              },
              actor,
            );
            await this.waveService.releaseWave(SYSTEM_PRINCIPAL, wave.id, actor);
            waveNumbers.push(wave.waveNumber);
          } catch {
            // Skip if orders lack stock/wave eligibility
          }
        }
        return { warehousesScanned: whs.rows.length, wavesReleased: waveNumbers.length, waveNumbers };
      }

      case 'wh07.auto_slotting_rebalance': {
        const whs = await this.pool.query<{ id: string }>(
          `SELECT id FROM warehouses WHERE status = 'active'`,
        );
        let recommendationsGenerated = 0;
        for (const wh of whs.rows) {
          try {
            const res = await this.slottingService.runAnalysis(SYSTEM_PRINCIPAL, wh.id, actor);
            recommendationsGenerated += res.recommendations.length;
          } catch {
            // Continue remaining warehouses
          }
        }
        return { warehousesAnalyzed: whs.rows.length, recommendationsGenerated };
      }

      case 'carrier.tracking_sync': {
        return this.carrierService.syncAllActiveTracking();
      }

      default:
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Unknown scheduled job '${jobKey}'.`,
        });
    }
  }
}
