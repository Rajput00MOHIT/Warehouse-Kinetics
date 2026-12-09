import { createHash, randomUUID } from 'node:crypto';
import type {
  ApproveBillingAdjustmentInput,
  BillableEvent,
  BillingActivityCatalogItem,
  BillingAdjustment,
  BillingRun,
  BillingRunVersionInput,
  BillingStatement,
  BillingStatementLine,
  BillingStorageSnapshot,
  CaptureStorageSnapshotsInput,
  CreateBillingAdjustmentInput,
  CreateBillingRunInput,
  IngestBillableEventInput,
  ListBillableEventsQuery,
  ListBillingAdjustmentsQuery,
  ListBillingRunsQuery,
  ListBillingStatementsQuery,
  RejectBillingAdjustmentInput,
} from '@ops/contracts';
import { WH13_APPROVE_ROLES, WH13_PREPARE_ROLES } from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06Repository } from '../wh06/wh06.repository.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  Wh13Repository,
  type BillableEventRow,
  type BillingActivityCatalogRow,
  type BillingAdjustmentRow,
  type BillingRunRow,
  type BillingStatementLineRow,
  type BillingStatementRow,
  type BillingStorageSnapshotRow,
  type DbClient,
} from './wh13.repository.js';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toDateOnly(value: Date | string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? s.slice(0, 10) : parsed.toISOString().slice(0, 10);
}

function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) return;
  if (principal.warehouseIds.length === 0 || !principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have access to this warehouse.',
    });
  }
}

function assertHasRole(principal: RequestPrincipal, roles: readonly string[]): void {
  if (!principal.roles.some((r) => roles.includes(r))) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform this action.',
    });
  }
}

function getEffectiveWarehouseIds(
  principal: RequestPrincipal,
  requestedWarehouseId?: string,
): string[] | undefined {
  if (requestedWarehouseId) {
    assertWarehouseScope(principal, requestedWarehouseId);
    return [requestedWarehouseId];
  }
  if (principal.hasGlobalWarehouseAccess) return undefined;
  if (principal.warehouseIds.length === 0) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'No warehouse access is assigned to this user.',
    });
  }
  return principal.warehouseIds;
}

function generateCode(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = randomUUID().slice(0, 8).toUpperCase();
  return `${prefix}-${datePart}-${suffix}`;
}

function computeFingerprint(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function mapCatalogItem(row: BillingActivityCatalogRow): BillingActivityCatalogItem {
  return {
    activityType: row.activity_type as BillingActivityCatalogItem['activityType'],
    sourceModule: row.source_module as BillingActivityCatalogItem['sourceModule'],
    chargeCategory: row.charge_category as BillingActivityCatalogItem['chargeCategory'],
    defaultBillingUnit: row.default_billing_unit as BillingActivityCatalogItem['defaultBillingUnit'],
    description: row.description,
    isActive: row.is_active,
    createdAt: toIso(row.created_at),
  };
}

function mapStorageSnapshot(row: BillingStorageSnapshotRow): BillingStorageSnapshot {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    snapshotDateUtc: toDateOnly(row.snapshot_date_utc),
    locationId: row.location_id,
    productId: row.product_id,
    stockState: row.stock_state as BillingStorageSnapshot['stockState'],
    onHandQtyBase: Number(row.on_hand_qty_base),
    firstReceivedAt: toIso(row.first_received_at),
    isBillableState: row.is_billable_state,
    freeStorageDaysApplied: row.free_storage_days_applied,
    billableUnits: Number(row.billable_units),
    billableBinDays: Number(row.billable_bin_days),
    createdAt: toIso(row.created_at),
  };
}

