import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CreateBillingAdjustmentSchema,
  WH13_APPROVE_ROLES,
  WH13_PREPARE_ROLES,
  type BillingAdjustment,
  type BillingAdjustmentType,
  type BillingStatement,
  type BillingStatementLine,
  type BillingStatementStatus,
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
  Select,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import {
  approveBillingAdjustment,
  createBillingAdjustment,
  getBillingStatement,
  rejectBillingAdjustment,
  sendStatementReminder,
  updateStatementPaymentStatus,
} from '../../services/wh13Client.js';

const STMT_STATUS_TONE: Record<BillingStatementStatus, 'neutral' | 'info' | 'success'> = {
  draft: 'neutral',
  approved: 'info',
  finalized: 'success',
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

export function StatementDetailPage() {
  const { statementId = '' } = useParams<{ statementId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canPrepare = hasAnyRole(WH13_PREPARE_ROLES);
  const canApprove = hasAnyRole(WH13_APPROVE_ROLES);

  const [statement, setStatement] = useState<BillingStatement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const [adjOpen, setAdjOpen] = useState(false);
  const [adjType, setAdjType] = useState<BillingAdjustmentType>('credit');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjIdemKey, setAdjIdemKey] = useState('');
  const [adjSubmitting, setAdjSubmitting] = useState(false);
  const [adjError, setAdjError] = useState<string | null>(null);

  const [rejectingAdj, setRejectingAdj] = useState<BillingAdjustment | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionPending, setActionPending] = useState(false);
  const [rejectError, setRejectError] = useState<string | null>(null);

  const loadStatement = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const data = await getBillingStatement(statementId);
      setStatement(data);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setForbidden(true);
      }
      setError(err instanceof Error ? err.message : 'Failed to load billing statement');
    } finally {
      setLoading(false);
    }
  }, [statementId]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  async function handleCreateAdjustment(e: FormEvent) {
    e.preventDefault();
    if (!statement || adjSubmitting) return;
    setAdjError(null);

    const parsed = CreateBillingAdjustmentSchema.safeParse({
      statementId: statement.id,
      adjustmentType: adjType,
      amount: Number(adjAmount),
      reason: adjReason.trim(),
      idempotencyKey: adjIdemKey,
    });
    if (!parsed.success) {
      setAdjError(parsed.error.issues[0]?.message ?? 'Invalid adjustment input.');
      return;
    }

    setAdjSubmitting(true);
    try {
      await createBillingAdjustment(parsed.data);
      pushToast({ title: 'Adjustment submitted for non-self approval', tone: 'success' });
      setAdjOpen(false);
      void loadStatement();
    } catch (err) {
      setAdjError(err instanceof Error ? err.message : 'Failed to create adjustment');
    } finally {
      setAdjSubmitting(false);
    }
  }

  async function handleApproveAdjustment(adj: BillingAdjustment) {
    if (actionPending) return;
    setActionPending(true);
    try {
      await approveBillingAdjustment(adj.id, { version: adj.version });
      pushToast({ title: `Adjustment ${adj.adjustmentNumber} approved`, tone: 'success' });
      void loadStatement();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Approval failed',
        tone: 'danger',
      });
    } finally {
      setActionPending(false);
    }
  }

  async function handleRejectAdjustment(e: FormEvent) {
    e.preventDefault();
    if (!rejectingAdj || actionPending) return;
    setRejectError(null);
    if (!rejectReason.trim()) {
      setRejectError('Rejection reason is required.');
      return;
    }
    setActionPending(true);
    try {
      await rejectBillingAdjustment(rejectingAdj.id, {
        reason: rejectReason.trim(),
        version: rejectingAdj.version,
      });
      pushToast({ title: `Adjustment ${rejectingAdj.adjustmentNumber} rejected`, tone: 'info' });
      setRejectingAdj(null);
      void loadStatement();
    } catch (err) {
      setRejectError(err instanceof Error ? err.message : 'Rejection failed');
    } finally {
      setActionPending(false);
    }
  }

  if (loading) {
    return (
      <AppShell
        title="Billing Statement"
        breadcrumbs={[{ label: 'Billing & Reconciliation' }, { label: 'Loading...' }]}
      >
        <LoadingState message="Loading billing statement..." />
      </AppShell>
    );
  }

  if (forbidden) {
    return (
      <AppShell
        title="Billing Statement"
        breadcrumbs={[{ label: 'Billing & Reconciliation' }, { label: 'Permission Denied' }]}
      >
        <ErrorState
          title="Permission Denied"
          description={error ?? 'You do not have access to this billing statement.'}
          actionLabel="Back to Billing"
          onAction={() => navigate('/billing')}
        />
      </AppShell>
    );
  }

  if (error || !statement) {
    return (
      <AppShell
        title="Billing Statement"
        breadcrumbs={[{ label: 'Billing & Reconciliation' }, { label: 'Error' }]}
      >
        <ErrorState
          title="Unable to load statement"
          description={error ?? 'Statement not found.'}
          actionLabel="Retry"
          onAction={() => void loadStatement()}
        />
      </AppShell>
    );
  }

  const lines = statement.lines ?? [];
  const adjustments = statement.adjustments ?? [];

  const lineColumns: ColumnDef<BillingStatementLine>[] = [
    {
      key: 'type',
      header: 'Line Type',
      render: (l) => <span>{l.lineType.replace(/_/g, ' ')}</span>,
    },
    {
      key: 'activity',
      header: 'Activity / Category',
      render: (l) => (
        <div>
          <div className="font-medium">{l.activityType ?? '—'}</div>
          <div className="text-xs text-slate-400">{l.chargeCategory}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Qty / Unit',
      render: (l) => (
        <span>
          {l.quantity} {l.billingUnit}
        </span>
      ),
    },
    {
      key: 'rate',
      header: 'Rate Snapshot',
      render: (l) => <span className="font-mono">{l.rateAmount.toFixed(4)}</span>,
    },
    {
      key: 'raw',
      header: 'Raw (4dp)',
      render: (l) => <span className="font-mono text-xs">{l.rawAmount.toFixed(4)}</span>,
    },
    {
      key: 'rounded',
      header: 'Rounded Amount',
      render: (l) => (
        <span className="font-mono font-semibold">
          {formatMoney(l.roundedAmount, statement.currency)}
        </span>
      ),
    },
  ];

  const adjustmentColumns: ColumnDef<BillingAdjustment>[] = [
    { key: 'num', header: 'Adjustment #', render: (a) => <span>{a.adjustmentNumber}</span> },
    {
      key: 'dir',
      header: 'Direction & Amount',
      render: (a) => (
        <span
          className={`font-mono font-medium ${
            a.adjustmentType === 'credit' ? 'text-emerald-400' : 'text-amber-400'
          }`}
        >
          {a.adjustmentType === 'credit' ? '-' : '+'} {formatMoney(a.amount, statement.currency)} (
          {a.adjustmentType})
        </span>
      ),
    },
    { key: 'reason', header: 'Reason', render: (a) => <span>{a.reason}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (a) => <StatusBadge tone="info">{a.status.replace(/_/g, ' ')}</StatusBadge>,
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
              disabled={isSelf || actionPending}
              title={isSelf ? 'Creator cannot approve their own adjustment' : undefined}
              onClick={() => void handleApproveAdjustment(a)}
            >
              {isSelf ? 'Self-Approve Blocked' : 'Approve'}
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={isSelf || actionPending}
              onClick={() => {
                setRejectReason('');
                setRejectError(null);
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
      title={statement.statementNumber}
      subtitle={`Operational Billing Statement · Contract v${statement.contractVersion} · ${statement.periodStartUtc.slice(0, 10)} to ${statement.periodEndUtc.slice(0, 10)} UTC`}
      breadcrumbs={[{ label: 'Billing & Reconciliation' }, { label: statement.statementNumber }]}
      headerActions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => navigate('/billing')}>
            Back to Billing
          </Button>
          <Button variant="secondary" onClick={() => void loadStatement()}>
            Refresh
          </Button>
          {statement.status === 'finalized' && statement.paymentStatus !== 'paid' && canPrepare ? (
            <Button
              variant="secondary"
              disabled={actionPending}
              onClick={async () => {
                try {
                  setActionPending(true);
                  const res = await sendStatementReminder(statement.id);
                  setStatement(res.statement);
                  pushToast({
                    tone: 'success',
                    title: 'Payment Reminder Sent',
                    description: res.recipientEmail
                      ? `Reminder #${res.statement.reminderCount ?? 1} queued to ${res.recipientEmail} (${res.emailStatus}).`
                      : `Portal reminder #${res.statement.reminderCount ?? 1} recorded (no client billing email on file).`,
                  });
                } catch (err) {
                  pushToast({
                    tone: 'danger',
                    title: 'Reminder Failed',
                    description: err instanceof Error ? err.message : 'Unable to send reminder',
                  });
                } finally {
                  setActionPending(false);
                }
              }}
            >
              Send Reminder
            </Button>
          ) : null}
          {statement.status === 'finalized' && statement.paymentStatus !== 'paid' && canApprove ? (
            <Button
              variant="secondary"
              disabled={actionPending}
              onClick={async () => {
                try {
                  setActionPending(true);
                  const updated = await updateStatementPaymentStatus(statement.id, 'paid');
                  setStatement(updated);
                  pushToast({ tone: 'success', title: 'Marked as Paid' });
                } catch (err) {
                  pushToast({
                    tone: 'danger',
                    title: 'Update Failed',
                    description: err instanceof Error ? err.message : 'Unable to update payment status',
                  });
                } finally {
                  setActionPending(false);
                }
              }}
            >
              Mark Paid
            </Button>
          ) : null}
          {canPrepare ? (
            <Button
              onClick={() => {
                setAdjType('credit');
                setAdjAmount('');
                setAdjReason('');
                setAdjIdemKey(makeIdempotencyKey('wh13-adj'));
                setAdjError(null);
                setAdjOpen(true);
              }}
            >
              Create Adjustment
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="space-y-6">
        {statement.status === 'finalized' ? (
          <Alert tone="info" title="Finalized Statement — Immutable">
            This statement is finalized and locked at the database level. Line items cannot be
            edited; post-finalization corrections must be recorded as append-only credit or debit
            adjustments.
          </Alert>
        ) : null}

        <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4 md:grid-cols-6">
          <div>
            <div className="text-xs text-slate-400">Status</div>
            <div className="mt-1 flex flex-wrap gap-1">
              <StatusBadge tone={STMT_STATUS_TONE[statement.status]}>{statement.status}</StatusBadge>
              {statement.status === 'finalized' && statement.paymentStatus ? (
                <StatusBadge
                  tone={
                    statement.paymentStatus === 'paid'
                      ? 'success'
                      : statement.paymentStatus === 'partially_paid'
                        ? 'warning'
                        : 'danger'
                  }
                >
                  {statement.paymentStatus.replace('_', ' ')}
                </StatusBadge>
              ) : null}
            </div>
            {statement.dueDateUtc ? (
              <div className="mt-1 text-xs text-slate-400">
                Due: {statement.dueDateUtc.slice(0, 10)} · Reminders: {statement.reminderCount ?? 0}
              </div>
            ) : null}
          </div>
          <div>
            <div className="text-xs text-slate-400">Charges Subtotal</div>
            <div className="mt-1 font-mono text-sm">
              {formatMoney(statement.chargesSubtotal, statement.currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Min Billing Top-up</div>
            <div className="mt-1 font-mono text-sm">
              {formatMoney(statement.minimumBillingTopup, statement.currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Pre-Tax Total</div>
            <div className="mt-1 font-mono text-sm">
              {formatMoney(statement.preTaxTotal, statement.currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">
              Tax Summary{' '}
              {statement.taxRatePercent !== null ? `(${statement.taxRatePercent}%)` : ''}
            </div>
            <div className="mt-1 font-mono text-sm">
              {formatMoney(statement.taxAmount, statement.currency)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Statement Total</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-100">
              {formatMoney(statement.statementTotal, statement.currency)}
            </div>
          </div>
        </div>

        <section className="space-y-2">
          <h3 className="text-base font-semibold text-slate-100">Statement Line Items</h3>
          {lines.length === 0 ? (
            <EmptyState title="No line items" description="This statement has no charge lines." />
          ) : (
            <DataTable columns={lineColumns} rows={lines} getRowKey={(l) => l.id} />
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-base font-semibold text-slate-100">
            Adjustments (Append-Only Credit / Debit)
          </h3>
          {adjustments.length === 0 ? (
            <EmptyState
              title="No adjustments"
              description="No credit or debit adjustments have been recorded against this statement."
            />
          ) : (
            <DataTable columns={adjustmentColumns} rows={adjustments} getRowKey={(a) => a.id} />
          )}
        </section>
      </div>

      {/* Create Adjustment Drawer */}
      <Drawer
        open={adjOpen}
        onClose={() => setAdjOpen(false)}
        title="Create Billing Adjustment"
      >
        <form onSubmit={handleCreateAdjustment} className="space-y-4">
          {adjError ? (
            <Alert tone="danger" title="Adjustment Error">
              {adjError}
            </Alert>
          ) : null}
          <FormField id="adj-type" label="Adjustment Type" required>
            <Select
              id="adj-type"
              value={adjType}
              onChange={(e) => setAdjType(e.target.value as BillingAdjustmentType)}
              options={[
                { value: 'credit', label: 'Credit (Reduce Charge)' },
                { value: 'debit', label: 'Debit (Additional Charge)' },
              ]}
            />
          </FormField>
          <FormField id="adj-amount" label={`Amount (${statement.currency})`} required>
            <Input
              id="adj-amount"
              type="number"
              min="0.01"
              step="0.01"
              value={adjAmount}
              onChange={(e) => setAdjAmount(e.target.value)}
              required
            />
          </FormField>
          <FormField id="adj-reason" label="Reason" required>
            <Input
              id="adj-reason"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="SLA credit or rate correction"
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAdjOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={adjSubmitting}>
              {adjSubmitting ? 'Submitting...' : 'Submit Adjustment'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Reject Adjustment Drawer */}
      <Drawer
        open={Boolean(rejectingAdj)}
        onClose={() => setRejectingAdj(null)}
        title="Reject Adjustment"
      >
        {rejectingAdj ? (
          <form onSubmit={handleRejectAdjustment} className="space-y-4">
            {rejectError ? (
              <Alert tone="danger" title="Rejection Failed">
                {rejectError}
              </Alert>
            ) : null}
            <FormField id="stmt-rej-reason" label="Rejection Reason" required>
              <Input
                id="stmt-rej-reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                required
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setRejectingAdj(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" disabled={actionPending}>
                {actionPending ? 'Rejecting...' : 'Confirm Rejection'}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>
    </AppShell>
  );
}
