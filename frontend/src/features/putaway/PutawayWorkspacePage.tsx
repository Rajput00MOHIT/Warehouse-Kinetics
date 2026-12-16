import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  MaterializePutawayTaskSchema,
  WH05_EXECUTE_ROLES,
  type AwaitingPutawayLine,
  type Client,
  type Location,
  type PutawayPriority,
  type PutawayTask,
  type PutawayTaskStatus,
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
import { useSyncedWarehouseFilter } from '../../app/WarehouseContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listLocations } from '../../services/wh01Client.js';
import { listClients } from '../../services/wh02Client.js';
import {
  claimPutawayTask,
  listAwaitingPutaway,
  listPutawayTasks,
  materializePutawayTask,
} from '../../services/wh05Client.js';
import {
  formatDateTime,
  PUTAWAY_PRIORITY_LABEL,
  PUTAWAY_PRIORITY_TONE,
  PUTAWAY_TASK_STATUS_LABEL,
  PUTAWAY_TASK_STATUS_TONE,
} from './putawayStatus.js';

type WorkspaceTab = 'tasks' | 'awaiting';

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `putaway-mat-${crypto.randomUUID()}`;
  }
  return `putaway-mat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PutawayWorkspacePage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const { user, hasAnyRole, canAccessWarehouse } = useAuth();
  const canExecute = hasAnyRole(WH05_EXECUTE_ROLES);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('tasks');

  // Reference data
  const { warehouses: allWarehouses, warehouseFilter, setWarehouseFilter } = useSyncedWarehouseFilter();
  const warehouses = useMemo(
    () => allWarehouses.filter((w) => canAccessWarehouse(w.id)),
    [allWarehouses, canAccessWarehouse],
  );
  const [clients, setClients] = useState<Client[]>([]);

  // Task queue state
  const [tasks, setTasks] = useState<PutawayTask[]>([]);
  const [tasksPage, setTasksPage] = useState(1);
  const [tasksTotalPages, setTasksTotalPages] = useState(1);
  const [tasksTotalItems, setTasksTotalItems] = useState(0);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState<string | null>(null);

  // Task queue filters (strictly matching PutawayTaskListQuerySchema)
  const { clientFilter, setClientFilter } = useSyncedClientFilter();
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [myTasksOnly, setMyTasksOnly] = useState(false);

  // Awaiting putaway state
  const [awaiting, setAwaiting] = useState<AwaitingPutawayLine[]>([]);
  const [awaitingPage, setAwaitingPage] = useState(1);
  const [awaitingTotalPages, setAwaitingTotalPages] = useState(1);
  const [awaitingTotalItems, setAwaitingTotalItems] = useState(0);
  const [awaitingLoading, setAwaitingLoading] = useState(false);
  const [awaitingError, setAwaitingError] = useState<string | null>(null);

  // Claiming state
  const [claimingTaskId, setClaimingTaskId] = useState<string | null>(null);

  // Materialize drawer state
  const [materializeTarget, setMaterializeTarget] = useState<AwaitingPutawayLine | null>(null);
  const [materializeLocations, setMaterializeLocations] = useState<Location[]>([]);
  const [plannedLocationId, setPlannedLocationId] = useState('');
  const [priority, setPriority] = useState<PutawayPriority>('normal');
  const [materializeKey, setMaterializeKey] = useState('');
  const [materializing, setMaterializing] = useState(false);
  const [materializeError, setMaterializeError] = useState<string | null>(null);

  const warehouseMap = useMemo(
    () => new Map(warehouses.map((w) => [w.id, `${w.code} — ${w.name}`])),
    [warehouses],
  );
  const clientMap = useMemo(
    () => new Map(clients.map((c) => [c.id, `${c.code} — ${c.displayName}`])),
    [clients],
  );

  const loadReferenceData = useCallback(async () => {
    try {
      const clRes = await listClients({
        pageSize: 100,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
      });
      setClients(clRes.items);
    } catch {
      // Non-fatal; primary list calls surface authoritative errors
    }
  }, [warehouseFilter]);

  const loadTasks = useCallback(async () => {
    setTasksLoading(true);
    setTasksError(null);
    try {
      const res = await listPutawayTasks({
        page: tasksPage,
        pageSize: 25,
        warehouseId: warehouseFilter || undefined,
        clientId: clientFilter || undefined,
        status: (statusFilter as PutawayTaskStatus) || undefined,
        priority: (priorityFilter as PutawayPriority) || undefined,
        assignedTo: myTasksOnly && user ? user.id : undefined,
      });
      setTasks(res.items);
      setTasksTotalPages(res.pagination.totalPages);
      setTasksTotalItems(res.pagination.totalItems);
    } catch (err) {
      setTasksError(err instanceof Error ? err.message : 'Failed to load putaway task queue.');
    } finally {
      setTasksLoading(false);
    }
  }, [tasksPage, warehouseFilter, clientFilter, statusFilter, priorityFilter, myTasksOnly, user]);

  const loadAwaiting = useCallback(async () => {
    setAwaitingLoading(true);
    setAwaitingError(null);
    try {
      const res = await listAwaitingPutaway({
        page: awaitingPage,
        pageSize: 25,
        warehouseId: warehouseFilter || undefined,
        clientId: clientFilter || undefined,
      });
      setAwaiting(res.items);
      setAwaitingTotalPages(res.pagination.totalPages);
      setAwaitingTotalItems(res.pagination.totalItems);
    } catch (err) {
      setAwaitingError(err instanceof Error ? err.message : 'Failed to load awaiting putaway lines.');
    } finally {
      setAwaitingLoading(false);
    }
  }, [awaitingPage, warehouseFilter, clientFilter]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    if (activeTab === 'tasks') {
      void loadTasks();
    } else {
      void loadAwaiting();
    }
  }, [activeTab, loadTasks, loadAwaiting]);

  async function openMaterializeDrawer(line: AwaitingPutawayLine) {
    setMaterializeTarget(line);
    setPlannedLocationId('');
    setPriority('normal');
    setMaterializeKey(createIdempotencyKey());
    setMaterializeError(null);
    setMaterializeLocations([]);
    try {
      const locRes = await listLocations(line.warehouseId, {
        pageSize: 100,
        status: 'active',
      });
      setMaterializeLocations(locRes.items.filter((l) => l.isLeafStorable && l.isPutawayEligible));
    } catch {
      // Optional advisory location dropdown; user can still materialize without planned location
    }
  }

  async function handleMaterializeSubmit(e: FormEvent) {
    e.preventDefault();
    if (!materializeTarget) return;
    setMaterializing(true);
    setMaterializeError(null);
    try {
      const parsed = MaterializePutawayTaskSchema.safeParse({
        receiptLineId: materializeTarget.receiptLineId,
        plannedLocationId: plannedLocationId || null,
        priority,
        idempotencyKey: materializeKey,
      });
      if (!parsed.success) {
        setMaterializeError(parsed.error.issues[0]?.message ?? 'Invalid putaway task request.');
        return;
      }
      const created = await materializePutawayTask(parsed.data);
      pushToast({
        title: 'Putaway task materialized',
        description: `Task ${created.taskNumber} created for ${materializeTarget.skuCode}.`,
        tone: 'success',
      });
      setMaterializeTarget(null);
      navigate(`/putaway/tasks/${created.id}`);
    } catch (err) {
      setMaterializeError(
        err instanceof ApiClientError ? err.message : 'Unable to materialize putaway task.',
      );
    } finally {
      setMaterializing(false);
    }
  }

  async function handleQuickClaim(task: PutawayTask) {
    setClaimingTaskId(task.id);
    try {
      const updated = await claimPutawayTask(task.id, task.version);
      pushToast({
        title: 'Task claimed',
        description: `${updated.taskNumber} is now assigned to you.`,
        tone: 'success',
      });
      await loadTasks();
    } catch (err) {
      pushToast({
        title: 'Claim failed',
        description: err instanceof Error ? err.message : 'Unable to claim task.',
        tone: 'danger',
      });
    } finally {
      setClaimingTaskId(null);
    }
  }

  const taskColumns: ColumnDef<PutawayTask>[] = [
    {
      key: 'taskNumber',
      header: 'Task',
      render: (row) => (
        <div>
          <Link to={`/putaway/tasks/${row.id}`} className="ops-link" style={{ fontWeight: 600 }}>
            {row.taskNumber}
          </Link>
          <div className="ops-cell-sub">
            {row.grnNumber ? `GRN ${row.grnNumber}` : `Line ${row.receiptLineId.slice(0, 8)}`}
          </div>
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Product / SKU',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 500, fontFamily: 'var(--font-mono)' }}>
            {row.skuCode ?? row.productId?.slice(0, 8) ?? '—'}
          </div>
          <div className="ops-cell-sub">{row.productName ?? '—'}</div>
        </div>
      ),
    },
    {
      key: 'scope',
      header: 'Warehouse / Client',
      render: (row) => (
        <div>
          <div>{warehouseMap.get(row.warehouseId) ?? row.warehouseId.slice(0, 8)}</div>
          <div className="ops-cell-sub">{clientMap.get(row.clientId) ?? row.clientId.slice(0, 8)}</div>
        </div>
      ),
    },
    {
      key: 'planned',
      header: 'Planned Dest (Advisory)',
      render: (row) =>
        row.plannedLocationCode ? (
          <span style={{ fontWeight: 500 }}>{row.plannedLocationCode}</span>
        ) : row.plannedLocationId ? (
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}>
            {row.plannedLocationId.slice(0, 8)}
          </span>
        ) : (
          <span className="ops-cell-sub">Unplanned</span>
        ),
    },
    {
      key: 'operator',
      header: 'Assigned Operator',
      render: (row) => {
        if (!row.assignedTo) return <span className="ops-cell-sub">Unassigned</span>;
        if (user && row.assignedTo === user.id) {
          return <StatusBadge tone="info">Me</StatusBadge>;
        }
        return row.assignedToName ? (
          <span>{row.assignedToName}</span>
        ) : (
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}>
            {row.assignedTo.slice(0, 8)}
          </span>
        );
      },
    },
    {
      key: 'qty',
      header: 'Quantities',
      render: (row) => (
        <div>
          <div>
            <strong>{row.outstandingQtyBase}</strong> / {row.targetQtyBase} {row.baseUom ?? 'unit'} left
          </div>
          <div className="ops-cell-sub">
            Placed: {row.placedQtyBase}
            {row.adjustmentPendingQtyBase > 0 ? ` · Hold: ${row.adjustmentPendingQtyBase}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => (
        <StatusBadge tone={PUTAWAY_PRIORITY_TONE[row.priority]}>{PUTAWAY_PRIORITY_LABEL[row.priority]}</StatusBadge>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
          <StatusBadge tone={PUTAWAY_TASK_STATUS_TONE[row.status]}>{PUTAWAY_TASK_STATUS_LABEL[row.status]}</StatusBadge>
          {row.adjustmentPendingQtyBase > 0 ? (
            <span className="ops-cell-sub" style={{ color: 'var(--color-warning)' }}>
              Exception pending ({row.adjustmentPendingQtyBase})
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (row) => (
        <div style={{ display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end' }}>
          {canExecute && row.status === 'pending' ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={claimingTaskId === row.id}
              onClick={() => void handleQuickClaim(row)}
            >
              {claimingTaskId === row.id ? 'Claiming...' : 'Claim'}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => navigate(`/putaway/tasks/${row.id}`)}>
            Open
          </Button>
        </div>
      ),
    },
  ];

  const awaitingColumns: ColumnDef<AwaitingPutawayLine>[] = [
    {
      key: 'grnNumber',
      header: 'Receipt / GRN',
      render: (row) => (
        <div>
          <Link
            to={`/inbound/receipts/${row.receiptId}`}
            className="ops-link"
            style={{ fontWeight: 600 }}
          >
            {row.grnNumber}
          </Link>
          <div className="ops-cell-sub">Line {row.receiptLineId.slice(0, 8)}</div>
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Product / SKU',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 500 }}>{row.skuCode}</div>
          <div className="ops-cell-sub">{row.productName}</div>
          {(row.trackBatch || row.trackSerial || row.trackExpiry) ? (
            <div style={{ display: 'flex', gap: '4px', marginTop: '2px', flexWrap: 'wrap' }}>
              {row.trackBatch ? <StatusBadge tone="warning">Batch</StatusBadge> : null}
              {row.trackSerial ? <StatusBadge tone="warning">Serial</StatusBadge> : null}
              {row.trackExpiry ? <StatusBadge tone="warning">Expiry</StatusBadge> : null}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'scope',
      header: 'Warehouse / Client',
      render: (row) => (
        <div>
          <div>
            {row.warehouseCode
              ? `${row.warehouseCode}${row.warehouseName ? ` — ${row.warehouseName}` : ''}`
              : warehouseMap.get(row.warehouseId) ?? row.warehouseId.slice(0, 8)}
          </div>
          <div className="ops-cell-sub">
            {row.clientName ?? clientMap.get(row.clientId) ?? row.clientId.slice(0, 8)}
            {row.sourceLocationCode ? ` · Src: ${row.sourceLocationCode}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Accepted / Unassigned',
      render: (row) => (
        <div>
          <div>
            <strong>{row.remainingUnassignedBaseQty}</strong> {row.baseUom} unassigned
          </div>
          <div className="ops-cell-sub">
            Accepted: {row.acceptedBaseQty} · Allocated: {row.allocatedTaskQtyBase}
          </div>
        </div>
      ),
    },
    {
      key: 'completedAt',
      header: 'GRN Completed',
      render: (row) => formatDateTime(row.completedAt),
    },
    {
      key: 'actions',
      header: '',
      render: (row) =>
        canExecute && row.remainingUnassignedBaseQty > 0 ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button size="sm" variant="primary" onClick={() => void openMaterializeDrawer(row)}>
              Create Task
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <AppShell
      title="Putaway & Storage"
      subtitle="Create putaway tasks from completed GRNs, claim work, and record physical bin placements."
      breadcrumbs={[{ label: 'Putaway & Storage' }]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <Tabs
          items={[
            { id: 'tasks', label: `Putaway Task Queue (${tasksTotalItems})` },
            { id: 'awaiting', label: 'Awaiting Putaway' },
          ]}
          activeId={activeTab}
          onChange={(id) => setActiveTab(id as WorkspaceTab)}
        />

        {/* Shared Filter Bar */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            alignItems: 'flex-end',
            padding: 'var(--space-3)',
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div style={{ minWidth: 200 }}>
            <FormField label="Warehouse" id="wh05-filter-warehouse">
              <Select
                id="wh05-filter-warehouse"
                value={warehouseFilter}
                onChange={(e) => {
                  setWarehouseFilter(e.target.value);
                  setTasksPage(1);
                  setAwaitingPage(1);
                }}
                options={[
                  { value: '', label: 'All Accessible Warehouses' },
                  ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
                ]}
              />
            </FormField>
          </div>

          <div style={{ minWidth: 200 }}>
            <FormField label="Client" id="wh05-filter-client">
              <Select
                id="wh05-filter-client"
                value={clientFilter}
                onChange={(e) => {
                  setClientFilter(e.target.value);
                  setTasksPage(1);
                  setAwaitingPage(1);
                }}
                options={[
                  { value: '', label: 'All Clients' },
                  ...clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` })),
                ]}
              />
            </FormField>
          </div>

          {activeTab === 'tasks' ? (
            <>
              <div style={{ minWidth: 160 }}>
                <FormField label="Status" id="wh05-filter-status">
                  <Select
                    id="wh05-filter-status"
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
                      { value: 'exception_hold', label: 'Exception Hold' },
                      { value: 'completed', label: 'Completed' },
                      { value: 'cancelled', label: 'Cancelled' },
                    ]}
                  />
                </FormField>
              </div>

              <div style={{ minWidth: 150 }}>
                <FormField label="Priority" id="wh05-filter-priority">
                  <Select
                    id="wh05-filter-priority"
                    value={priorityFilter}
                    onChange={(e) => {
                      setPriorityFilter(e.target.value);
                      setTasksPage(1);
                    }}
                    options={[
                      { value: '', label: 'All Priorities' },
                      { value: 'normal', label: 'Normal' },
                      { value: 'high', label: 'High' },
                      { value: 'urgent', label: 'Urgent' },
                    ]}
                  />
                </FormField>
              </div>

              <div style={{ paddingBottom: '6px' }}>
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
          ) : null}
        </div>

        {activeTab === 'tasks' ? (
          tasksLoading ? (
            <LoadingState message="Loading putaway tasks..." />
          ) : tasksError ? (
            <ErrorState
              title="Unable to load putaway task queue"
              description={tasksError}
              onAction={() => void loadTasks()}
            />
          ) : tasks.length === 0 ? (
            <EmptyState
              title="No putaway tasks found"
              description="Adjust filters or switch to Awaiting Putaway to materialize tasks from completed GRNs."
            />
          ) : (
            <>
              <DataTable
                columns={taskColumns}
                rows={tasks}
                getRowKey={(row) => row.id}
                emptyTitle="No putaway tasks"
                emptyDescription="No putaway tasks match the active filters."
              />
              <Pagination
                page={tasksPage}
                totalPages={tasksTotalPages}
                totalItems={tasksTotalItems}
                onPageChange={setTasksPage}
              />
            </>
          )
        ) : awaitingLoading ? (
          <LoadingState message="Loading awaiting putaway receipt lines..." />
        ) : awaitingError ? (
          <ErrorState
            title="Unable to load awaiting putaway lines"
            description={awaitingError}
            onAction={() => void loadAwaiting()}
          />
        ) : awaiting.length === 0 ? (
          <EmptyState
            title="No receipt lines awaiting putaway"
            description="Completed GRN lines with remaining unassigned quantity will appear here."
          />
        ) : (
          <>
            <DataTable
              columns={awaitingColumns}
              rows={awaiting}
              getRowKey={(row) => row.receiptLineId}
              emptyTitle="No awaiting lines"
              emptyDescription="All completed receipt lines have been materialized."
            />
            <Pagination
              page={awaitingPage}
              totalPages={awaitingTotalPages}
              totalItems={awaitingTotalItems}
              onPageChange={setAwaitingPage}
            />
          </>
        )}
      </div>

      {/* Materialize Putaway Task Drawer */}
      <Drawer
        open={materializeTarget !== null}
        title="Create Putaway Task"
        onClose={() => setMaterializeTarget(null)}
      >
        {materializeTarget ? (
          <form
            onSubmit={(e) => void handleMaterializeSubmit(e)}
            style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
          >
            <Alert tone="info" title={`GRN ${materializeTarget.grnNumber}`}>
              {materializeTarget.skuCode} — {materializeTarget.productName} · Remaining unassigned:{' '}
              <strong>
                {materializeTarget.remainingUnassignedBaseQty} {materializeTarget.baseUom}
              </strong>
            </Alert>

            {materializeError ? (
              <Alert tone="danger" title="Materialization failed">
                {materializeError}
              </Alert>
            ) : null}

            <FormField
              label="Planned Destination (Advisory, Optional)"
              id="materialize-planned-loc"
              helperText="Operators record the actual physical bin at placement time."
            >
              <Select
                id="materialize-planned-loc"
                value={plannedLocationId}
                onChange={(e) => setPlannedLocationId(e.target.value)}
                options={[
                  { value: '', label: 'No planned location (decide at placement)' },
                  ...materializeLocations.map((l) => ({
                    value: l.id,
                    label: `${l.locationCode} (${l.locationType})`,
                  })),
                ]}
              />
            </FormField>

            <FormField label="Priority" id="materialize-priority">
              <Select
                id="materialize-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as PutawayPriority)}
                options={[
                  { value: 'normal', label: 'Normal' },
                  { value: 'high', label: 'High' },
                  { value: 'urgent', label: 'Urgent' },
                ]}
              />
            </FormField>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setMaterializeTarget(null)}
                disabled={materializing}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={materializing}>
                {materializing ? 'Materializing...' : 'Create Putaway Task'}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>
    </AppShell>
  );
}
