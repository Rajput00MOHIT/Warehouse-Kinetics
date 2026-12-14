import { useEffect, useState } from 'react';
import type { LocationUtilization, Warehouse } from '@ops/contracts';
import { Alert, FormField, Select, StatusBadge } from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ScanInputBar } from '../../components/ScanInputBar.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import { listCapacityLocations, listWarehouses } from '../../services/scanApi.js';

export function ScanLocationCheckPage() {
  const { user } = useAuth();
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState(user?.warehouseIds[0] ?? '');

  useEffect(() => {
    void listWarehouses().then((res) => {
      const list = res.items ?? [];
      setWarehouses(list);
      setWarehouseId((prev) => prev || user?.warehouseIds[0] || list[0]?.id || '');
    }).catch(() => undefined);
  }, [user]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [match, setMatch] = useState<LocationUtilization | null>(null);

  const runSearch = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!warehouseId.trim() || !code) {
      setError('Enter Warehouse UUID and scan or enter Location Code.');
      return;
    }
    setLoading(true);
    setError(null);
    setMatch(null);
    try {
      const locs = await listCapacityLocations(warehouseId.trim());
      const found = locs.find(
        (l) => l.locationCode.toUpperCase() === code.toUpperCase(),
      );
      if (!found) {
        setError(`Location "${code}" not found in warehouse.`);
      } else {
        setMatch(found);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Location capacity lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScanShell title="Location Capacity Check" showBack backTo="/">
      <div className="space-y-3">
        <FormField id="loc-wh" label="Warehouse">
          <Select
            id="loc-wh"
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            options={[
              { value: '', label: 'Select warehouse...' },
              ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
            ]}
          />
        </FormField>
        <ScanInputBar
          id="loc-code"
          label="Scan Location Barcode / Code"
          placeholder="e.g. A1-01-01"
          busy={loading}
          onScan={(code) => void runSearch(code)}
        />
      </div>

      {error ? (
        <Alert tone="danger" title="Lookup Error">
          {error}
        </Alert>
      ) : null}

      {match ? (
        <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-xs">
          <div className="flex items-center justify-between">
            <div className="font-mono text-sm font-bold">{match.locationCode}</div>
            <StatusBadge tone={match.isOverCapacity ? 'danger' : 'success'}>
              {match.isOverCapacity ? 'Over Capacity' : 'Within Limits'}
            </StatusBadge>
          </div>
          <div>
            Zone {match.zoneCode} · Enforcement: <strong>{match.capacityEnforcement}</strong> · Usable:{' '}
            {match.usableCapacityPct}%
          </div>
          <div className="grid grid-cols-3 gap-2 pt-2 font-mono">
            <div>
              <div className="text-slate-500">Volume</div>
              <div>{match.volumeUtilizationPct !== null ? `${match.volumeUtilizationPct}%` : '—'}</div>
            </div>
            <div>
              <div className="text-slate-500">Weight</div>
              <div>{match.weightUtilizationPct !== null ? `${match.weightUtilizationPct}%` : '—'}</div>
            </div>
            <div>
              <div className="text-slate-500">Units</div>
              <div>{match.unitUtilizationPct !== null ? `${match.unitUtilizationPct}%` : '—'}</div>
            </div>
          </div>
        </div>
      ) : null}
    </ScanShell>
  );
}
