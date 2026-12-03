import { useCallback, useEffect, useState } from 'react';
import {
  WH06_MANAGE_ROLES,
  type CountFreeze,
  type CountGovernanceOverview,
  type CountPolicy,
  type CountPolicyType,
  type CountTriggerEvent,
  type DualVerification,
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
import {
  createCountFreeze,
  createCountPolicy,
  getCountGovernanceOverview,
  listCountFreezes,
  listCountPolicies,
  listCountTriggers,
  listDualVerifications,
  releaseCountFreeze,
} from '../../services/countGovernanceClient.js';

export function CountGovernancePage() {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [overview, setOverview] = useState<CountGovernanceOverview | null>(null);
  const [policies, setPolicies] = useState<CountPolicy[]>([]);
  const [freezes, setFreezes] = useState<CountFreeze[]>([]);
  const [triggers, setTriggers] = useState<CountTriggerEvent[]>([]);
  const [duals, setDuals] = useState<DualVerification[]>([]);
  const [activeTab, setActiveTab] = useState<'policies' | 'freezes' | 'triggers' | 'duals'>('policies');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Policy drawer
  const [polOpen, setPolOpen] = useState(false);
  const [polName, setPolName] = useState('');
  const [polType, setPolType] = useState<CountPolicyType>('abc_periodic');
  const [polAbc, setPolAbc] = useState<'A' | 'B' | 'C' | 'ALL'>('A');
  const [polFreq, setPolFreq] = useState('30');

  // Freeze drawer
  const [frzOpen, setFrzOpen] = useState(false);
  const [frzReason, setFrzReason] = useState('');

  const roles = user?.roles ?? [];
  const canManage = WH06_MANAGE_ROLES.some((r) => roles.includes(r));

  useEffect(() => {
    let active = true;
    listWarehouses({ page: 1, pageSize: 100 })
      .then((res) => {
        if (!active) return;
        setWarehouses(res.items);
        const first = res.items[0];
        if (first && !selectedWarehouseId) {
          setSelectedWarehouseId(first.id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load warehouses.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedWarehouseId]);

  const loadWorkspace = useCallback(async () => {
    if (!selectedWarehouseId) return;
    setLoading(true);
    setError(null);
    try {
      const [ov, pList, fList, tList, dList] = await Promise.all([
        getCountGovernanceOverview(selectedWarehouseId),
        listCountPolicies(selectedWarehouseId),
        listCountFreezes(selectedWarehouseId),
        listCountTriggers(selectedWarehouseId),
        listDualVerifications(selectedWarehouseId),
      ]);
      setOverview(ov);
      setPolicies(pList);
      setFreezes(fList);
      setTriggers(tList);
      setDuals(dList);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load count governance.',
      );
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleCreatePolicy = async () => {
    if (!selectedWarehouseId || !polName.trim()) return;
    setSubmitting(true);
    try {
      await createCountPolicy({
        warehouseId: selectedWarehouseId,
        policyName: polName.trim(),
        policyType: polType,
        abcClass: polAbc,
        frequencyDays: Number(polFreq) || 30,
        isBlind: true,
        dualCountRequired: polType === 'wall_to_wall',
        varianceThresholdPct: 5,
        varianceThresholdQty: 10,
      });
      pushToast({ title: `Created policy ${polName}`, tone: 'success' });
      setPolOpen(false);
      setPolName('');
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to create policy',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateFreeze = async () => {
    if (!selectedWarehouseId || !frzReason.trim()) return;
    setSubmitting(true);
    try {
      await createCountFreeze({
        warehouseId: selectedWarehouseId,
        freezeScope: 'warehouse',
        reason: frzReason.trim(),
      });
      pushToast({ title: 'Warehouse stock-take freeze activated', tone: 'warning' });
      setFrzOpen(false);
      setFrzReason('');
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to activate freeze',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const polCols: ColumnDef<CountPolicy>[] = [
    {
      key: 'name',
      header: 'Policy',
      render: (r) => (
        <div>
          <div className="font-semibold">{r.policyName}</div>
          <div className="text-xs text-slate-500">
            {r.policyType} · Class {r.abcClass}
          </div>
        </div>
      ),
    },
    {
      key: 'rules',
      header: 'Governance Rules',
      render: (r) => (
        <span className="text-xs">
          {r.isBlind ? 'Blind' : 'Visible'} · {r.dualCountRequired ? 'Dual-Count' : 'Single-Count'} ·
          Threshold {r.varianceThresholdPct}% / {r.varianceThresholdQty} qty
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>
          {r.isActive ? 'Active' : 'Inactive'}
        </StatusBadge>
      ),
    },
  ];

  const frzCols: ColumnDef<CountFreeze>[] = [
    {
      key: 'scope',
      header: 'Scope',
      render: (r) => (
        <span className="font-mono text-xs uppercase">
          {r.freezeScope} {r.zoneCode ? `(${r.zoneCode})` : ''}
        </span>
      ),
    },
    { key: 'reason', header: 'Reason', render: (r) => <span className="text-xs">{r.reason}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={r.status === 'active' ? 'danger' : 'success'}>{r.status}</StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        canManage && r.status === 'active' ? (
          <Button
            size="sm"
            onClick={() => void releaseCountFreeze(r.id).then(() => loadWorkspace())}
          >
            Release Freeze
          </Button>
        ) : null,
    },
  ];

  const trigCols: ColumnDef<CountTriggerEvent>[] = [
    {
      key: 'type',
      header: 'Trigger',
      render: (r) => <span className="font-mono text-xs">{r.triggerType}</span>,
    },
    {
      key: 'sku',
      header: 'SKU / Location',
      render: (r) => (
        <span className="text-xs">
          {r.skuCode ?? r.productId.slice(0, 8)} @ {r.locationCode ?? r.locationId.slice(0, 8)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone="info">{r.status}</StatusBadge>,
    },
  ];

  const dualCols: ColumnDef<DualVerification>[] = [
    {
      key: 'c1',
      header: 'Counter 1 Qty',
      render: (r) => <span className="font-mono text-xs">{r.counterOneQtyBase}</span>,
    },
    {
      key: 'c2',
      header: 'Counter 2 Qty',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.counterTwoQtyBase !== null ? r.counterTwoQtyBase : 'Pending'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Verification Status',
      render: (r) => (
        <StatusBadge
          tone={
            r.status === 'matched'
              ? 'success'
              : r.status === 'discrepancy_escalated'
                ? 'danger'
                : 'warning'
          }
        >
          {r.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
  ];

  return (
    <AppShell
      title="Inventory Count Governance"
      subtitle="ABC periodic policies, perpetual event triggers, wall-to-wall stock-take freezes, and dual-blind verification."
      breadcrumbs={[{ label: 'Inventory & Control' }, { label: 'Count Governance' }]}
      headerActions={
        <div className="flex items-center gap-3">
          <Select
            aria-label="Warehouse"
            value={selectedWarehouseId}
            onChange={(e) => setSelectedWarehouseId(e.target.value)}
            options={warehouses.map((wh) => ({
              value: wh.id,
              label: `${wh.code} - ${wh.name}`,
            }))}
          />
          {canManage ? (
            <>
              <Button variant="secondary" onClick={() => setFrzOpen(true)}>
                Activate Freeze
              </Button>
              <Button onClick={() => setPolOpen(true)}>New Count Policy</Button>
            </>
          ) : null}
        </div>
      }
    >
      {error ? (
        <ErrorState
          title="Unable to load Count Governance"
          description={error}
          actionLabel="Retry"
          onAction={() => void loadWorkspace()}
        />
      ) : loading ? (
        <LoadingState message="Loading count policies, freezes, and triggers..." />
      ) : (
        <div className="space-y-6">
          {overview ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Active Policies</div>
                <div className="mt-1 text-2xl font-semibold">{overview.activePoliciesCount}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Active Freezes</div>
                <div className="mt-1 text-2xl font-semibold text-amber-700">
                  {overview.activeFreezesCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Triggered Counts</div>
                <div className="mt-1 text-2xl font-semibold">{overview.triggeredEventsCount}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Awaiting 2nd Count</div>
                <div className="mt-1 text-2xl font-semibold">{overview.awaitingSecondCount}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Escalated Discrepancies</div>
                <div className="mt-1 text-2xl font-semibold text-rose-700">
                  {overview.escalatedDiscrepancies}
                </div>
              </div>
            </div>
          ) : null}

          <Tabs
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as 'policies' | 'freezes' | 'triggers' | 'duals')}
            items={[
              { id: 'policies', label: `Policies (${policies.length})` },
              { id: 'freezes', label: `Freezes (${freezes.length})` },
              { id: 'triggers', label: `Triggered Events (${triggers.length})` },
              { id: 'duals', label: `Dual Verifications (${duals.length})` },
            ]}
          />

          {activeTab === 'policies' ? (
            policies.length === 0 ? (
              <EmptyState title="No count policies" description="Create ABC periodic or event-triggered policies." />
            ) : (
              <DataTable columns={polCols} rows={policies} getRowKey={(r) => r.id} />
            )
          ) : activeTab === 'freezes' ? (
            freezes.length === 0 ? (
              <EmptyState title="No active or historical freezes" description="Activate a freeze for wall-to-wall physical inventory." />
            ) : (
              <DataTable columns={frzCols} rows={freezes} getRowKey={(r) => r.id} />
            )
          ) : activeTab === 'triggers' ? (
            triggers.length === 0 ? (
              <EmptyState title="No triggered count events" description="Perpetual event triggers will appear here." />
            ) : (
              <DataTable columns={trigCols} rows={triggers} getRowKey={(r) => r.id} />
            )
          ) : duals.length === 0 ? (
            <EmptyState title="No dual-blind verifications" description="Dual-count submissions will appear here." />
          ) : (
            <DataTable columns={dualCols} rows={duals} getRowKey={(r) => r.id} />
          )}
        </div>
      )}

      <Drawer open={polOpen} onClose={() => setPolOpen(false)} title="Create Count Policy">
        <div className="space-y-4">
          <FormField id="cp-name" label="Policy Name">
            <Input id="cp-name" value={polName} onChange={(e) => setPolName(e.target.value)} />
          </FormField>
          <FormField id="cp-type" label="Policy Type">
            <Select
              id="cp-type"
              value={polType}
              onChange={(e) => setPolType(e.target.value as CountPolicyType)}
              options={[
                { value: 'abc_periodic', label: 'ABC Periodic' },
                { value: 'event_triggered', label: 'Event Triggered' },
                { value: 'wall_to_wall', label: 'Wall-to-Wall Stock-Take' },
              ]}
            />
          </FormField>
          <FormField id="cp-abc" label="ABC Class">
            <Select
              id="cp-abc"
              value={polAbc}
              onChange={(e) => setPolAbc(e.target.value as 'A' | 'B' | 'C' | 'ALL')}
              options={[
                { value: 'A', label: 'Class A' },
                { value: 'B', label: 'Class B' },
                { value: 'C', label: 'Class C' },
                { value: 'ALL', label: 'All SKUs' },
              ]}
            />
          </FormField>
          <FormField id="cp-freq" label="Frequency (Days)">
            <Input id="cp-freq" type="number" value={polFreq} onChange={(e) => setPolFreq(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPolOpen(false)}>
              Cancel
            </Button>
            <Button disabled={submitting} onClick={() => void handleCreatePolicy()}>
              {submitting ? 'Saving...' : 'Create Policy'}
            </Button>
          </div>
        </div>
      </Drawer>

      <Drawer open={frzOpen} onClose={() => setFrzOpen(false)} title="Activate Warehouse Freeze">
        <div className="space-y-4">
          <FormField id="frz-reason" label="Freeze Reason">
            <Input
              id="frz-reason"
              placeholder="e.g. Q4 Wall-to-Wall Annual Stock-Take"
              value={frzReason}
              onChange={(e) => setFrzReason(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setFrzOpen(false)}>
              Cancel
            </Button>
            <Button disabled={submitting} onClick={() => void handleCreateFreeze()}>
              {submitting ? 'Activating...' : 'Activate Freeze'}
            </Button>
          </div>
        </div>
      </Drawer>
    </AppShell>
  );
}
