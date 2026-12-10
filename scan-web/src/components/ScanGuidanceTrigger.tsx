import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, AlertCircle, Compass, Lightbulb, X } from 'lucide-react';
import type { OperationalGuidanceResponse } from '@ops/contracts';
import { Alert, Button, IconButton, StatusBadge } from '@ops/ui';
import { apiFetch } from '../services/apiClient.js';

const MODULE_LABELS: Record<string, string> = {
  USERS: 'Team & Access',
  'WH-01': 'Warehouse Setup',
  'WH-02': 'Clients',
  'WH-03': 'Products',
  'WH-04': 'Receiving',
  'WH-05': 'Putaway',
  'WH-06': 'Inventory',
  'WH-08': 'Outbound',
  'WH-09': 'Picking',
  'WH-10': 'Packing',
  'WH-11': 'Dispatch',
  'WH-12': 'Returns',
  'WH-13': 'Billing',
  'WH-15': 'Integrations',
  GATE: 'Gate',
  DAMAGE: 'Damage',
  REPLENISH: 'Replenish',
  CROSSDOCK: 'Cross-Dock',
  WAVE: 'Waves',
  VAS: 'VAS',
  RTV: 'RTV',
  ENV: 'Cold Chain',
  EQUIP: 'Equipment',
  LABOUR: 'Shifts',
};

function formatToken(raw: string): string {
  return raw
    .split('_')
    .filter(Boolean)
    .map((s) => s[0]!.toUpperCase() + s.slice(1))
    .join(' ');
}

function mapDeepLinkToScanRoute(deepLink: string): string | null {
  if (deepLink.startsWith('/inbound')) return '/receiving';
  if (deepLink.startsWith('/putaway') || deepLink.startsWith('/cross-dock')) return '/putaway';
  if (deepLink.startsWith('/replenishment') || deepLink.startsWith('/movements')) return '/movements';
  if (deepLink.startsWith('/picking') || deepLink.startsWith('/waves')) return '/picking';
  if (deepLink.startsWith('/packing')) return '/packing';
  if (deepLink.startsWith('/dispatch')) return '/dispatch';
  if (deepLink.startsWith('/returns')) return '/returns';
  if (deepLink.startsWith('/inventory/cycle-counts')) return '/cycle-counts';
  if (deepLink.startsWith('/gate')) return '/gate';
  if (deepLink.startsWith('/damage')) return '/damage';
  if (deepLink.startsWith('/equipment')) return '/equipment';
  if (deepLink.startsWith('/labour')) return '/labour';
  return null;
}

