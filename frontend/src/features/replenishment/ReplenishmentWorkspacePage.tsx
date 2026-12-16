import { useCallback, useEffect, useState } from 'react';
import {
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  type ReplenishmentPolicy,
  type ReplenishmentPolicyType,
  type ReplenishmentPriority,
  type ReplenishmentRecommendation,
  type ReplenishmentStatus,
  type ReplenishmentSummary,
  type WaveReplenishmentCheck,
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
import { useClientContext } from '../../app/ClientContext.js';
import { useSyncedWarehouse } from '../../app/WarehouseContext.js';
import {
  ClientLookup,
  LocationLookup,
  ProductLookup,
  WaveLookup,
} from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listInventoryBalances } from '../../services/wh06Client.js';
import {
  assignReplenishmentRecommendation,
  cancelReplenishmentRecommendation,
  checkWaveReplenishment,
  createReplenishmentPolicy,
  evaluateReplenishment,
  executeReplenishmentRecommendation,
  getReplenishmentSummary,
  listReplenishmentPolicies,
  listReplenishmentRecommendations,
  planReplenishmentRecommendation,
  startReplenishmentRecommendation,
} from '../../services/replenishmentClient.js';

const STATUS_TONE: Record<
  ReplenishmentStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  suggested: 'info',
  planned: 'info',
  assigned: 'warning',
  in_progress: 'warning',
  completed: 'success',
  partially_completed: 'warning',
  cancelled: 'neutral',
  failed: 'danger',
};

const PRIORITY_TONE: Record<
  ReplenishmentPriority,
  'neutral' | 'info' | 'warning' | 'danger'
> = {
  low: 'neutral',
  normal: 'info',
  high: 'warning',
  urgent: 'danger',
  emergency: 'danger',
};

type ActiveTab = 'overview' | 'planning' | 'execution' | 'history';

