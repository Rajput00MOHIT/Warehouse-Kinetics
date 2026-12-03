import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  MaterializePackTaskSchema,
  WH10_EXECUTE_ROLES,
  WH10_MANAGE_ROLES,
  type PackException,
  type PackExceptionResolutionAction,
  type PackExceptionResolutionStatus,
  type PackPackage,
  type PackPackageStatus,
  type PackTask,
  type PackTaskPriority,
  type PackTaskStatus,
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
import { LocationLookup, OrderLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listWarehouses } from '../../services/wh01Client.js';
import {
  claimPackTask,
  listPackExceptions,
  listPackPackages,
  listPackTasks,
  materializePackTask,
  resolvePackException,
} from '../../services/wh10Client.js';

type WorkspaceTab = 'tasks' | 'exceptions' | 'packages';

const TASK_STATUS_TONE: Record<PackTaskStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  pending: 'neutral',
  assigned: 'info',
  in_progress: 'info',
  packed: 'success',
  exception_hold: 'warning',
  cancelled: 'danger',
};

const PRIORITY_TONE: Record<PackTaskPriority, 'neutral' | 'warning' | 'danger'> = {
  normal: 'neutral',
  high: 'warning',
  urgent: 'danger',
};

const PACKAGE_STATUS_TONE: Record<PackPackageStatus, 'info' | 'success' | 'danger'> = {
  open: 'info',
  sealed: 'success',
  voided: 'danger',
};

const EXCEPTION_STATUS_TONE: Record<
  PackExceptionResolutionStatus,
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