export function ScanGuidanceTrigger({ warehouseId }: { warehouseId?: string | undefined }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<OperationalGuidanceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedStreamKey, setSelectedStreamKey] = useState<string>('all');

  const loadGuidance = useCallback(async () => {
    setLoading(true);
    try {
      const qs = warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : '';
      const res = await apiFetch<OperationalGuidanceResponse>(`/api/v1/guidance/current${qs}`);
      setData(res);
    } catch {
      // Non-blocking on handheld
    } finally {
      setLoading(false);
    }
  }, [warehouseId]);

  useEffect(() => {
    void loadGuidance();
  }, [loadGuidance]);

  useEffect(() => {
    const onRefresh = () => {
      void loadGuidance();
    };
    window.addEventListener('wk:guidance-refresh', onRefresh);
    return () => window.removeEventListener('wk:guidance-refresh', onRefresh);
  }, [loadGuidance]);

  const count = data?.unresolvedCount ?? 0;
  const workstreams = data?.workstreams ?? [];
  const activeStream =
    selectedStreamKey === 'all'
      ? null
      : workstreams.find((w) => w.key === selectedStreamKey) ?? null;
  const primary = activeStream ? activeStream.items[0] ?? data?.primaryAction ?? null : data?.primaryAction ?? null;
  const scanTarget = primary ? mapDeepLinkToScanRoute(primary.deepLink) : null;
  const nextInitiable = (data?.nextInitiableActions ?? [])
    .map((a) => ({ ...a, scanPath: mapDeepLinkToScanRoute(a.deepLink) }))
    .filter((a) => Boolean(a.scanPath));

  const summary = data?.intelligenceSummary;
  const healthColor =
    summary && summary.healthScore >= 80
      ? '#16a34a'
      : summary && summary.healthScore >= 50
        ? '#d97706'
        : '#dc2626';
  const isDanger = primary?.category === 'BLOCKED' || primary?.category === 'OVERDUE';

  return (
    <div className="wk-scan-guidance-wrap">
      <IconButton
        label="Operational Guidance"
        size="md"
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (next) void loadGuidance();
            return next;
          });
        }}
        style={{ minWidth: 44, minHeight: 44 }}
      >
        <Lightbulb size={18} />
      </IconButton>
      {count > 0 ? (
        <span className="wk-scan-guidance-badge">{count > 99 ? '99+' : count}</span>
      ) : null}

      {open ? (
        <div role="dialog" aria-label="Mobile Operational Guidance" className="wk-scan-guidance-popover">
          <div className="wk-scan-guidance-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Compass size={16} color="#2563eb" />
              <strong style={{ fontSize: 14, color: '#0f172a' }}>Operational Guidance</strong>
              <StatusBadge tone={count > 0 ? 'info' : 'success'}>
                {count > 0 ? `${count} active` : 'Clear'}
              </StatusBadge>
            </div>
            <IconButton label="Close guidance" size="sm" onClick={() => setOpen(false)}>
              <X size={14} />
            </IconButton>
          </div>

          <div className="wk-scan-guidance-body">
            {loading && !data ? <div style={{ fontSize: 12, color: '#64748b' }}>Checking floor queues...</div> : null}

            {summary ? (
              <div className="wk-scan-guidance-health">
                <div className="wk-scan-guidance-health__row">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700 }}>
                    <Activity size={13} color={healthColor} />
                    Flow Health: {summary.healthScore}%
                  </span>
                  <span style={{ color: '#64748b' }}>
                    Blocked: {summary.blockedCount} · SLA Risk: {summary.slaAtRiskCount}
                  </span>
                </div>
                <div className="wk-scan-guidance-health__bar">
                  <div
                    className="wk-scan-guidance-health__fill"
                    style={{ width: `${summary.healthScore}%`, backgroundColor: healthColor }}
                  />
                </div>
              </div>
            ) : null}

            {workstreams.length > 1 ? (
              <div className="wk-scan-guidance-tabs">
                <button
                  type="button"
                  className={`wk-scan-guidance-tab ${selectedStreamKey === 'all' ? 'wk-scan-guidance-tab--active' : ''}`}
                  onClick={() => setSelectedStreamKey('all')}
                >
                  Top ({count})
                </button>
                {workstreams.map((ws) => (
                  <button
                    key={ws.key}
                    type="button"
                    className={`wk-scan-guidance-tab ${selectedStreamKey === ws.key ? 'wk-scan-guidance-tab--active' : ''}`}
                    onClick={() => setSelectedStreamKey(ws.key)}
                  >
                    {ws.label} ({ws.pendingCount})
                  </button>
                ))}
              </div>
            ) : null}

            {!primary && !loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Alert tone="info">All active floor queues are caught up.</Alert>
                {nextInitiable.slice(0, 3).map((act) => (
                  <Button
                    key={act.deepLink + act.title}
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      if (act.scanPath) {
                        setOpen(false);
                        navigate(act.scanPath);
                      }
                    }}
                  >
                    {act.title}
                  </Button>
                ))}
              </div>
            ) : null}

            {primary ? (
              <div className={`wk-scan-guidance-hero ${isDanger ? 'wk-scan-guidance-hero--danger' : ''}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <StatusBadge tone={isDanger ? 'danger' : 'info'}>
                    {formatToken(primary.category.toLowerCase())}
                  </StatusBadge>
                  <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>
                    {MODULE_LABELS[primary.sourceModule] ?? primary.sourceModule}
                  </span>
                </div>

                <div style={{ fontWeight: 700, fontSize: 14, color: '#0f172a', lineHeight: 1.35 }}>
                  {primary.actionTitle}
                </div>
                <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.45 }}>
                  {primary.actionDescription}
                </div>

                {primary.blockerReason ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 6,
                      fontSize: 11.5,
                      padding: '7px 9px',
                      borderRadius: 8,
                      backgroundColor: '#fef2f2',
                      border: '1px solid #fecaca',
                      color: '#991b1b',
                    }}
                  >
                    <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{primary.blockerReason}</span>
                  </div>
                ) : null}

                {primary.stepByStepInstructions && primary.stepByStepInstructions.length > 0 ? (
                  <div className="wk-scan-guidance-steps">
                    {primary.stepByStepInstructions.map((s, idx) => (
                      <div key={idx} className="wk-scan-guidance-step">
                        <span className="wk-scan-guidance-step__num">{idx + 1}</span>
                        <span>{s.replace(/^\d+\.\s*/, '')}</span>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div style={{ fontSize: 11.5, color: '#475569' }}>
                  <strong>Owner:</strong> {formatToken(primary.responsibleRole)}
                  {primary.responsibleEmployeeName ? ` (${primary.responsibleEmployeeName})` : ''}
                </div>

                {primary.isExecutableByCurrentUser && scanTarget ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setOpen(false);
                      navigate(scanTarget);
                    }}
                  >
                    Open Scanner Workflow
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