function mapBillableEvent(row: BillableEventRow): BillableEvent {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    clientId: row.client_id,
    clientName: row.client_name,
    sourceModule: row.source_module as BillableEvent['sourceModule'],
    sourceEntityType: row.source_entity_type,
    sourceEntityId: row.source_entity_id,
    activityType: row.activity_type as BillableEvent['activityType'],
    chargeCategory: row.charge_category as BillableEvent['chargeCategory'],
    billingUnit: row.billing_unit as BillableEvent['billingUnit'],
    quantity: Number(row.quantity),
    eventTimestamp: toIso(row.event_timestamp),
    contractId: row.contract_id,
    contractVersion: row.contract_version,
    rateCardRuleId: row.rate_card_rule_id,
    rateAmount: row.rate_amount !== null ? Number(row.rate_amount) : null,
    calculatedAmount: row.calculated_amount !== null ? Number(row.calculated_amount) : null,
    currency: row.currency,
    status: row.status as BillableEvent['status'],
    holdReason: row.hold_reason,
    billingRunId: row.billing_run_id,
    version: row.version,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapStatementLine(row: BillingStatementLineRow): BillingStatementLine {
  return {
    id: row.id,
    statementId: row.statement_id,
    lineType: row.line_type as BillingStatementLine['lineType'],
    billableEventId: row.billable_event_id,
    activityType: row.activity_type,
    chargeCategory: row.charge_category as BillingStatementLine['chargeCategory'],
    billingUnit: row.billing_unit as BillingStatementLine['billingUnit'],
    quantity: Number(row.quantity),
    rateAmount: Number(row.rate_amount),
    rawAmount: Number(row.raw_amount),
    roundedAmount: Number(row.rounded_amount),
    createdAt: toIso(row.created_at),
  };
}

function mapAdjustment(row: BillingAdjustmentRow): BillingAdjustment {
  return {
    id: row.id,
    adjustmentNumber: row.adjustment_number,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    statementId: row.statement_id,
    billableEventId: row.billable_event_id,
    adjustmentType: row.adjustment_type as BillingAdjustment['adjustmentType'],
    amount: Number(row.amount),
    reason: row.reason,
    status: row.status as BillingAdjustment['status'],
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    approvedBy: row.approved_by,
    approvedByName: row.approved_by_name ?? null,
    approvedAt: row.approved_at ? toIso(row.approved_at) : null,
    rejectionReason: row.rejection_reason,
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapStatement(
  row: BillingStatementRow,
  lines?: BillingStatementLine[],
  adjustments?: BillingAdjustment[],
): BillingStatement {
  return {
    id: row.id,
    statementNumber: row.statement_number,
    billingRunId: row.billing_run_id,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    clientId: row.client_id,
    clientName: row.client_name,
    contractId: row.contract_id,
    contractVersion: row.contract_version,
    currency: row.currency,
    periodStartUtc: toIso(row.period_start_utc),
    periodEndUtc: toIso(row.period_end_utc),
    chargesSubtotal: Number(row.charges_subtotal),
    minimumBillingTopup: Number(row.minimum_billing_topup),
    preTaxTotal: Number(row.pre_tax_total),
    taxRatePercent: row.tax_rate_percent !== null ? Number(row.tax_rate_percent) : null,
    taxAmount: Number(row.tax_amount),
    statementTotal: Number(row.statement_total),
    status: row.status as BillingStatement['status'],
    finalizedAt: row.finalized_at ? toIso(row.finalized_at) : null,
    ...(row.payment_status ? { paymentStatus: row.payment_status as BillingStatement['paymentStatus'] } : {}),
    ...(row.due_date_utc !== undefined ? { dueDateUtc: row.due_date_utc ? toIso(row.due_date_utc) : null } : {}),
    ...(row.paid_at !== undefined ? { paidAt: row.paid_at ? toIso(row.paid_at) : null } : {}),
    ...(row.last_reminder_sent_at !== undefined
      ? { lastReminderSentAt: row.last_reminder_sent_at ? toIso(row.last_reminder_sent_at) : null }
      : {}),
    ...(row.reminder_count !== undefined ? { reminderCount: Number(row.reminder_count) } : {}),
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    ...(lines ? { lines } : {}),
    ...(adjustments ? { adjustments } : {}),
  };
}

function mapBillingRun(row: BillingRunRow, statement?: BillingStatement | null): BillingRun {
  return {
    id: row.id,
    runNumber: row.run_number,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    clientId: row.client_id,
    clientName: row.client_name,
    periodStartUtc: toIso(row.period_start_utc),
    periodEndUtc: toIso(row.period_end_utc),
    status: row.status as BillingRun['status'],
    preparedBy: row.prepared_by,
    preparedByName: row.prepared_by_name,
    approvedBy: row.approved_by,
    approvedByName: row.approved_by_name ?? null,
    approvedAt: row.approved_at ? toIso(row.approved_at) : null,
    finalizedAt: row.finalized_at ? toIso(row.finalized_at) : null,
    failureReason: row.failure_reason,
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    ...(statement !== undefined ? { statement } : {}),
  };
}

export class Wh13Service {
  private readonly repo: Wh13Repository;
  private readonly wh06Repo: Wh06Repository;
  private readonly notifications: NotificationsService;

  constructor(private readonly pool: DbPool) {
    this.repo = new Wh13Repository(pool);
    this.wh06Repo = new Wh06Repository();
    this.notifications = new NotificationsService(pool);
  }

  private async resolveActiveContractAndRate(
    db: DbClient,
    params: {
      warehouseId: string;
      clientId: string;
      asOfDateUtc: string;
      chargeCategory: string;
      activityType: string;
      billingUnit: string;
      environmentFilter?: string | null;
    },
  ): Promise<{
    contractId: string | null;
    contractVersion: number | null;
    currency: string;
    freeStorageDays: number;
    minimumBillingAmount: string;
    rateCardRuleId: string | null;
    rateAmount: string | null;
  }> {
    const clientRes = await db.query<{ currency: string }>(
      `SELECT currency FROM clients WHERE id = $1`,
      [params.clientId],
    );
    const currency = clientRes.rows[0]?.currency ?? 'INR';

    const contractRes = await db.query<{
      id: string;
      version: number;
      free_storage_days: number;
      minimum_billing_amount: string;
    }>(
      `SELECT id, version, free_storage_days, minimum_billing_amount::text
       FROM client_contracts
       WHERE client_id = $1
         AND warehouse_id = $2
         AND status = 'active'
         AND effective_date <= $3::date
         AND (expiry_date IS NULL OR expiry_date >= $3::date)
       ORDER BY version DESC
       LIMIT 1`,
      [params.clientId, params.warehouseId, params.asOfDateUtc],
    );

    const contract = contractRes.rows[0];
    if (!contract) {
      return {
        contractId: null,
        contractVersion: null,
        currency,
        freeStorageDays: 0,
        minimumBillingAmount: '0.00',
        rateCardRuleId: null,
        rateAmount: null,
      };
    }

    const ruleRes = await db.query<{ id: string; rate_amount: string }>(
      `SELECT id, rate_amount::text
       FROM rate_card_rules
       WHERE contract_id = $1
         AND charge_category = $2
         AND activity_type = $3
         AND billing_unit = $4
         AND (environment_filter IS NULL OR environment_filter = $5)
       ORDER BY (environment_filter IS NOT NULL) DESC
       LIMIT 1`,
      [
        contract.id,
        params.chargeCategory,
        params.activityType,
        params.billingUnit,
        params.environmentFilter ?? null,
      ],
    );

    const rule = ruleRes.rows[0];
    return {
      contractId: contract.id,
      contractVersion: contract.version,
      currency,
      freeStorageDays: contract.free_storage_days,
      minimumBillingAmount: contract.minimum_billing_amount,
      rateCardRuleId: rule?.id ?? null,
      rateAmount: rule?.rate_amount ?? null,
    };
  }

  async listActivityCatalog(): Promise<BillingActivityCatalogItem[]> {
    const rows = await this.repo.listActivityCatalog(this.pool);
    return rows.map(mapCatalogItem);
  }

  async captureStorageSnapshots(
    principal: RequestPrincipal,
    input: CaptureStorageSnapshotsInput,
    actor: AuditActorContext,
  ): Promise<BillingStorageSnapshot[]> {
    assertHasRole(principal, WH13_PREPARE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const captured: BillingStorageSnapshotRow[] = [];

    await withTransaction(this.pool, async (tx) => {
      const allocRes = await tx.query<{ is_active: boolean }>(
        `SELECT is_active FROM client_warehouse_allocations WHERE client_id = $1 AND warehouse_id = $2`,
        [input.clientId, input.warehouseId],
      );
      if (!allocRes.rows[0]?.is_active) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Client is not actively allocated to this warehouse.',
        });
      }

      const contractInfo = await this.resolveActiveContractAndRate(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        asOfDateUtc: input.snapshotDateUtc,
        chargeCategory: 'storage',
        activityType: 'storage_daily_unit',
        billingUnit: 'unit',
      });

      const freeDays = contractInfo.freeStorageDays;
      const balancesRes = await tx.query<{
        location_id: string;
        product_id: string;
        stock_state: string;
        qty: string;
        first_received_at: Date | string;
      }>(
        `SELECT location_id, product_id, stock_state,
                SUM(on_hand_qty_base)::text AS qty,
                MIN(first_received_at) AS first_received_at
         FROM inventory_balances
         WHERE warehouse_id = $1
           AND client_id = $2
           AND on_hand_qty_base > 0
         GROUP BY location_id, product_id, stock_state`,
        [input.warehouseId, input.clientId],
      );

      for (const bal of balancesRes.rows) {
        const isBillableState = bal.stock_state !== 'quarantined';
        const snapId = randomUUID();
        const insRes = await tx.query<BillingStorageSnapshotRow>(
          `INSERT INTO billing_storage_snapshots (
            id, warehouse_id, client_id, snapshot_date_utc, location_id, product_id,
            stock_state, on_hand_qty_base, first_received_at, is_billable_state,
            free_storage_days_applied, billable_units, billable_bin_days
          ) VALUES (
            $1, $2, $3, $4::date, $5, $6,
            $7, $8::numeric, $9::timestamptz, $10,
            $11,
            CASE
              WHEN $10 = false THEN 0
              WHEN ($4::date - ($9::timestamptz AT TIME ZONE 'UTC')::date) < $11 THEN 0
              ELSE $8::numeric
            END,
            CASE
              WHEN $10 = false THEN 0
              WHEN ($4::date - ($9::timestamptz AT TIME ZONE 'UTC')::date) < $11 THEN 0
              ELSE 1
            END
          )
          ON CONFLICT (warehouse_id, client_id, snapshot_date_utc, location_id, product_id, stock_state)
          DO NOTHING
          RETURNING *`,
          [
            snapId,
            input.warehouseId,
            input.clientId,
            input.snapshotDateUtc,
            bal.location_id,
            bal.product_id,
            bal.stock_state,
            bal.qty,
            toIso(bal.first_received_at),
            isBillableState,
            freeDays,
          ],
        );
        if (insRes.rows[0]) {
          captured.push(insRes.rows[0]);
        }
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_storage_snapshot',
        entityId: input.clientId,
        warehouseId: input.warehouseId,
        action: 'billing_storage_snapshots_captured',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { snapshotDateUtc: input.snapshotDateUtc, insertedCount: captured.length },
        reason: null,
      });
    });

    return captured.map(mapStorageSnapshot);
  }

  async listBillableEvents(
    principal: RequestPrincipal,
    query: ListBillableEventsQuery,
  ): Promise<{ items: BillableEvent[]; total: number }> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listBillableEvents(this.pool, {
      warehouseIds,
      clientId: query.clientId,
      status: query.status,
      activityType: query.activityType,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 25,
    });
    return { items: rows.map(mapBillableEvent), total };
  }

  async ingestBillableEvent(
    principal: RequestPrincipal,
    input: IngestBillableEventInput,
    actor: AuditActorContext,
  ): Promise<BillableEvent> {
    assertHasRole(principal, WH13_PREPARE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const fingerprint = computeFingerprint({
      warehouseId: input.warehouseId,
      clientId: input.clientId,
      sourceModule: input.sourceModule,
      sourceEntityType: input.sourceEntityType,
      sourceEntityId: input.sourceEntityId,
      activityType: input.activityType,
      billingUnit: input.billingUnit ?? null,
      quantity: input.quantity,
      eventTimestamp: input.eventTimestamp,
    });

    let eventIdOut = '';

    try {
      await withTransaction(this.pool, async (tx) => {
        const existingIdem = await this.repo.findBillableEventByIdempotencyKey(
          tx,
          input.warehouseId,
          input.idempotencyKey,
        );
        if (existingIdem) {
          if (existingIdem.request_fingerprint !== fingerprint) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Idempotency key already used with a different billable event payload.',
            });
          }
          eventIdOut = existingIdem.id;
          return;
        }

      const existingSource = await this.repo.findBillableEventBySource(
        tx,
        input.warehouseId,
        input.clientId,
        input.sourceModule,
        input.sourceEntityType,
        input.sourceEntityId,
        input.activityType,
      );
      if (existingSource) {
        if (existingSource.request_fingerprint !== fingerprint) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Source event already ingested for this activity_type with a different payload.',
          });
        }
        eventIdOut = existingSource.id;
        return;
      }

      const allocRes = await tx.query<{ is_active: boolean }>(
        `SELECT is_active FROM client_warehouse_allocations WHERE client_id = $1 AND warehouse_id = $2`,
        [input.clientId, input.warehouseId],
      );
      if (!allocRes.rows[0]?.is_active) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Client is not actively allocated to this warehouse.',
        });
      }

      const catItem = await this.repo.findActivityCatalogItem(tx, input.activityType);
      if (!catItem) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Unknown or inactive billing activity_type: ${input.activityType}`,
        });
      }

      const billingUnit = input.billingUnit ?? catItem.default_billing_unit;
      const asOfDateUtc = toDateOnly(input.eventTimestamp);

      const rateInfo = await this.resolveActiveContractAndRate(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        asOfDateUtc,
        chargeCategory: catItem.charge_category,
        activityType: input.activityType,
        billingUnit,
        environmentFilter: input.environmentFilter ?? null,
      });

      const hasRate = Boolean(rateInfo.contractId && rateInfo.rateCardRuleId && rateInfo.rateAmount !== null);
      const status = hasRate ? 'rated' : 'held_missing_rate';
      const holdReason = hasRate
        ? null
        : rateInfo.contractId
          ? `No matching rate_card_rule for (${catItem.charge_category}, ${input.activityType}, ${billingUnit})`
          : `No active client_contract for client on ${asOfDateUtc}`;

      const eventId = randomUUID();
      eventIdOut = eventId;

      await tx.query(
        `INSERT INTO billable_events (
          id, warehouse_id, client_id, source_module, source_entity_type, source_entity_id,
          activity_type, charge_category, billing_unit, environment_filter, quantity, event_timestamp,
          contract_id, contract_version, rate_card_rule_id, rate_amount,
          calculated_amount, currency, status, hold_reason,
          idempotency_key, request_fingerprint, created_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, $11::numeric, $12::timestamptz,
          $13, $14, $15, $16::numeric,
          CASE WHEN $16::numeric IS NOT NULL THEN ROUND($11::numeric * $16::numeric, 4) ELSE NULL END,
          $17, $18, $19,
          $20, $21, $22
        )`,
        [
          eventId,
          input.warehouseId,
          input.clientId,
          input.sourceModule,
          input.sourceEntityType,
          input.sourceEntityId,
          input.activityType,
          catItem.charge_category,
          billingUnit,
          input.environmentFilter ?? null,
          String(input.quantity),
          input.eventTimestamp,
          rateInfo.contractId,
          rateInfo.contractVersion,
          rateInfo.rateCardRuleId,
          rateInfo.rateAmount,
          rateInfo.currency,
          status,
          holdReason,
          input.idempotencyKey,
          fingerprint,
          actor.actorId,
        ],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billable_event',
        entityId: eventId,
        warehouseId: input.warehouseId,
        action: `billable_event_${status}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { activityType: input.activityType, status, contractVersion: rateInfo.contractVersion },
        reason: holdReason,
      });
    });
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        const existing = await this.repo.findBillableEventByIdempotencyKey(
          this.pool,
          input.warehouseId,
          input.idempotencyKey,
        );
        if (existing) {
          if (existing.request_fingerprint !== fingerprint) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Idempotency key already used with a different billable event payload.',
            });
          }
          eventIdOut = existing.id;
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    const created = await this.repo.findBillableEventById(this.pool, eventIdOut);
    return mapBillableEvent(created!);
  }

  async rerateBillableEvent(
    principal: RequestPrincipal,
    eventId: string,
    actor: AuditActorContext,
  ): Promise<BillableEvent> {
    assertHasRole(principal, WH13_PREPARE_ROLES);

    await withTransaction(this.pool, async (tx) => {
      const evt = await this.repo.findBillableEventById(tx, eventId, true);
      if (!evt) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billable event not found.' });
      }
      assertWarehouseScope(principal, evt.warehouse_id);

      if (!['held_missing_rate', 'held_exception', 'detected', 'validated'].includes(evt.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot re-rate billable event in status ${evt.status}.`,
        });
      }

      const asOfDateUtc = toDateOnly(evt.event_timestamp);
      const rateInfo = await this.resolveActiveContractAndRate(tx, {
        warehouseId: evt.warehouse_id,
        clientId: evt.client_id,
        asOfDateUtc,
        chargeCategory: evt.charge_category,
        activityType: evt.activity_type,
        billingUnit: evt.billing_unit,
        environmentFilter: evt.environment_filter ?? null,
      });

      if (!rateInfo.contractId || !rateInfo.rateCardRuleId || rateInfo.rateAmount === null) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Still missing active contract or matching rate_card_rule.',
        });
      }

      await tx.query(
        `UPDATE billable_events
         SET contract_id = $2,
             contract_version = $3,
             rate_card_rule_id = $4,
             rate_amount = $5::numeric,
             calculated_amount = ROUND(quantity * $5::numeric, 4),
             currency = $6,
             status = 'rated',
             hold_reason = NULL,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [
          evt.id,
          rateInfo.contractId,
          rateInfo.contractVersion,
          rateInfo.rateCardRuleId,
          rateInfo.rateAmount,
          rateInfo.currency,
        ],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billable_event',
        entityId: evt.id,
        warehouseId: evt.warehouse_id,
        action: 'billable_event_rerated',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: { status: evt.status },
        newValue: { status: 'rated', contractVersion: rateInfo.contractVersion },
        reason: null,
      });
    });

    const updated = await this.repo.findBillableEventById(this.pool, eventId);
    return mapBillableEvent(updated!);
  }

  private async loadBillingRunDetail(db: DbClient, runId: string): Promise<BillingRun> {
    const run = await this.repo.findBillingRunById(db, runId);
    if (!run) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing run not found.' });
    }
    const stmt = await this.repo.findStatementByRunId(db, runId);
    if (!stmt) {
      return mapBillingRun(run, null);
    }
    const [lines, adjustments] = await Promise.all([
      this.repo.listStatementLines(db, stmt.id),
      this.repo.listAdjustmentsByStatement(db, stmt.id),
    ]);
    return mapBillingRun(
      run,
      mapStatement(stmt, lines.map(mapStatementLine), adjustments.map(mapAdjustment)),
    );
  }

  async listBillingRuns(
    principal: RequestPrincipal,
    query: ListBillingRunsQuery,
  ): Promise<{ items: BillingRun[]; total: number }> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listBillingRuns(this.pool, {
      warehouseIds,
      clientId: query.clientId,
      status: query.status,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 25,
    });
    return { items: rows.map((r) => mapBillingRun(r)), total };
  }

  async getBillingRunById(principal: RequestPrincipal, runId: string): Promise<BillingRun> {
    const detail = await this.loadBillingRunDetail(this.pool, runId);
    assertWarehouseScope(principal, detail.warehouseId);
    return detail;
  }

  async createBillingRun(
    principal: RequestPrincipal,
    input: CreateBillingRunInput,
    actor: AuditActorContext,
  ): Promise<BillingRun> {
    assertHasRole(principal, WH13_PREPARE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const fingerprint = computeFingerprint({
      warehouseId: input.warehouseId,
      clientId: input.clientId,
      periodStartUtc: input.periodStartUtc,
      periodEndUtc: input.periodEndUtc,
      taxRatePercent: input.taxRatePercent ?? null,
    });

    let runIdOut = '';

    try {
      await withTransaction(this.pool, async (tx) => {
        const existingIdem = await this.repo.findBillingRunByIdempotencyKey(
          tx,
          input.warehouseId,
          input.idempotencyKey,
        );
      if (existingIdem) {
        if (existingIdem.request_fingerprint !== fingerprint) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key already used with a different billing run payload.',
          });
        }
        runIdOut = existingIdem.id;
        return;
      }

      const overlapRes = await tx.query<{ id: string }>(
        `SELECT id FROM billing_runs
         WHERE warehouse_id = $1
           AND client_id = $2
           AND period_start_utc < $4::timestamptz
           AND period_end_utc > $3::timestamptz
           AND status IN ('approved', 'finalized')`,
        [input.warehouseId, input.clientId, input.periodStartUtc, input.periodEndUtc],
      );
      if (overlapRes.rows[0]) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'An approved or finalized billing run already exists for an overlapping period.',
        });
      }

      const contractInfo = await this.resolveActiveContractAndRate(tx, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        asOfDateUtc: toDateOnly(input.periodEndUtc),
        chargeCategory: 'storage',
        activityType: 'storage_daily_unit',
        billingUnit: 'unit',
      });
      if (!contractInfo.contractId || contractInfo.contractVersion === null) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'No active client contract found for this warehouse and period.',
        });
      }

      const runId = randomUUID();
      runIdOut = runId;
      const runNumber = generateCode('BRN');
      const statementId = randomUUID();
      const statementNumber = generateCode('BST');

      await tx.query(
        `INSERT INTO billing_runs (
          id, run_number, warehouse_id, client_id, period_start_utc, period_end_utc,
          status, prepared_by, idempotency_key, request_fingerprint
        ) VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, 'pending_review', $7, $8, $9)`,
        [
          runId,
          runNumber,
          input.warehouseId,
          input.clientId,
          input.periodStartUtc,
          input.periodEndUtc,
          actor.actorId,
          input.idempotencyKey,
          fingerprint,
        ],
      );

      let effectiveTaxRate: string | null =
        input.taxRatePercent !== undefined && input.taxRatePercent !== null
          ? String(input.taxRatePercent)
          : null;
      if (effectiveTaxRate === null) {
        const contractTaxRes = await tx.query<{ default_tax_rate_percent: string | null }>(
          `SELECT default_tax_rate_percent::text FROM client_contracts WHERE id = $1`,
          [contractInfo.contractId],
        );
        effectiveTaxRate = contractTaxRes.rows[0]?.default_tax_rate_percent ?? null;
      }

      await tx.query(
        `INSERT INTO billing_statements (
          id, statement_number, billing_run_id, warehouse_id, client_id,
          contract_id, contract_version, currency,
          period_start_utc, period_end_utc, tax_rate_percent, status
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8,
          $9::timestamptz, $10::timestamptz, $11::numeric, 'draft'
        )`,
        [
          statementId,
          statementNumber,
          runId,
          input.warehouseId,
          input.clientId,
          contractInfo.contractId,
          contractInfo.contractVersion,
          contractInfo.currency,
          input.periodStartUtc,
          input.periodEndUtc,
          effectiveTaxRate,
        ],
      );

      // Collect unbilled rated events in half-open [start, periodEndUtc)
      const eventsRes = await tx.query<BillableEventRow>(
        `SELECT * FROM billable_events
         WHERE warehouse_id = $1
           AND client_id = $2
           AND status = 'rated'
           AND billing_run_id IS NULL
           AND event_timestamp < $3::timestamptz
         ORDER BY event_timestamp ASC
         FOR UPDATE`,
        [input.warehouseId, input.clientId, input.periodEndUtc],
      );

      for (const evt of eventsRes.rows) {
        await tx.query(
          `INSERT INTO billing_statement_lines (
            id, statement_id, line_type, billable_event_id, activity_type,
            charge_category, billing_unit, quantity, rate_amount,
            raw_amount, rounded_amount
          ) VALUES (
            $1, $2, 'event_charge', $3, $4,
            $5, $6, $7::numeric, $8::numeric,
            $9::numeric, ROUND($9::numeric, 2)
          )`,
          [
            randomUUID(),
            statementId,
            evt.id,
            evt.activity_type,
            evt.charge_category,
            evt.billing_unit,
            String(evt.quantity),
            String(evt.rate_amount ?? '0'),
            String(evt.calculated_amount ?? '0'),
          ],
        );

        await tx.query(
          `UPDATE billable_events
           SET status = 'included_in_run',
               billing_run_id = $2,
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [evt.id, runId],
        );
      }

      // Include unbilled storage snapshots in half-open [start, end) and mark them billed
      if (contractInfo.rateCardRuleId && contractInfo.rateAmount !== null) {
        const storRes = await tx.query<{ billable_units: string }>(
          `UPDATE billing_storage_snapshots
           SET billing_run_id = $5
           WHERE id IN (
             SELECT id FROM billing_storage_snapshots
             WHERE warehouse_id = $1
               AND client_id = $2
               AND is_billable_state = true
               AND billing_run_id IS NULL
               AND snapshot_date_utc >= ($3::timestamptz AT TIME ZONE 'UTC')::date
               AND snapshot_date_utc < ($4::timestamptz AT TIME ZONE 'UTC')::date
             FOR UPDATE
           )
           RETURNING billable_units::text AS billable_units`,
          [input.warehouseId, input.clientId, input.periodStartUtc, input.periodEndUtc, runId],
        );
        const totalUnitsNum = storRes.rows.reduce((sum, r) => sum + Number(r.billable_units), 0);
        const totalUnits = String(totalUnitsNum);
        if (totalUnitsNum > 0) {
          await tx.query(
            `INSERT INTO billing_statement_lines (
              id, statement_id, line_type, billable_event_id, activity_type,
              charge_category, billing_unit, quantity, rate_amount,
              raw_amount, rounded_amount
            ) VALUES (
              $1, $2, 'storage_accrual', NULL, 'storage_daily_unit',
              'storage', 'unit', $3::numeric, $4::numeric,
              ROUND($3::numeric * $4::numeric, 4),
              ROUND(ROUND($3::numeric * $4::numeric, 4), 2)
            )`,
            [randomUUID(), statementId, totalUnits, contractInfo.rateAmount],
          );
        }
      }

      // Compute subtotal in PostgreSQL NUMERIC(12,2) and apply minimum_billing_amount top-up if needed
      const subRes = await tx.query<{ subtotal: string }>(
        `SELECT COALESCE(SUM(rounded_amount), 0)::numeric(12,2)::text AS subtotal
         FROM billing_statement_lines
         WHERE statement_id = $1`,
        [statementId],
      );
      const chargesSubtotal = subRes.rows[0]?.subtotal ?? '0.00';

      await tx.query(
        `INSERT INTO billing_statement_lines (
          id, statement_id, line_type, billable_event_id, activity_type,
          charge_category, billing_unit, quantity, rate_amount,
          raw_amount, rounded_amount
        )
        SELECT
          $1, $2, 'minimum_topup', NULL, 'minimum_billing_topup',
          'special', 'order', 1,
          GREATEST(0, $3::numeric - $4::numeric),
          GREATEST(0, $3::numeric - $4::numeric),
          ROUND(GREATEST(0, $3::numeric - $4::numeric), 2)
        WHERE $3::numeric > $4::numeric`,
        [randomUUID(), statementId, contractInfo.minimumBillingAmount, chargesSubtotal],
      );

      await tx.query(
        `UPDATE billing_statements bs
         SET charges_subtotal = $2::numeric(12,2),
             minimum_billing_topup = COALESCE((
               SELECT rounded_amount FROM billing_statement_lines
               WHERE statement_id = $1 AND line_type = 'minimum_topup'
             ), 0)::numeric(12,2),
             pre_tax_total = (
               $2::numeric(12,2) + COALESCE((
                 SELECT rounded_amount FROM billing_statement_lines
                 WHERE statement_id = $1 AND line_type = 'minimum_topup'
               ), 0)::numeric(12,2)
             )::numeric(12,2),
             tax_amount = CASE
               WHEN bs.tax_rate_percent IS NOT NULL THEN
                 ROUND(
                   ($2::numeric(12,2) + COALESCE((
                     SELECT rounded_amount FROM billing_statement_lines
                     WHERE statement_id = $1 AND line_type = 'minimum_topup'
                   ), 0)::numeric(12,2)) * (bs.tax_rate_percent / 100),
                   2
                 )
               ELSE 0::numeric(12,2)
             END,
             statement_total = (
               $2::numeric(12,2) + COALESCE((
                 SELECT rounded_amount FROM billing_statement_lines
                 WHERE statement_id = $1 AND line_type = 'minimum_topup'
               ), 0)::numeric(12,2) + CASE
                 WHEN bs.tax_rate_percent IS NOT NULL THEN
                   ROUND(
                     ($2::numeric(12,2) + COALESCE((
                       SELECT rounded_amount FROM billing_statement_lines
                       WHERE statement_id = $1 AND line_type = 'minimum_topup'
                     ), 0)::numeric(12,2)) * (bs.tax_rate_percent / 100),
                     2
                   )
                 ELSE 0::numeric(12,2)
               END
             )::numeric(12,2),
             updated_at = CURRENT_TIMESTAMP
         WHERE bs.id = $1`,
        [statementId, chargesSubtotal],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_run',
        entityId: runId,
        warehouseId: input.warehouseId,
        action: 'billing_run_created',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { runNumber, statementNumber, includedEvents: eventsRes.rows.length },
        reason: null,
      });
    });
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        const existing = await this.repo.findBillingRunByIdempotencyKey(
          this.pool,
          input.warehouseId,
          input.idempotencyKey,
        );
        if (existing) {
          if (existing.request_fingerprint !== fingerprint) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Idempotency key already used with a different billing run payload.',
            });
          }
          runIdOut = existing.id;
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    return this.loadBillingRunDetail(this.pool, runIdOut);
  }

  async approveBillingRun(
    principal: RequestPrincipal,
    runId: string,
    input: BillingRunVersionInput,
    actor: AuditActorContext,
  ): Promise<BillingRun> {
    assertHasRole(principal, WH13_APPROVE_ROLES);

    await withTransaction(this.pool, async (tx) => {
      const run = await this.repo.findBillingRunById(tx, runId, true);
      if (!run) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing run not found.' });
      }
      assertWarehouseScope(principal, run.warehouse_id);

      if (run.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Billing run version conflict.' });
      }
      if (run.status !== 'pending_review') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot approve billing run in status ${run.status}.`,
        });
      }
      if (actor.actorId === run.prepared_by) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'The user who prepared this billing run cannot approve it.',
        });
      }

      await tx.query(
        `UPDATE billing_runs
         SET status = 'approved',
             approved_by = $2,
             approved_at = CURRENT_TIMESTAMP,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [runId, actor.actorId],
      );

      await tx.query(
        `UPDATE billing_statements
         SET status = 'approved',
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE billing_run_id = $1`,
        [runId],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_run',
        entityId: runId,
        warehouseId: run.warehouse_id,
        action: 'billing_run_approved',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: { status: run.status },
        newValue: { status: 'approved' },
        reason: null,
      });
    });

    const detail = await this.loadBillingRunDetail(this.pool, runId);
    if (detail.statement) {
      try {
        const clientRes = await this.pool.query<{ display_name: string; billing_email: string | null }>(
          `SELECT display_name, billing_email FROM clients WHERE id = $1`,
          [detail.statement.clientId],
        );
        const billingEmail = clientRes.rows[0]?.billing_email?.trim();
        if (billingEmail) {
          const dueLabel = detail.statement.dueDateUtc ? detail.statement.dueDateUtc.slice(0, 10) : 'upon receipt';
          await this.notifications.dispatchNotification({
            idempotencyKey: `wh13:stmt-finalized:${detail.statement.id}`,
            eventType: 'billing.statement_finalized',
            channels: ['email'],
            clientId: detail.statement.clientId,
            recipientAddress: billingEmail,
            subject: `Billing Statement ${detail.statement.statementNumber} Finalized`,
            body: `Hello ${clientRes.rows[0]?.display_name ?? 'Client'},\n\nYour billing statement ${detail.statement.statementNumber} for ${detail.statement.currency} ${detail.statement.statementTotal.toFixed(2)} has been finalized. Payment is due by ${dueLabel}.\n\nYou can view and download the PDF statement in your Client Portal.`,
            payload: {
              statementId: detail.statement.id,
              statementNumber: detail.statement.statementNumber,
              statementTotal: detail.statement.statementTotal,
              currency: detail.statement.currency,
              dueDateUtc: detail.statement.dueDateUtc ?? null,
            },
          });
        }
      } catch {
        // Non-blocking email dispatch
      }
    }
    return detail;
  }

  async finalizeBillingRun(
    principal: RequestPrincipal,
    runId: string,
    input: BillingRunVersionInput,
    actor: AuditActorContext,
  ): Promise<BillingRun> {
    assertHasRole(principal, WH13_APPROVE_ROLES);

    await withTransaction(this.pool, async (tx) => {
      const run = await this.repo.findBillingRunById(tx, runId, true);
      if (!run) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing run not found.' });
      }
      assertWarehouseScope(principal, run.warehouse_id);

      if (run.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Billing run version conflict.' });
      }
      if (run.status !== 'approved') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot finalize billing run in status ${run.status}.`,
        });
      }

      await tx.query(
        `UPDATE billing_runs
         SET status = 'finalized',
             finalized_at = CURRENT_TIMESTAMP,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [runId],
      );

      const finalizedStmtRes = await tx.query<{
        id: string;
        statement_number: string;
        client_id: string;
        currency: string;
        statement_total: string;
        due_date_utc: Date | string | null;
      }>(
        `UPDATE billing_statements
         SET status = 'finalized',
             finalized_at = CURRENT_TIMESTAMP,
             due_date_utc = COALESCE(
               due_date_utc,
               CURRENT_TIMESTAMP + (COALESCE((SELECT payment_terms_days FROM clients WHERE id = billing_statements.client_id), 15) * INTERVAL '1 day')
             ),
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE billing_run_id = $1
         RETURNING id, statement_number, client_id, currency, statement_total::text, due_date_utc`,
        [runId],
      );

      // Idempotent client portal notification on finalization (safe if portal table absent in legacy pg-mem tests)
      const stmtRow = finalizedStmtRes.rows[0];
      if (stmtRow) {
        try {
          await tx.query('SAVEPOINT portal_notif_sp');
          await tx.query(
            `INSERT INTO client_notifications (id, client_id, category, severity, title, message, entity_type, entity_id)
             SELECT $1, $2, 'billing', 'info', $3, $4, 'billing_statement', $5
             WHERE NOT EXISTS (
               SELECT 1 FROM client_notifications
               WHERE entity_type = 'billing_statement' AND entity_id = $5
             )`,
            [
              randomUUID(),
              stmtRow.client_id,
              `Billing Statement ${stmtRow.statement_number} Finalized`,
              `Statement ${stmtRow.statement_number} (${stmtRow.currency} ${Number(stmtRow.statement_total).toFixed(2)}) is now finalized and available for PDF download.`,
              stmtRow.id,
            ],
          );
          await tx.query('RELEASE SAVEPOINT portal_notif_sp');
        } catch {
          await tx.query('ROLLBACK TO SAVEPOINT portal_notif_sp').catch(() => undefined);
        }
      }

      await tx.query(
        `UPDATE billable_events
         SET status = 'finalized',
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE billing_run_id = $1 AND status = 'included_in_run'`,
        [runId],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_run',
        entityId: runId,
        warehouseId: run.warehouse_id,
        action: 'billing_run_finalized',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: { status: run.status },
        newValue: { status: 'finalized' },
        reason: null,
      });
    });

    const detail = await this.loadBillingRunDetail(this.pool, runId);
    if (detail.statement) {
      try {
        const clientRes = await this.pool.query<{ display_name: string; billing_email: string | null }>(
          `SELECT display_name, billing_email FROM clients WHERE id = $1`,
          [detail.statement.clientId],
        );
        const billingEmail = clientRes.rows[0]?.billing_email?.trim();
        if (billingEmail) {
          const dueLabel = detail.statement.dueDateUtc ? detail.statement.dueDateUtc.slice(0, 10) : 'upon receipt';
          await this.notifications.dispatchNotification({
            idempotencyKey: `wh13:stmt-finalized:${detail.statement.id}`,
            eventType: 'billing.statement_finalized',
            channels: ['email'],
            clientId: detail.statement.clientId,
            recipientAddress: billingEmail,
            subject: `Billing Statement ${detail.statement.statementNumber} Finalized`,
            body: `Hello ${clientRes.rows[0]?.display_name ?? 'Client'},\n\nYour billing statement ${detail.statement.statementNumber} for ${detail.statement.currency} ${detail.statement.statementTotal.toFixed(2)} has been finalized. Payment is due by ${dueLabel}.\n\nYou can view and download the PDF statement in your Client Portal.`,
            payload: {
              statementId: detail.statement.id,
              statementNumber: detail.statement.statementNumber,
              statementTotal: detail.statement.statementTotal,
              currency: detail.statement.currency,
              dueDateUtc: detail.statement.dueDateUtc ?? null,
            },
          });
        }
      } catch {
        // Non-blocking email dispatch
      }
    }
    return detail;
  }

  async cancelBillingRun(
    principal: RequestPrincipal,
    runId: string,
    input: BillingRunVersionInput,
    actor: AuditActorContext,
  ): Promise<BillingRun> {
    assertHasRole(principal, WH13_PREPARE_ROLES);

    await withTransaction(this.pool, async (tx) => {
      const run = await this.repo.findBillingRunById(tx, runId, true);
      if (!run) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing run not found.' });
      }
      assertWarehouseScope(principal, run.warehouse_id);

      if (run.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Billing run version conflict.' });
      }
      if (!['draft', 'pending_review', 'failed'].includes(run.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot cancel billing run in status ${run.status}.`,
        });
      }

      await tx.query(
        `UPDATE billable_events
         SET status = 'rated',
             billing_run_id = NULL,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE billing_run_id = $1 AND status = 'included_in_run'`,
        [runId],
      );

      await tx.query(
        `UPDATE billing_storage_snapshots
         SET billing_run_id = NULL
         WHERE billing_run_id = $1`,
        [runId],
      );

      await tx.query(
        `UPDATE billing_runs
         SET status = 'cancelled',
             failure_reason = $2,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [runId, input.reason ?? 'Cancelled'],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_run',
        entityId: runId,
        warehouseId: run.warehouse_id,
        action: 'billing_run_cancelled',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: { status: run.status },
        newValue: { status: 'cancelled' },
        reason: input.reason ?? null,
      });
    });

    const detail = await this.loadBillingRunDetail(this.pool, runId);
    if (detail.statement) {
      try {
        const clientRes = await this.pool.query<{ display_name: string; billing_email: string | null }>(
          `SELECT display_name, billing_email FROM clients WHERE id = $1`,
          [detail.statement.clientId],
        );
        const billingEmail = clientRes.rows[0]?.billing_email?.trim();
        if (billingEmail) {
          const dueLabel = detail.statement.dueDateUtc ? detail.statement.dueDateUtc.slice(0, 10) : 'upon receipt';
          await this.notifications.dispatchNotification({
            idempotencyKey: `wh13:stmt-finalized:${detail.statement.id}`,
            eventType: 'billing.statement_finalized',
            channels: ['email'],
            clientId: detail.statement.clientId,
            recipientAddress: billingEmail,
            subject: `Billing Statement ${detail.statement.statementNumber} Finalized`,
            body: `Hello ${clientRes.rows[0]?.display_name ?? 'Client'},\n\nYour billing statement ${detail.statement.statementNumber} for ${detail.statement.currency} ${detail.statement.statementTotal.toFixed(2)} has been finalized. Payment is due by ${dueLabel}.\n\nYou can view and download the PDF statement in your Client Portal.`,
            payload: {
              statementId: detail.statement.id,
              statementNumber: detail.statement.statementNumber,
              statementTotal: detail.statement.statementTotal,
              currency: detail.statement.currency,
              dueDateUtc: detail.statement.dueDateUtc ?? null,
            },
          });
        }
      } catch {
        // Non-blocking email dispatch
      }
    }
    return detail;
  }

  async listStatements(
    principal: RequestPrincipal,
    query: ListBillingStatementsQuery,
  ): Promise<{ items: BillingStatement[]; total: number }> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listStatements(this.pool, {
      warehouseIds,
      clientId: query.clientId,
      status: query.status,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 25,
    });
    return { items: rows.map((r) => mapStatement(r)), total };
  }

  async getStatementById(
    principal: RequestPrincipal,
    statementId: string,
  ): Promise<BillingStatement> {
    const stmt = await this.repo.findStatementById(this.pool, statementId);
    if (!stmt) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing statement not found.' });
    }
    assertWarehouseScope(principal, stmt.warehouse_id);
    const [lines, adjustments] = await Promise.all([
      this.repo.listStatementLines(this.pool, stmt.id),
      this.repo.listAdjustmentsByStatement(this.pool, stmt.id),
    ]);
    return mapStatement(stmt, lines.map(mapStatementLine), adjustments.map(mapAdjustment));
  }

  async listAdjustments(
    principal: RequestPrincipal,
    query: ListBillingAdjustmentsQuery,
  ): Promise<{ items: BillingAdjustment[]; total: number }> {
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listAdjustments(this.pool, {
      warehouseIds,
      statementId: query.statementId,
      status: query.status,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 25,
    });
    return { items: rows.map(mapAdjustment), total };
  }

  async createAdjustment(
    principal: RequestPrincipal,
    input: CreateBillingAdjustmentInput,
    actor: AuditActorContext,
  ): Promise<BillingAdjustment> {
    assertHasRole(principal, WH13_PREPARE_ROLES);

    const fingerprint = computeFingerprint({
      statementId: input.statementId,
      billableEventId: input.billableEventId ?? null,
      adjustmentType: input.adjustmentType,
      amount: input.amount,
      reason: input.reason,
    });

    let adjIdOut = '';

    try {
      await withTransaction(this.pool, async (tx) => {
        const stmt = await this.repo.findStatementById(tx, input.statementId);
        if (!stmt) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing statement not found.' });
        }
        assertWarehouseScope(principal, stmt.warehouse_id);

        const parentRun = await this.repo.findBillingRunById(tx, stmt.billing_run_id);
        if (!parentRun || parentRun.status === 'cancelled' || parentRun.status === 'failed') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Cannot create adjustment for statement of ${parentRun?.status ?? 'missing'} billing run.`,
          });
        }

        if (input.billableEventId) {
          const evt = await this.repo.findBillableEventById(tx, input.billableEventId);
          if (!evt) {
            throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billable event not found.' });
          }
          if (evt.warehouse_id !== stmt.warehouse_id || evt.client_id !== stmt.client_id) {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              message: 'Billable event does not belong to the statement warehouse and client.',
            });
          }
        }

      const existingIdem = await this.repo.findAdjustmentByIdempotencyKey(
        tx,
        stmt.warehouse_id,
        input.idempotencyKey,
      );
      if (existingIdem) {
        if (existingIdem.request_fingerprint !== fingerprint) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key already used with a different adjustment payload.',
          });
        }
        adjIdOut = existingIdem.id;
        return;
      }

      const adjId = randomUUID();
      adjIdOut = adjId;
      const adjNumber = generateCode('BAD');

      await tx.query(
        `INSERT INTO billing_adjustments (
          id, adjustment_number, warehouse_id, client_id, statement_id, billable_event_id,
          adjustment_type, amount, reason, status, created_by,
          idempotency_key, request_fingerprint
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, ROUND($8::numeric, 2), $9, 'pending_approval', $10,
          $11, $12
        )`,
        [
          adjId,
          adjNumber,
          stmt.warehouse_id,
          stmt.client_id,
          stmt.id,
          input.billableEventId ?? null,
          input.adjustmentType,
          String(input.amount),
          input.reason,
          actor.actorId,
          input.idempotencyKey,
          fingerprint,
        ],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_adjustment',
        entityId: adjId,
        warehouseId: stmt.warehouse_id,
        action: 'billing_adjustment_created',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: null,
        newValue: {
          adjustmentNumber: adjNumber,
          statementId: stmt.id,
          adjustmentType: input.adjustmentType,
          amount: input.amount,
        },
        reason: input.reason,
      });
    });
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        const stmt = await this.repo.findStatementById(this.pool, input.statementId);
        const existing = stmt
          ? await this.repo.findAdjustmentByIdempotencyKey(this.pool, stmt.warehouse_id, input.idempotencyKey)
          : null;
        if (existing) {
          if (existing.request_fingerprint !== fingerprint) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Idempotency key already used with a different adjustment payload.',
            });
          }
          adjIdOut = existing.id;
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    const created = await this.repo.findAdjustmentById(this.pool, adjIdOut);
    return mapAdjustment(created!);
  }

  async approveAdjustment(
    principal: RequestPrincipal,
    adjustmentId: string,
    input: ApproveBillingAdjustmentInput,
    actor: AuditActorContext,
  ): Promise<BillingAdjustment> {
    assertHasRole(principal, WH13_APPROVE_ROLES);

    await withTransaction(this.pool, async (tx) => {
      const adj = await this.repo.findAdjustmentById(tx, adjustmentId, true);
      if (!adj) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing adjustment not found.' });
      }
      assertWarehouseScope(principal, adj.warehouse_id);

      if (adj.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Adjustment version conflict.' });
      }
      if (adj.status !== 'pending_approval') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Adjustment cannot be approved in status ${adj.status}.`,
        });
      }
      if (actor.actorId === adj.created_by) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'The user who created this adjustment cannot approve it.',
        });
      }

      await tx.query(
        `UPDATE billing_adjustments
         SET status = 'approved',
             approved_by = $2,
             approved_at = CURRENT_TIMESTAMP,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [adjustmentId, actor.actorId],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_adjustment',
        entityId: adjustmentId,
        warehouseId: adj.warehouse_id,
        action: 'billing_adjustment_approved',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: { status: adj.status },
        newValue: { status: 'approved' },
        reason: adj.reason,
      });
    });

    const updated = await this.repo.findAdjustmentById(this.pool, adjustmentId);
    return mapAdjustment(updated!);
  }

  async rejectAdjustment(
    principal: RequestPrincipal,
    adjustmentId: string,
    input: RejectBillingAdjustmentInput,
    actor: AuditActorContext,
  ): Promise<BillingAdjustment> {
    assertHasRole(principal, WH13_APPROVE_ROLES);

    await withTransaction(this.pool, async (tx) => {
      const adj = await this.repo.findAdjustmentById(tx, adjustmentId, true);
      if (!adj) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing adjustment not found.' });
      }
      assertWarehouseScope(principal, adj.warehouse_id);

      if (adj.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Adjustment version conflict.' });
      }
      if (adj.status !== 'pending_approval') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Adjustment cannot be rejected in status ${adj.status}.`,
        });
      }
      if (actor.actorId === adj.created_by) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'The user who created this adjustment cannot reject it.',
        });
      }

      await tx.query(
        `UPDATE billing_adjustments
         SET status = 'rejected',
             approved_by = $2,
             approved_at = CURRENT_TIMESTAMP,
             rejection_reason = $3,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [adjustmentId, actor.actorId, input.reason],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_adjustment',
        entityId: adjustmentId,
        warehouseId: adj.warehouse_id,
        action: 'billing_adjustment_rejected',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: { status: adj.status },
        newValue: { status: 'rejected' },
        reason: input.reason,
      });
    });

    const updated = await this.repo.findAdjustmentById(this.pool, adjustmentId);
    return mapAdjustment(updated!);
  }

  async updateStatementPaymentStatus(
    principal: RequestPrincipal,
    statementId: string,
    paymentStatus: 'unpaid' | 'partially_paid' | 'paid',
    actor: AuditActorContext,
  ): Promise<BillingStatement> {
    assertHasRole(principal, WH13_APPROVE_ROLES);
    const stmt = await this.repo.findStatementById(this.pool, statementId);
    if (!stmt) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing statement not found.' });
    }
    assertWarehouseScope(principal, stmt.warehouse_id);
    if (stmt.status !== 'finalized') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Only finalized statements can update payment status.',
      });
    }

    await withTransaction(this.pool, async (tx) => {
      await tx.query(
        `UPDATE billing_statements
         SET payment_status = $2,
             paid_at = CASE WHEN $2 = 'paid' THEN COALESCE(paid_at, CURRENT_TIMESTAMP) ELSE NULL END,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [statementId, paymentStatus],
      );
      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_statement',
        entityId: statementId,
        warehouseId: stmt.warehouse_id,
        action: 'billing_statement_payment_updated',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: { paymentStatus: stmt.payment_status ?? 'unpaid' },
        newValue: { paymentStatus },
        reason: null,
      });
    });

    return this.getStatementById(principal, statementId);
  }

  async sendStatementReminder(
    principal: RequestPrincipal,
    statementId: string,
    actor: AuditActorContext,
  ): Promise<{ statement: BillingStatement; emailStatus: string; recipientEmail: string | null }> {
    assertHasRole(principal, WH13_PREPARE_ROLES);
    const stmt = await this.repo.findStatementById(this.pool, statementId);
    if (!stmt) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Billing statement not found.' });
    }
    assertWarehouseScope(principal, stmt.warehouse_id);
    if (stmt.status !== 'finalized') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Payment reminders can only be sent for finalized statements.',
      });
    }
    if (stmt.payment_status === 'paid') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'This statement is already marked as paid.',
      });
    }

    const clientRes = await this.pool.query<{ display_name: string; billing_email: string | null }>(
      `SELECT display_name, billing_email FROM clients WHERE id = $1`,
      [stmt.client_id],
    );
    const clientName = clientRes.rows[0]?.display_name ?? 'Client';
    const recipientEmail = clientRes.rows[0]?.billing_email?.trim() ?? null;
    const nextReminderNum = Number(stmt.reminder_count ?? 0) + 1;
    const tierLabel =
      nextReminderNum === 1 ? 'First Payment Reminder' : nextReminderNum === 2 ? 'Second Overdue Notice' : 'Final Overdue Notice';
    const dueLabel = stmt.due_date_utc ? toDateOnly(stmt.due_date_utc) : 'upon receipt';
    const subject = `${tierLabel}: Statement ${stmt.statement_number} (${stmt.currency} ${Number(stmt.statement_total).toFixed(2)})`;
    const body = `Hello ${clientName},\n\nThis is a ${tierLabel.toLowerCase()} for finalized statement ${stmt.statement_number} totaling ${stmt.currency} ${Number(stmt.statement_total).toFixed(2)} (Due: ${dueLabel}).\n\nPlease remit payment at your earliest convenience or review the invoice in your Client Portal.`;

    await withTransaction(this.pool, async (tx) => {
      await tx.query(
        `UPDATE billing_statements
         SET reminder_count = reminder_count + 1,
             last_reminder_sent_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [statementId],
      );
      try {
        await tx.query('SAVEPOINT reminder_portal_sp');
        await tx.query(
          `INSERT INTO client_notifications (id, client_id, category, severity, title, message, entity_type, entity_id)
           VALUES ($1, $2, 'billing', 'warning', $3, $4, 'billing_statement', $5)`,
          [randomUUID(), stmt.client_id, subject, body, statementId],
        );
        await tx.query('RELEASE SAVEPOINT reminder_portal_sp');
      } catch {
        await tx.query('ROLLBACK TO SAVEPOINT reminder_portal_sp').catch(() => undefined);
      }
      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'billing_statement',
        entityId: statementId,
        warehouseId: stmt.warehouse_id,
        action: 'billing_statement_reminder_sent',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh13',
        requestId: actor.requestId,
        previousValue: { reminderCount: stmt.reminder_count ?? 0 },
        newValue: { reminderCount: nextReminderNum, recipientEmail },
        reason: tierLabel,
      });
    });

    let emailStatus = 'no_billing_email';
    if (recipientEmail) {
      const dispatch = await this.notifications.dispatchNotification({
        idempotencyKey: `wh13:stmt-reminder:${statementId}:${nextReminderNum}`,
        eventType: 'billing.overdue_reminder',
        channels: ['email'],
        clientId: stmt.client_id,
        recipientAddress: recipientEmail,
        subject,
        body,
        payload: {
          statementId,
          statementNumber: stmt.statement_number,
          reminderNumber: nextReminderNum,
          statementTotal: Number(stmt.statement_total),
          currency: stmt.currency,
        },
      });
      emailStatus = dispatch.statuses.email ?? 'queued';
    }

    const updated = await this.getStatementById(principal, statementId);
    return { statement: updated, emailStatus, recipientEmail };
  }

  async processOverdueStatementReminders(
    actor: AuditActorContext,
  ): Promise<{ checked: number; remindersSent: number; statementNumbers: string[] }> {
    const overdueRes = await this.pool.query<{ id: string; statement_number: string }>(
      `SELECT id, statement_number
       FROM billing_statements
       WHERE status = 'finalized'
         AND payment_status IN ('unpaid', 'partially_paid')
         AND statement_total > 0
         AND due_date_utc IS NOT NULL
         AND due_date_utc < NOW()
         AND reminder_count < 3
         AND (last_reminder_sent_at IS NULL OR last_reminder_sent_at <= NOW() - INTERVAL '3 days')
       ORDER BY due_date_utc ASC
       LIMIT 50`,
    );

    const systemPrincipal: RequestPrincipal = {
      userId: actor.actorId,
      email: 'scheduler@ops.local',
      fullName: 'System Scheduler',
      roles: ['warehouse_admin', 'finance_manager'],
      warehouseIds: [],
      hasGlobalWarehouseAccess: true,
    };

    const sentNumbers: string[] = [];
    for (const row of overdueRes.rows) {
      await this.sendStatementReminder(systemPrincipal, row.id, actor);
      sentNumbers.push(row.statement_number);
    }
    return {
      checked: overdueRes.rows.length,
      remindersSent: sentNumbers.length,
      statementNumbers: sentNumbers,
    };
  }

  async rerateAllHeldEvents(
    principal: RequestPrincipal,
    filter: { clientId?: string; warehouseId?: string },
    actor: AuditActorContext,
  ): Promise<{ scanned: number; reratedCount: number; stillHeldCount: number }> {
    assertHasRole(principal, WH13_PREPARE_ROLES);
    const conditions: string[] = [`status = 'held_missing_rate'`];
    const params: unknown[] = [];

    if (!principal.hasGlobalWarehouseAccess) {
      if (principal.warehouseIds.length === 0) {
        return { scanned: 0, reratedCount: 0, stillHeldCount: 0 };
      }
      params.push(principal.warehouseIds);
      conditions.push(`warehouse_id = ANY($${params.length}::uuid[])`);
    }
    if (filter.warehouseId) {
      assertWarehouseScope(principal, filter.warehouseId);
      params.push(filter.warehouseId);
      conditions.push(`warehouse_id = $${params.length}`);
    }
    if (filter.clientId) {
      params.push(filter.clientId);
      conditions.push(`client_id = $${params.length}`);
    }

    const heldRes = await this.pool.query<{ id: string }>(
      `SELECT id FROM billable_events WHERE ${conditions.join(' AND ')} ORDER BY event_timestamp ASC LIMIT 200`,
      params,
    );

    let reratedCount = 0;
    let stillHeldCount = 0;
    for (const row of heldRes.rows) {
      const updated = await this.rerateBillableEvent(principal, row.id, actor);
      if (updated.status === 'rated') reratedCount += 1;
      else stillHeldCount += 1;
    }
    return { scanned: heldRes.rows.length, reratedCount, stillHeldCount };
  }

  async runScheduledMonthlyBilling(
    actor: AuditActorContext,
  ): Promise<{ contractsChecked: number; runsCreated: number; runNumbers: string[] }> {
    const now = new Date();
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1, 0, 0, 0));
    const monthKey = periodStart.toISOString().slice(0, 7);

    const contractsRes = await this.pool.query<{
      client_id: string;
      warehouse_id: string;
      default_tax_rate_percent: string | null;
    }>(
      `SELECT DISTINCT ON (cc.client_id, cc.warehouse_id)
              cc.client_id, cc.warehouse_id, cc.default_tax_rate_percent::text
       FROM client_contracts cc
       JOIN client_warehouse_allocations cwa
         ON cwa.client_id = cc.client_id AND cwa.warehouse_id = cc.warehouse_id AND cwa.is_active = true
       JOIN warehouses w ON w.id = cc.warehouse_id AND w.status = 'active'
       WHERE cc.status = 'active'
         AND cc.auto_billing_enabled = true
         AND cc.effective_date <= $1::date
         AND (cc.expiry_date IS NULL OR cc.expiry_date >= $2::date)
       ORDER BY cc.client_id, cc.warehouse_id, cc.version DESC`,
      [periodEnd.toISOString().slice(0, 10), periodStart.toISOString().slice(0, 10)],
    );

    const systemPrincipal: RequestPrincipal = {
      userId: actor.actorId,
      email: 'scheduler@ops.local',
      fullName: 'System Scheduler',
      roles: ['warehouse_admin', 'finance_manager'],
      warehouseIds: [],
      hasGlobalWarehouseAccess: true,
    };

    const runNumbers: string[] = [];
    for (const c of contractsRes.rows) {
      const existing = await this.pool.query<{ id: string }>(
        `SELECT id FROM billing_runs
         WHERE warehouse_id = $1 AND client_id = $2
           AND period_start_utc = $3::timestamptz AND period_end_utc = $4::timestamptz
           AND status <> 'cancelled'
         LIMIT 1`,
        [c.warehouse_id, c.client_id, periodStart.toISOString(), periodEnd.toISOString()],
      );
      if (existing.rows[0]) continue;

      const hasBillableActivity = await this.pool.query<{ id: string }>(
        `SELECT id FROM billable_events
         WHERE warehouse_id = $1 AND client_id = $2
           AND status = 'rated'
           AND event_timestamp >= $3::timestamptz AND event_timestamp < $4::timestamptz
         LIMIT 1`,
        [c.warehouse_id, c.client_id, periodStart.toISOString(), periodEnd.toISOString()],
      );
      if (!hasBillableActivity.rows[0]) continue;

      try {
        const run = await this.createBillingRun(
          systemPrincipal,
          {
            warehouseId: c.warehouse_id,
            clientId: c.client_id,
            periodStartUtc: periodStart.toISOString(),
            periodEndUtc: periodEnd.toISOString(),
            taxRatePercent: c.default_tax_rate_percent !== null ? Number(c.default_tax_rate_percent) : undefined,
            idempotencyKey: `auto-billing:${c.warehouse_id}:${c.client_id}:${monthKey}`,
          },
          actor,
        );
        runNumbers.push(run.runNumber);
      } catch {
        // Skip contracts without complete setup or conflicting runs
      }
    }

    return {
      contractsChecked: contractsRes.rows.length,
      runsCreated: runNumbers.length,
      runNumbers,
    };
  }
}