export function PackingWorkspacePage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const { user, hasAnyRole } = useAuth();
  const canManage = hasAnyRole(WH10_MANAGE_ROLES);
  const canExecute = hasAnyRole(WH10_EXECUTE_ROLES);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('tasks');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  const [tasks, setTasks] = useState<PackTask[]>([]);
  const [tasksPage, setTasksPage] = useState(1);
  const [tasksTotalPages, setTasksTotalPages] = useState(1);
  const [tasksTotalItems, setTasksTotalItems] = useState(0);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState<string | null>(null);

  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [orderIdFilter, setOrderIdFilter] = useState('');
  const [myTasksOnly, setMyTasksOnly] = useState(false);

  const [exceptions, setExceptions] = useState<PackException[]>([]);
  const [excPage, setExcPage] = useState(1);
  const [excTotalPages, setExcTotalPages] = useState(1);
  const [excTotalItems, setExcTotalItems] = useState(0);
  const [excStatusFilter, setExcStatusFilter] = useState('');
  const [excLoading, setExcLoading] = useState(false);
  const [excError, setExcError] = useState<string | null>(null);

  const [packages, setPackages] = useState<PackPackage[]>([]);
  const [pkgPage, setPkgPage] = useState(1);
  const [pkgTotalPages, setPkgTotalPages] = useState(1);
  const [pkgTotalItems, setPkgTotalItems] = useState(0);
  const [pkgStatusFilter, setPkgStatusFilter] = useState('');
  const [pkgLoading, setPkgLoading] = useState(false);
  const [pkgError, setPkgError] = useState<string | null>(null);

  const [matOpen, setMatOpen] = useState(false);
  const [matOrderId, setMatOrderId] = useState('');
  const [matStagingId, setMatStagingId] = useState('');
  const [matSubmitting, setMatSubmitting] = useState(false);
  const [matError, setMatError] = useState<string | null>(null);

  const [resolvingExc, setResolvingExc] = useState<PackException | null>(null);
  const [resAction, setResAction] = useState<PackExceptionResolutionAction>('short_close');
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
      const trimmedOrderId = orderIdFilter.trim();
      const res = await listPackTasks({
        page: tasksPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(statusFilter ? { status: statusFilter as PackTaskStatus } : {}),
        ...(priorityFilter ? { priority: priorityFilter as PackTaskPriority } : {}),
        ...(trimmedOrderId ? { orderId: trimmedOrderId } : {}),
        ...(myTasksOnly && user?.id ? { assignedTo: user.id } : {}),
      });
      setTasks(res.items);
      setTasksTotalPages(res.pagination.totalPages);
      setTasksTotalItems(res.pagination.totalItems);
    } catch (err) {
      setTasksError(err instanceof ApiClientError ? err.message : 'Failed to load pack tasks.');
    } finally {
      setTasksLoading(false);
    }
  }, [tasksPage, warehouseFilter, statusFilter, priorityFilter, orderIdFilter, myTasksOnly, user?.id]);

  const loadExceptions = useCallback(async () => {
    setExcLoading(true);
    setExcError(null);
    try {
      const res = await listPackExceptions({
        page: excPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(excStatusFilter ? { resolutionStatus: excStatusFilter as PackExceptionResolutionStatus } : {}),
      });
      setExceptions(res.items);
      setExcTotalPages(res.pagination.totalPages);
      setExcTotalItems(res.pagination.totalItems);
    } catch (err) {
      setExcError(err instanceof ApiClientError ? err.message : 'Failed to load pack exceptions.');
    } finally {
      setExcLoading(false);
    }
  }, [excPage, warehouseFilter, excStatusFilter]);

  const loadPackages = useCallback(async () => {
    setPkgLoading(true);
    setPkgError(null);
    try {
      const res = await listPackPackages({
        page: pkgPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(pkgStatusFilter ? { status: pkgStatusFilter as PackPackageStatus } : {}),
      });
      setPackages(res.items);
      setPkgTotalPages(res.pagination.totalPages);
      setPkgTotalItems(res.pagination.totalItems);
    } catch (err) {
      setPkgError(err instanceof ApiClientError ? err.message : 'Failed to load packages.');
    } finally {
      setPkgLoading(false);
    }
  }, [pkgPage, warehouseFilter, pkgStatusFilter]);

  useEffect(() => {
    if (activeTab === 'tasks') void loadTasks();
    if (activeTab === 'exceptions') void loadExceptions();
    if (activeTab === 'packages') void loadPackages();
  }, [activeTab, loadTasks, loadExceptions, loadPackages]);

  async function handleMaterialize(e: FormEvent) {
    e.preventDefault();
    if (matSubmitting) return;
    setMatError(null);

    const parsed = MaterializePackTaskSchema.safeParse({
      orderId: matOrderId.trim(),
      stagingLocationId: matStagingId.trim() ? matStagingId.trim() : null,
    });
    if (!parsed.success) {
      setMatError(parsed.error.issues[0]?.message ?? 'Invalid input.');
      return;
    }

    setMatSubmitting(true);
    try {
      const task = await materializePackTask(parsed.data);
      pushToast({
        tone: 'success',
        title: task.idempotentReplay ? 'Existing pack task returned' : 'Pack task materialized',
        description: `${task.taskNumber} (${task.lines?.length ?? 0} lines)`,
      });
      setMatOpen(false);
      setMatOrderId('');
      setMatStagingId('');
      await loadTasks();
      navigate(`/packing/tasks/${task.id}`);
    } catch (err) {
      setMatError(err instanceof ApiClientError ? err.message : 'Failed to materialize pack task.');
    } finally {
      setMatSubmitting(false);
    }
  }

  async function handleClaim(task: PackTask) {
    if (claimingTaskId) return;
    setClaimingTaskId(task.id);
    try {
      const updated = await claimPackTask(task.id, { version: task.version });
      pushToast({
        tone: 'success',
        title: 'Pack task claimed',
        description: `${updated.taskNumber} assigned to you.`,
      });
      await loadTasks();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Claim failed',
        description: err instanceof ApiClientError ? err.message : 'Could not claim pack task.',
      });
    } finally {
      setClaimingTaskId(null);
    }
  }

  async function handleResolveException(e: FormEvent) {
    e.preventDefault();
    if (!resolvingExc || resSubmitting) return;
    setResError(null);
    if (resNotes.trim().length < 3) {
      setResError('Resolution notes must be at least 3 characters.');
      return;
    }
    setResSubmitting(true);
    try {
      await resolvePackException(resolvingExc.id, {
        resolutionAction: resAction,
        resolutionNotes: resNotes.trim(),
      });
      pushToast({
        tone: 'success',
        title: 'Exception resolved',
        description: `Action applied: ${resAction.replace(/_/g, ' ')}.`,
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

  const taskColumns: ColumnDef<PackTask>[] = [
    {
      key: 'taskNumber',
      header: 'Task #',
      render: (t) => (
        <Link className="ops-link" to={`/packing/tasks/${t.id}`}>
          {t.taskNumber}
        </Link>
      ),
    },
    {
      key: 'orderNumber',
      header: 'Order',
      render: (t) => (t.orderNumber ? <code>{t.orderNumber}</code> : t.orderId.slice(0, 8)),
    },
    { key: 'warehouseCode', header: 'Warehouse', render: (t) => t.warehouseCode ?? '—' },
    { key: 'clientCode', header: 'Client', render: (t) => t.clientCode ?? '—' },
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
    {
      key: 'assignedTo',
      header: 'Assigned To',
      render: (t) => t.assignedToName ?? (t.assignedTo ? t.assignedTo.slice(0, 8) : 'Unassigned'),
    },
    {
      key: 'createdAt',
      header: 'Created',
      render: (t) => formatDateTime(t.createdAt),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (t) => (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate(`/packing/tasks/${t.id}`)}
          >
            Open Task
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

  const exceptionColumns: ColumnDef<PackException>[] = [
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
      render: (ex) => {
        const isSelf = ex.reportedBy === user?.id;
        return (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate(`/packing/tasks/${ex.taskId}`)}
            >
              Open Task
            </Button>
            {canManage && ex.resolutionStatus === 'open' && (
              <Button
                size="sm"
                variant="primary"
                disabled={isSelf}
                title={isSelf ? 'Reporter cannot resolve their own exception' : undefined}
                onClick={() => setResolvingExc(ex)}
              >
                {isSelf ? 'Self-Resolve Blocked' : 'Resolve'}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const packageColumns: ColumnDef<PackPackage>[] = [
    { key: 'packageNumber', header: 'Package #', render: (p) => p.packageNumber },
    { key: 'lpnCode', header: 'LPN', render: (p) => p.lpnCode },
    { key: 'cartonTypeCode', header: 'Carton Type', render: (p) => p.cartonTypeCode ?? 'Standard' },
    {
      key: 'status',
      header: 'Status',
      render: (p) => <StatusBadge tone={PACKAGE_STATUS_TONE[p.status]}>{p.status}</StatusBadge>,
    },
    {
      key: 'weightKg',
      header: 'Weight (kg)',
      render: (p) => (p.weightKg !== null ? String(p.weightKg) : '—'),
    },
    {
      key: 'sealedAt',
      header: 'Sealed At',
      render: (p) => formatDateTime(p.sealedAt),
    },
    {
      key: 'actions',
      header: 'Task',
      render: (p) => (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => navigate(`/packing/tasks/${p.taskId}`)}
        >
          Open Task
        </Button>
      ),
    },
  ];

  const warehouseOptions = [
    { value: '', label: 'All Warehouses' },
    ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
  ];

  return (
    <AppShell
      title="Packing & Cartonization"
      subtitle="Single-order packing execution after WH-09 picking completion, manual 1:N cartons, and exception governance."
      breadcrumbs={[{ label: 'Operations' }, { label: 'Packing & Cartonization' }]}
      headerActions={
        canManage ? (
          <Button variant="primary" onClick={() => setMatOpen(true)}>
            Materialize Pack Task
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <Tabs
          activeId={activeTab}
          onChange={(k) => setActiveTab(k as WorkspaceTab)}
          items={[
            { id: 'tasks', label: `Pack Tasks (${tasksTotalItems})` },
            { id: 'exceptions', label: 'Exceptions' },
            { id: 'packages', label: 'Packages' },
          ]}
        />

        <div className="flex flex-wrap items-start gap-3 rounded-lg border border-slate-200 bg-white p-4">
          <div className="w-56">
            <FormField id="pack-wh-filter" label="Warehouse">
              <Select
                value={warehouseFilter}
                onChange={(e) => {
                  setWarehouseFilter(e.target.value);
                  setTasksPage(1);
                  setExcPage(1);
                  setPkgPage(1);
                }}
                options={warehouseOptions}
              />
            </FormField>
          </div>

          {activeTab === 'tasks' && (
            <>
              <div className="w-44">
                <FormField id="pack-status-filter" label="Status">
                  <Select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setTasksPage(1);
                    }}
                    options={[
                      { value: '', label: 'All Statuses' },
                      { value: 'pending', label: 'Pending' },
                      { value: 'assigned', label: 'Assigned' },
                      { value: 'in_progress', label: 'In Progress' },
                      { value: 'packed', label: 'Packed' },
                      { value: 'exception_hold', label: 'Exception Hold' },
                      { value: 'cancelled', label: 'Cancelled' },
                    ]}
                  />
                </FormField>
              </div>
              <div className="w-40">
                <FormField id="pack-priority-filter" label="Priority">
                  <Select
                    value={priorityFilter}
                    onChange={(e) => {
                      setPriorityFilter(e.target.value);
                      setTasksPage(1);
                    }}
                    options={[
                      { value: '', label: 'All Priorities' },
                      { value: 'urgent', label: 'Urgent' },
                      { value: 'high', label: 'High' },
                      { value: 'normal', label: 'Normal' },
                    ]}
                  />
                </FormField>
              </div>
              <div className="w-64">
                <FormField id="pack-order-filter" label="Order ID (UUID)">
                  <Input
                    value={orderIdFilter}
                    onChange={(e) => {
                      setOrderIdFilter(e.target.value);
                      setTasksPage(1);
                    }}
                    placeholder="Filter by Order UUID..."
                  />
                </FormField>
              </div>
              <div className="pb-1">
                <Checkbox
                  id="pack-my-tasks"
                  label="My Assigned Tasks"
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
              <FormField id="pack-exc-status-filter" label="Resolution Status">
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

          {activeTab === 'packages' && (
            <div className="w-44">
              <FormField id="pack-pkg-status-filter" label="Package Status">
                <Select
                  value={pkgStatusFilter}
                  onChange={(e) => {
                    setPkgStatusFilter(e.target.value);
                    setPkgPage(1);
                  }}
                  options={[
                    { value: '', label: 'All' },
                    { value: 'open', label: 'Open' },
                    { value: 'sealed', label: 'Sealed' },
                    { value: 'voided', label: 'Voided' },
                  ]}
                />
              </FormField>
            </div>
          )}
        </div>

        {activeTab === 'tasks' && (
          <>
            {tasksLoading ? (
              <LoadingState message="Loading pack tasks..." />
            ) : tasksError ? (
              <ErrorState
                title="Failed to load pack tasks"
                description={tasksError}
                actionLabel="Retry"
                onAction={() => void loadTasks()}
              />
            ) : tasks.length === 0 ? (
              <EmptyState
                title="No pack tasks found"
                description="Materialize a pack task from a picked outbound order or adjust your filters."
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
              <LoadingState message="Loading pack exceptions..." />
            ) : excError ? (
              <ErrorState
                title="Failed to load exceptions"
                description={excError}
                actionLabel="Retry"
                onAction={() => void loadExceptions()}
              />
            ) : exceptions.length === 0 ? (
              <EmptyState
                title="No pack exceptions"
                description="No packing exceptions match your filter."
              />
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

        {activeTab === 'packages' && (
          <>
            {pkgLoading ? (
              <LoadingState message="Loading packages..." />
            ) : pkgError ? (
              <ErrorState
                title="Failed to load packages"
                description={pkgError}
                actionLabel="Retry"
                onAction={() => void loadPackages()}
              />
            ) : packages.length === 0 ? (
              <EmptyState
                title="No packages found"
                description="Create packages inside an active pack task."
              />
            ) : (
              <>
                <DataTable columns={packageColumns} rows={packages} getRowKey={(p) => p.id} />
                <Pagination
                  page={pkgPage}
                  totalPages={pkgTotalPages}
                  totalItems={pkgTotalItems}
                  onPageChange={setPkgPage}
                />
              </>
            )}
          </>
        )}
      </div>

      <Drawer
        open={matOpen}
        onClose={() => setMatOpen(false)}
        title="Materialize Pack Task"
      >
        <p className="mb-3 text-sm text-slate-600">
          Create a pack task for an outbound order whose pick task is completed or short-closed.
        </p>
        <form className="space-y-4" onSubmit={(e) => void handleMaterialize(e)}>
          {matError && <Alert tone="danger" title="Validation / API Error">{matError}</Alert>}
          <FormField id="mat-pack-order-id" label="Outbound Order" required>
            <OrderLookup
              id="mat-pack-order-id"
              warehouseId={warehouseFilter}
              value={matOrderId}
              onChange={setMatOrderId}
              required
            />
          </FormField>
          <FormField id="mat-pack-staging-id" label="Staging Location (Optional)">
            <LocationLookup
              id="mat-pack-staging-id"
              warehouseId={warehouseFilter}
              locationType="staging"
              value={matStagingId}
              onChange={setMatStagingId}
              emptyOptionLabel="Inherit from pick task staging bay"
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setMatOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={matSubmitting}>
              {matSubmitting ? 'Creating...' : 'Create Pack Task'}
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(resolvingExc)}
        onClose={() => setResolvingExc(null)}
        title="Resolve Pack Exception"
      >
        <p className="mb-3 text-sm text-slate-600">
          Non-self resolution required. Advisory only; WH-06 inventory ledger is not mutated.
        </p>
        <form className="space-y-4" onSubmit={(e) => void handleResolveException(e)}>
          {resError && <Alert tone="danger" title="Resolution Failed">{resError}</Alert>}
          <FormField id="res-pack-action" label="Resolution Action" required>
            <Select
              value={resAction}
              onChange={(e) => setResAction(e.target.value as PackExceptionResolutionAction)}
              options={[
                { value: 'short_close', label: 'Short Close Line & Resume Task' },
                { value: 'reopen', label: 'Reopen Task for Repacking' },
                { value: 'cancel', label: 'Cancel Task (only if 0 packed)' },
              ]}
            />
          </FormField>
          <FormField id="res-pack-notes" label="Resolution Notes" required>
            <Input
              value={resNotes}
              onChange={(e) => setResNotes(e.target.value)}
              placeholder="Describe supervisor verification & resolution..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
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
