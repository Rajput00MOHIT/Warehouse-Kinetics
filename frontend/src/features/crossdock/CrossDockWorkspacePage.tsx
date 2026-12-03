import { useCallback, useEffect, useState } from 'react';
import {
  WH07_EXECUTE_ROLES,
  type CrossDockMode,
  type CrossDockPlan,
  type CrossDockStatus,
  type CrossDockSummary,
  type Location,
  type Warehouse,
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
import { listLocations, listWarehouses } from '../../services/wh01Client.js';
import { listInboundOrders } from '../../services/wh04Client.js';
import {
  cancelCrossDockPlan,
  confirmCrossDockPlan,
  getCrossDockSummary,
  listCrossDockPlans,
  runCrossDockMatch,
  stageCrossDockPlan,
} from '../../services/crossdockClient.js';

const STATUS_TONE: Record<
  CrossDockStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  proposed_match: 'info',
  confirmed: 'warning',
  staged: 'info',
  partially_fulfilled: 'warning',
  ready_for_dispatch: 'success',
  completed: 'success',
  cancelled: 'neutral',
  exception_hold: 'danger',
};

const ELIGIBILITY_TONE: Record<
  CrossDockPlan['eligibilityStatus'],
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  eligible: 'success',
  partially_eligible: 'warning',
  ineligible: 'danger',
};

