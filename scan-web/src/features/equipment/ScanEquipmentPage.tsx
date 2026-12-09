import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, StatusBadge, useToast } from '@ops/ui';
import { ScanInputBar } from '../../components/ScanInputBar.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import { apiFetch } from '../../services/apiClient.js';

interface EquipmentAsset {
  id: string;
  assetTag: string;
  name: string;
  equipmentType: string;
  status: string;
}

export function ScanEquipmentPage() {
  const { pushToast } = useToast();
  const [assets, setAssets] = useState<EquipmentAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAssets = useCallback(async (search?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: '1', pageSize: '30' });
      if (search?.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ items: EquipmentAsset[] }>(`/api/v1/equipment?${qs.toString()}`);
      setAssets(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load equipment assets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  async function submitInspection(assetId: string, passed: boolean) {
    try {
      setBusyId(assetId);
      await apiFetch(`/api/v1/equipment/${assetId}/inspections`, {
        method: 'POST',
        body: JSON.stringify({
          inspectionType: 'pre_shift',
          overallResult: passed ? 'pass' : 'fail',
          checklistResults: { brakes: passed, horn: passed, batteryOrFuel: passed, hydraulics: passed },
          notes: passed ? 'Mobile pre-shift inspection passed' : 'Mobile pre-shift inspection failed — flag maintenance',
        }),
      });
      pushToast({
        tone: passed ? 'success' : 'warning',
        title: passed ? 'Pre-Shift Passed' : 'Pre-Shift Failed',
      });
      await loadAssets();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Inspection Failed',
        description: err instanceof Error ? err.message : 'Unable to record inspection',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ScanShell title="Equipment Pre-Shift Scan" showBack backTo="/">
      <div className="space-y-4">
        <ScanInputBar
          id="scan-equip-tag"
          label="Scan Equipment Asset Tag"
          placeholder="EQ-... or forklift tag..."
          busy={loading}
          onScan={(code) => void loadAssets(code)}
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="space-y-3">
          {assets.map((a) => (
            <div key={a.id} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono font-semibold text-sm">{a.assetTag}</div>
                  <div className="text-xs text-slate-500">{a.name} · {a.equipmentType}</div>
                </div>
                <StatusBadge tone={a.status === 'available' ? 'success' : 'info'}>{a.status}</StatusBadge>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="primary" loading={busyId === a.id} onClick={() => void submitInspection(a.id, true)}>
                  Pass Pre-Shift
                </Button>
                <Button size="sm" variant="danger" loading={busyId === a.id} onClick={() => void submitInspection(a.id, false)}>
                  Fail / Flag Issue
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </ScanShell>
  );
}
