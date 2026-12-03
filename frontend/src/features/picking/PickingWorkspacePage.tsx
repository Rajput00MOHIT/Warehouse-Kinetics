import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  MaterializePickTaskSchema,
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  type PickException,
  type PickExceptionResolutionAction,
  type PickExceptionResolutionStatus,
  type PickExecution,
  type PickTask,
  type PickTaskPriority,
  type PickTaskStatus,
  type Warehouse,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Checkbox,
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
import { OrderLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listWarehouses } from '../../services/wh01Client.js';
import {
  claimPickTask,
  listPickExceptions,
  listPickExecutions,
  listPickTasks,
  materializePickTask,
  resolvePickException,
} from '../../services/wh09Client.js';

import { PickingWavesTab } from './PickingWavesTab.js';
import { AdvancedPickingPanel } from './AdvancedPickingPanel.js';

type WorkspaceTab = 'tasks' | 'waves' | 'exceptions' | 'executions' | 'advanced';

const TASK_STATUS_TONE: Record<PickTaskStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  pending: 'neutral',
  assigned: 'info',
  in_progress: 'info',
  completed: 'success',
  exception_hold: 'warning',
  short_closed: 'warning',
  cancelled: 'danger',
};

const PRIORITY_TONE: Record<PickTaskPriority, 'neutral' | 'warning' | 'danger'> = {
  normal: 'neutral',
  high: 'warning',
  urgent: 'danger',
};

const EXCEPTION_STATUS_TONE: Record<
  PickExceptionResolutionStatus,
  'warning' | 'success' | 'info' | 'neutral'
> = {
  open: 'warning',
  short_closed: 'info',
  reopened: 'success',
  cancelled: 'neutral',
};

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

