import { useCallback, useEffect, useState } from 'react';
import {
  WH07_EXECUTE_ROLES,
  WH07_MANAGE_ROLES,
  type PaginationMeta,
  type SlottingAbcClass,
  type SlottingAnalysisRun,
  type SlottingReasonCode,
  type SlottingRecommendation,
  type SlottingRecommendationStatus,
  type SlottingSummary,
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
  Pagination,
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
  approveSlottingRecommendation,
  executeSlottingRecommendation,
  getSlottingSummary,
  listSlottingRecommendations,
  listSlottingRuns,
  rejectSlottingRecommendation,
  runSlottingAnalysis,
} from '../../services/slottingClient.js';

const STATUS_TONE: Record<
  SlottingRecommendationStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  draft: 'neutral',
  approved: 'info',
  rejected: 'danger',
  executed: 'success',
  failed: 'danger',
  stale: 'warning',
};

function makeExecKey(id: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${id.slice(0, 8)}-${crypto.randomUUID()}`;
  }
  return `${id.slice(0, 8)}-${Date.now()}`;
}

export function SlottingWorkspacePage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const roles = user?.roles ?? [];
  const canManage = WH07_MANAGE_ROLES.some((r) => roles.includes(r));
  const canExecute = WH07_EXECUTE_ROLES.some((r) => roles.includes(r));

  const [activeTab, setActiveTab] = useState<'recommendations' | 'runs'>('recommendations');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [abcFilter, setAbcFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [summary, setSummary] = useState<SlottingSummary | null>(null);
  const [recs, setRecs] = useState<SlottingRecommendation[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [runs, setRuns] = useState<SlottingAnalysisRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const [selectedRec, setSelectedRec] = useState<SlottingRecommendation | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [actionPending, setActionPending] = useState(false);

  const loadWarehouses = useCallback(async () => {
    try {
      const res = await listWarehouses({ page: 1, pageSize: 100 });
      setWarehouses(res.items);
    } catch {
      setWarehouses([]);
    }
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sum, recRes, runRes] = await Promise.all([
        getSlottingSummary(warehouseFilter || undefined),
        listSlottingRecommendations({
          page,
          pageSize: 20,
          ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
          ...(statusFilter ? { status: statusFilter as SlottingRecommendationStatus } : {}),
          ...(reasonFilter ? { reasonCode: reasonFilter as SlottingReasonCode } : {}),
          ...(abcFilter ? { abcClass: abcFilter as SlottingAbcClass } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        }),
        listSlottingRuns(warehouseFilter || undefined),
      ]);
      setSummary(sum);
      setRecs(recRes.items);
      setPagination(recRes.pagination);
      setRuns(runRes);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load slotting data');
    } finally {
      setLoading(false);
    }
  }, [warehouseFilter, page, statusFilter, reasonFilter, abcFilter, search]);

  useEffect(() => {
    void loadWarehouses();
  }, [loadWarehouses]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRunAnalysis = async () => {
    const targetWh = warehouseFilter || warehouses[0]?.id;
    if (!targetWh) {
      pushToast({ tone: 'danger', title: 'Select a warehouse to analyze' });
      return;
    }
    setAnalyzing(true);
    try {
      const res = await runSlottingAnalysis(targetWh);
      pushToast({
        tone: 'success',
        title: `Slotting analysis complete (${res.recommendations.length} recommendation${res.recommendations.length === 1 ? '' : 's'})`,
      });
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Slotting analysis failed',
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleApprove = async (rec: SlottingRecommendation) => {
    setActionPending(true);
    try {
      const updated = await approveSlottingRecommendation(rec.id, {
        ...(reviewNotes.trim() ? { notes: reviewNotes.trim() } : {}),
        version: rec.version,
      });
      pushToast({ tone: 'success', title: `Approved ${updated.recommendationNumber}` });
      setSelectedRec(updated);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Approval failed',
      });
    } finally {
      setActionPending(false);
    }
  };

  const handleReject = async (rec: SlottingRecommendation) => {
    setActionPending(true);
    try {
      const updated = await rejectSlottingRecommendation(rec.id, {
        ...(reviewNotes.trim() ? { notes: reviewNotes.trim() } : {}),
        version: rec.version,
      });
      pushToast({ tone: 'success', title: `Rejected ${updated.recommendationNumber}` });
      setSelectedRec(updated);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Rejection failed',
      });
    } finally {
      setActionPending(false);
    }
  };

  const handleExecute = async (rec: SlottingRecommendation) => {
    setActionPending(true);
    try {
      const updated = await executeSlottingRecommendation(rec.id, {
        idempotencyKey: makeExecKey(rec.id),
        version: rec.version,
      });
      pushToast({
        tone: 'success',
        title: `Executed relocation ${updated.recommendationNumber} via WH-07`,
      });
      setSelectedRec(updated);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Execution failed',
      });
      await loadData();
    } finally {
      setActionPending(false);
    }
  };

  const recColumns: ColumnDef<SlottingRecommendation>[] = [
    {
      key: 'num',
      header: 'Recommendation',
      render: (r) => (
        <button
          type="button"
          className="font-medium text-blue-600 hover:underline"
          onClick={() => {
            setSelectedRec(r);
            setReviewNotes(r.reviewNotes ?? '');
          }}
        >
          {r.recommendationNumber}
        </button>
      ),
    },
    {
      key: 'sku',
      header: 'SKU / Product',
      render: (r) => (
        <div>
          <div className="font-medium">{r.skuCode}</div>
          <div className="text-xs text-slate-500">{r.productName}</div>
        </div>
      ),
    },
    {
      key: 'move',
      header: 'From -> To Bin',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.fromLocationCode} → {r.toLocationCode} ({r.recommendedQtyBase})
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason / ABC',
      render: (r) => (
        <div>
          <div className="text-xs font-medium">{r.reasonCode.replace(/_/g, ' ')}</div>
          <div className="text-xs text-slate-500">
            Class {r.abcClass} • {r.pickCount30d} picks/30d
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={STATUS_TONE[r.status]}>{r.status}</StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setSelectedRec(r);
              setReviewNotes(r.reviewNotes ?? '');
            }}
          >
            Review
          </Button>
          {canExecute && r.status === 'approved' && (
            <Button
              size="sm"
              variant="primary"
              disabled={actionPending}
              onClick={() => void handleExecute(r)}
            >
              Execute
            </Button>
          )}
        </div>
      ),
    },
  ];

  const runColumns: ColumnDef<SlottingAnalysisRun>[] = [
    { key: 'num', header: 'Run #', render: (r) => <span className="font-mono">{r.runNumber}</span> },
    { key: 'wh', header: 'Warehouse', render: (r) => r.warehouseCode ?? r.warehouseId },
    { key: 'skus', header: 'SKUs / Locs', render: (r) => `${r.skusAnalyzed} SKUs / ${r.locationsAnalyzed} locs` },
    { key: 'recs', header: 'Recommendations', render: (r) => r.recommendationsGenerated },
    {
      key: 'breakdown',
      header: 'Findings',
      render: (r) => (
        <span className="text-xs text-slate-600">
          Zone: {r.incompatibleCount} • Cap: {r.overCapacityCount} • Vel: {r.velocityMismatchCount}
        </span>
      ),
    },
    { key: 'at', header: 'Run At', render: (r) => new Date(r.createdAt).toLocaleString() },
  ];

  return (
    <AppShell
      title="Dynamic Slotting & Re-slotting"
      subtitle="Analyze SKU velocity, location compatibility, and capacity to approve and execute authoritative WH-07 bin relocations."
      breadcrumbs={[{ label: 'Inbound & Inventory' }, { label: 'Dynamic Slotting' }]}
      headerActions={
        canManage ? (
          <Button
            variant="primary"
            disabled={analyzing}
            onClick={() => void handleRunAnalysis()}
          >
            {analyzing ? 'Analyzing...' : 'Run Slotting Analysis'}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {summary && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Active Recommendations</div>
              <div className="mt-1 text-xl font-semibold">{summary.totalActiveRecommendations}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Draft Review</div>
              <div className="mt-1 text-xl font-semibold">{summary.draftCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Approved Ready</div>
              <div className="mt-1 text-xl font-semibold text-blue-600">{summary.approvedCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Executed Relocations</div>
              <div className="mt-1 text-xl font-semibold text-emerald-600">{summary.executedCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Stale / Failed</div>
              <div className="mt-1 text-xl font-semibold text-amber-600">{summary.staleOrFailedCount}</div>
            </div>
          </div>
        )}

        <Tabs
          activeId={activeTab}
          onChange={(id) => setActiveTab(id as 'recommendations' | 'runs')}
          items={[
            { id: 'recommendations', label: 'Recommendations' },
            { id: 'runs', label: `Analysis Runs (${runs.length})` },
          ]}
        />

        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4">
          <div className="w-48">
            <FormField id="slot-wh" label="Warehouse">
              <Select
                id="slot-wh"
                value={warehouseFilter}
                onChange={(e) => {
                  setWarehouseFilter(e.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All Warehouses' },
                  ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
                ]}
              />
            </FormField>
          </div>
          {activeTab === 'recommendations' && (
            <>
              <div className="w-36">
                <FormField id="slot-status" label="Status">
                  <Select
                    id="slot-status"
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setPage(1);
                    }}
                    options={[
                      { value: '', label: 'All' },
                      { value: 'draft', label: 'Draft' },
                      { value: 'approved', label: 'Approved' },
                      { value: 'executed', label: 'Executed' },
                      { value: 'rejected', label: 'Rejected' },
                      { value: 'stale', label: 'Stale' },
                      { value: 'failed', label: 'Failed' },
                    ]}
                  />
                </FormField>
              </div>
              <div className="w-44">
                <FormField id="slot-reason" label="Reason">
                  <Select
                    id="slot-reason"
                    value={reasonFilter}
                    onChange={(e) => {
                      setReasonFilter(e.target.value);
                      setPage(1);
                    }}
                    options={[
                      { value: '', label: 'All Reasons' },
                      { value: 'zone_mismatch', label: 'Zone Mismatch' },
                      { value: 'over_capacity', label: 'Over Capacity' },
                      { value: 'velocity_mismatch', label: 'Velocity Mismatch' },
                    ]}
                  />
                </FormField>
              </div>
              <div className="w-32">
                <FormField id="slot-abc" label="ABC Class">
                  <Select
                    id="slot-abc"
                    value={abcFilter}
                    onChange={(e) => {
                      setAbcFilter(e.target.value);
                      setPage(1);
                    }}
                    options={[
                      { value: '', label: 'All' },
                      { value: 'A', label: 'Class A' },
                      { value: 'B', label: 'Class B' },
                      { value: 'C', label: 'Class C' },
                    ]}
                  />
                </FormField>
              </div>
              <div className="w-48">
                <FormField id="slot-search" label="Search SKU / Bin">
                  <Input
                    id="slot-search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="SKU or Location..."
                  />
                </FormField>
              </div>
            </>
          )}
        </div>

        {loading ? (
          <LoadingState message="Loading slotting analysis..." />
        ) : error ? (
          <ErrorState
            title="Failed to load slotting workspace"
            description={error}
            actionLabel="Retry"
            onAction={() => void loadData()}
          />
        ) : activeTab === 'recommendations' ? (
          recs.length === 0 ? (
            <EmptyState
              title="No slotting recommendations"
              description="Run a warehouse slotting analysis to identify zone mismatches, over-capacity bins, or fast-mover relocations."
            />
          ) : (
            <>
              <DataTable columns={recColumns} rows={recs} getRowKey={(r) => r.id} />
              {pagination && (
                <Pagination
                  page={pagination.page}
                  totalPages={pagination.totalPages}
                  totalItems={pagination.totalItems}
                  onPageChange={setPage}
                />
              )}
            </>
          )
        ) : runs.length === 0 ? (
          <EmptyState
            title="No analysis runs yet"
            description="Click Run Slotting Analysis to evaluate your warehouse."
          />
        ) : (
          <DataTable columns={runColumns} rows={runs} getRowKey={(r) => r.id} />
        )}
      </div>

      <Drawer
        open={Boolean(selectedRec)}
        onClose={() => setSelectedRec(null)}
        title={`Recommendation ${selectedRec?.recommendationNumber ?? ''}`}
      >
        {selectedRec && (
          <div className="space-y-4 text-sm">
            <div className="rounded border border-slate-200 bg-slate-50 p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{selectedRec.skuCode} — {selectedRec.productName}</span>
                <StatusBadge tone={STATUS_TONE[selectedRec.status]}>{selectedRec.status}</StatusBadge>
              </div>
              <div>
                Current Bin: <span className="font-mono font-medium">{selectedRec.fromLocationCode}</span> → Proposed Bin:{' '}
                <span className="font-mono font-medium">{selectedRec.toLocationCode}</span>
              </div>
              <div>Quantity: <strong>{selectedRec.recommendedQtyBase}</strong> ({selectedRec.stockState})</div>
              <div>ABC Class: <strong>{selectedRec.abcClass}</strong> ({selectedRec.pickCount30d} picks in 30d)</div>
              {selectedRec.currentDistanceM != null && selectedRec.proposedDistanceM != null && (
                <div>
                  Round-Trip Travel: <strong>{selectedRec.currentDistanceM} m</strong> →{' '}
                  <strong>{selectedRec.proposedDistanceM} m</strong>
                  {selectedRec.distanceReductionM != null && (
                    <span className="ml-1 text-emerald-700">
                      ({selectedRec.distanceReductionM >= 0 ? `-${selectedRec.distanceReductionM}` : `+${Math.abs(selectedRec.distanceReductionM)}`} m)
                    </span>
                  )}
                </div>
              )}
            </div>

            <div>
              <div className="text-xs font-semibold uppercase text-slate-500">Analysis Explanation</div>
              <p className="mt-1 text-slate-700">{selectedRec.explanation}</p>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase text-slate-500">Expected Operational Benefit</div>
              <p className="mt-1 text-slate-700">{selectedRec.expectedBenefit}</p>
            </div>

            {selectedRec.failureReason && (
              <Alert tone="warning" title="Stale / Execution Notice">
                {selectedRec.failureReason}
              </Alert>
            )}

            {selectedRec.movementExecutionId && (
              <Alert tone="success" title="WH-07 Relocation Executed">
                WH-07 Execution ID: <span className="font-mono">{selectedRec.movementExecutionId}</span>
              </Alert>
            )}

            {(selectedRec.status === 'draft' || selectedRec.status === 'approved') && (
              <FormField id="slot-rev-notes" label="Review Notes">
                <Input
                  id="slot-rev-notes"
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Optional supervisor review notes..."
                />
              </FormField>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              {canManage && selectedRec.status === 'draft' && (
                <>
                  <Button
                    variant="danger"
                    disabled={actionPending}
                    onClick={() => void handleReject(selectedRec)}
                  >
                    Reject
                  </Button>
                  <Button
                    variant="primary"
                    disabled={actionPending}
                    onClick={() => void handleApprove(selectedRec)}
                  >
                    Approve
                  </Button>
                </>
              )}
              {canExecute && selectedRec.status === 'approved' && (
                <Button
                  variant="primary"
                  disabled={actionPending}
                  onClick={() => void handleExecute(selectedRec)}
                >
                  Execute Relocation
                </Button>
              )}
              <Button variant="secondary" onClick={() => setSelectedRec(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </AppShell>
  );
}
