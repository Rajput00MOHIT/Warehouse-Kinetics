import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CaptureStorageSnapshotsSchema,
  CreateBillingRunSchema,
  IngestBillableEventSchema,
  WH13_APPROVE_ROLES,
  WH13_PREPARE_ROLES,
  type BillableEvent,
  type BillableEventStatus,
  type BillingActivityType,
  type BillingAdjustment,
  type BillingAdjustmentStatus,
  type BillingRun,
  type BillingRunStatus,
  type BillingSourceModule,
  type BillingStatement,
  type BillingStatementStatus,
  type BillingUnit,
} from '@ops/contracts';
import {
  Alert,
  Button,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { useSyncedClientFilter } from '../../app/ClientContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ClientLookup, WarehouseLookup } from '../../components/EntityLookups.js';
import { ApiClientError } from '../../services/apiClient.js';
import {
  approveBillingAdjustment,
  approveBillingRun,
  cancelBillingRun,
  captureStorageSnapshots,
  createBillingRun,
  finalizeBillingRun,
  ingestBillableEvent,
  listBillableEvents,
  listBillingAdjustments,
  listBillingRuns,
  listBillingStatements,
  rejectBillingAdjustment,
  rerateAllHeldEvents,
  rerateBillableEvent,
} from '../../services/wh13Client.js';

type WorkspaceTab = 'runs' | 'statements' | 'events' | 'adjustments';

const RUN_STATUS_TONE: Record<
  BillingRunStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  draft: 'neutral',
  calculating: 'info',
  pending_review: 'warning',
  approved: 'info',
  finalized: 'success',
  failed: 'danger',
  cancelled: 'danger',
};

const STMT_STATUS_TONE: Record<BillingStatementStatus, 'neutral' | 'info' | 'success'> = {
  draft: 'neutral',
  approved: 'info',
  finalized: 'success',
};

const EVENT_STATUS_TONE: Record<
  BillableEventStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  detected: 'neutral',
  validated: 'neutral',
  held_missing_rate: 'warning',
  held_exception: 'warning',
  rated: 'info',
  included_in_run: 'info',
  finalized: 'success',
  excluded: 'danger',
};

const ADJ_STATUS_TONE: Record<
  BillingAdjustmentStatus,
  'warning' | 'success' | 'danger' | 'neutral'
