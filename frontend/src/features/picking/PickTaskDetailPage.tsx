import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  type PickException,
  type PickExceptionResolutionAction,
  type PickExceptionType,
  type PickExecution,
  type PickTask,
  type PickTaskLine,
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
  assignPickTask,
  cancelPickTask,
  claimPickTask,
  confirmPick,
  getPickTask,
  listPickExceptions,
  listPickExecutions,
  listPickingOperators,
  reportPickException,
  resolvePickException,
  startPickTask,
  type PickingOperatorOption,
} from '../../services/wh09Client.js';

function createPickIdempotencyKey(allocId: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `wh09-pick-${allocId}-${crypto.randomUUID()}`;
  }
  return `wh09-pick-${allocId}-${Date.now()}`;
}

function PickTaskLifecycleBar({ status }: { status: string }) {
  const steps = [
    { key: 'pending', label: '1. Pending', desc: 'Ready to claim' },
    { key: 'assigned', label: '2. Assigned', desc: 'Claimed by operator' },
    { key: 'in_progress', label: '3. In Progress', desc: 'Active picking run' },
    {
      key: 'completed',
      label: '4. Completed',
      desc:
        status === 'short_closed'
          ? 'Short closed'
          : status === 'exception_hold'
            ? 'Exception hold'
            : status === 'completed'
              ? 'Pick completed'
              : 'Pending completion',
    },
  ];

  const getState = (key: string): 'done' | 'current' | 'pending' | 'warning' => {
    if (status === 'cancelled') return 'pending';
    if (status === 'completed') return 'done';
    if (status === 'short_closed' || status === 'exception_hold') {
      if (key === 'completed') return 'warning';
      return 'done';
    }
    if (status === 'in_progress') {
      if (key === 'completed') return 'pending';
      return key === 'in_progress' ? 'current' : 'done';
    }
    if (status === 'assigned') {
      if (key === 'pending') return 'done';
      return key === 'assigned' ? 'current' : 'pending';
    }
    if (status === 'pending') {
      return key === 'pending' ? 'current' : 'pending';
    }
    return 'pending';
  };

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 bg-slate-50 rounded-lg border border-slate-200">
      {steps.map((s) => {
        const state = getState(s.key);
        const bg =
          state === 'done'
            ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
            : state === 'current'
              ? 'bg-sky-50 border-sky-500 text-sky-900'
              : state === 'warning'
                ? 'bg-amber-50 border-amber-500 text-amber-900'
                : 'bg-slate-100 border-slate-300 text-slate-500';

        return (
          <div key={s.key} className={`p-2.5 rounded border-l-4 ${bg}`}>
            <div className="font-semibold text-xs">{s.label}</div>
            <div className="text-[11px] opacity-75">{s.desc}</div>
          </div>
        );
      })}
    </div>
  );
}

