import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  SubmitCycleCountLineSchema,
  WH06_MANAGE_ROLES,
  type CycleCountLine,
  type CycleCountSessionDetail,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmationDialog,
  DataTable,
  Drawer,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import {
  approveCycleCountLine,
  getCycleCountSessionDetail,
  requestCycleCountRecount,
  startCycleCountSession,
  submitCycleCountLine,
} from '../../services/wh06Client.js';
import {
  CYCLE_COUNT_LINE_STATUS_LABEL,
  CYCLE_COUNT_LINE_STATUS_TONE,
  CYCLE_COUNT_STATUS_LABEL,
  CYCLE_COUNT_STATUS_TONE,
  formatDateTime,
  STOCK_STATE_LABEL,
  STOCK_STATE_TONE,
} from './inventoryStatus.js';

export function CycleCountDetailPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canManage = hasAnyRole(WH06_MANAGE_ROLES);

  const [session, setSession] = useState<CycleCountSessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Submit Count Drawer
  const [countTarget, setCountTarget] = useState<CycleCountLine | null>(null);
  const [countedQty, setCountedQty] = useState('');
  const [countError, setCountError] = useState<string | null>(null);

  // Approve Variance Confirm
  const [approveLineTarget, setApproveLineTarget] = useState<CycleCountLine | null>(null);

  const loadDetail = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await getCycleCountSessionDetail(sessionId);
      setSession(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load cycle count session.');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleStart() {
    if (!session) return;
    setBusy(true);
    try {
      await startCycleCountSession(session.id, { version: session.version });
      pushToast({ title: 'Cycle count started', tone: 'success' });
      await loadDetail();
    } catch (err) {
      pushToast({
        title: 'Start failed',
        description: err instanceof Error ? err.message : 'Unable to start cycle count.',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitCount(e: FormEvent) {
    e.preventDefault();
    if (!session || !countTarget) return;
    setCountError(null);
    const parsed = SubmitCycleCountLineSchema.safeParse({ countedQtyBase: Number(countedQty) });
    if (!parsed.success) {
      setCountError(parsed.error.issues[0]?.message ?? 'Invalid count quantity.');
      return;
    }
    setBusy(true);
    try {
      await submitCycleCountLine(session.id, countTarget.id, parsed.data);
      pushToast({ title: 'Count submitted', tone: 'success' });
      setCountTarget(null);
      await loadDetail();
    } catch (err) {
      setCountError(err instanceof Error ? err.message : 'Count submission failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecount(line: CycleCountLine) {
    if (!session) return;
    setBusy(true);
    try {
      await requestCycleCountRecount(session.id, line.id);
      pushToast({ title: 'Recount requested', tone: 'warning' });
      await loadDetail();
    } catch (err) {
      pushToast({
        title: 'Recount request failed',
        description: err instanceof Error ? err.message : 'Unable to request recount.',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveConfirmed() {
    if (!session || !approveLineTarget) return;
    const line = approveLineTarget;
    setApproveLineTarget(null);
    setBusy(true);
    try {
      await approveCycleCountLine(session.id, line.id);
      pushToast({ title: 'Cycle count line approved', tone: 'success' });
      await loadDetail();
    } catch (err) {
      pushToast({
        title: 'Approval failed',
        description: err instanceof Error ? err.message : 'Unable to approve variance.',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <AppShell
        title="Cycle Count Session"
        breadcrumbs={[{ label: 'Inventory Control', href: '/inventory' }, { label: 'Loading...' }]}
      >
        <LoadingState message="Loading cycle count session..." />
      </AppShell>
    );
  }

  if (error || !session) {
    return (
      <AppShell
        title="Cycle Count Session"
        breadcrumbs={[{ label: 'Inventory Control', href: '/inventory' }, { label: 'Error' }]}
      >
        <ErrorState
          title="Unable to load cycle count session"
          description={error ?? 'Cycle count session not found.'}
          onAction={() => void loadDetail()}
        />
      </AppShell>
    );
  }

  const isCounter = Boolean(user && session.assignedTo === user.id);
  const canStart = session.status === 'draft' && (canManage || isCounter);

  const lineColumns: ColumnDef<CycleCountLine>[] = [
    {
      key: 'product',
      header: 'Product / Location',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 500, fontFamily: 'var(--font-mono)' }}>
            {row.productId.slice(0, 8)}
          </div>
          <div className="ops-cell-sub">Loc: {row.locationId.slice(0, 8)}</div>
        </div>
      ),
    },
    {
      key: 'state',
      header: 'State',
      render: (row) => (
        <StatusBadge tone={STOCK_STATE_TONE[row.stockState]}>
          {STOCK_STATE_LABEL[row.stockState]}
        </StatusBadge>
      ),
    },
    {
      key: 'snapshot',
      header: 'System Snapshot',
      render: (row) =>
        row.systemQtySnapshot === null ? (
          <span className="ops-cell-sub">Hidden (Blind)</span>
        ) : (
          String(row.systemQtySnapshot)
        ),
    },
    {
      key: 'counted',
      header: 'Counted / Recount',
      render: (row) => (
        <div>
          <div>Count: {row.countedQtyBase ?? '—'}</div>
          {row.recountQtyBase !== null ? (
            <div className="ops-cell-sub">Recount: {row.recountQtyBase}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'variance',
      header: 'Variance',
      render: (row) =>
        row.varianceQtyBase === null ? (
          <span className="ops-cell-sub">Hidden</span>
        ) : (
          <strong>{row.varianceQtyBase > 0 ? `+${row.varianceQtyBase}` : row.varianceQtyBase}</strong>
        ),
    },
    {
      key: 'status',
      header: 'Line Status',
      render: (row) => (
        <StatusBadge tone={CYCLE_COUNT_LINE_STATUS_TONE[row.lineStatus]}>
          {CYCLE_COUNT_LINE_STATUS_LABEL[row.lineStatus]}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (row) => {
        const canSubmit =
          session.status === 'in_progress' &&
          (row.lineStatus === 'pending' || row.lineStatus === 'recount_requested') &&
          (canManage || isCounter);
        const canReview = canManage && row.lineStatus === 'counted';
        const isSelfCounter = Boolean(user && row.countedBy === user.id);

        return (
          <div style={{ display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end', alignItems: 'center' }}>
            {canSubmit ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setCountTarget(row);
                  setCountedQty('');
                  setCountError(null);
                }}
              >
                {row.lineStatus === 'recount_requested' ? 'Submit Recount' : 'Submit Count'}
              </Button>
            ) : null}
            {canReview ? (
              <>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleRecount(row)}>
                  Request Recount
                </Button>
                {isSelfCounter ? (
                  <span className="ops-cell-sub">Self-approval blocked</span>
                ) : (
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => setApproveLineTarget(row)}>
                    Approve Variance
                  </Button>
                )}
              </>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <AppShell
      title={session.countNumber}
      subtitle={`Scope: ${session.scopeType} · ${session.isBlind ? 'Blind Count' : 'Guided Count'}`}
      breadcrumbs={[
        { label: 'Inventory Control', href: '/inventory' },
        { label: session.countNumber },
      ]}
      headerActions={
        canStart ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleStart()}>
            Start Session
          </Button>
        ) : null
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <Card>
          <CardHeader
            title="Cycle Count Session Summary"
            actions={
              <StatusBadge tone={CYCLE_COUNT_STATUS_TONE[session.status]}>
                {CYCLE_COUNT_STATUS_LABEL[session.status]}
              </StatusBadge>
            }
          />
          <CardBody>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-3)' }}>
              <div>
                <div className="ops-cell-sub">Blind Mode</div>
                <div>{session.isBlind ? 'Blind (system quantities hidden)' : 'Guided'}</div>
              </div>
              <div>
                <div className="ops-cell-sub">Assigned Counter</div>
                <div>{session.assignedTo ? (isCounter ? 'Me' : session.assignedTo.slice(0, 8)) : 'Unassigned'}</div>
              </div>
              <div>
                <div className="ops-cell-sub">Created</div>
                <div>{formatDateTime(session.createdAt)}</div>
              </div>
              <div>
                <div className="ops-cell-sub">Approved</div>
                <div>{formatDateTime(session.approvedAt)}</div>
              </div>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={`Count Lines (${session.lines.length})`} />
          <CardBody>
            <DataTable
              columns={lineColumns}
              rows={session.lines}
              getRowKey={(r) => r.id}
              emptyTitle="No count lines"
              emptyDescription="No matching balances were captured in this scope."
            />
          </CardBody>
        </Card>
      </div>

      <Drawer open={countTarget !== null} title="Submit Physical Count" onClose={() => setCountTarget(null)}>
        <form onSubmit={(e) => void handleSubmitCount(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {countError ? <Alert tone="danger" title="Count submission error">{countError}</Alert> : null}
          <FormField label="Counted Quantity (Base)" id="cc-counted-qty">
            <Input
              id="cc-counted-qty"
              type="number"
              step="any"
              min="0"
              value={countedQty}
              onChange={(e) => setCountedQty(e.target.value)}
              required
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setCountTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Submitting...' : 'Save Count'}</Button>
          </div>
        </form>
      </Drawer>

      <ConfirmationDialog
        open={approveLineTarget !== null}
        title="Approve Cycle Count Variance"
        description="Approving posts any non-zero variance to the immutable inventory ledger."
        confirmLabel="Approve & Post"
        onCancel={() => setApproveLineTarget(null)}
        onConfirm={() => void handleApproveConfirmed()}
      />
    </AppShell>
  );
}