> = {
  pending_approval: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}`;
}

function formatMoney(amount: number, currency: string): string {
  return `${currency} ${amount.toFixed(2)}`;
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toISOString().replace('T', ' ').slice(0, 19) + 'Z';
}

export function BillingWorkspacePage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const { user, hasAnyRole } = useAuth();
  const canPrepare = hasAnyRole(WH13_PREPARE_ROLES);
  const canApprove = hasAnyRole(WH13_APPROVE_ROLES);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('runs');

  const [warehouseFilter, setWarehouseFilter] = useState('');
  const { clientFilter, setClientFilter } = useSyncedClientFilter();

  // Billing Runs
  const [runs, setRuns] = useState<BillingRun[]>([]);
  const [runStatusFilter, setRunStatusFilter] = useState('');
  const [runPage, setRunPage] = useState(1);
  const [runTotalPages, setRunTotalPages] = useState(1);
  const [runTotalItems, setRunTotalItems] = useState(0);
  const [runLoading, setRunLoading] = useState(true);
  const [runError, setRunError] = useState<string | null>(null);
  const [runForbidden, setRunForbidden] = useState(false);

  // Statements
  const [statements, setStatements] = useState<BillingStatement[]>([]);
  const [stmtStatusFilter, setStmtStatusFilter] = useState('');
  const [stmtPage, setStmtPage] = useState(1);
  const [stmtTotalPages, setStmtTotalPages] = useState(1);
  const [stmtTotalItems, setStmtTotalItems] = useState(0);
  const [stmtLoading, setStmtLoading] = useState(false);
  const [stmtError, setStmtError] = useState<string | null>(null);

  // Billable Events & Holds
  const [events, setEvents] = useState<BillableEvent[]>([]);
  const [evtStatusFilter, setEvtStatusFilter] = useState('');
  const [evtActivityFilter, setEvtActivityFilter] = useState('');
  const [evtPage, setEvtPage] = useState(1);
  const [evtTotalPages, setEvtTotalPages] = useState(1);
  const [evtTotalItems, setEvtTotalItems] = useState(0);
  const [evtLoading, setEvtLoading] = useState(false);
  const [evtError, setEvtError] = useState<string | null>(null);

  // Adjustments
  const [adjustments, setAdjustments] = useState<BillingAdjustment[]>([]);
  const [adjStatusFilter, setAdjStatusFilter] = useState('');
  const [adjPage, setAdjPage] = useState(1);
  const [adjTotalPages, setAdjTotalPages] = useState(1);
  const [adjTotalItems, setAdjTotalItems] = useState(0);
  const [adjLoading, setAdjLoading] = useState(false);
  const [adjError, setAdjError] = useState<string | null>(null);

  // Create Billing Run Drawer
  const [createRunOpen, setCreateRunOpen] = useState(false);
  const [runWhId, setRunWhId] = useState('');
  const [runClientId, setRunClientId] = useState('');
  const [runPeriodStart, setRunPeriodStart] = useState('2026-11-01T00:00:00.000Z');
  const [runPeriodEnd, setRunPeriodEnd] = useState('2026-11-30T23:59:59.999Z');
  const [runTaxPct, setRunTaxPct] = useState('');
  const [runIdemKey, setRunIdemKey] = useState('');
  const [runSubmitting, setRunSubmitting] = useState(false);
  const [createRunError, setCreateRunError] = useState<string | null>(null);

  // Capture Storage Snapshot Drawer
  const [snapOpen, setSnapOpen] = useState(false);
  const [snapWhId, setSnapWhId] = useState('');
  const [snapClientId, setSnapClientId] = useState('');
  const [snapDate, setSnapDate] = useState(new Date().toISOString().slice(0, 10));
  const [snapSubmitting, setSnapSubmitting] = useState(false);
  const [snapError, setSnapError] = useState<string | null>(null);

  // Ingest Manual Billable Event Drawer
  const [ingestOpen, setIngestOpen] = useState(false);
  const [ingestWhId, setIngestWhId] = useState('');
  const [ingestClientId, setIngestClientId] = useState('');
  const [ingestSourceModule, setIngestSourceModule] = useState<BillingSourceModule>('wh13');
  const [ingestActivityType, setIngestActivityType] = useState<BillingActivityType>('vas_manual');
  const [ingestSourceEntityType, setIngestSourceEntityType] = useState('manual_vas_record');
  const [ingestSourceEntityId, setIngestSourceEntityId] = useState('');
  const [ingestBillingUnit, setIngestBillingUnit] = useState<BillingUnit>('unit');
  const [ingestQty, setIngestQty] = useState('1');
  const [ingestTimestamp, setIngestTimestamp] = useState(new Date().toISOString());
  const [ingestIdemKey, setIngestIdemKey] = useState(makeIdempotencyKey('wh13-ingest'));
  const [ingestSubmitting, setIngestSubmitting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);

  // Consequential Run Action Confirmation Drawer
  const [confirmRunAction, setConfirmRunAction] = useState<{
    run: BillingRun;
    action: 'approve' | 'finalize' | 'cancel';
  } | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [runActionPending, setRunActionPending] = useState(false);
  const [runActionError, setRunActionError] = useState<string | null>(null);

  // Reject Adjustment Drawer
  const [rejectingAdj, setRejectingAdj] = useState<BillingAdjustment | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [adjActionPending, setAdjActionPending] = useState(false);
  const [adjActionError, setAdjActionError] = useState<string | null>(null);

  const loadRuns = useCallback(async () => {
    setRunLoading(true);
    setRunError(null);
    setRunForbidden(false);
    try {
      const res = await listBillingRuns({
        page: runPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(clientFilter ? { clientId: clientFilter } : {}),
        ...(runStatusFilter ? { status: runStatusFilter as BillingRunStatus } : {}),
      });
      setRuns(res.items);
      setRunTotalPages(res.pagination.totalPages);
      setRunTotalItems(res.pagination.totalItems);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setRunForbidden(true);
      }
      setRunError(err instanceof Error ? err.message : 'Failed to load billing runs');
    } finally {
      setRunLoading(false);
    }
  }, [runPage, warehouseFilter, clientFilter, runStatusFilter]);

  const loadStatements = useCallback(async () => {
    setStmtLoading(true);
    setStmtError(null);
    try {
      const res = await listBillingStatements({
        page: stmtPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(clientFilter ? { clientId: clientFilter } : {}),
        ...(stmtStatusFilter ? { status: stmtStatusFilter as BillingStatementStatus } : {}),
      });
      setStatements(res.items);
      setStmtTotalPages(res.pagination.totalPages);
      setStmtTotalItems(res.pagination.totalItems);
    } catch (err) {
      setStmtError(err instanceof Error ? err.message : 'Failed to load billing statements');
    } finally {
      setStmtLoading(false);
    }
  }, [stmtPage, warehouseFilter, clientFilter, stmtStatusFilter]);

  const loadEvents = useCallback(async () => {
    setEvtLoading(true);
    setEvtError(null);
    try {
      const res = await listBillableEvents({
        page: evtPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(clientFilter ? { clientId: clientFilter } : {}),
        ...(evtStatusFilter ? { status: evtStatusFilter as BillableEventStatus } : {}),
        ...(evtActivityFilter ? { activityType: evtActivityFilter as BillingActivityType } : {}),
      });
      setEvents(res.items);
      setEvtTotalPages(res.pagination.totalPages);
      setEvtTotalItems(res.pagination.totalItems);
    } catch (err) {
      setEvtError(err instanceof Error ? err.message : 'Failed to load billable events');
    } finally {
      setEvtLoading(false);
    }
  }, [evtPage, warehouseFilter, clientFilter, evtStatusFilter, evtActivityFilter]);

  const loadAdjustments = useCallback(async () => {
    setAdjLoading(true);
    setAdjError(null);
    try {
      const res = await listBillingAdjustments({
        page: adjPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(adjStatusFilter ? { status: adjStatusFilter as BillingAdjustmentStatus } : {}),
      });
      setAdjustments(res.items);
      setAdjTotalPages(res.pagination.totalPages);
      setAdjTotalItems(res.pagination.totalItems);
    } catch (err) {
      setAdjError(err instanceof Error ? err.message : 'Failed to load adjustments');
    } finally {
      setAdjLoading(false);
    }
  }, [adjPage, warehouseFilter, adjStatusFilter]);

  useEffect(() => {
    if (activeTab === 'runs') void loadRuns();
    else if (activeTab === 'statements') void loadStatements();
    else if (activeTab === 'events') void loadEvents();
    else void loadAdjustments();
  }, [activeTab, loadRuns, loadStatements, loadEvents, loadAdjustments]);

  async function handleCreateRun(e: FormEvent) {
    e.preventDefault();
    if (runSubmitting) return;
    setCreateRunError(null);

    const parsed = CreateBillingRunSchema.safeParse({
      warehouseId: runWhId,
      clientId: runClientId,
      periodStartUtc: runPeriodStart.trim(),
      periodEndUtc: runPeriodEnd.trim(),
      taxRatePercent: runTaxPct.trim() === '' ? null : Number(runTaxPct),
      idempotencyKey: runIdemKey,
    });
    if (!parsed.success) {
      setCreateRunError(parsed.error.issues[0]?.message ?? 'Invalid billing run parameters.');
      return;
    }

    setRunSubmitting(true);
    try {
      const created = await createBillingRun(parsed.data);
      pushToast({ title: `Billing run ${created.runNumber} prepared`, tone: 'success' });
      setCreateRunOpen(false);
      if (created.statement?.id) {
        navigate(`/billing/statements/${created.statement.id}`);
      } else {
        void loadRuns();
      }
    } catch (err) {
      setCreateRunError(err instanceof Error ? err.message : 'Failed to create billing run');
    } finally {
      setRunSubmitting(false);
    }
  }

  async function handleCaptureSnapshots(e: FormEvent) {
    e.preventDefault();
    if (snapSubmitting) return;
    setSnapError(null);

    const parsed = CaptureStorageSnapshotsSchema.safeParse({
      warehouseId: snapWhId,
      clientId: snapClientId,
      snapshotDateUtc: snapDate.trim(),
    });
    if (!parsed.success) {
      setSnapError(parsed.error.issues[0]?.message ?? 'Invalid snapshot parameters.');
      return;
    }

    setSnapSubmitting(true);
    try {
      const snaps = await captureStorageSnapshots(parsed.data);
      pushToast({
        title: `Captured ${snaps.length} new storage snapshot(s) for ${snapDate}`,
        tone: 'success',
      });
      setSnapOpen(false);
    } catch (err) {
      setSnapError(err instanceof Error ? err.message : 'Failed to capture storage snapshots');
    } finally {
      setSnapSubmitting(false);
    }
  }

  async function handleRunActionSubmit(e: FormEvent) {
    e.preventDefault();
    if (!confirmRunAction || runActionPending) return;
    setRunActionError(null);
    const { run, action } = confirmRunAction;

    if (action === 'cancel' && !cancelReason.trim()) {
      setRunActionError('Cancellation reason is required.');
      return;
    }

    setRunActionPending(true);
    try {
      if (action === 'approve') {
        await approveBillingRun(run.id, { version: run.version });
        pushToast({ title: `Billing run ${run.runNumber} approved`, tone: 'success' });
      } else if (action === 'finalize') {
        await finalizeBillingRun(run.id, { version: run.version });
        pushToast({
          title: `Billing run ${run.runNumber} finalized (statement immutable)`,
          tone: 'success',
        });
      } else {
        await cancelBillingRun(run.id, { version: run.version, reason: cancelReason.trim() });
        pushToast({ title: `Billing run ${run.runNumber} cancelled`, tone: 'info' });
      }
      setConfirmRunAction(null);
      void loadRuns();
    } catch (err) {
      setRunActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setRunActionPending(false);
    }
  }

  async function handleRerate(evt: BillableEvent) {
    try {
      await rerateBillableEvent(evt.id);
      pushToast({ title: 'Billable event re-rated', tone: 'success' });
      void loadEvents();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Re-rate failed',
        tone: 'danger',
      });
    }
  }

  async function handleApproveAdj(adj: BillingAdjustment) {
    if (adjActionPending) return;
    setAdjActionPending(true);
    try {
      await approveBillingAdjustment(adj.id, { version: adj.version });
      pushToast({ title: `Adjustment ${adj.adjustmentNumber} approved`, tone: 'success' });
      void loadAdjustments();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Approval failed',
        tone: 'danger',
      });
    } finally {
      setAdjActionPending(false);
    }
  }

  async function handleRejectAdj(e: FormEvent) {
    e.preventDefault();
    if (!rejectingAdj || adjActionPending) return;
    setAdjActionError(null);
    if (!rejectReason.trim()) {
      setAdjActionError('Rejection reason is required.');
      return;
    }
    setAdjActionPending(true);
    try {
      await rejectBillingAdjustment(rejectingAdj.id, {
        reason: rejectReason.trim(),
        version: rejectingAdj.version,
      });
      pushToast({ title: `Adjustment ${rejectingAdj.adjustmentNumber} rejected`, tone: 'info' });
      setRejectingAdj(null);
      void loadAdjustments();
    } catch (err) {
      setAdjActionError(err instanceof Error ? err.message : 'Rejection failed');
    } finally {
      setAdjActionPending(false);
    }
  }

  const runColumns: ColumnDef<BillingRun>[] = [
    { key: 'runNumber', header: 'Run #', render: (r) => <span className="font-medium">{r.runNumber}</span> },
    {
      key: 'context',
      header: 'Warehouse / Client',
      render: (r) => (
        <span>
          {r.warehouseCode ?? r.warehouseId.slice(0, 8)} · {r.clientName ?? r.clientId.slice(0, 8)}
        </span>
      ),
    },
    {
      key: 'period',
      header: 'UTC Period',
      render: (r) => (
        <span className="text-xs">
          {formatDateTime(r.periodStartUtc)} → {formatDateTime(r.periodEndUtc)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={RUN_STATUS_TONE[r.status]}>{r.status.replace(/_/g, ' ')}</StatusBadge>
      ),
    },
    {
      key: 'prepared',
      header: 'Prepared / Approved By',
      render: (r) => (
        <span className="text-xs">
          {r.preparedByName ?? r.preparedBy.slice(0, 8)}
          {r.approvedBy ? ` → ${r.approvedByName ?? r.approvedBy.slice(0, 8)}` : ''}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => {
        const isSelf = r.preparedBy === user?.id;
        return (
          <div className="flex flex-wrap items-center gap-2">
            {canApprove && r.status === 'pending_review' ? (
              <Button
                size="sm"
                variant="primary"
                disabled={isSelf}
                title={isSelf ? 'Preparer cannot approve their own billing run' : undefined}
                onClick={() => {
                  setRunActionError(null);
                  setConfirmRunAction({ run: r, action: 'approve' });
                }}
              >
                {isSelf ? 'Self-Approve Blocked' : 'Approve'}
              </Button>
            ) : null}
            {canApprove && r.status === 'approved' ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setRunActionError(null);
                  setConfirmRunAction({ run: r, action: 'finalize' });
                }}
              >
                Finalize
              </Button>
            ) : null}
            {r.status === 'finalized' || r.status === 'approved' ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setActiveTab('statements')}
              >
                View Statements
              </Button>
            ) : null}
            {canPrepare && ['draft', 'pending_review', 'failed'].includes(r.status) ? (
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setCancelReason('');
                  setRunActionError(null);
                  setConfirmRunAction({ run: r, action: 'cancel' });
                }}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  const statementColumns: ColumnDef<BillingStatement>[] = [
    {
      key: 'stmtNum',
      header: 'Statement #',
      render: (s) => (
        <Link
          to={`/billing/statements/${s.id}`}
          className="ops-link"
        >
          {s.statementNumber}
        </Link>
      ),
    },
    {
      key: 'context',
      header: 'Warehouse / Client',
      render: (s) => (
        <span>
          {s.warehouseCode ?? s.warehouseId.slice(0, 8)} · {s.clientName ?? s.clientId.slice(0, 8)}
        </span>
      ),
    },
    {
      key: 'period',
      header: 'UTC Period',
      render: (s) => (
        <span className="text-xs">
          {s.periodStartUtc.slice(0, 10)} → {s.periodEndUtc.slice(0, 10)}
        </span>
      ),
    },
    {
      key: 'preTax',
      header: 'Pre-Tax Total',
      render: (s) => (
        <span className="font-mono">{formatMoney(s.preTaxTotal, s.currency)}</span>
      ),
    },
    {
      key: 'total',
      header: 'Statement Total',
      render: (s) => (
        <span className="font-mono font-semibold">{formatMoney(s.statementTotal, s.currency)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (s) => <StatusBadge tone={STMT_STATUS_TONE[s.status]}>{s.status}</StatusBadge>,
    },
  ];

  const eventColumns: ColumnDef<BillableEvent>[] = [
    {
      key: 'activity',
      header: 'Activity / Source',
      render: (e) => (
        <div>
          <div className="font-medium">{e.activityType}</div>
          <div className="text-xs text-slate-400">
            {e.sourceModule} · {e.sourceEntityType} ({e.sourceEntityId.slice(0, 8)})
          </div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Qty / Unit',
      render: (e) => (
        <span>
          {e.quantity} {e.billingUnit}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Calculated Amount',
      render: (e) => (
        <span className="font-mono">
          {e.calculatedAmount !== null ? `${e.currency} ${e.calculatedAmount.toFixed(4)}` : '—'}
        </span>
      ),
    },
    {
      key: 'ts',
      header: 'Event Time (UTC)',
      render: (e) => <span className="text-xs">{formatDateTime(e.eventTimestamp)}</span>,
    },
    {
      key: 'status',
      header: 'Status / Hold',
      render: (e) => (
        <div>
          <StatusBadge tone={EVENT_STATUS_TONE[e.status]}>
            {e.status.replace(/_/g, ' ')}
          </StatusBadge>
          {e.holdReason ? <div className="mt-1 text-xs text-amber-400">{e.holdReason}</div> : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (e) =>
        canPrepare && ['held_missing_rate', 'held_exception', 'detected', 'validated'].includes(e.status) ? (
          <Button size="sm" variant="secondary" onClick={() => void handleRerate(e)}>
            Re-rate
          </Button>
        ) : null,
    },
  ];

  const adjustmentColumns: ColumnDef<BillingAdjustment>[] = [
    { key: 'num', header: 'Adjustment #', render: (a) => <span>{a.adjustmentNumber}</span> },
    {
      key: 'dir',
      header: 'Type / Amount',
      render: (a) => (
        <span
          className={`font-mono font-medium ${a.adjustmentType === 'credit' ? 'text-emerald-400' : 'text-amber-400'
            }`}
        >
          {a.adjustmentType === 'credit' ? '-' : '+'} {a.amount.toFixed(2)} ({a.adjustmentType})
        </span>
      ),
    },
    { key: 'reason', header: 'Reason', render: (a) => <span>{a.reason}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (a) => (
        <StatusBadge tone={ADJ_STATUS_TONE[a.status]}>
          {a.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (a) => {
        if (a.status !== 'pending_approval') {
          return (
            <span className="text-xs text-slate-400">
              {a.approvedByName ?? a.rejectionReason ?? 'Closed'}
            </span>
          );
        }
        if (!canApprove) {
          return <span className="text-xs text-slate-400">Finance/Owner required</span>;
        }
        const isSelf = a.createdBy === user?.id;
        return (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={isSelf || adjActionPending}
              title={isSelf ? 'Creator cannot approve their own adjustment' : undefined}
              onClick={() => void handleApproveAdj(a)}
            >
              {isSelf ? 'Self-Approve Blocked' : 'Approve'}
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={isSelf || adjActionPending}
              onClick={() => {
                setRejectReason('');
                setAdjActionError(null);
                setRejectingAdj(a);
              }}
            >
              Reject
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <AppShell
      title="Billing & Financial Reconciliation"
      subtitle="Operational billing statements, UTC period runs, WH-06 storage accruals, and non-self approved adjustments"
      breadcrumbs={[{ label: 'Billing & Reconciliation' }]}
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              if (activeTab === 'runs') void loadRuns();
              else if (activeTab === 'statements') void loadStatements();
              else if (activeTab === 'events') void loadEvents();
              else void loadAdjustments();
            }}
          >
            Refresh
          </Button>
          {canPrepare ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setIngestError(null);
                  setIngestWhId(warehouseFilter);
                  setIngestClientId(clientFilter);
                  setIngestSourceEntityId(crypto.randomUUID());
                  setIngestTimestamp(new Date().toISOString());
                  setIngestIdemKey(makeIdempotencyKey('wh13-ingest'));
                  setIngestOpen(true);
                }}
              >
                Ingest Billable Event
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setSnapError(null);
                  setSnapOpen(true);
                }}
              >
                Capture Storage Snapshot
              </Button>
              <Button
                variant="secondary"
                disabled={runActionPending}
                onClick={async () => {
                  try {
                    setRunActionPending(true);
                    const res = await rerateAllHeldEvents({
                      ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
                      ...(clientFilter ? { clientId: clientFilter } : {}),
                    });
                    pushToast({
                      tone: 'success',
                      title: 'Held Events Re-Rated',
                      description: `Scanned ${res.scanned}: ${res.reratedCount} rated, ${res.stillHeldCount} still awaiting rate rules.`,
                    });
                    await loadEvents();
                  } catch (err) {
                    pushToast({
                      tone: 'danger',
                      title: 'Re-Rate Failed',
                      description: err instanceof Error ? err.message : 'Failed to re-rate held events',
                    });
                  } finally {
                    setRunActionPending(false);
                  }
                }}
              >
                Re-Rate Held Events
              </Button>
              <Button
                onClick={() => {
                  setCreateRunError(null);
                  setRunIdemKey(makeIdempotencyKey('wh13-run'));
                  setCreateRunOpen(true);
                }}
              >
                Prepare Billing Run
              </Button>
            </>
          ) : null}
        </div>
      }
    >
      <div className="wk-stack-md">
        <div className="wk-filter-card">
          <div className="ops-filter-bar">
            <FormField id="bill-wh-filter" label="Warehouse">
              <WarehouseLookup
                id="bill-wh-filter"
                value={warehouseFilter}
                clientId={clientFilter || undefined}
                emptyOptionLabel="All Warehouses"
                onChange={(val) => {
                  setWarehouseFilter(val);
                  setRunPage(1);
                  setStmtPage(1);
                  setEvtPage(1);
                  setAdjPage(1);
                }}
              />
            </FormField>
            <FormField id="bill-cl-filter" label="Client">
              <ClientLookup
                id="bill-cl-filter"
                value={clientFilter}
                warehouseId={warehouseFilter || undefined}
                emptyOptionLabel="All Clients"
                onChange={(val) => {
                  setClientFilter(val);
                  setRunPage(1);
                  setStmtPage(1);
                  setEvtPage(1);
                }}
              />
            </FormField>
            {activeTab === 'runs' ? (
              <FormField id="run-status-filter" label="Run Status">
                <Select
                  id="run-status-filter"
                  value={runStatusFilter}
                  onChange={(e) => {
                    setRunStatusFilter(e.target.value);
                    setRunPage(1);
                  }}
                  options={[
                    { value: '', label: 'All statuses' },
                    { value: 'draft', label: 'Draft' },
                    { value: 'calculating', label: 'Calculating' },
                    { value: 'pending_review', label: 'Pending Review' },
                    { value: 'approved', label: 'Approved' },
                    { value: 'finalized', label: 'Finalized' },
                    { value: 'failed', label: 'Failed' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                />
              </FormField>
            ) : null}
            {activeTab === 'statements' ? (
              <FormField id="stmt-status-filter" label="Statement Status">
                <Select
                  id="stmt-status-filter"
                  value={stmtStatusFilter}
                  onChange={(e) => {
                    setStmtStatusFilter(e.target.value);
                    setStmtPage(1);
                  }}
                  options={[
                    { value: '', label: 'All statuses' },
                    { value: 'draft', label: 'Draft' },
                    { value: 'approved', label: 'Approved' },
                    { value: 'finalized', label: 'Finalized' },
                  ]}
                />
              </FormField>
            ) : null}
            {activeTab === 'events' ? (
              <>
                <FormField id="evt-status-filter" label="Event Status">
                  <Select
                    id="evt-status-filter"
                    value={evtStatusFilter}
                    onChange={(e) => {
                      setEvtStatusFilter(e.target.value);
                      setEvtPage(1);
                    }}
                    options={[
                      { value: '', label: 'All statuses' },
                      { value: 'held_missing_rate', label: 'Held — Missing Rate' },
                      { value: 'held_exception', label: 'Held — Exception' },
                      { value: 'rated', label: 'Rated' },
                      { value: 'included_in_run', label: 'Included in Run' },
                      { value: 'finalized', label: 'Finalized' },
                      { value: 'excluded', label: 'Excluded' },
                    ]}
                  />
                </FormField>
                <FormField id="evt-act-filter" label="Canonical Activity">
                  <Select
                    id="evt-act-filter"
                    value={evtActivityFilter}
                    onChange={(e) => {
                      setEvtActivityFilter(e.target.value);
                      setEvtPage(1);
                    }}
                    options={[
                      { value: '', label: 'All activities' },
                      { value: 'inbound_receiving', label: 'inbound_receiving' },
                      { value: 'putaway', label: 'putaway' },
                      { value: 'storage_daily_bin', label: 'storage_daily_bin' },
                      { value: 'storage_daily_unit', label: 'storage_daily_unit' },
                      { value: 'picking', label: 'picking' },
                      { value: 'packing_carton', label: 'packing_carton' },
                      { value: 'dispatch_order', label: 'dispatch_order' },
                      { value: 'return_intake', label: 'return_intake' },
                      { value: 'return_disposition', label: 'return_disposition' },
                      { value: 'vas_manual', label: 'vas_manual' },
                    ]}
                  />
                </FormField>
              </>
            ) : null}
            {activeTab === 'adjustments' ? (
              <FormField id="adj-status-filter" label="Adjustment Status">
                <Select
                  id="adj-status-filter"
                  value={adjStatusFilter}
                  onChange={(e) => {
                    setAdjStatusFilter(e.target.value);
                    setAdjPage(1);
                  }}
                  options={[
                    { value: '', label: 'All statuses' },
                    { value: 'pending_approval', label: 'Pending Approval' },
                    { value: 'approved', label: 'Approved' },
                    { value: 'rejected', label: 'Rejected' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                />
              </FormField>
            ) : null}
          </div>
        </div>

        <Tabs
          activeId={activeTab}
          onChange={(id) => setActiveTab(id as WorkspaceTab)}
          items={[
            { id: 'runs', label: `Billing Runs (${runTotalItems})` },
            { id: 'statements', label: `Statements (${stmtTotalItems})` },
            { id: 'events', label: `Billable Events & Holds (${evtTotalItems})` },
            { id: 'adjustments', label: `Adjustments (${adjTotalItems})` },
          ]}
        />

        {activeTab === 'runs' ? (
          <div className="wk-stack-md">
            {runLoading ? (
              <LoadingState message="Loading billing runs..." />
            ) : runForbidden ? (
              <ErrorState
                title="Permission Denied"
                description={runError ?? 'You do not have permission to view billing.'}
              />
            ) : runError ? (
              <ErrorState
                title="Failed to load billing runs"
                description={runError}
                actionLabel="Retry"
                onAction={() => void loadRuns()}
              />
            ) : runs.length === 0 ? (
              <EmptyState
                title="No billing runs"
                description="Prepare a UTC billing run to aggregate rated events and storage accruals."
              />
            ) : (
              <>
                <DataTable columns={runColumns} rows={runs} getRowKey={(r) => r.id} />
                <Pagination
                  page={runPage}
                  totalPages={runTotalPages}
                  totalItems={runTotalItems}
                  onPageChange={setRunPage}
                />
              </>
            )}
          </div>
        ) : null}

        {activeTab === 'statements' ? (
          <div className="wk-stack-md">
            {stmtLoading ? (
              <LoadingState message="Loading billing statements..." />
            ) : stmtError ? (
              <ErrorState
                title="Failed to load statements"
                description={stmtError}
                actionLabel="Retry"
                onAction={() => void loadStatements()}
              />
            ) : statements.length === 0 ? (
              <EmptyState
                title="No billing statements"
                description="Statements are generated when a billing run is prepared."
              />
            ) : (
              <>
                <DataTable columns={statementColumns} rows={statements} getRowKey={(s) => s.id} />
                <Pagination
                  page={stmtPage}
                  totalPages={stmtTotalPages}
                  totalItems={stmtTotalItems}
                  onPageChange={setStmtPage}
                />
              </>
            )}
          </div>
        ) : null}

        {activeTab === 'events' ? (
          <div className="wk-stack-md">
            {evtLoading ? (
              <LoadingState message="Loading billable events..." />
            ) : evtError ? (
              <ErrorState
                title="Failed to load billable events"
                description={evtError}
                actionLabel="Retry"
                onAction={() => void loadEvents()}
              />
            ) : events.length === 0 ? (
              <EmptyState
                title="No billable events"
                description="No operational billable events or rate holds match the current filters."
              />
            ) : (
              <>
                <DataTable columns={eventColumns} rows={events} getRowKey={(e) => e.id} />
                <Pagination
                  page={evtPage}
                  totalPages={evtTotalPages}
                  totalItems={evtTotalItems}
                  onPageChange={setEvtPage}
                />
              </>
            )}
          </div>
        ) : null}

        {activeTab === 'adjustments' ? (
          <div className="wk-stack-md">
            {adjLoading ? (
              <LoadingState message="Loading adjustments..." />
            ) : adjError ? (
              <ErrorState
                title="Failed to load adjustments"
                description={adjError}
                actionLabel="Retry"
                onAction={() => void loadAdjustments()}
              />
            ) : adjustments.length === 0 ? (
              <EmptyState
                title="No adjustments"
                description="Adjustments are created from statement detail pages."
              />
            ) : (
              <>
                <DataTable columns={adjustmentColumns} rows={adjustments} getRowKey={(a) => a.id} />
                <Pagination
                  page={adjPage}
                  totalPages={adjTotalPages}
                  totalItems={adjTotalItems}
                  onPageChange={setAdjPage}
                />
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* Prepare Billing Run Drawer */}
      <Drawer
        open={createRunOpen}
        onClose={() => setCreateRunOpen(false)}
        title="Prepare Billing Run (UTC)"
      >
        <form onSubmit={handleCreateRun} className="space-y-4">
          {createRunError ? (
            <Alert tone="danger" title="Billing Run Error">
              {createRunError}
            </Alert>
          ) : null}
          <FormField id="create-run-wh" label="Warehouse" required>
            <WarehouseLookup
              id="create-run-wh"
              value={runWhId}
              onChange={setRunWhId}
              required
            />
          </FormField>
          <FormField id="create-run-cl" label="Client" required>
            <ClientLookup
              id="create-run-cl"
              value={runClientId}
              onChange={setRunClientId}
              required
            />
          </FormField>
          <FormField id="create-run-start" label="Period Start (UTC ISO)" required>
            <Input
              id="create-run-start"
              value={runPeriodStart}
              onChange={(e) => setRunPeriodStart(e.target.value)}
              required
            />
          </FormField>
          <FormField id="create-run-end" label="Period End (UTC ISO)" required>
            <Input
              id="create-run-end"
              value={runPeriodEnd}
              onChange={(e) => setRunPeriodEnd(e.target.value)}
              required
            />
          </FormField>
          <FormField id="create-run-tax" label="Optional Flat Tax % Summary">
            <Input
              id="create-run-tax"
              type="number"
              min="0"
              max="100"
              step="0.01"
              placeholder="e.g. 18"
              value={runTaxPct}
              onChange={(e) => setRunTaxPct(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateRunOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={runSubmitting}>
              {runSubmitting ? 'Preparing...' : 'Prepare Billing Run'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Capture Storage Snapshot Drawer */}
      <Drawer
        open={snapOpen}
        onClose={() => setSnapOpen(false)}
        title="Capture Daily EOD Storage Snapshot (UTC)"
      >
        <form onSubmit={handleCaptureSnapshots} className="space-y-4">
          {snapError ? (
            <Alert tone="danger" title="Snapshot Error">
              {snapError}
            </Alert>
          ) : null}
          <Alert tone="info" title="WH-06 Storage Basis">
            Captures available, blocked, and damaged inventory (excluding quarantined) and applies
            free_storage_days from first_received_at.
          </Alert>
          <FormField id="snap-wh" label="Warehouse" required>
            <WarehouseLookup
              id="snap-wh"
              value={snapWhId}
              onChange={setSnapWhId}
              required
            />
          </FormField>
          <FormField id="snap-cl" label="Client" required>
            <ClientLookup
              id="snap-cl"
              value={snapClientId}
              onChange={setSnapClientId}
              required
            />
          </FormField>
          <FormField id="snap-date" label="Snapshot Date (UTC YYYY-MM-DD)" required>
            <Input
              id="snap-date"
              value={snapDate}
              onChange={(e) => setSnapDate(e.target.value)}
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setSnapOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={snapSubmitting}>
              {snapSubmitting ? 'Capturing...' : 'Capture Snapshot'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Ingest Manual Billable Event Drawer */}
      <Drawer
        open={ingestOpen}
        onClose={() => setIngestOpen(false)}
        title="Ingest Manual Billable Event"
      >
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void (async () => {
              try {
                setIngestSubmitting(true);
                setIngestError(null);
                const parsed = IngestBillableEventSchema.parse({
                  warehouseId: ingestWhId,
                  clientId: ingestClientId,
                  sourceModule: ingestSourceModule,
                  sourceEntityType: ingestSourceEntityType,
                  sourceEntityId: ingestSourceEntityId,
                  activityType: ingestActivityType,
                  billingUnit: ingestBillingUnit,
                  quantity: Number(ingestQty),
                  eventTimestamp: ingestTimestamp,
                  idempotencyKey: ingestIdemKey,
                });
                await ingestBillableEvent(parsed);
                pushToast({
                  tone: 'success',
                  title: 'Billable Event Ingested',
                  description: `${parsed.activityType} (${parsed.quantity} ${parsed.billingUnit}) recorded.`,
                });
                setIngestOpen(false);
                await loadEvents();
              } catch (err) {
                setIngestError(
                  err instanceof ApiClientError
                    ? err.message
                    : err instanceof Error
                      ? err.message
                      : 'Failed to ingest billable event.',
                );
              } finally {
                setIngestSubmitting(false);
              }
            })();
          }}
        >
          {ingestError ? <Alert tone="danger">{ingestError}</Alert> : null}
          <FormField id="ingest-wh" label="Warehouse" required>
            <WarehouseLookup id="ingest-wh" value={ingestWhId} onChange={setIngestWhId} required />
          </FormField>
          <FormField id="ingest-cl" label="Client" required>
            <ClientLookup id="ingest-cl" value={ingestClientId} onChange={setIngestClientId} required />
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField id="ingest-mod" label="Source Module" required>
              <Select
                id="ingest-mod"
                value={ingestSourceModule}
                onChange={(e) => setIngestSourceModule(e.target.value as BillingSourceModule)}
                options={[
                  { value: 'wh13', label: 'WH-13 Manual / VAS' },
                  { value: 'wh04', label: 'WH-04 Receiving' },
                  { value: 'wh05', label: 'WH-05 Putaway' },
                  { value: 'wh06', label: 'WH-06 Inventory' },
                  { value: 'wh09', label: 'WH-09 Picking' },
                  { value: 'wh10', label: 'WH-10 Packing' },
                  { value: 'wh11', label: 'WH-11 Dispatch' },
                  { value: 'wh12', label: 'WH-12 Returns' },
                ]}
              />
            </FormField>
            <FormField id="ingest-act" label="Activity Type" required>
              <Select
                id="ingest-act"
                value={ingestActivityType}
                onChange={(e) => setIngestActivityType(e.target.value as BillingActivityType)}
                options={[
                  { value: 'vas_manual', label: 'VAS / Manual' },
                  { value: 'inbound_receiving', label: 'Inbound Receiving' },
                  { value: 'putaway', label: 'Putaway' },
                  { value: 'storage_daily_bin', label: 'Storage Daily Bin' },
                  { value: 'storage_daily_unit', label: 'Storage Daily Unit' },
                  { value: 'picking', label: 'Picking' },
                  { value: 'packing_carton', label: 'Packing Carton' },
                  { value: 'dispatch_order', label: 'Dispatch Order' },
                  { value: 'return_intake', label: 'Return Intake' },
                  { value: 'return_disposition', label: 'Return Disposition' },
                ]}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <FormField id="ingest-unit" label="Billing Unit" required>
              <Select
                id="ingest-unit"
                value={ingestBillingUnit}
                onChange={(e) => setIngestBillingUnit(e.target.value as BillingUnit)}
                options={[
                  { value: 'unit', label: 'Unit' },
                  { value: 'carton', label: 'Carton' },
                  { value: 'order', label: 'Order' },
                  { value: 'hour', label: 'Hour' },
                  { value: 'bin_day', label: 'Bin / Day' },
                ]}
              />
            </FormField>
            <FormField id="ingest-qty" label="Quantity" required>
              <Input
                id="ingest-qty"
                type="number"
                min="0.01"
                step="0.01"
                value={ingestQty}
                onChange={(e) => setIngestQty(e.target.value)}
                required
              />
            </FormField>
          </div>
          <FormField id="ingest-ent-type" label="Source Reference Type" required>
            <Input
              id="ingest-ent-type"
              value={ingestSourceEntityType}
              onChange={(e) => setIngestSourceEntityType(e.target.value)}
              required
            />
          </FormField>
          <FormField id="ingest-ent-id" label="Source Reference ID (UUID)" required>
            <Input
              id="ingest-ent-id"
              value={ingestSourceEntityId}
              onChange={(e) => setIngestSourceEntityId(e.target.value)}
              required
            />
          </FormField>
          <FormField id="ingest-ts" label="Event Timestamp (UTC ISO)" required>
            <Input
              id="ingest-ts"
              value={ingestTimestamp}
              onChange={(e) => setIngestTimestamp(e.target.value)}
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIngestOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={ingestSubmitting}>
              {ingestSubmitting ? 'Ingesting...' : 'Ingest Event'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Confirm Run Action Drawer */}
      <Drawer
        open={Boolean(confirmRunAction)}
        onClose={() => setConfirmRunAction(null)}
        title={
          confirmRunAction?.action === 'approve'
            ? 'Approve Billing Run'
            : confirmRunAction?.action === 'finalize'
              ? 'Finalize Billing Run (Immutable)'
              : 'Cancel Billing Run'
        }
      >
        {confirmRunAction ? (
          <form onSubmit={handleRunActionSubmit} className="space-y-4">
            {runActionError ? (
              <Alert tone="danger" title="Action Failed">
                {runActionError}
              </Alert>
            ) : null}
            {confirmRunAction.action === 'finalize' ? (
              <Alert tone="warning" title="Irreversible Financial Finalization">
                Finalizing {confirmRunAction.run.runNumber} locks its billing statement and lines
                permanently. Post-finalization corrections require append-only adjustments.
              </Alert>
            ) : null}
            {confirmRunAction.action === 'cancel' ? (
              <FormField id="cancel-run-reason" label="Cancellation Reason" required>
                <Input
                  id="cancel-run-reason"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  required
                />
              </FormField>
            ) : (
              <p className="text-sm text-slate-300">
                Confirm {confirmRunAction.action} for billing run{' '}
                <strong>{confirmRunAction.run.runNumber}</strong>?
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setConfirmRunAction(null)}>
                Back
              </Button>
              <Button
                type="submit"
                variant={confirmRunAction.action === 'cancel' ? 'danger' : 'primary'}
                disabled={runActionPending}
              >
                {runActionPending ? 'Submitting...' : 'Confirm'}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>

      {/* Reject Adjustment Drawer */}
      <Drawer
        open={Boolean(rejectingAdj)}
        onClose={() => setRejectingAdj(null)}
        title="Reject Billing Adjustment"
      >
        {rejectingAdj ? (
          <form onSubmit={handleRejectAdj} className="space-y-4">
            {adjActionError ? (
              <Alert tone="danger" title="Rejection Failed">
                {adjActionError}
              </Alert>
            ) : null}
            <FormField id="reject-adj-reason" label="Rejection Reason" required>
              <Input
                id="reject-adj-reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                required
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setRejectingAdj(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" disabled={adjActionPending}>
                {adjActionPending ? 'Rejecting...' : 'Confirm Rejection'}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>
    </AppShell>
  );
}
