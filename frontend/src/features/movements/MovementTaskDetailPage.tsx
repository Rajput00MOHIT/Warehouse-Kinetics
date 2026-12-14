import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  type InternalMovementException,
  type InternalMovementExecution,
  type MovementExceptionType,
} from '@ops/contracts';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  Drawer,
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
import { LocationLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import {
  assignMovementTask,
  cancelMovementTask,
  claimMovementTask,
  executeMovementTask,
  getMovementTaskDetail,
  reportMovementException,
  resolveMovementException,
  startMovementTask,
  type MovementTaskDetail,
} from '../../services/wh07Client.js';

export function MovementTaskDetailPage() {
  const { taskId = '' } = useParams<{ taskId: string }>();
  const { user, hasAnyRole } = useAuth();
  const { pushToast } = useToast();
  const canManage = hasAnyRole(WH07_MANAGE_ROLES);
  const canExecute = hasAnyRole(WH07_EXECUTE_ROLES);

  const [detail, setDetail] = useState<MovementTaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [assigneeId, setAssigneeId] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [fromLocId, setFromLocId] = useState('');
  const [toLocId, setToLocId] = useState('');
  const [execQty, setExecQty] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  const [excType, setExcType] = useState<MovementExceptionType>('source_short');
  const [excQty, setExcQty] = useState('1');
  const [excReason, setExcReason] = useState('');

  const [resolveNotes, setResolveNotes] = useState('');
  const [resolveNewSource, setResolveNewSource] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getMovementTaskDetail(taskId);
      setDetail(res);
      setFromLocId(res.task.sourceLocationId ?? '');
      setToLocId(res.task.destinationLocationId);
      setExecQty(String(res.task.remainingQtyBase));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load movement task.');
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <AppShell title="Movement Task" breadcrumbs={[{ label: 'Movements', href: '/movements' }, { label: 'Task' }]}>
        <LoadingState message="Loading movement task..." />
      </AppShell>
    );
  }

  if (error || !detail) {
    return (
      <AppShell title="Movement Task" breadcrumbs={[{ label: 'Movements', href: '/movements' }, { label: 'Task' }]}>
        <ErrorState title="Unable to load task" description={error ?? 'Task not found.'} actionLabel="Retry" onAction={() => void load()} />
      </AppShell>
    );
  }

  const { task, executions, exceptions } = detail;
  const isTerminal = task.status === 'completed' || task.status === 'cancelled';

  async function runAction(fn: () => Promise<unknown>, successTitle: string) {
    try {
      await fn();
      pushToast({ tone: 'success', title: successTitle });
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    }
  }

  const execColumns: ColumnDef<InternalMovementExecution>[] = [
    { key: 'num', header: 'Execution #', render: (r) => r.executionNumber },
    { key: 'qty', header: 'Moved Base Qty', render: (r) => String(r.movedBaseQty) },
    { key: 'at', header: 'Executed At', render: (r) => new Date(r.executedAt).toLocaleString() },
  ];

  const excColumns: ColumnDef<InternalMovementException>[] = [
    { key: 'type', header: 'Type', render: (r) => r.exceptionType },
    { key: 'qty', header: 'Affected Qty', render: (r) => String(r.affectedQtyBase) },
    { key: 'reason', header: 'Reason', render: (r) => r.reason },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={r.resolutionStatus === 'pending' ? 'danger' : 'success'}>{r.resolutionStatus}</StatusBadge>,
    },
    ...(canManage
      ? [
          {
            key: 'resolve',
            header: 'Resolve',
            render: (r: InternalMovementException) => {
              if (r.resolutionStatus !== 'pending') return r.resolutionNotes ?? 'Resolved';
              const isSelf = r.reportedBy === user?.id;
              return (
                <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={isSelf}
                    onClick={() =>
                      void runAction(
                        () =>
                          resolveMovementException(task.id, r.id, {
                            resolutionStatus: 'reopened',
                            resolutionNotes: resolveNotes || 'Reopened by supervisor',
                          }),
                        'Exception reopened',
                      )
                    }
                  >
                    {isSelf ? 'Non-self required' : 'Reopen'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={isSelf || !resolveNewSource}
                    onClick={() =>
                      void runAction(
                        () =>
                          resolveMovementException(task.id, r.id, {
                            resolutionStatus: 'resourced',
                            resolutionNotes: resolveNotes || 'Resourced to alternate bin',
                            newSourceLocationId: resolveNewSource,
                          }),
                        'Task resourced',
                      )
                    }
                  >
                    Resource
                  </Button>
                </div>
              );
            },
          },
        ]
      : []),
  ];

  return (
    <AppShell
      title={`Task ${task.taskNumber}`}
      subtitle={`${task.taskType} • ${task.skuCode ?? task.productId.slice(0, 8)}`}
      breadcrumbs={[{ label: 'Operations' }, { label: 'Movements', href: '/movements' }, { label: task.taskNumber }]}
      headerActions={
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          {canExecute && task.status === 'pending' ? (
            <Button variant="secondary" onClick={() => void runAction(() => claimMovementTask(task.id, { version: task.version }), 'Task claimed')}>
              Claim
            </Button>
          ) : null}
          {canExecute && (task.status === 'pending' || task.status === 'assigned') ? (
            <Button variant="primary" onClick={() => void runAction(() => startMovementTask(task.id, { version: task.version }), 'Task started')}>
              Start
            </Button>
          ) : null}
          {canManage && !isTerminal ? (
            <Button variant="danger" onClick={() => setCancelOpen(true)}>
              Cancel Task
            </Button>
          ) : null}
        </div>
      }
    >
      <div style={{ marginBottom: 'var(--space-4)' }}>
        <Card>
          <CardHeader title="Task Overview" description="Current lifecycle status and quantities" />
          <CardBody>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-3)' }}>
              <div><strong>Status:</strong> <StatusBadge tone={task.status === 'completed' ? 'success' : task.status === 'exception_hold' ? 'danger' : 'info'}>{task.status}</StatusBadge></div>
              <div><strong>Moved / Target:</strong> {task.movedQtyBase} / {task.targetQtyBase}</div>
              <div><strong>Remaining:</strong> {task.remainingQtyBase}</div>
              <div><strong>Stock State:</strong> {task.stockState}</div>
              <div><strong>Source:</strong> {task.sourceLocationCode ?? task.sourceLocationId ?? 'Flexible'}</div>
              <div><strong>Destination:</strong> {task.destinationLocationCode ?? task.destinationLocationId}</div>
            </div>
          </CardBody>
        </Card>
      </div>

      {canManage && (task.status === 'pending' || task.status === 'assigned') ? (
        <div style={{ marginBottom: 'var(--space-4)' }}>
          <Card>
            <CardHeader title="Assign Operator" />
            <CardBody>
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <Input value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} placeholder="Operator User UUID" />
                <Button
                  variant="secondary"
                  disabled={!assigneeId}
                  onClick={() =>
                    void runAction(() => assignMovementTask(task.id, { assignedTo: assigneeId, version: task.version }), 'Task assigned')
                  }
                >
                  Assign
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {canExecute && task.status === 'in_progress' ? (
        <div style={{ marginBottom: 'var(--space-4)' }}>
          <Card>
            <CardHeader title="Execute Movement" description="Confirm source, destination, and moved quantity" />
            <CardBody>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-3)' }}>
                <FormField id="exec-from" label="From Location" required>
                  <LocationLookup
                    id="exec-from"
                    warehouseId={task.warehouseId}
                    value={fromLocId}
                    onChange={setFromLocId}
                    required
                  />
                </FormField>
                <FormField id="exec-to" label="To Location" required>
                  <LocationLookup
                    id="exec-to"
                    warehouseId={task.warehouseId}
                    value={toLocId}
                    onChange={setToLocId}
                    required
                  />
                </FormField>
                <FormField id="exec-qty" label="Qty (Base UOM)" required>
                  <Input id="exec-qty" type="number" step="0.0001" value={execQty} onChange={(e) => setExecQty(e.target.value)} />
                </FormField>
                {task.suggestedSourceLocationId && fromLocId !== task.suggestedSourceLocationId ? (
                  <FormField id="exec-override" label="Source Override Reason" required>
                    <Input id="exec-override" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
                  </FormField>
                ) : null}
              </div>
              <div style={{ marginTop: 'var(--space-3)' }}>
                <Button
                  variant="primary"
                  onClick={() =>
                    void runAction(
                      () =>
                        executeMovementTask(task.id, {
                          fromLocationId: fromLocId,
                          toLocationId: toLocId,
                          qty: Number(execQty),
                          version: task.version,
                          ...(overrideReason ? { sourceOverrideReason: overrideReason } : {}),
                        }),
                      'Movement executed',
                    )
                  }
                >
                  Confirm Execution
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {canExecute && (task.status === 'assigned' || task.status === 'in_progress') ? (
        <div style={{ marginBottom: 'var(--space-4)' }}>
          <Card>
            <CardHeader title="Report Exception" />
            <CardBody>
              <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                <Select
                  value={excType}
                  onChange={(e) => setExcType(e.target.value as MovementExceptionType)}
                  options={[
                    { value: 'source_short', label: 'Source Short' },
                    { value: 'destination_blocked', label: 'Destination Blocked' },
                    { value: 'tracking_mismatch', label: 'Tracking Mismatch' },
                    { value: 'capacity_exceeded', label: 'Capacity Exceeded' },
                  ]}
                />
                <Input type="number" value={excQty} onChange={(e) => setExcQty(e.target.value)} placeholder="Affected Qty" />
                <Input value={excReason} onChange={(e) => setExcReason(e.target.value)} placeholder="Exception reason" />
                <Button
                  variant="secondary"
                  disabled={!excReason}
                  onClick={() =>
                    void runAction(
                      () =>
                        reportMovementException(task.id, {
                          exceptionType: excType,
                          affectedQtyBase: Number(excQty),
                          reason: excReason,
                          version: task.version,
                        }),
                      'Exception reported',
                    )
                  }
                >
                  Report Hold
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {canManage && exceptions.some((e) => e.resolutionStatus === 'pending') ? (
        <div style={{ marginBottom: 'var(--space-4)' }}>
          <Card>
            <CardHeader title="Exception Resolution Inputs" />
            <CardBody>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
                <Input value={resolveNotes} onChange={(e) => setResolveNotes(e.target.value)} placeholder="Resolution notes" />
                <LocationLookup
                  ariaLabel="New Source Location"
                  warehouseId={task.warehouseId}
                  value={resolveNewSource}
                  onChange={setResolveNewSource}
                  emptyOptionLabel="New Source Location (optional)..."
                />
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      <div style={{ marginBottom: 'var(--space-4)' }}>
        <Card>
          <CardHeader title="Executions" />
          <DataTable columns={execColumns} rows={executions} getRowKey={(r) => r.id} />
        </Card>
      </div>

      <Card>
        <CardHeader title="Exceptions" />
        <DataTable columns={excColumns} rows={exceptions} getRowKey={(r) => r.id} />
      </Card>

      <Drawer open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Movement Task">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField id="cancel-reason" label="Cancellation Reason" required>
            <Input id="cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Cancellation reason" />
          </FormField>
          <Button
            variant="danger"
            disabled={cancelReason.trim().length < 3}
            onClick={() => {
              setCancelOpen(false);
              void runAction(
                () => cancelMovementTask(task.id, { cancelReason, version: task.version }),
                'Task cancelled',
              );
            }}
          >
            Confirm Cancel
          </Button>
        </div>
      </Drawer>
    </AppShell>
  );
}
