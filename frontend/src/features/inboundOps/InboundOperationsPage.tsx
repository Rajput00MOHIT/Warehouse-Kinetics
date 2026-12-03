import { useCallback, useEffect, useState } from 'react';
import {
  WH04_APPROVE_ROLES,
  WH04_RECEIVE_ROLES,
  type InboundContainer,
  type InboundOpsOverview,
  type InboundPallet,
  type InboundQcInspection,
  type QcInspectionType,
  type QcOutcome,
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
import { ProductLookup } from '../../components/EntityLookups.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listWarehouses } from '../../services/wh01Client.js';
import {
  closeInboundPallet,
  createInboundContainer,
  createInboundPallet,
  createQcInspection,
  decideQcInspection,
  getInboundOpsOverview,
  listInboundContainers,
  listInboundPallets,
  listQcInspections,
  reopenInboundPallet,
  updateInboundContainerStatus,
} from '../../services/inboundOpsClient.js';

export function InboundOperationsPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [overview, setOverview] = useState<InboundOpsOverview | null>(null);
  const [containers, setContainers] = useState<InboundContainer[]>([]);
  const [pallets, setPallets] = useState<InboundPallet[]>([]);
  const [qcList, setQcList] = useState<InboundQcInspection[]>([]);
  const [activeTab, setActiveTab] = useState<'containers' | 'pallets' | 'qc'>('containers');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create Container drawer
  const [containerOpen, setContainerOpen] = useState(false);
  const [containerNumber, setContainerNumber] = useState('');
  const [containerType, setContainerType] = useState('40ft');
  const [sealNumber, setSealNumber] = useState('');

  // Create Pallet drawer
  const [palletOpen, setPalletOpen] = useState(false);
  const [palletNumber, setPalletNumber] = useState('');
  const [ssccCode, setSsccCode] = useState('');

  // Create QC drawer
  const [qcOpen, setQcOpen] = useState(false);
  const [qcProductId, setQcProductId] = useState('');
  const [qcType, setQcType] = useState<QcInspectionType>('visual');
  const [qcOutcome, setQcOutcome] = useState<QcOutcome>('accepted');
  const [qcQty, setQcQty] = useState('10');

  const roles = user?.roles ?? [];
  const canReceive = WH04_RECEIVE_ROLES.some((r) => roles.includes(r));
  const canApprove = WH04_APPROVE_ROLES.some((r) => roles.includes(r));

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
      const [ov, cList, pList, qList] = await Promise.all([
        getInboundOpsOverview(selectedWarehouseId),
        listInboundContainers(selectedWarehouseId),
        listInboundPallets(selectedWarehouseId),
        listQcInspections(selectedWarehouseId),
      ]);
      setOverview(ov);
      setContainers(cList);
      setPallets(pList);
      setQcList(qList);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load inbound operations.',
      );
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleCreateContainer = async () => {
    if (!selectedWarehouseId || !containerNumber.trim()) return;
    setSubmitting(true);
    try {
      await createInboundContainer({
        warehouseId: selectedWarehouseId,
        containerNumber: containerNumber.trim(),
        containerType,
        sealNumber: sealNumber.trim() || undefined,
        unloadingPriority: 'normal',
        inboundOrderIds: [],
      });
      pushToast({ title: `Registered container ${containerNumber}`, tone: 'success' });
      setContainerOpen(false);
      setContainerNumber('');
      setSealNumber('');
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to register container',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePallet = async () => {
    if (!selectedWarehouseId || !palletNumber.trim()) return;
    setSubmitting(true);
    try {
      await createInboundPallet({
        warehouseId: selectedWarehouseId,
        palletNumber: palletNumber.trim(),
        ssccCode: ssccCode.trim() || undefined,
        isMixedSkuAllowed: true,
        palletCondition: 'good',
      });
      pushToast({ title: `Created pallet ${palletNumber}`, tone: 'success' });
      setPalletOpen(false);
      setPalletNumber('');
      setSsccCode('');
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to create pallet',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateQc = async () => {
    if (!selectedWarehouseId || !qcProductId.trim()) return;
    setSubmitting(true);
    try {
      const qty = Number(qcQty) || 0;
      await createQcInspection({
        warehouseId: selectedWarehouseId,
        productId: qcProductId.trim(),
        inspectionType: qcType,
        inspectedQtyBase: qty,
        acceptedQtyBase: qcOutcome === 'accepted' ? qty : 0,
        rejectedQtyBase: qcOutcome === 'rejected' ? qty : 0,
        quarantinedQtyBase: qcOutcome === 'quarantined' ? qty : 0,
        outcome: qcOutcome,
        evidenceUrls: [],
      });
      pushToast({ title: 'QC inspection recorded', tone: 'success' });
      setQcOpen(false);
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to record QC inspection',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const containerCols: ColumnDef<InboundContainer>[] = [
    {
      key: 'container',
      header: 'Container',
      render: (r) => (
        <div>
          <div className="font-mono text-sm font-semibold">{r.containerNumber}</div>
          <div className="text-xs text-slate-500">
            {r.containerType} · Seal: {r.sealNumber ?? '—'} {r.sealVerified ? '(Verified)' : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'dock',
      header: 'Dock / Priority',
      render: (r) => (
        <span className="text-xs">
          {r.dockLocationCode ?? 'Unassigned'} · {r.unloadingPriority.toUpperCase()}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone="info">{r.status.replace(/_/g, ' ')}</StatusBadge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-2">
          {canReceive && r.status === 'expected' ? (
            <Button
              size="sm"
              onClick={() =>
                void updateInboundContainerStatus(r.id, {
                  status: 'arrived',
                  expectedVersion: r.version,
                }).then(() => loadWorkspace())
              }
            >
              Mark Arrived
            </Button>
          ) : null}
          {canReceive &&
          ['arrived', 'gate_verified', 'dock_assigned', 'ready_for_unloading'].includes(r.status) ? (
            <Button
              size="sm"
              onClick={() =>
                void updateInboundContainerStatus(r.id, {
                  status: 'unloading_in_progress',
                  expectedVersion: r.version,
                }).then(() => loadWorkspace())
              }
            >
              Start Unload
            </Button>
          ) : null}
          {canReceive && r.status === 'unloading_in_progress' ? (
            <Button
              size="sm"
              onClick={() =>
                void updateInboundContainerStatus(r.id, {
                  status: 'unloaded',
                  expectedVersion: r.version,
                }).then(() => loadWorkspace())
              }
            >
              Complete Unload
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const palletCols: ColumnDef<InboundPallet>[] = [
    {
      key: 'pallet',
      header: 'Pallet / SSCC',
      render: (r) => (
        <div>
          <div className="font-mono text-sm font-semibold">{r.palletNumber}</div>
          <div className="text-xs text-slate-500">
            SSCC: {r.ssccCode ?? '—'} · {r.items.length} line(s)
          </div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Total Base Qty',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.items.reduce((sum, i) => sum + i.qtyBase, 0)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={r.status === 'closed' ? 'success' : 'info'}>
          {r.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-2">
          {canReceive && r.status === 'open' ? (
            <Button
              size="sm"
              onClick={() => void closeInboundPallet(r.id, r.version).then(() => loadWorkspace())}
            >
              Close Pallet
            </Button>
          ) : null}
          {canApprove && r.status === 'closed' ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void reopenInboundPallet(r.id, {
                  reason: 'Supervisor recount requested',
                  expectedVersion: r.version,
                }).then(() => loadWorkspace())
              }
            >
              Reopen
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const qcCols: ColumnDef<InboundQcInspection>[] = [
    {
      key: 'sku',
      header: 'SKU / Type',
      render: (r) => (
        <div>
          <div className="font-mono text-sm font-semibold">{r.skuCode ?? r.productId.slice(0, 8)}</div>
          <div className="text-xs text-slate-500 uppercase">{r.inspectionType.replace('_', ' ')}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Inspected / Accepted / Quarantined',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.inspectedQtyBase} / {r.acceptedQtyBase} / {r.quarantinedQtyBase + r.rejectedQtyBase}
        </span>
      ),
    },
    {
      key: 'outcome',
      header: 'Outcome',
      render: (r) => (
        <StatusBadge
          tone={r.outcome === 'accepted' ? 'success' : r.outcome === 'rejected' ? 'danger' : 'warning'}
        >
          {r.outcome.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'status',
      header: 'Approval',
      render: (r) => (
        <div className="flex items-center gap-2">
          <StatusBadge tone="info">{r.status}</StatusBadge>
          {canApprove && r.status === 'pending' ? (
            <Button
              size="sm"
              onClick={() =>
                void decideQcInspection(r.id, {
                  decision: 'approved',
                  expectedVersion: r.version,
                }).then(() => loadWorkspace())
              }
            >
              Approve
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <AppShell
      title="Inbound Unloading, Palletization & QC"
      subtitle="Manage container unloading lifecycles, dock LPN/SSCC palletization, and configurable inbound quality inspections."
      breadcrumbs={[{ label: 'Inbound & Putaway' }, { label: 'Container & Pallet QC' }]}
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
          {canReceive ? (
            <>
              <Button variant="secondary" onClick={() => setContainerOpen(true)}>
                Register Container
              </Button>
              <Button variant="secondary" onClick={() => setPalletOpen(true)}>
                New Pallet
              </Button>
              <Button onClick={() => setQcOpen(true)}>Record QC</Button>
            </>
          ) : null}
        </div>
      }
    >
      {error ? (
        <ErrorState
          title="Unable to load Inbound Operations"
          description={error}
          actionLabel="Retry"
          onAction={() => void loadWorkspace()}
        />
      ) : loading ? (
        <LoadingState message="Loading containers, pallets, and QC inspections..." />
      ) : (
        <div className="space-y-6">
          {overview ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Expected Containers</div>
                <div className="mt-1 text-2xl font-semibold">{overview.expectedContainers}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Active Unloading</div>
                <div className="mt-1 text-2xl font-semibold">{overview.activeUnloadingContainers}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Open Pallets</div>
                <div className="mt-1 text-2xl font-semibold">{overview.openPallets}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Closed / Staged Pallets</div>
                <div className="mt-1 text-2xl font-semibold">{overview.closedPallets}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Pending QC</div>
                <div className="mt-1 text-2xl font-semibold text-amber-700">
                  {overview.pendingQcInspections}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Rejected / Quarantined Qty</div>
                <div className="mt-1 text-2xl font-semibold text-rose-700">
                  {overview.quarantinedOrRejectedQtyBase}
                </div>
              </div>
            </div>
          ) : null}

          <Tabs
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as 'containers' | 'pallets' | 'qc')}
            items={[
              { id: 'containers', label: `Containers (${containers.length})` },
              { id: 'pallets', label: `Pallets (${pallets.length})` },
              { id: 'qc', label: `Quality Inspections (${qcList.length})` },
            ]}
          />

          {activeTab === 'containers' ? (
            containers.length === 0 ? (
              <EmptyState
                title="No inbound containers"
                description="Register an inbound container to track dock arrival, seal verification, and unloading."
              />
            ) : (
              <DataTable columns={containerCols} rows={containers} getRowKey={(r) => r.id} />
            )
          ) : activeTab === 'pallets' ? (
            pallets.length === 0 ? (
              <EmptyState
                title="No inbound pallets"
                description="Create a dock pallet (LPN/SSCC) to assign received SKUs prior to put-away."
              />
            ) : (
              <DataTable columns={palletCols} rows={pallets} getRowKey={(r) => r.id} />
            )
          ) : qcList.length === 0 ? (
            <EmptyState
              title="No QC inspections recorded"
              description="Record visual, packaging, temperature, or lot inspections for inbound receipts."
            />
          ) : (
            <DataTable columns={qcCols} rows={qcList} getRowKey={(r) => r.id} />
          )}
        </div>
      )}

      <Drawer
        open={containerOpen}
        onClose={() => setContainerOpen(false)}
        title="Register Inbound Container"
      >
        <div className="space-y-4">
          <FormField id="c-num" label="Container Number">
            <Input
              id="c-num"
              placeholder="e.g. MSCU1234567"
              value={containerNumber}
              onChange={(e) => setContainerNumber(e.target.value)}
            />
          </FormField>
          <FormField id="c-type" label="Container Type">
            <Input
              id="c-type"
              value={containerType}
              onChange={(e) => setContainerType(e.target.value)}
            />
          </FormField>
          <FormField id="c-seal" label="Seal Number (Optional)">
            <Input id="c-seal" value={sealNumber} onChange={(e) => setSealNumber(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setContainerOpen(false)}>
              Cancel
            </Button>
            <Button disabled={submitting} onClick={() => void handleCreateContainer()}>
              {submitting ? 'Saving...' : 'Register'}
            </Button>
          </div>
        </div>
      </Drawer>

      <Drawer open={palletOpen} onClose={() => setPalletOpen(false)} title="Create Inbound Pallet">
        <div className="space-y-4">
          <FormField id="p-num" label="Pallet Number">
            <Input
              id="p-num"
              placeholder="e.g. PLT-INB-001"
              value={palletNumber}
              onChange={(e) => setPalletNumber(e.target.value)}
            />
          </FormField>
          <FormField id="p-sscc" label="SSCC Code (Optional)">
            <Input id="p-sscc" value={ssccCode} onChange={(e) => setSsccCode(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPalletOpen(false)}>
              Cancel
            </Button>
            <Button disabled={submitting} onClick={() => void handleCreatePallet()}>
              {submitting ? 'Creating...' : 'Create Pallet'}
            </Button>
          </div>
        </div>
      </Drawer>

      <Drawer open={qcOpen} onClose={() => setQcOpen(false)} title="Record Inbound QC Inspection">
        <div className="space-y-4">
          <FormField id="q-prod" label="Product">
            <ProductLookup id="q-prod" value={qcProductId} onChange={setQcProductId} />
          </FormField>
          <FormField id="q-type" label="Inspection Type">
            <Select
              id="q-type"
              value={qcType}
              onChange={(e) => setQcType(e.target.value as QcInspectionType)}
              options={[
                { value: 'visual', label: 'Visual' },
                { value: 'packaging', label: 'Packaging' },
                { value: 'quantity', label: 'Quantity' },
                { value: 'temperature', label: 'Temperature' },
                { value: 'lot_batch', label: 'Lot / Batch' },
                { value: 'expiry', label: 'Expiry' },
              ]}
            />
          </FormField>
          <FormField id="q-out" label="Outcome">
            <Select
              id="q-out"
              value={qcOutcome}
              onChange={(e) => setQcOutcome(e.target.value as QcOutcome)}
              options={[
                { value: 'accepted', label: 'Accepted' },
                { value: 'accepted_with_warning', label: 'Accepted with Warning' },
                { value: 'partially_accepted', label: 'Partially Accepted' },
                { value: 'quarantined', label: 'Quarantined' },
                { value: 'rejected', label: 'Rejected' },
              ]}
            />
          </FormField>
          <FormField id="q-qty" label="Inspected Qty (Base)">
            <Input id="q-qty" type="number" value={qcQty} onChange={(e) => setQcQty(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setQcOpen(false)}>
              Cancel
            </Button>
            <Button disabled={submitting} onClick={() => void handleCreateQc()}>
              {submitting ? 'Saving...' : 'Submit QC'}
            </Button>
          </div>
        </div>
      </Drawer>
    </AppShell>
  );
}
