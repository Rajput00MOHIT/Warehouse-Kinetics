import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  type EligibleWorker,
  type Warehouse,
  type WorkAssignmentHistory,
  type WorkItem,
  type WorkItemStatus,
  type WorkloadSuggestion,
  type WorkPriority,
  type WorkSummary,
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
  Tabs,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listWarehouses } from '../../services/wh01Client.js';
import {
  acceptWorkItem,
  assignWorkItem,
  blockWorkItem,
  cancelWorkItem,
  getWorkItemDetail,
  getWorkloadSuggestions,
  getWorkSummary,
  listEligibleWorkers,
  listMyWorkQueue,
  listWorkItems,
  overrideWorkPriority,
  resumeWorkItem,
  startWorkItem,
  syncWorkItems,
} from '../../services/workClient.js';

const STATUS_TONE: Record<
  WorkItemStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  available: 'info',
  queued: 'info',
  assigned: 'warning',
  accepted: 'warning',
  in_progress: 'warning',
  blocked: 'danger',
  completed: 'success',
  cancelled: 'neutral',
  failed: 'danger',
};

const PRIORITY_TONE: Record<
  WorkPriority,
  'neutral' | 'info' | 'warning' | 'danger'
> = {
  low: 'neutral',
  normal: 'info',
  high: 'warning',
  urgent: 'danger',
  emergency: 'danger',
};

function getAuthoritativeRoute(item: WorkItem): string {
  switch (item.sourceEntityType) {
    case 'putaway_task':
      return `/putaway/${item.sourceEntityId}`;
    case 'internal_movement_task':
      return `/movements/${item.sourceEntityId}`;
    case 'replenishment_recommendation':
      return '/replenishment';
    case 'pick_task':
      return `/picking/${item.sourceEntityId}`;
    case 'pick_wave':
      return `/waves/${item.sourceEntityId}`;
    case 'pack_task':
      return `/packing/${item.sourceEntityId}`;
    case 'damage_incident':
      return '/damage';
    case 'inbound_order':
      return `/inbound/${item.sourceEntityId}`;
    case 'cycle_count_session':
      return '/inventory';
    case 'shipment':
      return `/dispatch/shipments/${item.sourceEntityId}`;
    case 'rma_request':
      return '/returns';
    case 'gate_pass':
      return '/gate';
    case 'equipment_maintenance':
      return '/equipment';
    default:
      return '/work';
  }
}

type ActiveTab = 'queue' | 'workload' | 'my_queue';

