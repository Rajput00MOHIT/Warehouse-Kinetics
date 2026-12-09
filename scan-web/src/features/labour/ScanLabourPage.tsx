import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, StatusBadge, useToast } from '@ops/ui';
import { ScanInputBar } from '../../components/ScanInputBar.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import { apiFetch } from '../../services/apiClient.js';

interface ShiftScheduleRow {
  id: string;
  shiftName: string;
  shiftDate: string;
  status: string;
  assignments?: Array<{
    id: string;
    userId: string;
    workerName?: string;
    attendanceStatus: string;
  }>;
}

export function ScanLabourPage() {
  const { pushToast } = useToast();
  const [schedules, setSchedules] = useState<ShiftScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const loadSchedules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: ShiftScheduleRow[] }>('/api/v1/labour/schedules?page=1&pageSize=15');
      setSchedules(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load shift schedules.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  async function handleClock(assignmentId: string, action: 'clock_in' | 'clock_out') {
    try {
      setBusyId(assignmentId);
      await apiFetch(`/api/v1/labour/assignments/${assignmentId}/clock`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      pushToast({ tone: 'success', title: action === 'clock_in' ? 'Clocked In' : 'Clocked Out' });
      await loadSchedules();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Clock Action Failed',
        description: err instanceof Error ? err.message : 'Unable to record attendance',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ScanShell title="Shift Clock-In / Clock-Out" showBack backTo="/">
      <div className="space-y-4">
        <ScanInputBar
          id="scan-labour-badge"
          label="Scan Worker Name / Badge"
          placeholder="Filter worker..."
          busy={loading}
          onScan={(code) => setSearchTerm(code.toLowerCase())}
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="space-y-3">
          {schedules.map((s) => (
            <div key={s.id} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-sm">{s.shiftName} ({s.shiftDate})</div>
                <StatusBadge tone="info">{s.status}</StatusBadge>
              </div>
              {(s.assignments ?? [])
                .filter((a) => !searchTerm || (a.workerName ?? '').toLowerCase().includes(searchTerm))
                .map((a) => (
                  <div key={a.id} className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <div>
                      <div className="text-sm font-medium">{a.workerName ?? a.userId.slice(0, 8)}</div>
                      <div className="text-xs text-slate-500">Status: {a.attendanceStatus}</div>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="primary" loading={busyId === a.id} onClick={() => void handleClock(a.id, 'clock_in')}>
                        Clock In
                      </Button>
                      <Button size="sm" variant="secondary" loading={busyId === a.id} onClick={() => void handleClock(a.id, 'clock_out')}>
                        Clock Out
                      </Button>
                    </div>
                  </div>
                ))}
            </div>
          ))}
        </div>
      </div>
    </ScanShell>
  );
}
