import { useCallback, useEffect, useState } from 'react';
import {
  WH01_WRITE_ROLES,
  type CompatibilityCheckResult,
  type EnvironmentalViolation,
  type LocationUtilization,
  type Warehouse,
  type WarehouseCapacityOverview,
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
  checkCompatibility,
  getWarehouseCapacityOverview,
  listEnvironmentalViolations,
  listLocationUtilization,
  recordEnvironmentalReading,
  updateViolationStatus,
} from '../../services/capacityClient.js';

const VIOL_TONE: Record<
  EnvironmentalViolation['status'],
  'danger' | 'warning' | 'info' | 'success' | 'neutral'
> = {
  open: 'danger',
  acknowledged: 'warning',
  investigating: 'info',
  resolved: 'success',
  closed: 'neutral',
};

export function CapacityEnvironmentalPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [overview, setOverview] = useState<WarehouseCapacityOverview | null>(null);
  const [locations, setLocations] = useState<LocationUtilization[]>([]);
  const [violations, setViolations] = useState<EnvironmentalViolation[]>([]);
  const [activeTab, setActiveTab] = useState<'utilization' | 'violations'>('utilization');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Reading drawer
  const [readingOpen, setReadingOpen] = useState(false);
  const [readingLocationId, setReadingLocationId] = useState('');
  const [readingTemp, setReadingTemp] = useState('');
  const [readingHumidity, setReadingHumidity] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Compatibility drawer
  const [compatOpen, setCompatOpen] = useState(false);
  const [compatLocId, setCompatLocId] = useState('');
  const [compatProdId, setCompatProdId] = useState('');
  const [compatQty, setCompatQty] = useState('1');
  const [compatResult, setCompatResult] = useState<CompatibilityCheckResult | null>(null);

  const roles = user?.roles ?? [];
  const canManage = WH01_WRITE_ROLES.some((r) => roles.includes(r));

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
      const [ov, locs, viols] = await Promise.all([
        getWarehouseCapacityOverview(selectedWarehouseId),
        listLocationUtilization(selectedWarehouseId),
        listEnvironmentalViolations(selectedWarehouseId),
      ]);
      setOverview(ov);
      setLocations(locs);
      setViolations(viols);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load capacity & environmental workspace.',
      );
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleRecordReading = async () => {
    if (!selectedWarehouseId || !readingLocationId) return;
    setSubmitting(true);
    try {
      const payload: Parameters<typeof recordEnvironmentalReading>[0] = {
        warehouseId: selectedWarehouseId,
        locationId: readingLocationId,
        sourceSystem: 'manual',
      };
      if (readingTemp.trim()) payload.recordedTempC = Number(readingTemp);
      if (readingHumidity.trim()) payload.recordedHumidityPct = Number(readingHumidity);

      const res = await recordEnvironmentalReading(payload);
      pushToast({
        title:
          res.violationsCreated.length > 0
            ? `Recorded reading (${res.violationsCreated.length} violation(s) detected)`
            : 'Recorded environmental reading (within thresholds)',
        tone: res.violationsCreated.length > 0 ? 'warning' : 'success',
      });
      setReadingOpen(false);
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to record reading',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompatCheck = async () => {
    if (!selectedWarehouseId || !compatLocId || !compatProdId.trim()) return;
    setSubmitting(true);
    try {
      const res = await checkCompatibility({
        warehouseId: selectedWarehouseId,
        locationId: compatLocId,
        productId: compatProdId.trim(),
        qtyBase: Number(compatQty) || 1,
      });
      setCompatResult(res);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Compatibility check failed',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransitionViolation = async (
    v: EnvironmentalViolation,
    status: EnvironmentalViolation['status'],
  ) => {
    try {
      await updateViolationStatus(v.id, {
        status,
        expectedVersion: v.version,
      });
      pushToast({ title: `Violation marked ${status}`, tone: 'info' });
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to update violation',
        tone: 'danger',
      });
    }
  };

  const utilColumns: ColumnDef<LocationUtilization>[] = [
    {
      key: 'location',
      header: 'Location / Zone',
      render: (r) => (
        <div>
          <div className="font-mono text-sm font-semibold">{r.locationCode}</div>
          <div className="text-xs text-slate-500">
            Zone {r.zoneCode} · {r.usableCapacityPct}% usable
          </div>
        </div>
      ),
    },
    {
      key: 'volume',
      header: 'Volume Utilization',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.volumeUtilizationPct !== null ? `${r.volumeUtilizationPct}%` : '—'} (
          {r.occupiedVolumeM3} / {r.usableMaxVolumeM3 ?? '∞'} m³)
        </span>
      ),
    },
    {
      key: 'weight',
      header: 'Weight Utilization',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.weightUtilizationPct !== null ? `${r.weightUtilizationPct}%` : '—'} (
          {r.occupiedWeightKg} / {r.maxWeightKg ?? '∞'} kg)
        </span>
      ),
    },
    {
      key: 'units',
      header: 'Units Utilization',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.unitUtilizationPct !== null ? `${r.unitUtilizationPct}%` : '—'} ({r.occupiedUnits} /{' '}
          {r.maxUnits ?? '∞'})
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          <StatusBadge tone={r.isOverCapacity ? 'danger' : 'success'}>
            {r.isOverCapacity ? 'Over Capacity' : 'Within Limits'}
          </StatusBadge>
          {r.hasIncompleteProductDimensions ? (
            <StatusBadge tone="warning">Missing SKU Dims</StatusBadge>
          ) : null}
        </div>
      ),
    },
  ];

  const violColumns: ColumnDef<EnvironmentalViolation>[] = [
    {
      key: 'target',
      header: 'Location / Zone',
      render: (r) => (
        <div className="text-xs">
          <div className="font-mono font-semibold">{r.locationCode ?? r.zoneCode ?? 'Area'}</div>
          <div className="text-slate-500">{r.violationType.replace('_', ' ')}</div>
        </div>
      ),
    },
    {
      key: 'reading',
      header: 'Measured vs Threshold',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.measuredValue} (limit {r.thresholdMin ?? '-'}..{r.thresholdMax ?? '-'})
        </span>
      ),
    },
    {
      key: 'affected',
      header: 'Affected Stock',
      render: (r) => (
        <span className="text-xs">
          {r.affectedSkuCount} SKU(s) · {r.affectedQtyBase} base qty
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={VIOL_TONE[r.status]}>{r.status}</StatusBadge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-2">
          {canManage && r.status === 'open' ? (
            <Button size="sm" onClick={() => void handleTransitionViolation(r, 'acknowledged')}>
              Acknowledge
            </Button>
          ) : null}
          {canManage && (r.status === 'acknowledged' || r.status === 'investigating') ? (
            <Button size="sm" onClick={() => void handleTransitionViolation(r, 'resolved')}>
              Resolve
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <AppShell
      title="Warehouse Capacity & Environmental Rules"
      subtitle="Monitor usable volume, weight, and unit utilization separately, evaluate product-location compatibility, and track environmental violations."
      breadcrumbs={[{ label: 'Warehouse Setup & Master' }, { label: 'Capacity & Environment' }]}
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
          <Button
            variant="secondary"
            onClick={() => {
              setCompatResult(null);
              setCompatOpen(true);
            }}
          >
            Compatibility Check
          </Button>
          {canManage ? (
            <Button onClick={() => setReadingOpen(true)}>Record Reading</Button>
          ) : null}
        </div>
      }
    >
      {error ? (
        <ErrorState
          title="Unable to load Capacity & Environmental workspace"
          description={error}
          actionLabel="Retry"
          onAction={() => void loadWorkspace()}
        />
      ) : loading ? (
        <LoadingState message="Calculating location utilization and environmental status..." />
      ) : (
        <div className="space-y-6">
          {overview ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Configured Locations</div>
                <div className="mt-1 text-2xl font-semibold">
                  {overview.configuredCapacityLocations} / {overview.totalLocations}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Volume Utilization</div>
                <div className="mt-1 text-2xl font-semibold">
                  {overview.avgVolumeUtilizationPct !== null
                    ? `${overview.avgVolumeUtilizationPct}%`
                    : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Weight Utilization</div>
                <div className="mt-1 text-2xl font-semibold">
                  {overview.avgWeightUtilizationPct !== null
                    ? `${overview.avgWeightUtilizationPct}%`
                    : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Over-Capacity Locations</div>
                <div className="mt-1 text-2xl font-semibold text-rose-700">
                  {overview.overCapacityLocations}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Open Env Violations</div>
                <div className="mt-1 text-2xl font-semibold text-amber-700">
                  {overview.openViolationsCount}
                </div>
              </div>
            </div>
          ) : null}

          <Tabs
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as 'utilization' | 'violations')}
            items={[
              { id: 'utilization', label: `Location Utilization (${locations.length})` },
              { id: 'violations', label: `Environmental Violations (${violations.length})` },
            ]}
          />

          {activeTab === 'utilization' ? (
            locations.length === 0 ? (
              <EmptyState
                title="No locations found"
                description="Configure locations in WH-01 to view capacity utilization."
              />
            ) : (
              <DataTable
                columns={utilColumns}
                rows={locations}
                getRowKey={(r) => r.locationId}
              />
            )
          ) : violations.length === 0 ? (
            <EmptyState
              title="No environmental violations"
              description="All recorded temperature and humidity readings are within configured thresholds."
            />
          ) : (
            <DataTable
              columns={violColumns}
              rows={violations}
              getRowKey={(r) => r.id}
            />
          )}
        </div>
      )}

      <Drawer
        open={readingOpen}
        onClose={() => setReadingOpen(false)}
        title="Record Environmental Reading"
      >
        <div className="space-y-4">
          <FormField id="env-loc" label="Location">
            <Select
              id="env-loc"
              value={readingLocationId}
              onChange={(e) => setReadingLocationId(e.target.value)}
              options={[
                { value: '', label: 'Select location' },
                ...locations.map((l) => ({ value: l.locationId, label: l.locationCode })),
              ]}
            />
          </FormField>
          <FormField id="env-temp" label="Recorded Temperature (°C)">
            <Input
              id="env-temp"
              type="number"
              value={readingTemp}
              onChange={(e) => setReadingTemp(e.target.value)}
            />
          </FormField>
          <FormField id="env-hum" label="Recorded Humidity (%)">
            <Input
              id="env-hum"
              type="number"
              value={readingHumidity}
              onChange={(e) => setReadingHumidity(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReadingOpen(false)}>
              Cancel
            </Button>
            <Button disabled={submitting} onClick={() => void handleRecordReading()}>
              {submitting ? 'Recording...' : 'Record Reading'}
            </Button>
          </div>
        </div>
      </Drawer>

      <Drawer
        open={compatOpen}
        onClose={() => setCompatOpen(false)}
        title="Product-Location Compatibility Check"
      >
        <div className="space-y-4">
          <FormField id="cmp-loc" label="Location">
            <Select
              id="cmp-loc"
              value={compatLocId}
              onChange={(e) => setCompatLocId(e.target.value)}
              options={[
                { value: '', label: 'Select location' },
                ...locations.map((l) => ({ value: l.locationId, label: l.locationCode })),
              ]}
            />
          </FormField>
          <FormField id="cmp-prod" label="Product ID (UUID)">
            <Input
              id="cmp-prod"
              value={compatProdId}
              onChange={(e) => setCompatProdId(e.target.value)}
            />
          </FormField>
          <FormField id="cmp-qty" label="Quantity (Base UOM)">
            <Input
              id="cmp-qty"
              type="number"
              min="1"
              value={compatQty}
              onChange={(e) => setCompatQty(e.target.value)}
            />
          </FormField>
          {compatResult ? (
            <Alert
              tone={compatResult.outcome === 'incompatible' ? 'danger' : 'info'}
              title={`Outcome: ${compatResult.outcome.replace(/_/g, ' ')}`}
            >
              {compatResult.reasons.length === 0 ? (
                <span>All capacity and environmental checks passed.</span>
              ) : (
                <ul className="list-disc pl-4 text-xs">
                  {compatResult.reasons.map((r, i) => (
                    <li key={i}>
                      <strong>{r.code}</strong>: {r.message}
                    </li>
                  ))}
                </ul>
              )}
            </Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCompatOpen(false)}>
              Close
            </Button>
            <Button disabled={submitting} onClick={() => void handleCompatCheck()}>
              {submitting ? 'Checking...' : 'Evaluate'}
            </Button>
          </div>
        </div>
      </Drawer>
    </AppShell>
  );
}