export function WorkOrchestrationPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const roles = user?.roles ?? [];
  const canManage = WH07_MANAGE_ROLES.some((r) => roles.includes(r));
  const canExecute = WH07_EXECUTE_ROLES.some((r) => roles.includes(r));

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [reasonModal, setReasonModal] = useState<{ action: 'block' | 'cancel'; item: WorkItem } | null>(null);
  const [reasonInput, setReasonInput] = useState('');
  const [reasonSubmitting, setReasonSubmitting] = useState(false);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('queue');
  const [summary, setSummary] = useState<WorkSummary | null>(null);
  const [items, setItems] = useState<WorkItem[]>([]);
  const [myItems, setMyItems] = useState<WorkItem[]>([]);
  const [workers, setWorkers] = useState<EligibleWorker[]>([]);
  const [suggestions, setSuggestions] = useState<WorkloadSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Assign drawer
  const [assignTarget, setAssignTarget] = useState<WorkItem | null>(null);
  const [assignWorkers, setAssignWorkers] = useState<EligibleWorker[]>([]);
  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [assigning, setAssigning] = useState(false);

  // Detail drawer
  const [detailItem, setDetailItem] = useState<WorkItem | null>(null);
  const [detailHistory, setDetailHistory] = useState<WorkAssignmentHistory[]>([]);
  const [overridePri, setOverridePri] = useState<WorkPriority>('urgent');
  const [overrideReason, setOverrideReason] = useState('');

  const loadWarehouses = useCallback(async () => {
    try {
      const res = await listWarehouses({ page: 1, pageSize: 100 });
      const list = res.items ?? [];
      setWarehouses(list);
      if (list.length > 0 && !selectedWarehouseId) {
        setSelectedWarehouseId(list[0]!.id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load warehouses.');
    }
  }, [selectedWarehouseId]);

  const loadData = useCallback(async () => {
    if (!selectedWarehouseId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sumData, itemsData, myData, workersData, sugData] = await Promise.all([
        getWorkSummary(selectedWarehouseId),
        listWorkItems({ warehouseId: selectedWarehouseId }),
        canExecute ? listMyWorkQueue(selectedWarehouseId) : Promise.resolve([]),
        listEligibleWorkers(selectedWarehouseId),
        canManage ? getWorkloadSuggestions(selectedWarehouseId) : Promise.resolve([]),
      ]);
      setSummary(sumData);
      setItems(itemsData ?? []);
      setMyItems(myData ?? []);
      setWorkers(workersData ?? []);
      setSuggestions(sugData ?? []);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load work orchestration data.');
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId, canExecute, canManage]);

  useEffect(() => {
    void loadWarehouses();
  }, [loadWarehouses]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSync = async () => {
    if (!selectedWarehouseId) return;
    setSyncing(true);
    try {
      const res = await syncWorkItems(selectedWarehouseId);
      pushToast({
        tone: 'success',
        title: 'Work queue synchronized',
        description: `Created ${res.createdCount}, updated ${res.updatedCount}, linked ${res.dependencyLinksCreated} dependencies.`,
      });
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Sync failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to sync operational tasks.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const openAssignDrawer = async (item: WorkItem) => {
    setAssignTarget(item);
    setSelectedWorkerId('');
    setAssignReason('');
    try {
      const list = await listEligibleWorkers(item.warehouseId, item.id);
      setAssignWorkers(list);
      const firstEligible = list.find((w) => w.eligible);
      if (firstEligible) setSelectedWorkerId(firstEligible.userId);
    } catch {
      setAssignWorkers(workers);
    }
  };

  const handleAssignSubmit = async () => {
    if (!assignTarget || !selectedWorkerId) return;
    setAssigning(true);
    try {
      await assignWorkItem(assignTarget.id, {
        assignedTo: selectedWorkerId,
        expectedVersion: assignTarget.version,
        overrideCapacity: false,
        reason: assignReason.trim() || undefined,
      });
      pushToast({ tone: 'success', title: 'Work item assigned' });
      setAssignTarget(null);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Assignment failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to assign work item.',
      });
    } finally {
      setAssigning(false);
    }
  };

  const handleApplySuggestion = async (s: WorkloadSuggestion) => {
    try {
      await assignWorkItem(s.workItemId, {
        assignedTo: s.suggestedUserId,
        overrideCapacity: false,
        reason: s.reason,
      });
      pushToast({
        tone: 'success',
        title: `Assigned ${s.workNumber} to ${s.suggestedUserName}`,
      });
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to apply suggestion',
        description: err instanceof ApiClientError ? err.message : 'Error assigning work.',
      });
    }
  };

  const handleAction = async (
    action: 'accept' | 'start' | 'block' | 'resume' | 'cancel',
    item: WorkItem,
    reason?: string,
  ) => {
    try {
      if (action === 'accept') await acceptWorkItem(item.id);
      if (action === 'start') await startWorkItem(item.id);
      if (action === 'block') await blockWorkItem(item.id, { reason: reason || 'Issue reported by operator' });
      if (action === 'resume') await resumeWorkItem(item.id);
      if (action === 'cancel') await cancelWorkItem(item.id, { reason: reason || 'Cancelled by supervisor' });
      pushToast({ tone: 'success', title: `Work item ${action}ed` });
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Action failed',
        description: err instanceof ApiClientError ? err.message : 'Transition failed.',
      });
    }
  };

  const handleConfirmReasonAction = async () => {
    if (!reasonModal) return;
    if (reasonInput.trim().length < 3) {
      pushToast({ tone: 'warning', title: 'Reason must be at least 3 characters.' });
      return;
    }
    setReasonSubmitting(true);
    try {
      await handleAction(reasonModal.action, reasonModal.item, reasonInput.trim());
      setReasonModal(null);
      setReasonInput('');
    } finally {
      setReasonSubmitting(false);
    }
  };

  const openDetail = async (item: WorkItem) => {
    try {
      const detail = await getWorkItemDetail(item.id);
      setDetailItem(detail.item);
      setDetailHistory(detail.history);
      setOverridePri(detail.item.priority);
      setOverrideReason('');
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to load detail',
        description: err instanceof ApiClientError ? err.message : 'Unable to load work item.',
      });
    }
  };

  const handleOverridePriority = async () => {
    if (!detailItem || !overrideReason.trim()) return;
    try {
      await overrideWorkPriority(detailItem.id, {
        priority: overridePri,
        reason: overrideReason.trim(),
      });
      pushToast({ tone: 'success', title: 'Priority updated' });
      await openDetail(detailItem);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Override failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to override priority.',
      });
    }
  };

  const workColumns: ColumnDef<WorkItem>[] = [
    {
      key: 'workNumber',
      header: 'Work Item',
      render: (w) => (
        <div>
          <button
            type="button"
            className="font-mono text-xs font-semibold text-indigo-600 hover:underline"
            onClick={() => void openDetail(w)}
          >
            {w.workNumber}
          </button>
          <div className="text-xs text-slate-500">
            {w.sourceModule} · {w.sourceReference}
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category / Skill',
      render: (w) => (
        <div className="text-xs">
          <div className="font-medium text-slate-900">{w.workCategory}</div>
          <div className="text-slate-500">{w.requiredSkill ?? 'General'}</div>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (w) => (
        <div className="space-y-1">
          <StatusBadge tone={PRIORITY_TONE[w.priority]}>{w.priority}</StatusBadge>
          <div className="text-[11px] text-slate-500">Score: {w.priorityScore}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (w) => (
        <div className="space-y-1">
          <StatusBadge tone={STATUS_TONE[w.status]}>{w.status}</StatusBadge>
          {w.hasBlockingDependencies && (
            <div className="text-[11px] text-rose-600">Blocked by dependency</div>
          )}
        </div>
      ),
    },
    {
      key: 'assignedTo',
      header: 'Assigned To',
      render: (w) => (
        <span className="text-xs text-slate-700">{w.assignedToName ?? 'Unassigned'}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (w) => (
        <div className="flex flex-wrap gap-1.5">
          {canManage && !['completed', 'cancelled', 'failed', 'blocked'].includes(w.status) && (
            <Button size="sm" variant="secondary" onClick={() => void openAssignDrawer(w)}>
              {w.assignedTo ? 'Reassign' : 'Assign'}
            </Button>
          )}
          {canExecute && w.status === 'assigned' && (
            <Button size="sm" variant="secondary" onClick={() => void handleAction('accept', w)}>
              Accept
            </Button>
          )}
          {canExecute && ['assigned', 'accepted', 'queued'].includes(w.status) && (
            <Button size="sm" onClick={() => void handleAction('start', w)}>
              Start
            </Button>
          )}
          {canManage && w.status === 'blocked' && !w.hasBlockingDependencies && (
            <Button size="sm" variant="secondary" onClick={() => void handleAction('resume', w)}>
              Resume
            </Button>
          )}
          {canExecute && ['queued', 'assigned', 'accepted', 'in_progress'].includes(w.status) && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setReasonInput('');
                setReasonModal({ action: 'block', item: w });
              }}
            >
              Block
            </Button>
          )}
          {canManage && !['completed', 'cancelled', 'failed'].includes(w.status) && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setReasonInput('');
                setReasonModal({ action: 'cancel', item: w });
              }}
            >
              Cancel
            </Button>
          )}
          <Link
            to={getAuthoritativeRoute(w)}
            className="inline-flex items-center rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Open Module
          </Link>
        </div>
      ),
    },
  ];

  const workerColumns: ColumnDef<EligibleWorker>[] = [
    {
      key: 'fullName',
      header: 'Employee',
      render: (w) => (
        <div>
          <div className="text-xs font-semibold text-slate-900">{w.fullName}</div>
          <div className="text-xs text-slate-500">{w.primaryRole}</div>
        </div>
      ),
    },
    {
      key: 'attendance',
      header: 'Shift / Attendance',
      render: (w) => (
        <div className="text-xs">
          <div>{w.shiftName ?? 'No shift'}</div>
          <StatusBadge tone={w.attendanceStatus === 'checked_in' ? 'success' : 'warning'}>
            {w.attendanceStatus ?? 'unscheduled'}
          </StatusBadge>
        </div>
      ),
    },
    {
      key: 'load',
      header: 'Active Workload',
      render: (w) => (
        <span className="text-xs font-medium text-slate-800">
          {w.activeTaskCount} / {w.maxConcurrentTasks}
        </span>
      ),
    },
    {
      key: 'eligibility',
      header: 'Eligibility',
      render: (w) =>
        w.eligible ? (
          <StatusBadge tone="success">Eligible</StatusBadge>
        ) : (
          <div>
            <StatusBadge tone="danger">Ineligible</StatusBadge>
            <div className="mt-1 text-[11px] text-rose-600">
              {w.ineligibilityReasons.join('; ')}
            </div>
          </div>
        ),
    },
  ];

  return (
    <AppShell
      title="Unified Work Orchestration & Labor Dispatch"
      subtitle="Coordinate picking, wave, replenishment, putaway, packing, movement, and damage work across checked-in warehouse teams."
      breadcrumbs={[{ label: 'Inbound & Inventory' }, { label: 'Work Orchestration' }]}
      headerActions={
        <div className="flex items-center gap-3">
          <div className="w-56">
            <Select
              aria-label="Warehouse"
              value={selectedWarehouseId}
              onChange={(e) => setSelectedWarehouseId(e.target.value)}
              options={warehouses.map((w) => ({
                value: w.id,
                label: `${w.code} — ${w.name}`,
              }))}
            />
          </div>
          {canManage && (
            <Button onClick={() => void handleSync()} disabled={syncing}>
              {syncing ? 'Syncing…' : 'Sync Operational Tasks'}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        {summary && (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Queued</div>
              <div className="mt-1 text-xl font-semibold text-slate-900">{summary.queuedCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Unassigned</div>
              <div className="mt-1 text-xl font-semibold text-amber-600">{summary.unassignedCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Active</div>
              <div className="mt-1 text-xl font-semibold text-indigo-600">{summary.activeCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Blocked</div>
              <div className="mt-1 text-xl font-semibold text-rose-600">{summary.blockedCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Overdue</div>
              <div className="mt-1 text-xl font-semibold text-rose-700">{summary.overdueCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Completed</div>
              <div className="mt-1 text-xl font-semibold text-emerald-600">{summary.completedCount}</div>
            </div>
          </div>
        )}

        <Tabs
          activeId={activeTab}
          onChange={(k) => setActiveTab(k as ActiveTab)}
          items={[
            { id: 'queue', label: `Work Queue (${items.length})` },
            { id: 'workload', label: `Employee Workload (${workers.length})` },
            { id: 'my_queue', label: `My Work Queue (${myItems.length})` },
          ]}
        />

        {loading && <LoadingState message="Loading work orchestration…" />}
        {error && (
          <ErrorState
            title="Unable to load work orchestration"
            description={error}
            actionLabel="Retry"
            onAction={() => void loadData()}
          />
        )}

        {!loading && !error && activeTab === 'queue' && (
          <div>
            {items.length === 0 ? (
              <EmptyState
                title="No work items synchronized"
                description="Click Sync Operational Tasks to pull open work from Picking, Waves, Replenishment, Putaway, Packing, and Damage."
              />
            ) : (
              <DataTable columns={workColumns} rows={items} getRowKey={(w) => w.id} />
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'workload' && (
          <div className="space-y-6">
            {suggestions.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Suggested Dispatch Assignments ({suggestions.length})
                </h2>
                <div className="space-y-2">
                  {suggestions.map((s) => (
                    <div
                      key={s.workItemId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-100 bg-slate-50 p-2.5 text-xs"
                    >
                      <div>
                        <span className="font-mono font-semibold">{s.workNumber}</span> ({s.workCategory},{' '}
                        {s.priority}) → <span className="font-semibold">{s.suggestedUserName}</span>
                        <div className="text-slate-500">{s.reason}</div>
                      </div>
                      <Button size="sm" onClick={() => void handleApplySuggestion(s)}>
                        Apply Suggestion
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <DataTable columns={workerColumns} rows={workers} getRowKey={(w) => w.userId} />
          </div>
        )}

        {!loading && !error && activeTab === 'my_queue' && (
          <div>
            {myItems.length === 0 ? (
              <EmptyState
                title="No tasks assigned to you"
                description="Tasks dispatched to your user account appear here for acceptance and execution."
              />
            ) : (
              <DataTable columns={workColumns} rows={myItems} getRowKey={(w) => w.id} />
            )}
          </div>
        )}
      </div>

      <Drawer
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={`Dispatch ${assignTarget?.workNumber ?? ''}`}
      >
        {assignTarget && (
          <div className="space-y-4">
            <Alert tone="info" title="Priority Basis">
              <p className="text-xs">{assignTarget.priorityExplanation}</p>
            </Alert>
            <FormField id="assign-worker" label="Select Eligible Employee">
              <Select
                id="assign-worker"
                value={selectedWorkerId}
                onChange={(e) => setSelectedWorkerId(e.target.value)}
                options={assignWorkers.map((w) => ({
                  value: w.userId,
                  label: w.eligible
                    ? `${w.fullName} (${w.activeTaskCount}/${w.maxConcurrentTasks})`
                    : `${w.fullName} [Ineligible: ${w.ineligibilityReasons[0] ?? 'N/A'}]`,
                }))}
              />
            </FormField>
            <FormField id="assign-reason" label="Dispatch Reason (Optional)">
              <Input
                id="assign-reason"
                value={assignReason}
                onChange={(e) => setAssignReason(e.target.value)}
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAssignTarget(null)}>
                Cancel
              </Button>
              <Button onClick={() => void handleAssignSubmit()} disabled={assigning || !selectedWorkerId}>
                {assigning ? 'Assigning…' : 'Confirm Assignment'}
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      <Drawer
        open={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title={`Work Item ${detailItem?.workNumber ?? ''}`}
      >
        {detailItem && (
          <div className="space-y-4 text-xs">
            <div className="rounded border border-slate-200 p-3 space-y-1">
              <div>
                <span className="font-semibold">Source:</span> {detailItem.sourceModule} /{' '}
                {detailItem.sourceReference}
              </div>
              <div>
                <span className="font-semibold">Priority Explanation:</span>{' '}
                {detailItem.priorityExplanation}
              </div>
              {detailItem.blockedReason && (
                <div className="text-rose-600">
                  <span className="font-semibold">Blocked Reason:</span> {detailItem.blockedReason}
                </div>
              )}
            </div>

            {canManage && (
              <div className="rounded border border-slate-200 p-3 space-y-2">
                <div className="font-semibold">Supervisor Priority Override</div>
                <FormField id="override-pri" label="Priority">
                  <Select
                    id="override-pri"
                    value={overridePri}
                    onChange={(e) => setOverridePri(e.target.value as WorkPriority)}
                    options={[
                      { value: 'low', label: 'Low' },
                      { value: 'normal', label: 'Normal' },
                      { value: 'high', label: 'High' },
                      { value: 'urgent', label: 'Urgent' },
                      { value: 'emergency', label: 'Emergency' },
                    ]}
                  />
                </FormField>
                <FormField id="override-reason" label="Override Reason">
                  <Input
                    id="override-reason"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                  />
                </FormField>
                <Button size="sm" onClick={() => void handleOverridePriority()}>
                  Apply Override
                </Button>
              </div>
            )}

            <div>
              <div className="font-semibold mb-2">Assignment & Lifecycle History</div>
              <div className="space-y-1.5">
                {detailHistory.map((h) => (
                  <div key={h.id} className="rounded bg-slate-50 p-2">
                    <span className="font-semibold">{h.action}</span>{' '}
                    {h.toUserName ? `→ ${h.toUserName}` : ''}{' '}
                    {h.reason ? `(${h.reason})` : ''}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      <Drawer
        open={Boolean(reasonModal)}
        onClose={() => setReasonModal(null)}
        title={
          reasonModal
            ? `${reasonModal.action === 'block' ? 'Block' : 'Cancel'} Work Item ${reasonModal.item.workNumber}`
            : 'Confirm Action'
        }
      >
        <div className="space-y-4">
          <FormField id="work-reason-input" label="Reason" required>
            <Input
              id="work-reason-input"
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder="Enter operational reason (min 3 chars)..."
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReasonModal(null)}>
              Close
            </Button>
            <Button
              variant={reasonModal?.action === 'cancel' ? 'danger' : 'primary'}
              loading={reasonSubmitting}
              onClick={() => void handleConfirmReasonAction()}
            >
              Confirm {reasonModal?.action === 'block' ? 'Block' : 'Cancel'}
            </Button>
          </div>
        </div>
      </Drawer>
    </AppShell>
  );
}
