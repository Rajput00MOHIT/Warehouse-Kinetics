import { useCallback, useEffect, useState } from 'react';
import {
  WH10_EXECUTE_ROLES,
  WH10_MANAGE_ROLES,
  type CartonizationPlan,
  type CartonType,
  type CompartmentStatus,
  type PutWall,
  type PutWallCompartment,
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
import { OrderLookup } from '../../components/EntityLookups.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listWarehouses } from '../../services/wh01Client.js';
import {
  assignToPutWall,
  createCartonType,
  createPutWall,
  decideCartonizationPlan,
  listCartonTypes,
  listPutWalls,
  recommendCartonization,
  releaseCompartmentToPack,
  scanIntoCompartment,
} from '../../services/consolidationClient.js';

const COMP_TONE: Record<
  CompartmentStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  available: 'neutral',
  assigned: 'info',
  consolidating: 'warning',
  consolidated: 'success',
  exception_hold: 'danger',
};

export function ConsolidationWorkspacePage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const roles = user?.roles ?? [];
  const canManage = WH10_MANAGE_ROLES.some((r) => roles.includes(r));
  const canExecute = WH10_EXECUTE_ROLES.some((r) => roles.includes(r));

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [activeTab, setActiveTab] = useState<'putwall' | 'cartonization'>('putwall');
  const [putWalls, setPutWalls] = useState<PutWall[]>([]);
  const [cartonTypes, setCartonTypes] = useState<CartonType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Put-Wall drawer
  const [wallDrawerOpen, setWallDrawerOpen] = useState(false);
  const [wallCode, setWallCode] = useState('PW-01');
  const [wallName, setWallName] = useState('Main Put-Wall');
  const [wallCount, setWallCount] = useState('12');

  // Assign Wave/Order drawer
  const [assignWall, setAssignWall] = useState<PutWall | null>(null);
  const [assignWaveId, setAssignWaveId] = useState('');
  const [assignOrderId, setAssignOrderId] = useState('');

  // Scan Compartment drawer
  const [scanComp, setScanComp] = useState<PutWallCompartment | null>(null);
  const [scanSku, setScanSku] = useState('');
  const [scanQty, setScanQty] = useState('1');

  // Cartonization state
  const [cartonDrawerOpen, setCartonDrawerOpen] = useState(false);
  const [cartonCode, setCartonCode] = useState('BOX-M');
  const [cartonName, setCartonName] = useState('Medium Box');
  const [cartonL, setCartonL] = useState('40');
  const [cartonW, setCartonW] = useState('30');
  const [cartonH, setCartonH] = useState('25');
  const [cartonMaxWeight, setCartonMaxWeight] = useState('20');
  const [orderIdForPlan, setOrderIdForPlan] = useState('');
  const [planResult, setPlanResult] = useState<CartonizationPlan | null>(null);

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
      const [wallsData, cartonsData] = await Promise.all([
        listPutWalls(selectedWarehouseId),
        listCartonTypes(selectedWarehouseId),
      ]);
      setPutWalls(wallsData ?? []);
      setCartonTypes(cartonsData ?? []);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load consolidation data.');
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId]);

  useEffect(() => {
    void loadWarehouses();
  }, [loadWarehouses]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreatePutWall = async () => {
    if (!selectedWarehouseId) return;
    try {
      await createPutWall({
        warehouseId: selectedWarehouseId,
        wallCode,
        name: wallName,
        totalCompartments: Number(wallCount) || 12,
      });
      pushToast({ tone: 'success', title: 'Put-wall created' });
      setWallDrawerOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Create failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to create put-wall.',
      });
    }
  };

  const handleAssignSubmit = async () => {
    if (!assignWall) return;
    try {
      await assignToPutWall(assignWall.id, {
        waveId: assignWaveId.trim() || undefined,
        orderId: assignOrderId.trim() || undefined,
      });
      pushToast({ tone: 'success', title: 'Assigned to put-wall compartments' });
      setAssignWall(null);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Assignment failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to assign.',
      });
    }
  };

  const handleScanSubmit = async () => {
    if (!scanComp || !scanSku.trim()) return;
    try {
      const updated = await scanIntoCompartment(scanComp.id, {
        skuOrBarcode: scanSku.trim(),
        qtyBase: Number(scanQty) || 1,
      });
      setScanComp(updated);
      setScanSku('');
      pushToast({ tone: 'success', title: `Scanned into ${updated.compartmentCode}` });
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Scan rejected',
        description: err instanceof ApiClientError ? err.message : 'Invalid scan.',
      });
    }
  };

  const handleReleaseToPack = async (comp: PutWallCompartment) => {
    try {
      const res = await releaseCompartmentToPack(comp.id);
      pushToast({
        tone: 'success',
        title: 'Released to WH-10 Packing',
        description: `Pack task ${res.packTaskId} ready.`,
      });
      setScanComp(null);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Release failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to release.',
      });
    }
  };

  const handleCreateCarton = async () => {
    if (!selectedWarehouseId) return;
    try {
      await createCartonType({
        warehouseId: selectedWarehouseId,
        cartonCode,
        name: cartonName,
        internalLengthCm: Number(cartonL),
        internalWidthCm: Number(cartonW),
        internalHeightCm: Number(cartonH),
        maxWeightKg: Number(cartonMaxWeight),
        tareWeightKg: 0.2,
        bufferPercent: 5,
      });
      pushToast({ tone: 'success', title: 'Carton type created' });
      setCartonDrawerOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to create carton',
        description: err instanceof ApiClientError ? err.message : 'Error creating carton.',
      });
    }
  };

  const handleRecommend = async () => {
    if (!selectedWarehouseId || !orderIdForPlan.trim()) return;
    try {
      const plan = await recommendCartonization({
        warehouseId: selectedWarehouseId,
        orderId: orderIdForPlan.trim(),
      });
      setPlanResult(plan);
      pushToast({
        tone: plan.status === 'failed' ? 'warning' : 'success',
        title: `Plan ${plan.planNumber}: ${plan.status}`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Cartonization failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to compute carton fit.',
      });
    }
  };

  const handleAcceptPlan = async () => {
    if (!planResult) return;
    try {
      const updated = await decideCartonizationPlan(planResult.id, { decision: 'accepted' });
      setPlanResult(updated);
      pushToast({ tone: 'success', title: 'Cartonization plan accepted' });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Decision failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to save decision.',
      });
    }
  };

  const cartonColumns: ColumnDef<CartonType>[] = [
    {
      key: 'cartonCode',
      header: 'Carton Code',
      render: (c) => <span className="font-mono text-xs font-semibold">{c.cartonCode}</span>,
    },
    { key: 'name', header: 'Name', render: (c) => <span className="text-xs">{c.name}</span> },
    {
      key: 'dims',
      header: 'Internal L × W × H (cm)',
      render: (c) => (
        <span className="font-mono text-xs">
          {c.internalLengthCm} × {c.internalWidthCm} × {c.internalHeightCm}
        </span>
      ),
    },
    {
      key: 'weight',
      header: 'Max Weight / Buffer',
      render: (c) => (
        <span className="text-xs">
          {c.maxWeightKg} kg · {c.bufferPercent}% buffer
        </span>
      ),
    },
  ];

  return (
    <AppShell
      title="Put-Wall Consolidation & 3D Cartonization"
      subtitle="Consolidate multi-order picks into put-wall compartments, release to WH-10 packing, and compute 3D geometric carton fit."
      breadcrumbs={[{ label: 'Outbound & Fulfillment' }, { label: 'Put-Wall & Cartonization' }]}
      headerActions={
        <div className="flex items-center gap-3">
          <div className="w-56">
            <Select
              aria-label="Warehouse"
              value={selectedWarehouseId}
              onChange={(e) => setSelectedWarehouseId(e.target.value)}
              options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))}
            />
          </div>
          {canManage && activeTab === 'putwall' && (
            <Button onClick={() => setWallDrawerOpen(true)}>New Put-Wall</Button>
          )}
          {canManage && activeTab === 'cartonization' && (
            <Button onClick={() => setCartonDrawerOpen(true)}>New Carton Type</Button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        <Tabs
          activeId={activeTab}
          onChange={(k) => setActiveTab(k as 'putwall' | 'cartonization')}
          items={[
            { id: 'putwall', label: `Put-Wall Consolidation (${putWalls.length})` },
            { id: 'cartonization', label: `3D Cartonization (${cartonTypes.length} cartons)` },
          ]}
        />

        {loading && <LoadingState message="Loading put-wall and cartonization workspace…" />}
        {error && (
          <ErrorState
            title="Unable to load consolidation workspace"
            description={error}
            actionLabel="Retry"
            onAction={() => void loadData()}
          />
        )}

        {!loading && !error && activeTab === 'putwall' && (
          <div className="space-y-6">
            {putWalls.length === 0 ? (
              <EmptyState
                title="No put-walls configured"
                description="Create a put-wall to begin assigning wave/batch orders to compartments."
              />
            ) : (
              putWalls.map((wall) => (
                <div key={wall.id} className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        {wall.wallCode} — {wall.name}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {wall.totalCompartments} compartments
                      </p>
                    </div>
                    {canManage && (
                      <Button size="sm" variant="secondary" onClick={() => setAssignWall(wall)}>
                        Assign Wave / Order
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6">
                    {(wall.compartments ?? []).map((comp) => (
                      <button
                        key={comp.id}
                        type="button"
                        onClick={() => setScanComp(comp)}
                        className="rounded border border-slate-200 p-3 text-left hover:border-indigo-400 hover:bg-slate-50"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-semibold">
                            {comp.compartmentCode}
                          </span>
                          <StatusBadge tone={COMP_TONE[comp.status]}>{comp.status}</StatusBadge>
                        </div>
                        <div className="mt-1.5 text-[11px] text-slate-600 truncate">
                          {comp.currentOrderNumber ?? 'Empty'}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {!loading && !error && activeTab === 'cartonization' && (
          <div className="space-y-6">
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Compute 3D Volumetric Cartonization Plan
              </h2>
              <div className="flex flex-wrap items-end gap-3">
                <FormField id="ctn-order-id" label="Outbound Order">
                  <OrderLookup
                    id="ctn-order-id"
                    ariaLabel="Outbound Order"
                    value={orderIdForPlan}
                    onChange={setOrderIdForPlan}
                    warehouseId={selectedWarehouseId || undefined}
                    emptyOptionLabel="Select outbound order..."
                    searchPlaceholder="Search order # or reference..."
                  />
                </FormField>
                <Button onClick={() => void handleRecommend()}>Recommend Cartons</Button>
              </div>
              {planResult && (
                <div className="mt-3 space-y-3 rounded border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold">
                      {planResult.planNumber} · Status: {planResult.status} · Cartons:{' '}
                      {planResult.recommendedCartonsCount} · Total Weight: {planResult.totalWeightKg} kg
                    </div>
                    {planResult.status === 'recommended' && (
                      <Button size="sm" onClick={() => void handleAcceptPlan()}>
                        Accept Plan
                      </Button>
                    )}
                  </div>
                  {planResult.missingDimensionSkus.length > 0 && (
                    <Alert tone="warning" title="Missing SKU Dimensions">
                      Missing dimensions/weight for: {planResult.missingDimensionSkus.join(', ')}
                    </Alert>
                  )}
                  {planResult.cartons.map((c, idx) => (
                    <div key={`${c.cartonCode}-${idx}`} className="rounded bg-white p-2 border border-slate-200">
                      <span className="font-mono font-semibold">{c.cartonCode}</span> ({c.cartonName}) —
                      Items: {c.itemCount} · Utilization: {c.volumetricUtilizationPct}% · Weight:{' '}
                      {c.totalWeightWithTareKg}/{c.maxWeightKg} kg
                    </div>
                  ))}
                  {planResult.rejectionReasons.length > 0 && (
                    <div className="text-slate-600">
                      <span className="font-semibold">Rejected Cartons:</span>{' '}
                      {planResult.rejectionReasons.map((r) => `${r.cartonCode}: ${r.reason}`).join(' | ')}
                    </div>
                  )}
                </div>
              )}
            </div>
            <DataTable columns={cartonColumns} rows={cartonTypes} getRowKey={(c) => c.id} />
          </div>
        )}
      </div>

      <Drawer open={wallDrawerOpen} onClose={() => setWallDrawerOpen(false)} title="New Put-Wall">
        <div className="space-y-4">
          <FormField id="pw-code" label="Wall Code">
            <Input id="pw-code" value={wallCode} onChange={(e) => setWallCode(e.target.value)} />
          </FormField>
          <FormField id="pw-name" label="Name">
            <Input id="pw-name" value={wallName} onChange={(e) => setWallName(e.target.value)} />
          </FormField>
          <FormField id="pw-count" label="Compartments">
            <Input id="pw-count" type="number" value={wallCount} onChange={(e) => setWallCount(e.target.value)} />
          </FormField>
          <Button onClick={() => void handleCreatePutWall()}>Create Put-Wall</Button>
        </div>
      </Drawer>

      <Drawer
        open={Boolean(assignWall)}
        onClose={() => setAssignWall(null)}
        title={`Assign to ${assignWall?.wallCode ?? ''}`}
      >
        <div className="space-y-4">
          <FormField id="assign-wave" label="Wave ID (Optional)">
            <Input id="assign-wave" value={assignWaveId} onChange={(e) => setAssignWaveId(e.target.value)} />
          </FormField>
          <FormField id="assign-order" label="Order ID (Optional)">
            <Input id="assign-order" value={assignOrderId} onChange={(e) => setAssignOrderId(e.target.value)} />
          </FormField>
          <Button onClick={() => void handleAssignSubmit()}>Assign Compartments</Button>
        </div>
      </Drawer>

      <Drawer
        open={Boolean(scanComp)}
        onClose={() => setScanComp(null)}
        title={`Compartment ${scanComp?.compartmentCode ?? ''}`}
      >
        {scanComp && (
          <div className="space-y-4 text-xs">
            <div>
              Status: <StatusBadge tone={COMP_TONE[scanComp.status]}>{scanComp.status}</StatusBadge> ·
              Barcode: <span className="font-mono">{scanComp.barcodeValue}</span>
            </div>
            {(scanComp.items ?? []).map((item) => (
              <div key={item.id} className="rounded border border-slate-200 p-2">
                <div className="font-mono font-semibold">{item.skuCode ?? item.productId}</div>
                <div>
                  Placed: {item.placedQtyBase} / {item.expectedQtyBase} ({item.status})
                </div>
              </div>
            ))}
            {canExecute && ['assigned', 'consolidating'].includes(scanComp.status) && (
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <FormField id="scan-sku" label="Scan SKU or Barcode">
                  <Input id="scan-sku" value={scanSku} onChange={(e) => setScanSku(e.target.value)} />
                </FormField>
                <FormField id="scan-qty" label="Quantity">
                  <Input id="scan-qty" type="number" value={scanQty} onChange={(e) => setScanQty(e.target.value)} />
                </FormField>
                <Button onClick={() => void handleScanSubmit()}>Confirm Scan</Button>
              </div>
            )}
            {canExecute && ['consolidated', 'consolidating'].includes(scanComp.status) && (
              <Button variant="secondary" onClick={() => void handleReleaseToPack(scanComp)}>
                Release to WH-10 Packing
              </Button>
            )}
          </div>
        )}
      </Drawer>

      <Drawer open={cartonDrawerOpen} onClose={() => setCartonDrawerOpen(false)} title="New Carton Type">
        <div className="space-y-3">
          <FormField id="ct-code" label="Carton Code">
            <Input id="ct-code" value={cartonCode} onChange={(e) => setCartonCode(e.target.value)} />
          </FormField>
          <FormField id="ct-name" label="Name">
            <Input id="ct-name" value={cartonName} onChange={(e) => setCartonName(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-3 gap-2">
            <FormField id="ct-l" label="L (cm)">
              <Input id="ct-l" type="number" value={cartonL} onChange={(e) => setCartonL(e.target.value)} />
            </FormField>
            <FormField id="ct-w" label="W (cm)">
              <Input id="ct-w" type="number" value={cartonW} onChange={(e) => setCartonW(e.target.value)} />
            </FormField>
            <FormField id="ct-h" label="H (cm)">
              <Input id="ct-h" type="number" value={cartonH} onChange={(e) => setCartonH(e.target.value)} />
            </FormField>
          </div>
          <FormField id="ct-max-w" label="Max Weight (kg)">
            <Input id="ct-max-w" type="number" value={cartonMaxWeight} onChange={(e) => setCartonMaxWeight(e.target.value)} />
          </FormField>
          <Button onClick={() => void handleCreateCarton()}>Create Carton Type</Button>
        </div>
      </Drawer>
    </AppShell>
  );
}
