import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  type InternalMovementExecution,
  type InternalMovementTask,
  type MovementTaskStatus,
  type MovementTaskType,
  type PaginationMeta,
  type ReplenishmentShortageAlert,
  type ReplenishmentSlottingRule,
  type StockState,
} from '@ops/contracts';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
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
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { useClientContext } from '../../app/ClientContext.js';
import { useWarehouse } from '../../app/WarehouseContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import {
  ClientLookup,
  LocationLookup,
  ProductLookup,
  WarehouseLookup,
} from '../../components/EntityLookups.js';
import { listInventoryBalances } from '../../services/wh06Client.js';
import {
  createMovementTask,
  createSlottingRule,
  evaluateReplenishment,
  executeAdHocTransfer,
  listMovementExecutions,
  listMovementTasks,
  listSlottingRules,
  updateSlottingRule,
} from '../../services/wh07Client.js';

type ActiveTab = 'tasks' | 'slotting' | 'executions';

const TASK_STATUS_TONE: Record<MovementTaskStatus, StatusTone> = {
  pending: 'warning',
  assigned: 'info',
  in_progress: 'info',
  exception_hold: 'danger',
  completed: 'success',
  cancelled: 'neutral',
};

const STOCK_STATE_OPTIONS = [
  { value: 'available', label: 'Available' },
  { value: 'quarantined', label: 'Quarantined' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'damaged', label: 'Damaged' },
];