export function ReplenishmentWorkspacePage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const roles = user?.roles ?? [];
  const canManage = WH07_MANAGE_ROLES.some((r) => roles.includes(r));
  const canExecute = WH07_EXECUTE_ROLES.some((r) => roles.includes(r));

  const { warehouses, selectedWarehouseId, setSelectedWarehouseId } = useSyncedWarehouse();
  const clientCtx = useClientContext();
  const globalClientId = clientCtx?.selectedClientId ?? '';
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [summary, setSummary] = useState<ReplenishmentSummary | null>(null);
  const [policies, setPolicies] = useState<ReplenishmentPolicy[]>([]);
  const [recommendations, setRecommendations] = useState<ReplenishmentRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Policy creation drawer
  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false);
  const [policyClientId, setPolicyClientId] = useState(globalClientId);

  useEffect(() => {
    if (globalClientId) {
      setPolicyClientId((prev) => prev || globalClientId);
    }
  }, [globalClientId]);
  const [policyProductId, setPolicyProductId] = useState('');
  const [policyPickLocationId, setPolicyPickLocationId] = useState('');
  const [policyType, setPolicyType] = useState<ReplenishmentPolicyType>('min_max');
  const [policyMinQty, setPolicyMinQty] = useState('10');
  const [policyMaxQty, setPolicyMaxQty] = useState('50');
  const [policyFixedQty, setPolicyFixedQty] = useState('');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Wave check state
  const [waveIdInput, setWaveIdInput] = useState('');
  const [waveCheck, setWaveCheck] = useState<WaveReplenishmentCheck | null>(null);
  const [checkingWave, setCheckingWave] = useState(false);

  // Execution drawer
  const [selectedRec, setSelectedRec] = useState<ReplenishmentRecommendation | null>(null);
  const [execQtyInput, setExecQtyInput] = useState('');
  const [execSourceInput, setExecSourceInput] = useState('');
  const [execNotes, setExecNotes] = useState('');
  const [executing, setExecuting] = useState(false);

  const loadWorkspaceData = useCallback(async () => {
    if (!selectedWarehouseId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sumData, polData, recData] = await Promise.all([
        getReplenishmentSummary(selectedWarehouseId),
        listReplenishmentPolicies(selectedWarehouseId),
        listReplenishmentRecommendations({ warehouseId: selectedWarehouseId }),
      ]);
      setSummary(sumData);
      setPolicies(polData);
      setRecommendations(recData);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load replenishment data.');
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleEvaluate = async () => {
    if (!selectedWarehouseId) return;
    setEvaluating(true);
    try {
      const res = await evaluateReplenishment({
        warehouseId: selectedWarehouseId,
        waveId: waveIdInput.trim() || undefined,
        includeDemandTriggered: true,
        autoPlan: false,
      });
      pushToast({
        tone: 'success',
        title: 'Replenishment evaluated',
        description: `Evaluated ${res.evaluatedPolicies} policies, created ${res.createdCount} recommendation(s).`,
      });
      await loadWorkspaceData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Evaluation failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to evaluate replenishment.',
      });
    } finally {
      setEvaluating(false);
    }
  };

  const handleCheckWave = async () => {
    if (!waveIdInput.trim()) return;
    setCheckingWave(true);
    try {
      const res = await checkWaveReplenishment(waveIdInput.trim());
      setWaveCheck(res);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Wave check failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to check wave readiness.',
      });
    } finally {
      setCheckingWave(false);
    }
  };

  const handleCreatePolicy = async () => {
    if (!selectedWarehouseId) return;
    setSavingPolicy(true);
    try {
      await createReplenishmentPolicy({
        warehouseId: selectedWarehouseId,
        clientId: policyClientId.trim(),
        productId: policyProductId.trim(),
        pickLocationId: policyPickLocationId.trim(),
        policyType,
        minQtyBase: Number(policyMinQty) || 0,
        maxQtyBase: Number(policyMaxQty) || 0,
        fixedQtyBase: policyFixedQty ? Number(policyFixedQty) : null,
        leadTimeHours: 4,
        isActive: true,
      });
      pushToast({ tone: 'success', title: 'Policy created' });
      setPolicyDrawerOpen(false);
      await loadWorkspaceData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to create policy',
        description: err instanceof ApiClientError ? err.message : 'Validation failed.',
      });
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleTransition = async (
    action: 'plan' | 'assign' | 'start' | 'cancel',
    rec: ReplenishmentRecommendation,
  ) => {
    try {
      if (action === 'plan') await planReplenishmentRecommendation(rec.id);
      if (action === 'assign') await assignReplenishmentRecommendation(rec.id, {});
      if (action === 'start') await startReplenishmentRecommendation(rec.id);
      if (action === 'cancel') {
        await cancelReplenishmentRecommendation(rec.id, { reason: 'Cancelled by operator' });
      }
      pushToast({ tone: 'success', title: `Replenishment ${action}ed` });
      await loadWorkspaceData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Action failed',
        description: err instanceof ApiClientError ? err.message : 'Transition failed.',
      });
    }
  };

  const openExecuteDrawer = (rec: ReplenishmentRecommendation) => {
    setSelectedRec(rec);
    setExecQtyInput(String(rec.remainingQtyBase));
    setExecSourceInput(rec.suggestedSourceLocationId ?? '');
    setExecNotes('');
    if (!rec.suggestedSourceLocationId) {
      void listInventoryBalances({
        warehouseId: rec.warehouseId,
        clientId: rec.clientId,
        productId: rec.productId,
        page: 1,
        pageSize: 10,
      })
        .then((res) => {
          const best = (res.items ?? []).find(
            (b) => b.locationId !== rec.destinationLocationId && Number(b.availableQtyBase) > 0,
          );
          if (best) {
            setExecSourceInput((prev) => prev || best.locationId);
          }
        })
        .catch(() => undefined);
    }
  };

  const handleAutoPlanAllSuggested = async () => {
    const suggested = recommendations.filter((r) => r.status === 'suggested');
    if (suggested.length === 0) return;
    let planned = 0;
    for (const rec of suggested) {
      try {
        await planReplenishmentRecommendation(rec.id);
        planned += 1;
      } catch {
        // skip item if validation prevents planning
      }
    }
    pushToast({
      tone: 'success',
      title: `Planned ${planned} replenishment task(s)`,
      description: 'Ready for operator assignment and execution.',
    });
    await loadWorkspaceData();
  };

  const handleExecute = async () => {
    if (!selectedRec) return;
    setExecuting(true);
    try {
      const updated = await executeReplenishmentRecommendation(selectedRec.id, {
        sourceLocationId: execSourceInput.trim() || undefined,
        qtyBase: Number(execQtyInput) || undefined,
        notes: execNotes.trim() || undefined,
      });
      pushToast({
        tone: 'success',
        title:
          updated.status === 'partially_completed'
            ? 'Partial replenishment recorded'
            : 'Replenishment completed',
        description: `Moved ${updated.movedQtyBase} / ${updated.recommendedQtyBase} units.`,
      });
      setSelectedRec(null);
      await loadWorkspaceData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Execution failed',
        description: err instanceof ApiClientError ? err.message : 'Replenishment execution failed.',
      });
    } finally {
      setExecuting(false);
    }
  };

  const activeRecs = recommendations.filter(
    (r) => !['completed', 'cancelled', 'failed'].includes(r.status),
  );
  const historyRecs = recommendations.filter((r) =>
    ['completed', 'partially_completed', 'cancelled', 'failed'].includes(r.status),
  );

  const recColumns: ColumnDef<ReplenishmentRecommendation>[] = [
    {
      key: 'recommendationNumber',
      header: 'Recommendation',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900">
            {r.recommendationNumber}
          </div>
          <div className="text-xs text-slate-500">
            {r.sku ?? r.productId} · ABC {r.abcClass}
          </div>
        </div>
      ),
    },
    {
      key: 'locations',
      header: 'Source -> Forward Pick',
      render: (r) => (
        <div className="text-xs">
          <span className="font-mono text-slate-700">
            {r.actualSourceLocationCode ?? r.suggestedSourceLocationCode ?? 'Unassigned'}
          </span>
          <span className="mx-1 text-slate-400">→</span>
          <span className="font-mono font-medium text-slate-900">
            {r.destinationLocationCode ?? r.destinationLocationId}
          </span>
          {r.sourceDistanceM !== null && (
            <span className="ml-2 text-slate-500">({r.sourceDistanceM}m)</span>
          )}
        </div>
      ),
    },
    {
      key: 'quantities',
      header: 'Qty (Moved / Target)',
      render: (r) => (
        <div className="text-xs">
          <span className="font-semibold text-slate-900">
            {r.movedQtyBase} / {r.recommendedQtyBase}
          </span>
          <div className="text-slate-500">
            Pick Avail: {r.currentPickQtyBase} · Demand: {r.outstandingDemandQtyBase}
          </div>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (r) => <StatusBadge tone={PRIORITY_TONE[r.priority]}>{r.priority}</StatusBadge>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={STATUS_TONE[r.status]}>{r.status}</StatusBadge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex flex-wrap gap-1.5">
          {canManage && r.status === 'suggested' && (
            <Button size="sm" variant="secondary" onClick={() => void handleTransition('plan', r)}>
              Plan
            </Button>
          )}
          {canManage && (r.status === 'suggested' || r.status === 'planned') && (
            <Button size="sm" variant="secondary" onClick={() => void handleTransition('assign', r)}>
              Assign
            </Button>
          )}
          {canExecute &&
            ['planned', 'assigned', 'in_progress', 'partially_completed'].includes(r.status) && (
              <Button size="sm" onClick={() => openExecuteDrawer(r)}>
                Execute
              </Button>
            )}
          {canManage && !['completed', 'cancelled', 'failed'].includes(r.status) && (
            <Button size="sm" variant="ghost" onClick={() => void handleTransition('cancel', r)}>
              Cancel
            </Button>
          )}
        </div>
      ),
    },
  ];

  const policyColumns: ColumnDef<ReplenishmentPolicy>[] = [
    {
      key: 'sku',
      header: 'Product',
      render: (p) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900">{p.sku ?? p.productId}</div>
          <div className="text-xs text-slate-500">{p.productName}</div>
        </div>
      ),
    },
    {
      key: 'pickLocationCode',
      header: 'Forward-Pick Bin',
      render: (p) => <span className="font-mono text-xs">{p.pickLocationCode ?? p.pickLocationId}</span>,
    },
    {
      key: 'policyType',
      header: 'Policy Type',
      render: (p) => <StatusBadge tone="info">{p.policyType}</StatusBadge>,
    },
    {
      key: 'thresholds',
      header: 'Min / Max / Fixed',
      render: (p) => (
        <span className="text-xs text-slate-700">
          {p.minQtyBase} / {p.maxQtyBase}
          {p.fixedQtyBase !== null ? ` (Fixed: ${p.fixedQtyBase})` : ''}
        </span>
      ),
    },
    {
      key: 'isActive',
      header: 'State',
      render: (p) => (
        <StatusBadge tone={p.isActive ? 'success' : 'neutral'}>
          {p.isActive ? 'Active' : 'Inactive'}
        </StatusBadge>
      ),
    },
  ];

  return (
    <AppShell
      title="Intelligent Replenishment & Forward-Pick Optimization"
      subtitle="Monitor forward-pick stock health, evaluate min/max and wave-driven replenishment, and execute reserve-to-pick transfers."
      breadcrumbs={[{ label: 'Inbound & Inventory' }, { label: 'Replenishment' }]}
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
            <>
              <Button variant="secondary" onClick={() => setPolicyDrawerOpen(true)}>
                New Policy
              </Button>
              <Button onClick={() => void handleEvaluate()} disabled={evaluating}>
                {evaluating ? 'Evaluating…' : 'Evaluate Replenishment'}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        <Tabs
          activeId={activeTab}
          onChange={(k) => setActiveTab(k as ActiveTab)}
          items={[
            { id: 'overview', label: 'Overview' },
            { id: 'planning', label: `Planning & Policies (${policies.length})` },
            { id: 'execution', label: `Active Tasks (${activeRecs.length})` },
            { id: 'history', label: `History (${historyRecs.length})` },
          ]}
        />

        {loading && <LoadingState message="Loading replenishment workspace…" />}
        {error && (
          <ErrorState
            title="Unable to load replenishment workspace"
            description={error}
            actionLabel="Retry"
            onAction={() => void loadWorkspaceData()}
          />
        )}

        {!loading && !error && activeTab === 'overview' && summary && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-500">Suggested / Planned</div>
                <div className="mt-1 text-2xl font-semibold text-slate-900">
                  {summary.suggestedCount + summary.plannedCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-500">Active Execution</div>
                <div className="mt-1 text-2xl font-semibold text-amber-600">{summary.activeCount}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-500">Urgent / Emergency</div>
                <div className="mt-1 text-2xl font-semibold text-rose-600">
                  {summary.urgentOrEmergencyCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-500">Active Policies</div>
                <div className="mt-1 text-2xl font-semibold text-emerald-600">
                  {summary.activePolicyCount}
                </div>
              </div>
            </div>

            {activeRecs.length === 0 ? (
              <EmptyState
                title="No open replenishment recommendations"
                description="Run Evaluate Replenishment to scan forward-pick policies and wave demand."
              />
            ) : (
              <DataTable columns={recColumns} rows={activeRecs} getRowKey={(r) => r.id} />
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'planning' && (
          <div className="space-y-6">
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Wave Forward-Pick Readiness Check</h2>
              <div className="flex flex-wrap items-end gap-3">
                <FormField id="wave-readiness-id" label="Pick Wave">
                  <WaveLookup
                    id="wave-readiness-id"
                    warehouseId={selectedWarehouseId || undefined}
                    value={waveIdInput}
                    onChange={setWaveIdInput}
                    emptyOptionLabel="Select pick wave..."
                  />
                </FormField>
                <Button variant="secondary" onClick={() => void handleCheckWave()} disabled={checkingWave}>
                  {checkingWave ? 'Checking…' : 'Check Wave Readiness'}
                </Button>
              </div>
              {waveCheck && (
                <Alert
                  tone={waveCheck.readyForRelease ? 'success' : 'warning'}
                  title={
                    waveCheck.readyForRelease
                      ? `Wave ${waveCheck.waveNumber} is ready for release`
                      : `Wave ${waveCheck.waveNumber} has ${waveCheck.shortfalls.length} forward-pick shortfall(s)`
                  }
                >
                  {!waveCheck.readyForRelease && (
                    <ul className="mt-2 list-disc pl-5 text-xs space-y-1">
                      {waveCheck.shortfalls.map((s) => (
                        <li key={`${s.productId}-${s.locationId}`}>
                          {s.sku} at {s.locationCode}: required {s.requiredQtyBase}, available{' '}
                          {s.availablePickQtyBase}, shortfall {s.shortfallQtyBase}
                        </li>
                      ))}
                    </ul>
                  )}
                </Alert>
              )}
            </div>

            {policies.length === 0 ? (
              <EmptyState
                title="No replenishment policies configured"
                description="Create a forward-pick policy to enable automated min/max or demand-triggered replenishment."
              />
            ) : (
              <DataTable columns={policyColumns} rows={policies} getRowKey={(p) => p.id} />
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'execution' && (
          <div className="wk-stack-md">
            {canManage && recommendations.some((r) => r.status === 'suggested') ? (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button size="sm" variant="secondary" onClick={() => void handleAutoPlanAllSuggested()}>
                  Auto-Plan All Suggested ({recommendations.filter((r) => r.status === 'suggested').length})
                </Button>
              </div>
            ) : null}
            {activeRecs.length === 0 ? (
              <EmptyState
                title="No active replenishment tasks"
                description="All suggested or planned replenishment tasks have been completed or cancelled."
              />
            ) : (
              <DataTable columns={recColumns} rows={activeRecs} getRowKey={(r) => r.id} />
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'history' && (
          <div>
            {historyRecs.length === 0 ? (
              <EmptyState
                title="No replenishment history"
                description="Completed, partially completed, cancelled, and failed tasks appear here."
              />
            ) : (
              <DataTable columns={recColumns} rows={historyRecs} getRowKey={(r) => r.id} />
            )}
          </div>
        )}
      </div>

      <Drawer
        open={policyDrawerOpen}
        onClose={() => setPolicyDrawerOpen(false)}
        title="Create Replenishment Policy"
      >
        <div className="space-y-4">
          <FormField id="pol-client-id" label="Client">
            <ClientLookup
              id="pol-client-id"
              warehouseId={selectedWarehouseId || undefined}
              value={policyClientId}
              onChange={(val) => {
                setPolicyClientId(val);
                setPolicyProductId('');
              }}
            />
          </FormField>
          <FormField id="pol-product-id" label="Product / SKU">
            <ProductLookup
              id="pol-product-id"
              value={policyProductId}
              onChange={setPolicyProductId}
              clientId={policyClientId || undefined}
            />
          </FormField>
          <FormField id="pol-pick-loc-id" label="Forward-Pick Location">
            <LocationLookup
              id="pol-pick-loc-id"
              warehouseId={selectedWarehouseId}
              locationType="picking"
              value={policyPickLocationId}
              onChange={setPolicyPickLocationId}
            />
          </FormField>
          <FormField id="pol-type" label="Policy Type">
            <Select
              id="pol-type"
              value={policyType}
              onChange={(e) => setPolicyType(e.target.value as ReplenishmentPolicyType)}
              options={[
                { value: 'min_max', label: 'Min / Max' },
                { value: 'fixed_qty', label: 'Fixed Quantity' },
                { value: 'demand_triggered', label: 'Demand Triggered' },
                { value: 'wave_triggered', label: 'Wave Triggered' },
                { value: 'priority', label: 'Priority' },
                { value: 'emergency', label: 'Emergency' },
              ]}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="pol-min-qty" label="Min Qty (Base)">
              <Input id="pol-min-qty" type="number" value={policyMinQty} onChange={(e) => setPolicyMinQty(e.target.value)} />
            </FormField>
            <FormField id="pol-max-qty" label="Max Qty (Base)">
              <Input id="pol-max-qty" type="number" value={policyMaxQty} onChange={(e) => setPolicyMaxQty(e.target.value)} />
            </FormField>
          </div>
          <FormField id="pol-fixed-qty" label="Fixed Qty (Optional)">
            <Input
              id="pol-fixed-qty"
              type="number"
              value={policyFixedQty}
              onChange={(e) => setPolicyFixedQty(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPolicyDrawerOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleCreatePolicy()} disabled={savingPolicy}>
              {savingPolicy ? 'Saving…' : 'Create Policy'}
            </Button>
          </div>
        </div>
      </Drawer>

      <Drawer
        open={Boolean(selectedRec)}
        onClose={() => setSelectedRec(null)}
        title={`Execute ${selectedRec?.recommendationNumber ?? 'Replenishment'}`}
      >
        {selectedRec && (
          <div className="space-y-4">
            <Alert tone="info" title="Calculation Basis">
              <p className="text-xs">{selectedRec.explanation}</p>
            </Alert>
            <FormField id="exec-source-id" label="Source Location">
              <LocationLookup
                id="exec-source-id"
                warehouseId={selectedRec.warehouseId}
                value={execSourceInput}
                onChange={setExecSourceInput}
                emptyOptionLabel="Select reserve source bin..."
              />
            </FormField>
            <FormField
              id="exec-qty"
              label={`Quantity to Move (Remaining: ${selectedRec.remainingQtyBase})`}
            >
              <Input
                id="exec-qty"
                type="number"
                value={execQtyInput}
                onChange={(e) => setExecQtyInput(e.target.value)}
              />
            </FormField>
            <FormField id="exec-notes" label="Execution Notes">
              <Input id="exec-notes" value={execNotes} onChange={(e) => setExecNotes(e.target.value)} />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setSelectedRec(null)}>
                Cancel
              </Button>
              <Button onClick={() => void handleExecute()} disabled={executing}>
                {executing ? 'Executing…' : 'Confirm Replenishment'}
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </AppShell>
  );
}
