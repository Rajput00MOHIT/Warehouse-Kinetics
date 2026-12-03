import { useCallback, useEffect, useState } from 'react';
import {
  WH08_MANAGE_ROLES,
  type Client,
  type ClientShelfLifeRule,
  type OrderPromiseEvaluation,
  type OrderPromiseOverview,
  type OrderReleaseDecision,
  type OrderReleasePolicy,
  type Warehouse,
} from '@ops/contracts';
import {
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
import { listClients } from '../../services/wh02Client.js';
import {
  evaluateAndReleaseOrder,
  evaluateOrderPromise,
  getOrderPromiseOverview,
  reEvaluateDeferredOrders,
  upsertClientShelfLifeRule,
  upsertOrderReleasePolicy,
} from '../../services/orderPromiseClient.js';

export function OrderPromisePage() {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [overview, setOverview] = useState<OrderPromiseOverview | null>(null);
  const [activeTab, setActiveTab] = useState('orders');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [ruleDrawerOpen, setRuleDrawerOpen] = useState(false);
  const [ruleClientId, setRuleClientId] = useState('');
  const [ruleDays, setRuleDays] = useState('30');
  const [rulePct, setRulePct] = useState('');

  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false);
  const [policyName, setPolicyName] = useState('Standard Warehouse Cutoff');
  const [cutoffTimeLocal, setCutoffTimeLocal] = useState('16:00');
  const [maxPickTasks, setMaxPickTasks] = useState('50');
  const [maxPackTasks, setMaxPackTasks] = useState('50');

  const canManage = user ? user.roles.some((r) => WH08_MANAGE_ROLES.includes(r)) : false;

  const loadData = useCallback(async () => {
    if (!selectedWarehouseId) return;
    setLoading(true);
    setError(null);
    try {
      const ov = await getOrderPromiseOverview(selectedWarehouseId);
      setOverview(ov);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load order promise data.');
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId]);

  useEffect(() => {
    void (async () => {
      try {
        const [whPage, clPage] = await Promise.all([
          listWarehouses({ page: 1, pageSize: 100 }),
          listClients({ page: 1, pageSize: 100 }),
        ]);
        setWarehouses(whPage.items);
        setClients(clPage.items);
        if (whPage.items[0]) {
          setSelectedWarehouseId(whPage.items[0].id);
        } else {
          setLoading(false);
        }
        if (clPage.items[0]) {
          setRuleClientId(clPage.items[0].id);
        }
      } catch {
        setError('Failed to load warehouses or clients.');
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (selectedWarehouseId) {
      void loadData();
    }
  }, [selectedWarehouseId, loadData]);

  const handleEvaluateOrder = async (orderId: string) => {
    setSubmitting(true);
    try {
      const res = await evaluateOrderPromise(orderId);
      pushToast({
        title: `Promise: ${res.promiseStatus}`,
        description: `Priority: ${res.priorityTier} — ${res.priorityReason}`,
        tone: res.promiseStatus === 'eligible' ? 'success' : 'info',
      });
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Evaluation failed',
        description: err instanceof ApiClientError ? err.message : 'Could not evaluate order promise.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReleaseOrder = async (orderId: string) => {
    setSubmitting(true);
    try {
      const res = await evaluateAndReleaseOrder(orderId);
      pushToast({
        title: res.released ? 'Order released to picking' : `Release ${res.decision.decision}`,
        description: res.decision.blockingCondition ?? res.decision.priorityReason,
        tone: res.released ? 'success' : 'info',
      });
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Release failed',
        description: err instanceof ApiClientError ? err.message : 'Could not release order.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReEvaluateDeferred = async () => {
    if (!selectedWarehouseId) return;
    setSubmitting(true);
    try {
      const res = await reEvaluateDeferredOrders(selectedWarehouseId);
      pushToast({
        title: `Re-evaluated ${res.evaluatedCount} deferred orders`,
        description: `${res.readyCount} order(s) are now ready for release.`,
        tone: 'success',
      });
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Re-evaluation failed',
        description: err instanceof ApiClientError ? err.message : 'Could not re-evaluate deferred orders.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRule = async () => {
    if (!selectedWarehouseId || !ruleClientId) return;
    setSubmitting(true);
    try {
      await upsertClientShelfLifeRule({
        warehouseId: selectedWarehouseId,
        clientId: ruleClientId,
        ...(ruleDays ? { minRemainingShelfLifeDays: Number(ruleDays) } : {}),
        ...(rulePct ? { minRemainingShelfLifePct: Number(rulePct) } : {}),
        allowMissingExpiry: false,
        allowOverride: true,
      });
      pushToast({ title: 'Shelf-life rule saved', tone: 'success' });
      setRuleDrawerOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiClientError ? err.message : 'Could not save shelf-life rule.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePolicy = async () => {
    if (!selectedWarehouseId || !policyName.trim()) return;
    setSubmitting(true);
    try {
      await upsertOrderReleasePolicy({
        warehouseId: selectedWarehouseId,
        policyName: policyName.trim(),
        ...(cutoffTimeLocal ? { cutoffTimeLocal } : {}),
        approachWindowMinutes: 120,
        ...(maxPickTasks ? { maxActivePickTasks: Number(maxPickTasks) } : {}),
        ...(maxPackTasks ? { maxActivePackTasks: Number(maxPackTasks) } : {}),
        allowUrgentBypassCapacity: false,
      });
      pushToast({ title: 'Release policy saved', tone: 'success' });
      setPolicyDrawerOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiClientError ? err.message : 'Could not save release policy.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const orderColumns: ColumnDef<OrderPromiseOverview['orders'][number]>[] = [
    { key: 'orderNumber', header: 'Order #', render: (o) => <span className="font-mono">{o.orderNumber}</span> },
    { key: 'status', header: 'Order Status', render: (o) => <StatusBadge>{o.status}</StatusBadge> },
    { key: 'priority', header: 'Priority', render: (o) => <StatusBadge>{o.priority}</StatusBadge> },
    { key: 'promiseStatus', header: 'Promise Status', render: (o) => <StatusBadge>{o.promiseStatus}</StatusBadge> },
    {
      key: 'delivery',
      header: 'Requested / Promised',
      render: (o) => `${o.requestedDeliveryDate ?? '-'} / ${o.promisedDeliveryDate ?? '-'}`,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (o) =>
        canManage ? (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={submitting} onClick={() => void handleEvaluateOrder(o.id)}>
              Evaluate Promise
            </Button>
            {o.status !== 'released_to_picking' && (
              <Button size="sm" disabled={submitting} onClick={() => void handleReleaseOrder(o.id)}>
                Throttled Release
              </Button>
            )}
          </div>
        ) : null,
    },
  ];

  const evalColumns: ColumnDef<OrderPromiseEvaluation>[] = [
    { key: 'orderNumber', header: 'Order #', render: (e) => e.orderNumber ?? e.orderId.slice(0, 8) },
    { key: 'promiseStatus', header: 'Promise', render: (e) => <StatusBadge>{e.promiseStatus}</StatusBadge> },
    { key: 'priorityTier', header: 'Priority Tier', render: (e) => <StatusBadge>{e.priorityTier}</StatusBadge> },
    { key: 'cutoffStatus', header: 'Cutoff', render: (e) => <StatusBadge>{e.cutoffStatus}</StatusBadge> },
    {
      key: 'qty',
      header: 'Eligible / Ordered',
      render: (e) => `${e.totalEligibleQty} / ${e.totalOrderedQty}`,
    },
    {
      key: 'reason',
      header: 'Priority / Blocking Reason',
      render: (e) => e.blockingReasons[0] ?? e.priorityReason,
    },
  ];

  const decisionColumns: ColumnDef<OrderReleaseDecision>[] = [
    { key: 'orderNumber', header: 'Order #', render: (d) => d.orderNumber ?? d.orderId.slice(0, 8) },
    { key: 'decision', header: 'Decision', render: (d) => <StatusBadge>{d.decision}</StatusBadge> },
    { key: 'shelfLifeResult', header: 'Shelf Life', render: (d) => <StatusBadge>{d.shelfLifeResult}</StatusBadge> },
    { key: 'capacityResult', header: 'Capacity', render: (d) => <StatusBadge>{d.capacityResult}</StatusBadge> },
    { key: 'blockingCondition', header: 'Blocking Condition', render: (d) => d.blockingCondition ?? '-' },
  ];

  const ruleColumns: ColumnDef<ClientShelfLifeRule>[] = [
    { key: 'clientId', header: 'Client', render: (r) => r.clientId.slice(0, 8) },
    {
      key: 'minDays',
      header: 'Min Remaining Days',
      render: (r) => (r.minRemainingShelfLifeDays !== null ? `${r.minRemainingShelfLifeDays}d` : '-'),
    },
    {
      key: 'minPct',
      header: 'Min Remaining %',
      render: (r) => (r.minRemainingShelfLifePct !== null ? `${r.minRemainingShelfLifePct}%` : '-'),
    },
    { key: 'isActive', header: 'Active', render: (r) => <StatusBadge>{r.isActive ? 'active' : 'inactive'}</StatusBadge> },
  ];

  const policyColumns: ColumnDef<OrderReleasePolicy>[] = [
    { key: 'policyName', header: 'Policy', render: (p) => p.policyName },
    { key: 'cutoffTimeLocal', header: 'Cutoff (Local)', render: (p) => p.cutoffTimeLocal ?? '-' },
    {
      key: 'caps',
      header: 'Max Pick / Pack / Pending',
      render: (p) =>
        `${p.maxActivePickTasks ?? '∞'} / ${p.maxActivePackTasks ?? '∞'} / ${p.maxPendingReleaseOrders ?? '∞'}`,
    },
    { key: 'isActive', header: 'Active', render: (p) => <StatusBadge>{p.isActive ? 'active' : 'inactive'}</StatusBadge> },
  ];

  return (
    <AppShell
      title="Order Promise & Release Optimization"
      subtitle="Customer shelf-life eligibility, delivery cutoff prioritization, and capacity-throttled release."
      breadcrumbs={[{ label: 'Operations' }, { label: 'Order Promise' }]}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="w-72">
            <FormField id="op-wh-select" label="Warehouse">
              <Select
                id="op-wh-select"
                value={selectedWarehouseId}
                onChange={(e) => setSelectedWarehouseId(e.target.value)}
                options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))}
              />
            </FormField>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={submitting} onClick={() => void handleReEvaluateDeferred()}>
                Re-Evaluate Deferred
              </Button>
              <Button variant="secondary" onClick={() => setRuleDrawerOpen(true)}>
                New Shelf-Life Rule
              </Button>
              <Button onClick={() => setPolicyDrawerOpen(true)}>Configure Release Policy</Button>
            </div>
          )}
        </div>

        {loading && <LoadingState message="Loading order promise and capacity workload..." />}
        {!loading && error && <ErrorState title="Unable to load data" description={error} onAction={() => void loadData()} />}

        {!loading && !error && overview && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border p-3">
                <div className="text-xs text-slate-500">Active Pick Tasks</div>
                <div className="text-xl font-semibold">{overview.workload.activePickTasks}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-slate-500">Active Pack Tasks</div>
                <div className="text-xl font-semibold">{overview.workload.activePackTasks}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-slate-500">Pending Release Orders</div>
                <div className="text-xl font-semibold">{overview.workload.pendingReleaseOrders}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-slate-500">Checked-In Workers ({overview.warehouseTimezone})</div>
                <div className="text-xl font-semibold">{overview.workload.checkedInWorkers}</div>
              </div>
            </div>

            <Tabs
              activeId={activeTab}
              onChange={setActiveTab}
              items={[
                { id: 'orders', label: `Orders (${overview.orders.length})` },
                { id: 'evaluations', label: `Promise Evaluations (${overview.evaluations.length})` },
                { id: 'decisions', label: `Release Decisions (${overview.decisions.length})` },
                { id: 'rules', label: `Shelf-Life & Release Policies (${overview.shelfLifeRules.length + overview.releasePolicies.length})` },
              ]}
            />

            {activeTab === 'orders' &&
              (overview.orders.length === 0 ? (
                <EmptyState title="No outbound orders" description="Create outbound orders in WH-08 to evaluate order promise." />
              ) : (
                <DataTable columns={orderColumns} rows={overview.orders} getRowKey={(r) => r.id} />
              ))}

            {activeTab === 'evaluations' &&
              (overview.evaluations.length === 0 ? (
                <EmptyState title="No promise evaluations yet" description="Evaluate an order to record shelf-life and cutoff eligibility." />
              ) : (
                <DataTable columns={evalColumns} rows={overview.evaluations} getRowKey={(r) => r.id} />
              ))}

            {activeTab === 'decisions' &&
              (overview.decisions.length === 0 ? (
                <EmptyState title="No release decisions yet" description="Execute Throttled Release on an order to record audit history." />
              ) : (
                <DataTable columns={decisionColumns} rows={overview.decisions} getRowKey={(r) => r.id} />
              ))}

            {activeTab === 'rules' && (
              <div className="space-y-6">
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Client Shelf-Life Rules (MRSL)</h3>
                  {overview.shelfLifeRules.length === 0 ? (
                    <EmptyState title="No client shelf-life rules" description="Add a client MRSL rule to enforce remaining shelf-life days or %." />
                  ) : (
                    <DataTable columns={ruleColumns} rows={overview.shelfLifeRules} getRowKey={(r) => r.id} />
                  )}
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Release & Capacity Throttling Policies</h3>
                  {overview.releasePolicies.length === 0 ? (
                    <EmptyState title="No release policies" description="Configure warehouse cutoff time and max active pick/pack thresholds." />
                  ) : (
                    <DataTable columns={policyColumns} rows={overview.releasePolicies} getRowKey={(r) => r.id} />
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <Drawer open={ruleDrawerOpen} onClose={() => setRuleDrawerOpen(false)} title="Client Shelf-Life Rule">
        <div className="space-y-4">
          <FormField id="op-rule-client" label="Client">
            <Select
              id="op-rule-client"
              value={ruleClientId}
              onChange={(e) => setRuleClientId(e.target.value)}
              options={clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` }))}
            />
          </FormField>
          <FormField id="op-rule-days" label="Min Remaining Shelf Life (Days)">
            <Input id="op-rule-days" type="number" value={ruleDays} onChange={(e) => setRuleDays(e.target.value)} />
          </FormField>
          <FormField id="op-rule-pct" label="Min Remaining Shelf Life (%)">
            <Input id="op-rule-pct" type="number" value={rulePct} onChange={(e) => setRulePct(e.target.value)} />
          </FormField>
          <Button disabled={submitting} onClick={() => void handleSaveRule()}>
            Save Shelf-Life Rule
          </Button>
        </div>
      </Drawer>

      <Drawer open={policyDrawerOpen} onClose={() => setPolicyDrawerOpen(false)} title="Release & Capacity Policy">
        <div className="space-y-4">
          <FormField id="op-pol-name" label="Policy Name">
            <Input id="op-pol-name" value={policyName} onChange={(e) => setPolicyName(e.target.value)} />
          </FormField>
          <FormField id="op-pol-cutoff" label="Daily Cutoff Time (Local HH:MM)">
            <Input id="op-pol-cutoff" value={cutoffTimeLocal} onChange={(e) => setCutoffTimeLocal(e.target.value)} />
          </FormField>
          <FormField id="op-pol-pick" label="Max Active Pick Tasks">
            <Input id="op-pol-pick" type="number" value={maxPickTasks} onChange={(e) => setMaxPickTasks(e.target.value)} />
          </FormField>
          <FormField id="op-pol-pack" label="Max Active Pack Tasks">
            <Input id="op-pol-pack" type="number" value={maxPackTasks} onChange={(e) => setMaxPackTasks(e.target.value)} />
          </FormField>
          <Button disabled={submitting} onClick={() => void handleSavePolicy()}>
            Save Release Policy
          </Button>
        </div>
      </Drawer>
    </AppShell>
  );
}