const EMPTY_PAGINATION: PaginationMeta = {
  page: 1,
  pageSize: 25,
  totalItems: 0,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

export function MovementsWorkspacePage() {
  const { user, hasAnyRole } = useAuth();
  const { selectedWarehouseId } = useWarehouse();
  const clientCtx = useClientContext();
  const globalClientId = clientCtx?.selectedClientId ?? '';
  const { pushToast } = useToast();
  const canManage = hasAnyRole(WH07_MANAGE_ROLES);
  const canExecute = hasAnyRole(WH07_EXECUTE_ROLES);

  const [tab, setTab] = useState<ActiveTab>('tasks');
  const [warehouseFilter, setWarehouseFilter] = useState(
    selectedWarehouseId || (!user?.hasGlobalWarehouseAccess && user?.warehouseIds[0] ? user.warehouseIds[0] : ''),
  );
  const [typeFilter, setTypeFilter] = useState<'' | MovementTaskType>('');
  const [statusFilter, setStatusFilter] = useState<'' | MovementTaskStatus>('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tasks, setTasks] = useState<InternalMovementTask[]>([]);
  const [tasksMeta, setTasksMeta] = useState<PaginationMeta>(EMPTY_PAGINATION);
  const [rules, setRules] = useState<ReplenishmentSlottingRule[]>([]);
  const [rulesMeta, setRulesMeta] = useState<PaginationMeta>(EMPTY_PAGINATION);
  const [executions, setExecutions] = useState<InternalMovementExecution[]>([]);
  const [execsMeta, setExecsMeta] = useState<PaginationMeta>(EMPTY_PAGINATION);

  const [shortageAlerts, setShortageAlerts] = useState<ReplenishmentShortageAlert[]>([]);
  const [evaluating, setEvaluating] = useState(false);

  // Create Movement Task Drawer
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [taskWhId, setTaskWhId] = useState(warehouseFilter);
  const [taskClientId, setTaskClientId] = useState(globalClientId);
  const [taskProductId, setTaskProductId] = useState('');
  const [taskSourceLocId, setTaskSourceLocId] = useState('');
  const [taskDestLocId, setTaskDestLocId] = useState('');
  const [taskStockHint, setTaskStockHint] = useState<string | null>(null);
  const [taskStockState, setTaskStockState] = useState<StockState>('available');
  const [taskQty, setTaskQty] = useState('1');
  const [taskSubmitting, setTaskSubmitting] = useState(false);

  // Slotting Rule Drawer (create/edit)
  const [ruleDrawerOpen, setRuleDrawerOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<ReplenishmentSlottingRule | null>(null);
  const [ruleWhId, setRuleWhId] = useState(warehouseFilter);
  const [ruleClientId, setRuleClientId] = useState(globalClientId);
  const [ruleProductId, setRuleProductId] = useState('');
  const [ruleLocId, setRuleLocId] = useState('');
  const [ruleMin, setRuleMin] = useState('5');
  const [ruleMax, setRuleMax] = useState('20');
  const [ruleActive, setRuleActive] = useState('true');
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [ruleSubmitting, setRuleSubmitting] = useState(false);

  // Ad-Hoc Transfer Drawer
  const [adHocOpen, setAdHocOpen] = useState(false);
  const [adHocWhId, setAdHocWhId] = useState(warehouseFilter);
  const [adHocClientId, setAdHocClientId] = useState(globalClientId);
  const [adHocProductId, setAdHocProductId] = useState('');
  const [adHocFromLoc, setAdHocFromLoc] = useState('');
  const [adHocToLoc, setAdHocToLoc] = useState('');
  const [adHocStockHint, setAdHocStockHint] = useState<string | null>(null);
  const [adHocState, setAdHocState] = useState<StockState>('available');
  const [adHocQty, setAdHocQty] = useState('1');
  const [adHocReason, setAdHocReason] = useState('consolidation');
  const [adHocSubmitting, setAdHocSubmitting] = useState(false);

  useEffect(() => {
    if (selectedWarehouseId) {
      setWarehouseFilter(selectedWarehouseId);
      setTaskWhId((prev) => prev || selectedWarehouseId);
      setRuleWhId((prev) => prev || selectedWarehouseId);
      setAdHocWhId((prev) => prev || selectedWarehouseId);
    }
  }, [selectedWarehouseId]);

  useEffect(() => {
    if (globalClientId) {
      setTaskClientId((prev) => prev || globalClientId);
      setRuleClientId((prev) => prev || globalClientId);
      setAdHocClientId((prev) => prev || globalClientId);
    }
  }, [globalClientId]);

  // Auto-suggest Source Bin from live inventory when Product is chosen in Create Task
  useEffect(() => {
    if (!createTaskOpen || !taskWhId || !taskProductId) {
      setTaskStockHint(null);
      return;
    }
    let cancelled = false;
    void listInventoryBalances({
      warehouseId: taskWhId,
      ...(taskClientId ? { clientId: taskClientId } : {}),
      productId: taskProductId,
      page: 1,
      pageSize: 5,
    })
      .then((res) => {
        if (cancelled) return;
        const best = (res.items ?? []).find((b) => Number(b.availableQtyBase) > 0) ?? res.items?.[0];
        if (best) {
          setTaskSourceLocId((prev) => prev || best.locationId);
          setTaskStockHint(
            `Suggested source: ${best.locationCode} (${best.availableQtyBase} available)`,
          );
        } else {
          setTaskStockHint('No existing stock balance found for this SKU in this warehouse.');
        }
      })
      .catch(() => {
        if (!cancelled) setTaskStockHint(null);
      });
    return () => {
      cancelled = true;
    };
  }, [createTaskOpen, taskWhId, taskClientId, taskProductId]);

  // Auto-suggest From Bin from live inventory when Product is chosen in Ad-Hoc Transfer
  useEffect(() => {
    if (!adHocOpen || !adHocWhId || !adHocProductId) {
      setAdHocStockHint(null);
      return;
    }
    let cancelled = false;
    void listInventoryBalances({
      warehouseId: adHocWhId,
      ...(adHocClientId ? { clientId: adHocClientId } : {}),
      productId: adHocProductId,
      page: 1,
      pageSize: 5,
    })
      .then((res) => {
        if (cancelled) return;
        const best = (res.items ?? []).find((b) => Number(b.availableQtyBase) > 0) ?? res.items?.[0];
        if (best) {
          setAdHocFromLoc((prev) => prev || best.locationId);
          setAdHocStockHint(
            `Suggested source: ${best.locationCode} (${best.availableQtyBase} available)`,
          );
        } else {
          setAdHocStockHint('No existing stock balance found for this SKU in this warehouse.');
        }
      })
      .catch(() => {
        if (!cancelled) setAdHocStockHint(null);
      });
    return () => {
      cancelled = true;
    };
  }, [adHocOpen, adHocWhId, adHocClientId, adHocProductId]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'tasks') {
        const res = await listMovementTasks({
          page,
          pageSize: 25,
          ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
          ...(typeFilter ? { taskType: typeFilter } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
        });
        setTasks(res.items);
        setTasksMeta(res.pagination);
      } else if (tab === 'slotting') {
        const res = await listSlottingRules({
          page,
          pageSize: 25,
          ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        });
        setRules(res.items);
        setRulesMeta(res.pagination);
      } else {
        const res = await listMovementExecutions({
          page,
          pageSize: 25,
          ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        });
        setExecutions(res.items);
        setExecsMeta(res.pagination);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load movement workspace.');
    } finally {
      setLoading(false);
    }
  }, [tab, page, warehouseFilter, typeFilter, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleEvaluateReplenishment() {
    if (!warehouseFilter) {
      pushToast({
        tone: 'warning',
        title: 'Warehouse ID required',
        description: 'Enter a Warehouse ID filter to evaluate replenishment.',
      });
      return;
    }
    setEvaluating(true);
    try {
      const res = await evaluateReplenishment({ warehouseId: warehouseFilter });
      setShortageAlerts(res.shortageAlerts);
      pushToast({
        tone: 'success',
        title: 'Replenishment evaluated',
        description: `Evaluated ${res.rulesEvaluated} rules; created ${res.tasksCreated.length} tasks.`,
      });
      if (tab === 'tasks') await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Evaluation failed',
        description: err instanceof Error ? err.message : 'Failed to evaluate replenishment.',
      });
    } finally {
      setEvaluating(false);
    }
  }

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    const qty = Number(taskQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      pushToast({
        tone: 'danger',
        title: 'Invalid quantity',
        description: 'Target quantity must be greater than zero.',
      });
      return;
    }
    setTaskSubmitting(true);
    try {
      await createMovementTask({
        warehouseId: taskWhId,
        clientId: taskClientId,
        productId: taskProductId,
        sourceLocationId: taskSourceLocId,
        destinationLocationId: taskDestLocId,
        stockState: taskStockState,
        targetQtyBase: qty,
      });
      pushToast({ tone: 'success', title: 'Movement task created' });
      setCreateTaskOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Task creation failed',
        description: err instanceof Error ? err.message : 'Unable to create movement task.',
      });
    } finally {
      setTaskSubmitting(false);
    }
  }

  async function handleSaveRule(e: FormEvent) {
    e.preventDefault();
    const min = Number(ruleMin);
    const max = Number(ruleMax);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max <= min) {
      setRuleError('Max quantity must be strictly greater than Min quantity (and Min >= 0).');
      return;
    }
    setRuleError(null);
    setRuleSubmitting(true);
    try {
      if (editingRule) {
        await updateSlottingRule(editingRule.id, {
          minQtyBase: min,
          maxQtyBase: max,
          isActive: ruleActive === 'true',
          version: editingRule.version,
        });
        pushToast({ tone: 'success', title: 'Slotting rule updated' });
      } else {
        await createSlottingRule({
          warehouseId: ruleWhId,
          clientId: ruleClientId,
          productId: ruleProductId,
          pickLocationId: ruleLocId,
          minQtyBase: min,
          maxQtyBase: max,
          isActive: ruleActive === 'true',
        });
        pushToast({ tone: 'success', title: 'Slotting rule created' });
      }
      setRuleDrawerOpen(false);
      setEditingRule(null);
      await loadData();
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Failed to save slotting rule.');
    } finally {
      setRuleSubmitting(false);
    }
  }

  async function handleAdHocTransfer(e: FormEvent) {
    e.preventDefault();
    const qty = Number(adHocQty);
    if (!Number.isFinite(qty) || qty <= 0 || adHocFromLoc === adHocToLoc) {
      pushToast({
        tone: 'danger',
        title: 'Validation error',
        description: 'Provide a positive quantity and distinct locations.',
      });
      return;
    }
    setAdHocSubmitting(true);
    try {
      await executeAdHocTransfer({
        warehouseId: adHocWhId,
        clientId: adHocClientId,
        productId: adHocProductId,
        fromLocationId: adHocFromLoc,
        toLocationId: adHocToLoc,
        stockState: adHocState,
        qty,
        reasonCode: adHocReason,
      });
      pushToast({ tone: 'success', title: 'Ad-hoc transfer posted' });
      setAdHocOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Transfer failed',
        description: err instanceof Error ? err.message : 'Unable to execute transfer.',
      });
    } finally {
      setAdHocSubmitting(false);
    }
  }

  const taskColumns: ColumnDef<InternalMovementTask>[] = [
    {
      key: 'taskNumber',
      header: 'Task #',
      render: (r) => (
        <Link to={`/movements/tasks/${r.id}`} className="ops-link">
          {r.taskNumber}
        </Link>
      ),
    },
    { key: 'taskType', header: 'Type', render: (r) => r.taskType },
    {
      key: 'sku',
      header: 'SKU',
      render: (r) => (r.skuCode ? <code>{r.skuCode}</code> : r.productId.slice(0, 8)),
    },
    {
      key: 'route',
      header: 'From → To',
      render: (r) =>
        `${r.sourceLocationCode ?? r.sourceLocationId?.slice(0, 8) ?? 'Any'} → ${r.destinationLocationCode ?? r.destinationLocationId.slice(0, 8)}`,
    },
    {
      key: 'qty',
      header: 'Moved / Target',
      render: (r) => `${r.movedQtyBase} / ${r.targetQtyBase}`,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={TASK_STATUS_TONE[r.status]}>{r.status}</StatusBadge>,
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (r) => r.priority,
    },
  ];

  const ruleColumns: ColumnDef<ReplenishmentSlottingRule>[] = [
    { key: 'sku', header: 'SKU', render: (r) => r.skuCode ?? r.productId.slice(0, 8) },
    { key: 'loc', header: 'Pick Location', render: (r) => r.pickLocationCode ?? r.pickLocationId.slice(0, 8) },
    { key: 'minMax', header: 'Min / Max', render: (r) => `${r.minQtyBase} / ${r.maxQtyBase}` },
    {
      key: 'active',
      header: 'Active',
      render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
    ...(canManage
      ? [
        {
          key: 'actions',
          header: 'Actions',
          render: (r: ReplenishmentSlottingRule) => (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setEditingRule(r);
                setRuleMin(String(r.minQtyBase));
                setRuleMax(String(r.maxQtyBase));
                setRuleActive(String(r.isActive));
                setRuleError(null);
                setRuleDrawerOpen(true);
              }}
            >
              Edit
            </Button>
          ),
        },
      ]
      : []),
  ];

  const execColumns: ColumnDef<InternalMovementExecution>[] = [
    { key: 'num', header: 'Execution #', render: (r) => r.executionNumber },
    { key: 'mode', header: 'Mode', render: (r) => r.executionMode },
    { key: 'sku', header: 'SKU', render: (r) => r.skuCode ?? r.productId.slice(0, 8) },
    {
      key: 'route',
      header: 'From → To',
      render: (r) =>
        `${r.fromLocationCode ?? r.fromLocationId.slice(0, 8)} → ${r.toLocationCode ?? r.toLocationId.slice(0, 8)}`,
    },
    { key: 'qty', header: 'Moved Base Qty', render: (r) => `${r.movedBaseQty} (${r.stockState})` },
    { key: 'at', header: 'Executed At', render: (r) => new Date(r.executedAt).toLocaleString() },
  ];

  return (
    <AppShell
      title="Movements & Replenishment"
      subtitle="Internal bin-to-bin transfers, movement tasks, and forward-pick min/max replenishment"
      workspaceContext="Movements & Replenishment"
      breadcrumbs={[{ label: 'Operations' }, { label: 'Movements & Replenishment' }]}
      headerActions={
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          {canManage ? (
            <>
              <Button
                variant="secondary"
                onClick={() => void handleEvaluateReplenishment()}
                disabled={evaluating}
              >
                {evaluating ? 'Evaluating...' : 'Evaluate Replenishment'}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setTaskWhId(warehouseFilter);
                  setCreateTaskOpen(true);
                }}
              >
                + Create Movement Task
              </Button>
            </>
          ) : null}
          {canExecute ? (
            <Button
              variant="secondary"
              onClick={() => {
                setAdHocWhId(warehouseFilter);
                setAdHocOpen(true);
              }}
            >
              Ad-Hoc Transfer
            </Button>
          ) : null}
        </div>
      }
    >
      <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-4)' }}>
        <button
          type="button"
          className={`ops-tab ${tab === 'tasks' ? 'ops-tab--active' : ''}`}
          onClick={() => {
            setTab('tasks');
            setPage(1);
          }}
        >
          Movement Tasks
        </button>
        <button
          type="button"
          className={`ops-tab ${tab === 'slotting' ? 'ops-tab--active' : ''}`}
          onClick={() => {
            setTab('slotting');
            setPage(1);
          }}
        >
          Slotting Rules
        </button>
        <button
          type="button"
          className={`ops-tab ${tab === 'executions' ? 'ops-tab--active' : ''}`}
          onClick={() => {
            setTab('executions');
            setPage(1);
          }}
        >
          Execution History
        </button>
      </div>

      {shortageAlerts.length > 0 ? (
        <div style={{ marginBottom: 'var(--space-4)' }}>
          <Card>
            <CardHeader title="Replenishment Reserve Shortage Alerts" description="Pick faces with insufficient reserve stock" />
            <CardBody>
              {shortageAlerts.map((a) => (
                <div key={a.slottingRuleId} style={{ fontSize: 'var(--text-sm)', marginBottom: 'var(--space-1)' }}>
                  Rule {a.slottingRuleId.slice(0, 8)} — Deficit: {a.deficitQtyBase}, Planned: {a.plannedQtyBase}, Shortage: {a.shortageQtyBase}
                </div>
              ))}
            </CardBody>
          </Card>
        </div>
      ) : null}

      <div style={{ marginBottom: 'var(--space-4)' }}>
        <Card>
          <CardBody>
            <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
              <FormField id="wh-filter" label="Warehouse">
                <WarehouseLookup
                  id="wh-filter"
                  value={warehouseFilter}
                  onChange={(val) => {
                    setWarehouseFilter(val);
                    setPage(1);
                  }}
                />
              </FormField>
              {tab === 'tasks' ? (
                <>
                  <FormField id="type-filter" label="Task Type">
                    <Select
                      id="type-filter"
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value as '' | MovementTaskType)}
                      options={[
                        { value: '', label: 'All Types' },
                        { value: 'internal_movement', label: 'Internal Movement' },
                        { value: 'replenishment', label: 'Replenishment' },
                      ]}
                    />
                  </FormField>
                  <FormField id="status-filter" label="Status">
                    <Select
                      id="status-filter"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as '' | MovementTaskStatus)}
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
                </>
              ) : null}
              {tab === 'slotting' && canManage ? (
                <div style={{ alignSelf: 'flex-end' }}>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setEditingRule(null);
                      setRuleWhId(warehouseFilter);
                      setRuleError(null);
                      setRuleDrawerOpen(true);
                    }}
                  >
                    + Add Slotting Rule
                  </Button>
                </div>
              ) : null}
            </div>
          </CardBody>
        </Card>
      </div>

      {loading ? (
        <LoadingState message="Loading movement workspace..." />
      ) : error ? (
        <ErrorState title="Unable to load movements" description={error} actionLabel="Retry" onAction={() => void loadData()} />
      ) : tab === 'tasks' ? (
        tasks.length === 0 ? (
          <EmptyState title="No movement tasks" description="Create an internal movement task or evaluate min/max replenishment." />
        ) : (
          <Card>
            <DataTable columns={taskColumns} rows={tasks} getRowKey={(r) => r.id} />
            <Pagination
              page={tasksMeta.page}
              totalPages={tasksMeta.totalPages}
              totalItems={tasksMeta.totalItems}
              onPageChange={setPage}
            />
          </Card>
        )
      ) : tab === 'slotting' ? (
        rules.length === 0 ? (
          <EmptyState title="No slotting rules" description="Add SKU-location min/max rules to enable forward-pick replenishment." />
        ) : (
          <Card>
            <DataTable columns={ruleColumns} rows={rules} getRowKey={(r) => r.id} />
            <Pagination
              page={rulesMeta.page}
              totalPages={rulesMeta.totalPages}
              totalItems={rulesMeta.totalItems}
              onPageChange={setPage}
            />
          </Card>
        )
      ) : executions.length === 0 ? (
        <EmptyState title="No executions recorded" description="Executed ad-hoc and task movements appear here." />
      ) : (
        <Card>
          <DataTable columns={execColumns} rows={executions} getRowKey={(r) => r.id} />
          <Pagination
            page={execsMeta.page}
            totalPages={execsMeta.totalPages}
            totalItems={execsMeta.totalItems}
            onPageChange={setPage}
          />
        </Card>
      )}

      <Drawer open={createTaskOpen} onClose={() => setCreateTaskOpen(false)} title="Create Internal Movement Task">
        <form onSubmit={(e) => void handleCreateTask(e)} className="wk-drawer-form">
          <FormField id="task-wh" label="Warehouse" required>
            <WarehouseLookup
              id="task-wh"
              clientId={taskClientId || undefined}
              value={taskWhId}
              onChange={(val) => {
                setTaskWhId(val);
                setTaskSourceLocId('');
                setTaskDestLocId('');
              }}
              required
            />
          </FormField>
          <FormField id="task-cl" label="Client" required>
            <ClientLookup
              id="task-cl"
              warehouseId={taskWhId || undefined}
              value={taskClientId}
              onChange={(val) => {
                setTaskClientId(val);
                setTaskProductId('');
                setTaskSourceLocId('');
              }}
              required
            />
          </FormField>
          <FormField id="task-prod" label="Product / SKU" required>
            <ProductLookup
              id="task-prod"
              value={taskProductId}
              onChange={(val) => {
                setTaskProductId(val);
                setTaskSourceLocId('');
              }}
              clientId={taskClientId || undefined}
              required
            />
          </FormField>
          <FormField
            id="task-src"
            label="Source Location"
            {...(taskStockHint ? { helperText: taskStockHint } : {})}
            required
          >
            <LocationLookup
              id="task-src"
              warehouseId={taskWhId}
              value={taskSourceLocId}
              onChange={setTaskSourceLocId}
              required
            />
          </FormField>
          <FormField id="task-dst" label="Destination Location" required>
            <LocationLookup
              id="task-dst"
              warehouseId={taskWhId}
              value={taskDestLocId}
              onChange={setTaskDestLocId}
              required
            />
          </FormField>
          <FormField id="task-state" label="Stock State">
            <Select
              id="task-state"
              value={taskStockState}
              onChange={(e) => setTaskStockState(e.target.value as StockState)}
              options={STOCK_STATE_OPTIONS}
            />
          </FormField>
          <FormField id="task-qty" label="Target Quantity (Base UOM)" required>
            <Input id="task-qty" type="number" step="0.0001" value={taskQty} onChange={(e) => setTaskQty(e.target.value)} required />
          </FormField>
          <Button type="submit" variant="primary" disabled={taskSubmitting}>
            {taskSubmitting ? 'Creating...' : 'Create Task'}
          </Button>
        </form>
      </Drawer>

      <Drawer
        open={ruleDrawerOpen}
        onClose={() => {
          setRuleDrawerOpen(false);
          setEditingRule(null);
        }}
        title={editingRule ? 'Edit Slotting Rule' : 'Add Slotting Rule'}
      >
        <form onSubmit={(e) => void handleSaveRule(e)} className="wk-drawer-form">
          {ruleError ? <div style={{ color: 'var(--color-danger)', fontSize: 'var(--text-sm)' }}>{ruleError}</div> : null}
          {!editingRule ? (
            <>
              <FormField id="rule-wh" label="Warehouse" required>
                <WarehouseLookup
                  id="rule-wh"
                  clientId={ruleClientId || undefined}
                  value={ruleWhId}
                  onChange={(val) => {
                    setRuleWhId(val);
                    setRuleLocId('');
                  }}
                  required
                />
              </FormField>
              <FormField id="rule-cl" label="Client" required>
                <ClientLookup
                  id="rule-cl"
                  warehouseId={ruleWhId || undefined}
                  value={ruleClientId}
                  onChange={(val) => {
                    setRuleClientId(val);
                    setRuleProductId('');
                  }}
                  required
                />
              </FormField>
              <FormField id="rule-prod" label="Product / SKU" required>
                <ProductLookup
                  id="rule-prod"
                  value={ruleProductId}
                  onChange={setRuleProductId}
                  clientId={ruleClientId || undefined}
                  required
                />
              </FormField>
              <FormField id="rule-loc" label="Pick Location" required>
                <LocationLookup
                  id="rule-loc"
                  warehouseId={ruleWhId}
                  locationType="picking"
                  value={ruleLocId}
                  onChange={setRuleLocId}
                  required
                />
              </FormField>
            </>
          ) : null}
          <FormField id="rule-min" label="Min Qty (Base UOM)" required>
            <Input id="rule-min" type="number" step="0.0001" value={ruleMin} onChange={(e) => setRuleMin(e.target.value)} required />
          </FormField>
          <FormField id="rule-max" label="Max Qty (Base UOM)" required>
            <Input id="rule-max" type="number" step="0.0001" value={ruleMax} onChange={(e) => setRuleMax(e.target.value)} required />
          </FormField>
          <FormField id="rule-active" label="Status">
            <Select
              id="rule-active"
              value={ruleActive}
              onChange={(e) => setRuleActive(e.target.value)}
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
            />
          </FormField>
          <Button type="submit" variant="primary" disabled={ruleSubmitting}>
            {ruleSubmitting ? 'Saving...' : 'Save Slotting Rule'}
          </Button>
        </form>
      </Drawer>

      <Drawer open={adHocOpen} onClose={() => setAdHocOpen(false)} title="Execute Ad-Hoc Bin-to-Bin Transfer">
        <form onSubmit={(e) => void handleAdHocTransfer(e)} className="wk-drawer-form">
          <FormField id="ah-wh" label="Warehouse" required>
            <WarehouseLookup
              id="ah-wh"
              clientId={adHocClientId || undefined}
              value={adHocWhId}
              onChange={(val) => {
                setAdHocWhId(val);
                setAdHocFromLoc('');
                setAdHocToLoc('');
              }}
              required
            />
          </FormField>
          <FormField id="ah-cl" label="Client" required>
            <ClientLookup
              id="ah-cl"
              warehouseId={adHocWhId || undefined}
              value={adHocClientId}
              onChange={(val) => {
                setAdHocClientId(val);
                setAdHocProductId('');
                setAdHocFromLoc('');
              }}
              required
            />
          </FormField>
          <FormField id="ah-prod" label="Product / SKU" required>
            <ProductLookup
              id="ah-prod"
              value={adHocProductId}
              onChange={(val) => {
                setAdHocProductId(val);
                setAdHocFromLoc('');
              }}
              clientId={adHocClientId || undefined}
              required
            />
          </FormField>
          <FormField
            id="ah-from"
            label="From Location"
            {...(adHocStockHint ? { helperText: adHocStockHint } : {})}
            required
          >
            <LocationLookup
              id="ah-from"
              warehouseId={adHocWhId}
              value={adHocFromLoc}
              onChange={setAdHocFromLoc}
              required
            />
          </FormField>
          <FormField id="ah-to" label="To Location" required>
            <LocationLookup
              id="ah-to"
              warehouseId={adHocWhId}
              value={adHocToLoc}
              onChange={setAdHocToLoc}
              required
            />
          </FormField>
          <FormField id="ah-state" label="Stock State">
            <Select
              id="ah-state"
              value={adHocState}
              onChange={(e) => setAdHocState(e.target.value as StockState)}
              options={STOCK_STATE_OPTIONS}
            />
          </FormField>
          <FormField id="ah-qty" label="Quantity" required>
            <Input id="ah-qty" type="number" step="0.0001" value={adHocQty} onChange={(e) => setAdHocQty(e.target.value)} required />
          </FormField>
          <FormField id="ah-reason" label="Reason Code" required>
            <Input id="ah-reason" value={adHocReason} onChange={(e) => setAdHocReason(e.target.value)} required />
          </FormField>
          <Button type="submit" variant="primary" disabled={adHocSubmitting}>
            {adHocSubmitting ? 'Transferring...' : 'Confirm Transfer'}
          </Button>
        </form>
      </Drawer>
    </AppShell>
  );
}