export function CrossDockWorkspacePage() {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [locations, setLocations] = useState<Location[]>([]);
  const [inboundOrders, setInboundOrders] = useState<
    Array<{ id: string; orderNumber?: string; asnNumber?: string; status: string }>
  >([]);
  const [summary, setSummary] = useState<CrossDockSummary | null>(null);
  const [plans, setPlans] = useState<CrossDockPlan[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | CrossDockMode>('all');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Match drawer state
  const [matchOpen, setMatchOpen] = useState(false);
  const [matchMode, setMatchMode] = useState<CrossDockMode>('opportunistic');
  const [matchInboundOrderId, setMatchInboundOrderId] = useState('');
  const [matchReceiptId, setMatchReceiptId] = useState('');
  const [matchStagingLocationId, setMatchStagingLocationId] = useState('');
  const [matchIneligibleReasons, setMatchIneligibleReasons] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Stage drawer state
  const [stageTarget, setStageTarget] = useState<CrossDockPlan | null>(null);
  const [stageLocationId, setStageLocationId] = useState('');
  const [stageQtyBase, setStageQtyBase] = useState('');

  // Cancel drawer state
  const [cancelTarget, setCancelTarget] = useState<CrossDockPlan | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const roles = user?.roles ?? [];
  const canExecute = WH07_EXECUTE_ROLES.some((role) => roles.includes(role));

  useEffect(() => {
    let active = true;
    listWarehouses({ page: 1, pageSize: 100 })
      .then((res) => {
        if (!active) return;
        setWarehouses(res.items);
        const firstWarehouse = res.items[0];
        if (firstWarehouse && !selectedWarehouseId) {
          setSelectedWarehouseId(firstWarehouse.id);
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
      const filters: { status?: CrossDockStatus; mode?: CrossDockMode } = {};
      if (activeTab !== 'all') filters.mode = activeTab;
      if (statusFilter) filters.status = statusFilter as CrossDockStatus;

      const [summaryRes, plansRes, locRes, inbRes] = await Promise.all([
        getCrossDockSummary(selectedWarehouseId),
        listCrossDockPlans(selectedWarehouseId, filters),
        listLocations(selectedWarehouseId, { page: 1, pageSize: 100 }),
        listInboundOrders({ warehouseId: selectedWarehouseId, page: 1, pageSize: 100 }).catch(() => ({
          items: [] as Array<{ id: string; orderNumber?: string; asnNumber?: string; status: string }>,
        })),
      ]);
      setSummary(summaryRes);
      setPlans(plansRes);
      setLocations(locRes.items);
      setInboundOrders(inbRes.items);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load cross-docking workspace.',
      );
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId, activeTab, statusFilter]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleRunMatch = async () => {
    if (!selectedWarehouseId) return;
    setSubmitting(true);
    setMatchIneligibleReasons([]);
    try {
      const payload: Parameters<typeof runCrossDockMatch>[0] = {
        warehouseId: selectedWarehouseId,
        mode: matchMode,
      };
      if (matchInboundOrderId.trim()) payload.inboundOrderId = matchInboundOrderId.trim();
      if (matchReceiptId.trim()) payload.receiptId = matchReceiptId.trim();
      if (matchStagingLocationId) payload.stagingLocationId = matchStagingLocationId;

      const res = await runCrossDockMatch(payload);
      setMatchIneligibleReasons(res.ineligibleReasons);
      pushToast({
        title: `Matched ${res.createdCount} cross-dock plan(s)`,
        tone: res.createdCount > 0 ? 'success' : 'info',
      });
      await loadWorkspace();
      if (res.ineligibleReasons.length === 0) {
        setMatchOpen(false);
      }
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Cross-dock matching failed',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async (plan: CrossDockPlan) => {
    setSubmitting(true);
    try {
      await confirmCrossDockPlan(plan.id, plan.version);
      pushToast({
        title: `Confirmed ${plan.planNumber}`,
        tone: 'success',
      });
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to confirm plan',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage = async () => {
    if (!stageTarget) return;
    setSubmitting(true);
    try {
      const parsedQty = stageQtyBase.trim() ? Number(stageQtyBase) : undefined;
      const payload: Parameters<typeof stageCrossDockPlan>[1] = {
        expectedVersion: stageTarget.version,
        idempotencyKey: `ui-stage-${stageTarget.id}-v${stageTarget.version}-${Date.now()}`,
      };
      if (stageLocationId) payload.stagingLocationId = stageLocationId;
      if (parsedQty !== undefined && Number.isFinite(parsedQty)) payload.qtyBase = parsedQty;

      await stageCrossDockPlan(stageTarget.id, payload);
      pushToast({
        title: `Staged & allocated ${stageTarget.planNumber}`,
        tone: 'success',
      });
      setStageTarget(null);
      setStageLocationId('');
      setStageQtyBase('');
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to stage cross-dock plan',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget || !cancelReason.trim()) return;
    setSubmitting(true);
    try {
      await cancelCrossDockPlan(cancelTarget.id, {
        reason: cancelReason.trim(),
      });
      pushToast({
        title: `Cancelled ${cancelTarget.planNumber}`,
        tone: 'info',
      });
      setCancelTarget(null);
      setCancelReason('');
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to cancel cross-dock plan',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const columns: ColumnDef<CrossDockPlan>[] = [
    {
      key: 'planNumber',
      header: 'Plan',
      render: (row) => (
        <div>
          <div className="font-mono text-sm font-semibold">{row.planNumber}</div>
          <div className="text-xs text-slate-500 uppercase">{row.mode}</div>
        </div>
      ),
    },
    {
      key: 'sku',
      header: 'SKU / Product',
      render: (row) => (
        <div>
          <div className="font-medium">{row.skuCode ?? row.productId.slice(0, 8)}</div>
          <div className="text-xs text-slate-500">{row.productName ?? 'Product'}</div>
        </div>
      ),
    },
    {
      key: 'flow',
      header: 'Inbound -> Outbound',
      render: (row) => (
        <div className="text-xs">
          <div>In: {row.inboundNumber ?? row.inboundOrderId.slice(0, 8)}</div>
          <div>Out: {row.outboundOrderNumber ?? row.outboundOrderId.slice(0, 8)}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Qty (Staged / Planned)',
      render: (row) => (
        <span className="font-mono text-sm">
          {row.stagedQtyBase} / {row.plannedQtyBase}
        </span>
      ),
    },
    {
      key: 'eligibility',
      header: 'Eligibility',
      render: (row) => (
        <div className="space-y-1">
          <StatusBadge tone={ELIGIBILITY_TONE[row.eligibilityStatus]}>
            {row.eligibilityStatus.replace('_', ' ')}
          </StatusBadge>
          <div className="max-w-xs truncate text-xs text-slate-500" title={row.explanation}>
            {row.explanation}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={STATUS_TONE[row.status]}>
          {row.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => {
        const isTerminal = row.status === 'completed' || row.status === 'cancelled';
        return (
          <div className="flex flex-wrap gap-2">
            {canExecute && row.status === 'proposed_match' ? (
              <Button size="sm" onClick={() => void handleConfirm(row)}>
                Confirm
              </Button>
            ) : null}
            {canExecute &&
            ['confirmed', 'staged', 'partially_fulfilled'].includes(row.status) ? (
              <Button
                size="sm"
                onClick={() => {
                  setStageTarget(row);
                  setStageLocationId(row.stagingLocationId ?? '');
                  setStageQtyBase(String(Math.max(0, row.plannedQtyBase - row.stagedQtyBase)));
                }}
              >
                Stage & Allocate
              </Button>
            ) : null}
            {canExecute && !isTerminal ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setCancelTarget(row);
                  setCancelReason('');
                }}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  const stagingLocations = locations.filter(
    (loc) =>
      loc.status === 'active' &&
      ['staging', 'dock', 'dispatch'].includes(loc.locationType),
  );
  const locationOptions = [
    { value: '', label: 'Select staging / dock location' },
    ...(stagingLocations.length > 0 ? stagingLocations : locations).map((loc) => ({
      value: loc.id,
      label: `${loc.locationCode} (${loc.locationType})`,
    })),
  ];

  return (
    <AppShell
      title="Cross-Docking"
      subtitle="Opportunistic & planned inbound-to-outbound direct flow bypasses putaway via WH-07 staging and WH-08 allocation."
      breadcrumbs={[{ label: 'Outbound & Fulfillment' }, { label: 'Cross-Docking' }]}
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
          {canExecute ? (
            <Button
              onClick={() => {
                setMatchIneligibleReasons([]);
                setMatchOpen(true);
              }}
            >
              Run Cross-Dock Match
            </Button>
          ) : null}
        </div>
      }
    >
      {error ? (
        <ErrorState
          title="Unable to load Cross-Docking workspace"
          description={error}
          actionLabel="Retry"
          onAction={() => void loadWorkspace()}
        />
      ) : loading ? (
        <LoadingState message="Loading cross-dock plans and summary..." />
      ) : (
        <div className="space-y-6">
          {summary ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Proposed</div>
                <div className="mt-1 text-2xl font-semibold">{summary.proposedCount}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Confirmed</div>
                <div className="mt-1 text-2xl font-semibold">{summary.confirmedCount}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Ready for Dispatch</div>
                <div className="mt-1 text-2xl font-semibold text-emerald-700">
                  {summary.readyForDispatchCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Completed</div>
                <div className="mt-1 text-2xl font-semibold">{summary.completedCount}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Exceptions</div>
                <div className="mt-1 text-2xl font-semibold text-rose-700">
                  {summary.exceptionCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Staged / Planned Qty</div>
                <div className="mt-1 text-2xl font-semibold">
                  {summary.totalStagedQtyBase} / {summary.totalPlannedQtyBase}
                </div>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-4">
            <Tabs
              activeId={activeTab}
              onChange={(id) => setActiveTab(id as 'all' | CrossDockMode)}
              items={[
                { id: 'all', label: 'All Plans' },
                { id: 'planned', label: 'Planned' },
                { id: 'opportunistic', label: 'Opportunistic' },
              ]}
            />
            <div className="w-56">
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'proposed_match', label: 'Proposed Match' },
                  { value: 'confirmed', label: 'Confirmed' },
                  { value: 'staged', label: 'Staged' },
                  { value: 'partially_fulfilled', label: 'Partially Fulfilled' },
                  { value: 'ready_for_dispatch', label: 'Ready for Dispatch' },
                  { value: 'completed', label: 'Completed' },
                  { value: 'cancelled', label: 'Cancelled' },
                  { value: 'exception_hold', label: 'Exception Hold' },
                ]}
              />
            </div>
          </div>

          {plans.length === 0 ? (
            <EmptyState
              title="No cross-dock plans found"
              description="Run Planned or Opportunistic matching to link eligible inbound supply to open outbound orders."
            />
          ) : (
            <DataTable
              columns={columns}
              rows={plans}
              getRowKey={(row) => row.id}
            />
          )}
        </div>
      )}

      <Drawer
        open={matchOpen}
        onClose={() => setMatchOpen(false)}
        title="Run Cross-Dock Matching"
      >
        <div className="space-y-4">
          <FormField id="match-mode" label="Matching Mode">
            <Select
              id="match-mode"
              value={matchMode}
              onChange={(e) => setMatchMode(e.target.value as CrossDockMode)}
              options={[
                { value: 'opportunistic', label: 'Opportunistic (Completed Receipts)' },
                { value: 'planned', label: 'Planned (Expected Inbound)' },
              ]}
            />
          </FormField>

          {matchMode === 'planned' ? (
            <FormField id="match-inbound-id" label="Inbound Order (Optional)">
              <Select
                id="match-inbound-id"
                value={matchInboundOrderId}
                onChange={(e) => setMatchInboundOrderId(e.target.value)}
                options={[
                  { value: '', label: 'All eligible inbound orders' },
                  ...inboundOrders.map((o) => ({
                    value: o.id,
                    label: `${o.orderNumber ?? o.asnNumber ?? o.id.slice(0, 8)} (${o.status})`,
                  })),
                ]}
              />
            </FormField>
          ) : (
            <FormField id="match-receipt-id" label="Receipt ID (Optional)">
              <Input
                id="match-receipt-id"
                placeholder="UUID of specific receipt"
                value={matchReceiptId}
                onChange={(e) => setMatchReceiptId(e.target.value)}
              />
            </FormField>
          )}

          <FormField id="match-staging-loc" label="Default Staging Location (Optional)">
            <Select
              id="match-staging-loc"
              value={matchStagingLocationId}
              onChange={(e) => setMatchStagingLocationId(e.target.value)}
              options={locationOptions}
            />
          </FormField>

          {matchIneligibleReasons.length > 0 ? (
            <Alert tone="warning" title="Ineligible Candidates Explained">
              <ul className="list-disc pl-4 text-xs">
                {matchIneligibleReasons.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            </Alert>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setMatchOpen(false)}>
              Close
            </Button>
            <Button disabled={submitting} onClick={() => void handleRunMatch()}>
              {submitting ? 'Matching...' : 'Run Match'}
            </Button>
          </div>
        </div>
      </Drawer>

      <Drawer
        open={Boolean(stageTarget)}
        onClose={() => setStageTarget(null)}
        title={`Stage & Allocate ${stageTarget?.planNumber ?? ''}`}
      >
        <div className="space-y-4">
          <FormField id="stage-location" label="Target Staging / Dock Location">
            <Select
              id="stage-location"
              value={stageLocationId}
              onChange={(e) => setStageLocationId(e.target.value)}
              options={locationOptions}
            />
          </FormField>
          <FormField id="stage-qty" label="Quantity (Base UOM)">
            <Input
              id="stage-qty"
              type="number"
              min="1"
              value={stageQtyBase}
              onChange={(e) => setStageQtyBase(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setStageTarget(null)}>
              Cancel
            </Button>
            <Button disabled={submitting} onClick={() => void handleStage()}>
              {submitting ? 'Staging...' : 'Stage & Allocate'}
            </Button>
          </div>
        </div>
      </Drawer>

      <Drawer
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Cancel ${cancelTarget?.planNumber ?? ''}`}
      >
        <div className="space-y-4">
          <FormField id="cancel-reason" label="Cancellation Reason">
            <Input
              id="cancel-reason"
              placeholder="e.g., Outbound order reprioritized for standard putaway"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCancelTarget(null)}>
              Back
            </Button>
            <Button
              disabled={submitting || !cancelReason.trim()}
              onClick={() => void handleCancel()}
            >
              {submitting ? 'Cancelling...' : 'Confirm Cancel'}
            </Button>
          </div>
        </div>
      </Drawer>
    </AppShell>
  );
}