export function PickingWorkspacePage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const { user, hasAnyRole } = useAuth();
  const canManage = hasAnyRole(WH09_MANAGE_ROLES);
  const canExecute = hasAnyRole(WH09_EXECUTE_ROLES);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('tasks');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  const [tasks, setTasks] = useState<PickTask[]>([]);
  const [tasksPage, setTasksPage] = useState(1);
  const [tasksTotalPages, setTasksTotalPages] = useState(1);
  const [tasksTotalItems, setTasksTotalItems] = useState(0);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState<string | null>(null);

  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [myTasksOnly, setMyTasksOnly] = useState(false);

  const [exceptions, setExceptions] = useState<PickException[]>([]);
  const [excPage, setExcPage] = useState(1);
  const [excTotalPages, setExcTotalPages] = useState(1);
  const [excTotalItems, setExcTotalItems] = useState(0);
  const [excStatusFilter, setExcStatusFilter] = useState('');
  const [excLoading, setExcLoading] = useState(false);
  const [excError, setExcError] = useState<string | null>(null);

  const [executions, setExecutions] = useState<PickExecution[]>([]);
  const [execPage, setExecPage] = useState(1);
  const [execTotalPages, setExecTotalPages] = useState(1);
  const [execTotalItems, setExecTotalItems] = useState(0);
  const [execLoading, setExecLoading] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);

  const [matOpen, setMatOpen] = useState(false);
  const [matOrderId, setMatOrderId] = useState('');
  const [matStagingId, setMatStagingId] = useState('');
  const [matSubmitting, setMatSubmitting] = useState(false);
  const [matError, setMatError] = useState<string | null>(null);

  const [resolvingExc, setResolvingExc] = useState<PickException | null>(null);
  const [resAction, setResAction] = useState<PickExceptionResolutionAction>('short_close');
  const [resNotes, setResNotes] = useState('');
  const [resSubmitting, setResSubmitting] = useState(false);
  const [resError, setResError] = useState<string | null>(null);

  const [claimingTaskId, setClaimingTaskId] = useState<string | null>(null);

  useEffect(() => {
    listWarehouses({ page: 1, pageSize: 100 })
      .then((res) => setWarehouses(res.items))
      .catch(() => {
        // Optional lookup; workspace still functions with server-side warehouse scope
      });
  }, []);

  const loadTasks = useCallback(async () => {
    setTasksLoading(true);
    setTasksError(null);
    try {
      const res = await listPickTasks({
        page: tasksPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(statusFilter ? { status: statusFilter as PickTaskStatus } : {}),
        ...(priorityFilter ? { priority: priorityFilter as PickTaskPriority } : {}),
        ...(myTasksOnly && user?.id ? { assignedTo: user.id } : {}),
      });
      setTasks(res.items);
      setTasksTotalPages(res.pagination.totalPages);
      setTasksTotalItems(res.pagination.totalItems);
    } catch (err) {
      setTasksError(err instanceof ApiClientError ? err.message : 'Failed to load pick tasks.');
    } finally {
      setTasksLoading(false);
    }
  }, [tasksPage, warehouseFilter, statusFilter, priorityFilter, myTasksOnly, user?.id]);

  const loadExceptions = useCallback(async () => {
    setExcLoading(true);
    setExcError(null);
    try {
      const res = await listPickExceptions({
        page: excPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(excStatusFilter
          ? { resolutionStatus: excStatusFilter as PickExceptionResolutionStatus }
          : {}),
      });
      setExceptions(res.items);
      setExcTotalPages(res.pagination.totalPages);
      setExcTotalItems(res.pagination.totalItems);
    } catch (err) {
      setExcError(err instanceof ApiClientError ? err.message : 'Failed to load pick exceptions.');
    } finally {
      setExcLoading(false);
    }
  }, [excPage, warehouseFilter, excStatusFilter]);

  const loadExecutions = useCallback(async () => {
    setExecLoading(true);
    setExecError(null);
    try {
      const res = await listPickExecutions({
        page: execPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
      });
      setExecutions(res.items);
      setExecTotalPages(res.pagination.totalPages);
      setExecTotalItems(res.pagination.totalItems);
    } catch (err) {
      setExecError(err instanceof ApiClientError ? err.message : 'Failed to load pick executions.');
    } finally {
      setExecLoading(false);
    }
  }, [execPage, warehouseFilter]);

  useEffect(() => {
    if (activeTab === 'tasks') void loadTasks();
    if (activeTab === 'exceptions') void loadExceptions();
    if (activeTab === 'executions') void loadExecutions();
  }, [activeTab, loadTasks, loadExceptions, loadExecutions]);

  async function handleClaim(task: PickTask) {
    setClaimingTaskId(task.id);
    try {
      await claimPickTask(task.id, { version: task.version });
      pushToast({ title: `Claimed task ${task.taskNumber}`, tone: 'success' });
      await loadTasks();
    } catch (err) {
      pushToast({
        title: err instanceof ApiClientError ? err.message : 'Unable to claim task.',
        tone: 'danger',
      });
    } finally {
      setClaimingTaskId(null);
    }
  }

  async function handleMaterialize(e: FormEvent) {
    e.preventDefault();
    setMatError(null);
    const parsed = MaterializePickTaskSchema.safeParse({
      orderId: matOrderId.trim(),
      ...(matStagingId.trim() ? { stagingLocationId: matStagingId.trim() } : {}),
    });
    if (!parsed.success) {
      setMatError(parsed.error.issues[0]?.message ?? 'Invalid order or staging UUID.');
      return;
    }

    setMatSubmitting(true);
    try {
      const created = await materializePickTask(parsed.data);
      pushToast({
        title: created.idempotentReplay
          ? `Returned existing pick task ${created.taskNumber}`
          : `Created pick task ${created.taskNumber}`,
        tone: 'success',
      });
      setMatOpen(false);
      setMatOrderId('');
      setMatStagingId('');
      await loadTasks();
      navigate(`/picking/tasks/${created.id}`);
    } catch (err) {
      setMatError(err instanceof ApiClientError ? err.message : 'Failed to materialize pick task.');
    } finally {
      setMatSubmitting(false);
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
    setResSubmitting(true);
    try {
      await resolvePickException(resolvingExc.id, {
        resolutionAction: resAction,
        resolutionNotes: resNotes.trim(),
      });
      pushToast({
        title:
          resAction === 'short_close'
            ? 'Exception short-closed. Consider initiating a WH-06 cycle count if bin stock is discrepant.'
            : `Exception resolved (${resAction}).`,
        tone: 'success',
      });
      setResolvingExc(null);
      setResNotes('');
      await loadExceptions();
    } catch (err) {
      setResError(err instanceof ApiClientError ? err.message : 'Failed to resolve exception.');
    } finally {
      setResSubmitting(false);
    }
  }

  const taskColumns: ColumnDef<PickTask>[] = [
    {
      key: 'taskNumber',
      header: 'Task #',
      render: (t) => (
        <Link to={`/picking/tasks/${t.id}`} className="ops-link">
          {t.taskNumber}
        </Link>
      ),
    },
    {
      key: 'orderNumber',
      header: 'Order #',
      render: (t) => (t.orderNumber ? <code>{t.orderNumber}</code> : t.orderId),
    },
    { key: 'warehouseCode', header: 'Warehouse', render: (t) => t.warehouseCode ?? t.warehouseId },
    { key: 'clientCode', header: 'Client', render: (t) => t.clientCode ?? t.clientId },
    {
      key: 'priority',
      header: 'Priority',
      render: (t) => <StatusBadge tone={PRIORITY_TONE[t.priority]}>{t.priority}</StatusBadge>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (t) => (
        <StatusBadge tone={TASK_STATUS_TONE[t.status]}>{t.status.replace(/_/g, ' ')}</StatusBadge>
      ),
    },
    { key: 'assignedToName', header: 'Assignee', render: (t) => t.assignedToName ?? 'Unassigned' },
    { key: 'createdAt', header: 'Created', render: (t) => formatDateTime(t.createdAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (t) => (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => navigate(`/picking/tasks/${t.id}`)}>
            Open
          </Button>
          {canExecute && t.status === 'pending' && (
            <Button
              size="sm"
              variant="primary"
              disabled={claimingTaskId === t.id}
              onClick={() => void handleClaim(t)}
            >
              {claimingTaskId === t.id ? 'Claiming...' : 'Claim'}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const exceptionColumns: ColumnDef<PickException>[] = [
    { key: 'exceptionType', header: 'Type', render: (ex) => ex.exceptionType.replace(/_/g, ' ') },
    { key: 'affectedQtyBase', header: 'Affected Qty', render: (ex) => String(ex.affectedQtyBase) },
    { key: 'reason', header: 'Reason', render: (ex) => ex.reason },
    {
      key: 'resolutionStatus',
      header: 'Status',
      render: (ex) => (
        <StatusBadge tone={EXCEPTION_STATUS_TONE[ex.resolutionStatus]}>
          {ex.resolutionStatus.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    { key: 'reportedAt', header: 'Reported', render: (ex) => formatDateTime(ex.reportedAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (ex) => (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate(`/picking/tasks/${ex.taskId}`)}
          >
            Task
          </Button>
          {canManage && ex.resolutionStatus === 'open' && ex.reportedBy !== user?.id && (
            <Button size="sm" variant="primary" onClick={() => setResolvingExc(ex)}>
              Resolve
            </Button>
          )}
        </div>
      ),
    },
  ];

  const executionColumns: ColumnDef<PickExecution>[] = [
    { key: 'executionNumber', header: 'Execution #', render: (e) => e.executionNumber },
    {
      key: 'pickedQtyBase',
      header: 'Picked Qty',
      render: (e) => `${e.pickedQtyBase} ${e.baseUom}`,
    },
    {
      key: 'tracking',
      header: 'Batch / Serial',
      render: (e) => [e.batchNumber, e.serialNumber].filter(Boolean).join(' / ') || '—',
    },
    { key: 'idempotencyKey', header: 'Idempotency Key', render: (e) => e.idempotencyKey },
    { key: 'pickedAt', header: 'Picked At', render: (e) => formatDateTime(e.pickedAt) },
  ];

  return (
    <AppShell
      title="Picking Execution"
      subtitle="Discrete single-order picking, 5-way inventory confirmation, and short-pick resolution."
      breadcrumbs={[{ label: 'Operations' }, { label: 'Picking Execution' }]}
      headerActions={
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {!canManage && !canExecute && (
            <StatusBadge tone="neutral" withDot={false}>
              Read-Only
            </StatusBadge>
          )}
          {canManage ? (
            <Button variant="primary" onClick={() => setMatOpen(true)}>
              Materialize Pick Task
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="space-y-4">
        <Tabs
          activeId={activeTab}
          onChange={(v) => setActiveTab(v as WorkspaceTab)}
          items={[
            { id: 'tasks', label: 'Pick Tasks' },
            { id: 'waves', label: 'Picking Waves' },
            { id: 'exceptions', label: 'Exceptions' },
            { id: 'executions', label: 'Execution History' },
            { id: 'advanced', label: 'Strategy & Telemetry' },
          ]}
        />

        <div className="flex flex-wrap items-start gap-3 rounded-lg border border-slate-200 bg-white p-3">
          <div className="w-48">
            <FormField id="pick-wh-filter" label="Warehouse">
              <Select
                value={warehouseFilter}
                onChange={(e) => {
                  setWarehouseFilter(e.target.value);
                  setTasksPage(1);
                  setExcPage(1);
                  setExecPage(1);
                }}
                options={[
                  { value: '', label: 'All accessible' },
                  ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
                ]}
              />
            </FormField>
          </div>

          {activeTab === 'tasks' && (
            <>
              <div className="w-44">
                <FormField id="pick-status-filter" label="Status">
                  <Select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setTasksPage(1);
                    }}
                    options={[
                      { value: '', label: 'All statuses' },
                      { value: 'pending', label: 'Pending' },
                      { value: 'assigned', label: 'Assigned' },
                      { value: 'in_progress', label: 'In Progress' },
                      { value: 'exception_hold', label: 'Exception Hold' },
                      { value: 'completed', label: 'Completed' },
                      { value: 'short_closed', label: 'Short Closed' },
                      { value: 'cancelled', label: 'Cancelled' },
                    ]}
                  />
                </FormField>
              </div>
              <div className="w-36">
                <FormField id="pick-priority-filter" label="Priority">
                  <Select
                    value={priorityFilter}
                    onChange={(e) => {
                      setPriorityFilter(e.target.value);
                      setTasksPage(1);
                    }}
                    options={[
                      { value: '', label: 'All' },
                      { value: 'urgent', label: 'Urgent' },
                      { value: 'high', label: 'High' },
                      { value: 'normal', label: 'Normal' },
                    ]}
                  />
                </FormField>
              </div>
              <div className="pb-2">
                <Checkbox
                  label="My Tasks Only"
                  checked={myTasksOnly}
                  onChange={(e) => {
                    setMyTasksOnly(e.target.checked);
                    setTasksPage(1);
                  }}
                />
              </div>
            </>
          )}

          {activeTab === 'exceptions' && (
            <div className="w-44">
              <FormField id="pick-exc-status-filter" label="Resolution Status">
                <Select
                  value={excStatusFilter}
                  onChange={(e) => {
                    setExcStatusFilter(e.target.value);
                    setExcPage(1);
                  }}
                  options={[
                    { value: '', label: 'All' },
                    { value: 'open', label: 'Open' },
                    { value: 'short_closed', label: 'Short Closed' },
                    { value: 'reopened', label: 'Reopened' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                />
              </FormField>
            </div>
          )}
        </div>

        {activeTab === 'tasks' && (
          <>
            <div className="flex flex-wrap gap-2 pt-1 pb-1">
              {[
                { id: '', label: 'All Tasks' },
                { id: 'pending', label: 'Pending Claim' },
                { id: 'assigned', label: 'Assigned' },
                { id: 'in_progress', label: 'In Progress' },
                { id: 'exception_hold', label: 'Exception Hold' },
                { id: 'completed', label: 'Completed' },
              ].map((pill) => (
                <Button
                  key={pill.id}
                  size="sm"
                  variant={statusFilter === pill.id ? 'primary' : 'secondary'}
                  onClick={() => {
                    setStatusFilter(pill.id);
                    setTasksPage(1);
                  }}
                >
                  {pill.label}
                </Button>
              ))}
            </div>

            {tasksLoading ? (
              <LoadingState message="Loading pick tasks..." />
            ) : tasksError ? (
              <ErrorState
                title="Failed to load pick tasks"
                description={tasksError}
                actionLabel="Retry"
                onAction={() => void loadTasks()}
              />
            ) : tasks.length === 0 ? (
              <EmptyState
                title="No pick tasks found"
                description="Materialize a pick task from a released outbound order or adjust your filters."
              />
            ) : (
              <>
                <DataTable columns={taskColumns} rows={tasks} getRowKey={(t) => t.id} />
                <Pagination
                  page={tasksPage}
                  totalPages={tasksTotalPages}
                  totalItems={tasksTotalItems}
                  onPageChange={setTasksPage}
                />
              </>
            )}
          </>
        )}

        {activeTab === 'exceptions' && (
          <>
            {excLoading ? (
              <LoadingState message="Loading pick exceptions..." />
            ) : excError ? (
              <ErrorState
                title="Failed to load exceptions"
                description={excError}
                actionLabel="Retry"
                onAction={() => void loadExceptions()}
              />
            ) : exceptions.length === 0 ? (
              <EmptyState title="No pick exceptions" description="No picking exceptions match your filter." />
            ) : (
              <>
                <DataTable columns={exceptionColumns} rows={exceptions} getRowKey={(ex) => ex.id} />
                <Pagination
                  page={excPage}
                  totalPages={excTotalPages}
                  totalItems={excTotalItems}
                  onPageChange={setExcPage}
                />
              </>
            )}
          </>
        )}

        {activeTab === 'executions' && (
          <>
            {execLoading ? (
              <LoadingState message="Loading pick executions..." />
            ) : execError ? (
              <ErrorState
                title="Failed to load executions"
                description={execError}
                actionLabel="Retry"
                onAction={() => void loadExecutions()}
              />
            ) : executions.length === 0 ? (
              <EmptyState title="No pick executions" description="No confirmed picks recorded yet." />
            ) : (
              <>
                <DataTable columns={executionColumns} rows={executions} getRowKey={(e) => e.id} />
                <Pagination
                  page={execPage}
                  totalPages={execTotalPages}
                  totalItems={execTotalItems}
                  onPageChange={setExecPage}
                />
              </>
            )}
          </>
        )}

        {activeTab === 'waves' && (
          <PickingWavesTab warehouseId={warehouseFilter} warehouses={warehouses} />
        )}

        {activeTab === 'advanced' && <AdvancedPickingPanel warehouseId={warehouseFilter} />}
      </div>

      <Drawer open={matOpen} onClose={() => setMatOpen(false)} title="Materialize Pick Task">
        <form className="space-y-4" onSubmit={(e) => void handleMaterialize(e)}>
          {matError && (
            <Alert tone="danger" title="Materialization error">
              {matError}
            </Alert>
          )}
          <FormField id="mat-order-id" label="Released Outbound Order" required>
            <OrderLookup
              id="mat-order-id"
              ariaLabel="Released Outbound Order"
              value={matOrderId}
              onChange={setMatOrderId}
              warehouseId={warehouseFilter || undefined}
              statusFilter="released_to_picking"
              emptyOptionLabel="Select released outbound order..."
              searchPlaceholder="Search order # or reference..."
              required
            />
          </FormField>
          <FormField id="mat-staging-id" label="Staging Location ID (Optional, informational only)">
            <Input
              value={matStagingId}
              onChange={(e) => setMatStagingId(e.target.value)}
              placeholder="Optional staging bay UUID"
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setMatOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={matSubmitting}>
              {matSubmitting ? 'Materializing...' : 'Materialize'}
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={Boolean(resolvingExc)} onClose={() => setResolvingExc(null)} title="Resolve Pick Exception">
        <form className="space-y-4" onSubmit={(e) => void handleResolveException(e)}>
          {resError && (
            <Alert tone="danger" title="Resolution error">
              {resError}
            </Alert>
          )}
          <FormField id="ws-res-action" label="Resolution Action" required>
            <Select
              value={resAction}
              onChange={(e) => setResAction(e.target.value as PickExceptionResolutionAction)}
              options={[
                { value: 'short_close', label: 'Short Close (release remaining reservation)' },
                { value: 'reopen', label: 'Reopen Line for Picking' },
                { value: 'cancel', label: 'Cancel Exception' },
              ]}
            />
          </FormField>
          <FormField id="ws-res-notes" label="Resolution Notes" required>
            <Input
              value={resNotes}
              onChange={(e) => setResNotes(e.target.value)}
              placeholder="Document resolution details"
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResolvingExc(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={resSubmitting}>
              {resSubmitting ? 'Resolving...' : 'Confirm Resolution'}
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
