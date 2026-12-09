import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, StatusBadge, useToast } from '@ops/ui';
import { ScanInputBar } from '../../components/ScanInputBar.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import { apiFetch } from '../../services/apiClient.js';

interface GatePassRow {
  id: string;
  passNumber: string;
  vehicleNumber: string;
  driverName: string;
  direction: 'inbound' | 'outbound';
  status: string;
  dockName?: string | null;
}

export function ScanGatePage() {
  const { pushToast } = useToast();
  const [passes, setPasses] = useState<GatePassRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');

  const loadPasses = useCallback(async (search?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: '1', pageSize: '30' });
      if (search?.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ items: GatePassRow[] }>(`/api/v1/gate/passes?${qs.toString()}`);
      setPasses(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load gate passes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPasses();
  }, [loadPasses]);

  async function runAction(passId: string, action: 'check-in' | 'dock-arrived' | 'check-out') {
    try {
      setBusyId(passId);
      await apiFetch(`/api/v1/gate/passes/${passId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      pushToast({ tone: 'success', title: `Gate pass ${action.replace('-', ' ')} recorded` });
      await loadPasses(filterText);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Gate Action Failed',
        description: err instanceof Error ? err.message : 'Unable to update gate pass',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ScanShell title="Gate & Yard Check-In" showBack backTo="/">
      <div className="space-y-4">
        <ScanInputBar
          id="scan-gate-input"
          label="Scan Gate Pass # or Vehicle Plate"
          placeholder="GP-... or vehicle number..."
          busy={loading}
          onScan={(code) => {
            setFilterText(code);
            void loadPasses(code);
          }}
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="space-y-3">
          {passes.map((p) => (
            <div key={p.id} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono font-semibold text-sm">{p.passNumber}</div>
                  <div className="text-xs text-slate-500">
                    {p.vehicleNumber} · {p.driverName} · {p.direction}
                  </div>
                </div>
                <StatusBadge tone="info">{p.status}</StatusBadge>
              </div>
              <div className="flex flex-wrap gap-2">
                {p.status === 'pre_registered' ? (
                  <Button size="sm" variant="primary" loading={busyId === p.id} onClick={() => void runAction(p.id, 'check-in')}>
                    Check In
                  </Button>
                ) : null}
                {p.status === 'dock_assigned' ? (
                  <Button size="sm" variant="primary" loading={busyId === p.id} onClick={() => void runAction(p.id, 'dock-arrived')}>
                    Dock Arrived
                  </Button>
                ) : null}
                {['checked_in', 'at_dock', 'work_completed'].includes(p.status) ? (
                  <Button size="sm" variant="secondary" loading={busyId === p.id} onClick={() => void runAction(p.id, 'check-out')}>
                    Check Out
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </ScanShell>
  );
}