export function PickTaskDetailPage() {
  const { taskId = '' } = useParams<{ taskId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canManage = hasAnyRole(WH09_MANAGE_ROLES);
  const canExecute = hasAnyRole(WH09_EXECUTE_ROLES);

  const [task, setTask] = useState<PickTask | null>(null);
  const [executions, setExecutions] = useState<PickExecution[]>([]);
  const [exceptions, setExceptions] = useState<PickException[]>([]);
  const [operators, setOperators] = useState<PickingOperatorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);

  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedOperatorId, setSelectedOperatorId] = useState('');
  const [assignError, setAssignError] = useState<string | null>(null);

  const [pickingLine, setPickingLine] = useState<PickTaskLine | null>(null);
  const [pickQty, setPickQty] = useState('');
  const [pickLocationId, setPickLocationId] = useState('');
  const [pickProductId, setPickProductId] = useState('');
  const [pickIdempotencyKey, setPickIdempotencyKey] = useState('');
  const [pickError, setPickError] = useState<string | null>(null);

  const [excLine, setExcLine] = useState<PickTaskLine | null>(null);
  const [excType, setExcType] = useState<PickExceptionType>('stock_short');
  const [excQty, setExcQty] = useState('');
  const [excReason, setExcReason] = useState('');
  const [excError, setExcError] = useState<string | null>(null);

  const [resolvingExc, setResolvingExc] = useState<PickException | null>(null);
  const [resAction, setResAction] = useState<PickExceptionResolutionAction>('short_close');
  const [resNotes, setResNotes] = useState('');
  const [resError, setResError] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const [t, exRes, excRes] = await Promise.all([
        getPickTask(taskId),
        listPickExecutions({ taskId, page: 1, pageSize: 50 }),
        listPickExceptions({ taskId, page: 1, pageSize: 50 }),
      ]);
      setTask(t);
      setExecutions(exRes.items);
      setExceptions(excRes.items);
      if (canManage) {
        const ops = await listPickingOperators(t.warehouseId);
        setOperators(ops.items);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load pick task.');
    } finally {
      setLoading(false);
    }
  }, [taskId, canManage]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleClaim() {
    if (!task) return;
    setActionPending(true);
    try {
      await claimPickTask(task.id, { version: task.version });
      pushToast({ title: `Claimed ${task.taskNumber}`, tone: 'success' });
      await loadAll();
    } catch (err) {
      pushToast({
        title: err instanceof ApiClientError ? err.message : 'Failed to claim task.',
        tone: 'danger',
      });
    } finally {
      setActionPending(false);
    }
  }

  async function handleStart() {
    if (!task) return;
    setActionPending(true);
    try {
      await startPickTask(task.id, { version: task.version });
      pushToast({ title: `Started ${task.taskNumber}`, tone: 'success' });
      await loadAll();
    } catch (err) {
      pushToast({
        title: err instanceof ApiClientError ? err.message : 'Failed to start task.',
        tone: 'danger',
      });
    } finally {
      setActionPending(false);
    }
  }

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    if (!task) return;
    setAssignError(null);
    if (!selectedOperatorId) {
      setAssignError('Select an operator.');
      return;
    }
    setActionPending(true);
    try {
      await assignPickTask(task.id, {
        assignToUserId: selectedOperatorId,
        version: task.version,
      });
      pushToast({ title: 'Operator assigned', tone: 'success' });
      setAssignOpen(false);
      await loadAll();
    } catch (err) {
      setAssignError(err instanceof ApiClientError ? err.message : 'Failed to assign operator.');
    } finally {
      setActionPending(false);
    }
  }

  function openConfirmPick(line: PickTaskLine) {
    const remaining = Math.round((line.targetBaseQty - line.pickedBaseQty) * 10000) / 10000;
    setPickingLine(line);
    setPickQty(line.serialNumber ? '1' : String(remaining));
    setPickLocationId(line.locationId);
    setPickProductId(line.productId);
    setPickIdempotencyKey(createPickIdempotencyKey(line.orderAllocationId));
    setPickError(null);
  }

  async function handleConfirmPick(e: FormEvent) {
    e.preventDefault();
    if (!task || !pickingLine) return;
    setPickError(null);
    const qty = Number(pickQty);
    const remaining =
      Math.round((pickingLine.targetBaseQty - pickingLine.pickedBaseQty) * 10000) / 10000;
    if (!Number.isFinite(qty) || qty <= 0) {
      setPickError('Picked quantity must be greater than zero.');
      return;
    }
    if (qty > remaining) {
      setPickError(`Picked quantity (${qty}) cannot exceed remaining (${remaining}).`);
      return;
    }
    if (pickingLine.serialNumber && qty !== 1) {
      setPickError('Serial-tracked picks must have quantity equal to 1.');
      return;
    }

    setActionPending(true);
    try {
      await confirmPick(task.id, {
        taskLineId: pickingLine.id,
        pickedQtyBase: qty,
        locationId: pickLocationId.trim(),
        productId: pickProductId.trim(),
        batchNumber: pickingLine.batchNumber,
        serialNumber: pickingLine.serialNumber,
        idempotencyKey: pickIdempotencyKey || createPickIdempotencyKey(pickingLine.orderAllocationId),
        version: task.version,
      });
      pushToast({ title: `Confirmed pick of ${qty} ${pickingLine.baseUom}`, tone: 'success' });
      setPickingLine(null);
      await loadAll();
    } catch (err) {
      setPickError(err instanceof ApiClientError ? err.message : 'Pick confirmation failed.');
    } finally {
      setActionPending(false);
    }
  }

  function openReportException(line: PickTaskLine) {
    const remaining = Math.round((line.targetBaseQty - line.pickedBaseQty) * 10000) / 10000;
    setExcLine(line);
    setExcQty(String(remaining));
    setExcReason('');
    setExcError(null);
  }

  async function handleReportException(e: FormEvent) {
    e.preventDefault();
    if (!task || !excLine) return;
    setExcError(null);
    const qty = Number(excQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setExcError('Affected quantity must be greater than zero.');
      return;
    }
    if (excReason.trim().length < 3) {
      setExcError('Reason must be at least 3 characters.');
      return;
    }
    setActionPending(true);
    try {
      await reportPickException(task.id, {
        taskLineId: excLine.id,
        exceptionType: excType,
        affectedQtyBase: qty,
        reason: excReason.trim(),
        version: task.version,
      });
      pushToast({ title: 'Pick exception reported', tone: 'warning' });
      setExcLine(null);
      await loadAll();
    } catch (err) {
      setExcError(err instanceof ApiClientError ? err.message : 'Failed to report exception.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleResolveException(e: FormEvent) {
    e.preventDefault();
    if (!resolvingExc) return;
    setResError(null);
    if (resNotes.trim().length < 3) {
      setResError('Resolution notes must be at least 3 characters.');
      return;
    }
    setActionPending(true);
    try {
      await resolvePickException(resolvingExc.id, {
        resolutionAction: resAction,
        resolutionNotes: resNotes.trim(),
      });
      pushToast({ title: `Exception resolved (${resAction})`, tone: 'success' });
      setResolvingExc(null);
      setResNotes('');
      await loadAll();
    } catch (err) {
      setResError(err instanceof ApiClientError ? err.message : 'Failed to resolve exception.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleCancelTask(e: FormEvent) {
    e.preventDefault();
    if (!task) return;
    setCancelError(null);
    if (cancelReason.trim().length < 3) {
      setCancelError('Cancel reason must be at least 3 characters.');
      return;
    }
    setActionPending(true);
    try {
      await cancelPickTask(task.id, {
        cancelReason: cancelReason.trim(),
        version: task.version,
      });
      pushToast({ title: `Cancelled ${task.taskNumber}`, tone: 'success' });
      setCancelOpen(false);
      await loadAll();
    } catch (err) {
      setCancelError(err instanceof ApiClientError ? err.message : 'Failed to cancel task.');
    } finally {
      setActionPending(false);
    }
  }

  const lines = task?.lines ?? [];
  const totalPicked = lines.reduce((acc, l) => acc + l.pickedBaseQty, 0);
  const hasShortClosed =
    exceptions.some((ex) => ex.resolutionStatus === 'short_closed') || task?.status === 'short_closed';

  const lineColumns: ColumnDef<PickTaskLine>[] = [
    { key: 'locationCode', header: 'Pick Bin', render: (l) => l.locationCode ?? l.locationId },
    {
      key: 'skuCode',
      header: 'Product',
      render: (l) => (l.skuCode ? `${l.skuCode} — ${l.productName ?? ''}` : l.productId),
    },
    {
      key: 'tracking',
      header: 'Batch / Serial',
      render: (l) => [l.batchNumber, l.serialNumber].filter(Boolean).join(' / ') || '—',
    },
    { key: 'targetBaseQty', header: 'Target', render: (l) => `${l.targetBaseQty} ${l.baseUom}` },
    { key: 'pickedBaseQty', header: 'Picked', render: (l) => `${l.pickedBaseQty} ${l.baseUom}` },
    {
      key: 'remaining',
      header: 'Remaining',
      render: (l) =>
        `${Math.round((l.targetBaseQty - l.pickedBaseQty) * 10000) / 10000} ${l.baseUom}`,
    },
    {
      key: 'status',
      header: 'Status',
      render: (l) => (
        <StatusBadge
          tone={l.status === 'picked' ? 'success' : l.status === 'short_closed' ? 'warning' : 'info'}
        >
          {l.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (l) =>
        task?.status === 'in_progress' &&
          canExecute &&
          (l.status === 'pending' || l.status === 'in_progress') ? (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="primary" onClick={() => openConfirmPick(l)}>
              Confirm Pick
            </Button>
            <Button size="sm" variant="secondary" onClick={() => openReportException(l)}>
              Report Short/Issue
            </Button>
          </div>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <AppShell
      title={task ? `Pick Task ${task.taskNumber}` : 'Pick Task Detail'}
      subtitle="Pick lines ordered by location_code ASC with 5-way atomic confirmation."
      breadcrumbs={[
        { label: 'Operations' },
        { label: 'Picking Execution', href: '/picking' },
        { label: task?.taskNumber ?? taskId },
      ]}
      headerActions={
        <Button variant="secondary" onClick={() => navigate('/picking')}>
          Back to Queue
        </Button>
      }
    >
      {loading ? (
        <LoadingState message="Loading pick task..." />
      ) : error || !task ? (
        <ErrorState
          title="Unable to load pick task"
          description={error ?? 'Task not found.'}
          actionLabel="Retry"
          onAction={() => void loadAll()}
        />
      ) : (
        <div className="space-y-6">
          <PickTaskLifecycleBar status={task.status} />

          {hasShortClosed && (
            <Alert tone="warning" title="Short-pick recorded (WH-06 cycle count advisory)">
              Remaining reserved quantity was released on short-close. Consider initiating a WH-06
              blind cycle count in Inventory Control if physical bin stock is discrepant.
            </Alert>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4">
            <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm sm:grid-cols-4">
              <div>
                <div className="text-slate-500">Status</div>
                <StatusBadge tone="info">{task.status.replace(/_/g, ' ')}</StatusBadge>
              </div>
              <div>
                <div className="text-slate-500">Order</div>
                <div className="font-medium">{task.orderNumber ?? task.orderId}</div>
              </div>
              <div>
                <div className="text-slate-500">Warehouse / Client</div>
                <div className="font-medium">
                  {task.warehouseCode ?? task.warehouseId} / {task.clientCode ?? task.clientId}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Assigned To</div>
                <div className="font-medium">{task.assignedToName ?? 'Unassigned'}</div>
              </div>
              {task.stagingLocationId && (
                <div>
                  <div className="text-slate-500">Staging Bay (Informational)</div>
                  <div className="font-medium">{task.stagingLocationCode ?? task.stagingLocationId}</div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canManage && (task.status === 'pending' || task.status === 'assigned') && (
                <Button variant="secondary" disabled={actionPending} onClick={() => setAssignOpen(true)}>
                  Assign Operator
                </Button>
              )}
              {canExecute && task.status === 'pending' && (
                <Button variant="primary" disabled={actionPending} onClick={() => void handleClaim()}>
                  Claim Task
                </Button>
              )}
              {canExecute &&
                task.status === 'assigned' &&
                (task.assignedTo === user?.id || canManage) && (
                  <Button variant="primary" disabled={actionPending} onClick={() => void handleStart()}>
                    Start Picking
                  </Button>
                )}
              {canManage &&
                totalPicked === 0 &&
                !['completed', 'short_closed', 'cancelled'].includes(task.status) && (
                  <Button variant="danger" disabled={actionPending} onClick={() => setCancelOpen(true)}>
                    Cancel Task
                  </Button>
                )}
            </div>
          </div>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">Pick Lines (location_code ASC)</h2>
            {lines.length === 0 ? (
              <EmptyState title="No pick lines" description="No lines attached to this pick task." />
            ) : (
              <DataTable columns={lineColumns} rows={lines} getRowKey={(l) => l.id} />
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">Exceptions</h2>
            {exceptions.length === 0 ? (
              <EmptyState title="No exceptions" description="No picking exceptions reported for this task." />
            ) : (
              <DataTable
                columns={[
                  { key: 'type', header: 'Type', render: (ex) => ex.exceptionType.replace(/_/g, ' ') },
                  { key: 'qty', header: 'Qty', render: (ex) => String(ex.affectedQtyBase) },
                  { key: 'reason', header: 'Reason', render: (ex) => ex.reason },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (ex) => (
                      <StatusBadge tone="warning">{ex.resolutionStatus.replace(/_/g, ' ')}</StatusBadge>
                    ),
                  },
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (ex) => {
                      if (canManage && ex.resolutionStatus === 'open') {
                        if (ex.reportedBy === user?.id) {
                          return (
                            <span style={{ fontSize: '12px', color: '#64748b' }}>
                              Reporter non-self resolution required
                            </span>
                          );
                        }
                        return (
                          <Button size="sm" variant="primary" onClick={() => setResolvingExc(ex)}>
                            Resolve
                          </Button>
                        );
                      }
                      return ex.resolutionNotes ?? '—';
                    },
                  },
                ]}
                rows={exceptions}
                getRowKey={(ex) => ex.id}
              />
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">Execution History</h2>
            {executions.length === 0 ? (
              <EmptyState title="No pick executions" description="No picks confirmed for this task yet." />
            ) : (
              <DataTable
                columns={[
                  { key: 'executionNumber', header: 'Execution #', render: (e) => e.executionNumber },
                  { key: 'qty', header: 'Picked Qty', render: (e) => `${e.pickedQtyBase} ${e.baseUom}` },
                  { key: 'key', header: 'Idempotency Key', render: (e) => e.idempotencyKey },
                  { key: 'pickedAt', header: 'Picked At', render: (e) => new Date(e.pickedAt).toLocaleString() },
                ]}
                rows={executions}
                getRowKey={(e) => e.id}
              />
            )}
          </section>
        </div>
      )}

      <Drawer open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Operator">
        <form className="space-y-4" onSubmit={(e) => void handleAssign(e)}>
          {assignError && (
            <Alert tone="danger" title="Assignment error">
              {assignError}
            </Alert>
          )}
          <FormField id="assign-op-select" label="Operator" required>
            <Select
              value={selectedOperatorId}
              onChange={(e) => setSelectedOperatorId(e.target.value)}
              options={[
                { value: '', label: 'Select operator...' },
                ...operators.map((op) => ({
                  value: op.id,
                  label: `${op.fullName} (${op.email})`,
                })),
              ]}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Assigning...' : 'Assign'}
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={Boolean(pickingLine)} onClose={() => setPickingLine(null)} title="Confirm Pick">
        <form className="space-y-4" onSubmit={(e) => void handleConfirmPick(e)}>
          {pickError && (
            <Alert tone="danger" title="Pick confirmation failed">
              {pickError}
            </Alert>
          )}

          {pickingLine && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-sm">
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">Source Bin:</span>
                <span className="font-semibold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                  {pickingLine.locationCode ?? pickingLine.locationId}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">Product / SKU:</span>
                <span className="font-semibold text-slate-900">
                  {pickingLine.skuCode} — {pickingLine.productName}
                </span>
              </div>
              {pickingLine.batchNumber && (
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Batch:</span>
                  <span className="font-mono text-slate-800">{pickingLine.batchNumber}</span>
                </div>
              )}
              {pickingLine.serialNumber && (
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Serial:</span>
                  <span className="font-mono text-slate-800">{pickingLine.serialNumber}</span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 grid grid-cols-3 gap-2 text-center text-xs">
                <div>
                  <div className="text-slate-500">Target</div>
                  <div className="font-semibold text-slate-800">
                    {pickingLine.targetBaseQty} {pickingLine.baseUom}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Picked</div>
                  <div className="font-semibold text-slate-800">
                    {pickingLine.pickedBaseQty} {pickingLine.baseUom}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Remaining</div>
                  <div className="font-bold text-sky-700">
                    {Math.round((pickingLine.targetBaseQty - pickingLine.pickedBaseQty) * 10000) / 10000}{' '}
                    {pickingLine.baseUom}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div style={{ display: 'none' }}>
            <FormField id="pick-loc-id" label="Location ID">
              <Input value={pickLocationId} onChange={(e) => setPickLocationId(e.target.value)} />
            </FormField>
            <FormField id="pick-prod-id" label="Product ID">
              <Input value={pickProductId} onChange={(e) => setPickProductId(e.target.value)} />
            </FormField>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <label htmlFor="pick-qty" className="text-sm font-medium text-slate-700">
                Picked Quantity ({pickingLine?.baseUom ?? 'unit'})
              </label>
              {pickingLine && !pickingLine.serialNumber && (
                <button
                  type="button"
                  className="text-xs text-sky-600 hover:text-sky-800 font-medium underline"
                  onClick={() => {
                    const remaining =
                      Math.round((pickingLine.targetBaseQty - pickingLine.pickedBaseQty) * 10000) / 10000;
                    setPickQty(String(remaining));
                  }}
                >
                  Pick Full Remaining (
                  {Math.round((pickingLine.targetBaseQty - pickingLine.pickedBaseQty) * 10000) / 10000})
                </button>
              )}
            </div>
            <Input
              id="pick-qty"
              type="number"
              step="0.0001"
              value={pickQty}
              onChange={(e) => setPickQty(e.target.value)}
              required
            />
            {pickingLine &&
              Number(pickQty) > 0 &&
              Number(pickQty) < (pickingLine.targetBaseQty - pickingLine.pickedBaseQty) && (
                <div className="text-xs text-amber-700 bg-amber-50 p-2 rounded border border-amber-200">
                  ⚠️ Short Pick: You are confirming less than the remaining quantity ({pickQty} /{' '}
                  {Math.round((pickingLine.targetBaseQty - pickingLine.pickedBaseQty) * 10000) / 10000}{' '}
                  {pickingLine.baseUom}). If no more items are found in this bin, report a short exception.
                </div>
              )}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPickingLine(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Confirming...' : 'Confirm Pick'}
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={Boolean(excLine)} onClose={() => setExcLine(null)} title="Report Pick Exception">
        <form className="space-y-4" onSubmit={(e) => void handleReportException(e)}>
          {excError && (
            <Alert tone="danger" title="Exception error">
              {excError}
            </Alert>
          )}
          <FormField id="exc-type-select" label="Exception Type" required>
            <Select
              value={excType}
              onChange={(e) => setExcType(e.target.value as PickExceptionType)}
              options={[
                { value: 'stock_short', label: 'Stock Short' },
                { value: 'damaged_stock', label: 'Damaged Stock' },
                { value: 'expired_stock', label: 'Expired Stock' },
                { value: 'wrong_sku', label: 'Wrong SKU' },
                { value: 'bin_blocked', label: 'Bin Blocked' },
                { value: 'other', label: 'Other' },
              ]}
            />
          </FormField>
          <FormField id="exc-qty" label="Affected Quantity" required>
            <Input
              type="number"
              step="0.0001"
              value={excQty}
              onChange={(e) => setExcQty(e.target.value)}
              required
            />
          </FormField>
          <FormField id="exc-reason" label="Reason" required>
            <Input value={excReason} onChange={(e) => setExcReason(e.target.value)} required />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setExcLine(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Reporting...' : 'Report Exception'}
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={Boolean(resolvingExc)} onClose={() => setResolvingExc(null)} title="Resolve Exception">
        <form className="space-y-4" onSubmit={(e) => void handleResolveException(e)}>
          {resError && (
            <Alert tone="danger" title="Resolution error">
              {resError}
            </Alert>
          )}
          <FormField id="dt-res-action" label="Action" required>
            <Select
              value={resAction}
              onChange={(e) => setResAction(e.target.value as PickExceptionResolutionAction)}
              options={[
                { value: 'short_close', label: 'Short Close' },
                { value: 'reopen', label: 'Reopen' },
                { value: 'cancel', label: 'Cancel' },
              ]}
            />
          </FormField>
          <FormField id="dt-res-notes" label="Resolution Notes" required>
            <Input value={resNotes} onChange={(e) => setResNotes(e.target.value)} required />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResolvingExc(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Resolving...' : 'Confirm Resolution'}
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Pick Task">
        <form className="space-y-4" onSubmit={(e) => void handleCancelTask(e)}>
          {cancelError && (
            <Alert tone="danger" title="Cancellation error">
              {cancelError}
            </Alert>
          )}
          <FormField id="cancel-reason" label="Cancel Reason" required>
            <Input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} required />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Back
            </Button>
            <Button type="submit" variant="danger" disabled={actionPending}>
              {actionPending ? 'Cancelling...' : 'Confirm Cancel'}
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
