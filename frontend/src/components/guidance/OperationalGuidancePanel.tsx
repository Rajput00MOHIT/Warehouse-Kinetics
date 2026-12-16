import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Compass,
  RefreshCw,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  GuidanceCategory,
  OperationalGuidanceItem,
  OperationalGuidanceResponse,
} from '@ops/contracts';
import {
  Alert,
  Button,
  ErrorState,
  LoadingState,
  StatusBadge,
} from '@ops/ui';
import { useClientContext } from '../../app/ClientContext.js';
import { useWarehouse } from '../../app/WarehouseContext.js';

const CATEGORY_TONE: Record<GuidanceCategory, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  SETUP_REQUIRED: 'warning',
  ACTION_REQUIRED: 'info',
  APPROVAL_REQUIRED: 'warning',
  WAITING_FOR_ANOTHER_ROLE: 'neutral',
  BLOCKED: 'danger',
  OVERDUE: 'danger',
  HANDOFF_REQUIRED: 'info',
  INFORMATIONAL: 'neutral',
  COMPLETED: 'success',
};

const MODULE_LABELS: Record<string, string> = {
  USERS: 'Team & Access',
  'WH-01': 'Warehouse Setup',
  'WH-02': 'Clients & Contracts',
  'WH-03': 'Product Catalog',
  'WH-04': 'Inbound Receiving',
  'WH-05': 'Putaway',
  'WH-06': 'Inventory',
  'WH-08': 'Outbound Orders',
  'WH-09': 'Picking',
  'WH-10': 'Packing',
  'WH-11': 'Dispatch',
  'WH-12': 'Returns',
  'WH-13': 'Billing',
  'WH-15': 'Integrations',
  GATE: 'Gate Control',
  DAMAGE: 'Damage & QC',
  REPLENISH: 'Replenishment',
  CROSSDOCK: 'Cross-Dock',
  WAVE: 'Pick Waves',
  VAS: 'VAS & Kitting',
  RTV: 'Supplier Returns',
  ENV: 'Environment & Cold Chain',
  EQUIP: 'Equipment Safety',
  LABOUR: 'Workforce & Shifts',
};

function formatToken(raw: string): string {
  return raw
    .split('_')
    .filter(Boolean)
    .map((s) => s[0]!.toUpperCase() + s.slice(1))
    .join(' ');
}

function formatModuleLabel(sourceModule: string): string {
  return MODULE_LABELS[sourceModule] ?? sourceModule;
}

export interface OperationalGuidancePanelProps {
  open: boolean;
  onClose: () => void;
  data: OperationalGuidanceResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onAcknowledgeOrientation: () => Promise<void>;
}

export function OperationalGuidancePanel({
  open,
  onClose,
  data,
  loading,
  error,
  onRefresh,
  onAcknowledgeOrientation,
}: OperationalGuidancePanelProps) {
  const navigate = useNavigate();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const { warehouses, selectedWarehouseId, setSelectedWarehouseId } = useWarehouse();
  const clientCtx = useClientContext();

  const [selectedStreamKey, setSelectedStreamKey] = useState<string>('all');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedItemId(null);
  }, [data?.generatedAt]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    function onPointerDown(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-guidance-trigger="true"]')) return;
      if (panelRef.current && !panelRef.current.contains(target)) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const workstreams = data?.workstreams ?? [];
  const activeStream =
    selectedStreamKey === 'all'
      ? null
      : workstreams.find((w) => w.key === selectedStreamKey) ?? null;

  const visibleItems: OperationalGuidanceItem[] = activeStream
    ? activeStream.items
    : workstreams.flatMap((w) => w.items);

  const focusedItem: OperationalGuidanceItem | null =
    (selectedItemId ? visibleItems.find((i) => i.id === selectedItemId) : null) ??
    (activeStream ? activeStream.items[0] ?? null : null) ??
    data?.primaryAction ??
    null;

  // Only show handoff when there is an actual transition between different roles
  const hasRealHandoff = Boolean(
    focusedItem &&
      ((focusedItem.initiatingRole && focusedItem.initiatingRole !== focusedItem.responsibleRole) ||
        (focusedItem.nextExpectedRole && focusedItem.nextExpectedRole !== focusedItem.responsibleRole)),
  );

  const setupItems = data?.setupItems ?? [];
  const nextInitiable = data?.nextInitiableActions ?? [];
  const summary = data?.intelligenceSummary;

  // Avoid repeating the exact same blocker text inside Top Bottleneck if it's already the focused blocker
  const showTopBottleneck = Boolean(
    summary?.topBottleneck &&
      (!focusedItem || summary.topBottleneck !== focusedItem.blockerReason),
  );

  const heroToneClass =
    focusedItem?.category === 'BLOCKED' || focusedItem?.category === 'OVERDUE'
      ? 'wk-guidance-hero--danger'
      : focusedItem?.category === 'APPROVAL_REQUIRED' || focusedItem?.category === 'SETUP_REQUIRED'
        ? 'wk-guidance-hero--warning'
        : 'wk-guidance-hero--info';

  const healthColor =
    summary && summary.healthScore >= 80
      ? '#16a34a'
      : summary && summary.healthScore >= 50
        ? '#d97706'
        : '#dc2626';

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Operational Guidance"
      className="wk-guidance-panel"
    >
      {/* A. CLEAN HEADER */}
      <div className="wk-guidance-header">
        <div className="wk-guidance-title-row">
          <span className="wk-guidance-brand-badge">
            <Compass size={15} />
          </span>
          <span className="wk-guidance-title">Operational Guidance</span>
          {data ? (
            <StatusBadge tone={data.unresolvedCount > 0 ? 'info' : 'success'}>
              {data.unresolvedCount > 0 ? `${data.unresolvedCount} active` : 'All clear'}
            </StatusBadge>
          ) : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            aria-label="Refresh guidance"
            className="wk-guidance-icon-btn"
            onClick={() => void onRefresh()}
          >
            <RefreshCw size={14} />
          </button>
          <button
            type="button"
            aria-label="Close guidance panel"
            className="wk-guidance-icon-btn"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="wk-guidance-body">
        {/* CONTEXT SELECTORS */}
        {(warehouses.length > 0 || (clientCtx && clientCtx.clients.length > 0)) ? (
          <div className="wk-guidance-context-bar">
            {warehouses.length > 0 ? (
              <select
                aria-label="Guidance warehouse scope"
                className="wk-guidance-select"
                value={selectedWarehouseId}
                onChange={(e) => setSelectedWarehouseId(e.target.value)}
              >
                {warehouses
                  .filter(
                    (w) =>
                      !clientCtx?.allocatedWarehouseIds ||
                      clientCtx.allocatedWarehouseIds.includes(w.id) ||
                      w.id === selectedWarehouseId,
                  )
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
              </select>
            ) : null}
            {clientCtx && clientCtx.clients.length > 0 ? (
              <select
                aria-label="Guidance client scope"
                className="wk-guidance-select"
                value={clientCtx.selectedClientId}
                onChange={(e) => clientCtx.setSelectedClientId(e.target.value)}
              >
                <option value="">All Clients</option>
                {clientCtx.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        ) : null}

        {/* FLOW HEALTH STRIP WITH VISUAL PROGRESS BAR */}
        {summary ? (
          <div className="wk-guidance-health" aria-label="Operational Intelligence Summary">
            <div className="wk-guidance-health__top">
              <div className="wk-guidance-health__score">
                <Activity size={14} color={healthColor} />
                <span>Flow Health: {summary.healthScore}%</span>
              </div>
              <div className="wk-guidance-health__meta">
                <span>Blocked: {summary.blockedCount}</span>
                <span>·</span>
                <span>SLA Risk: {summary.slaAtRiskCount}</span>
              </div>
            </div>
            <div className="wk-guidance-health__bar">
              <div
                className="wk-guidance-health__fill"
                style={{ width: `${summary.healthScore}%`, backgroundColor: healthColor }}
              />
            </div>
          </div>
        ) : null}

      {showTopBottleneck && summary?.topBottleneck ? (
        <div className="wk-guidance-callout wk-guidance-callout--info">
          <Sparkles size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <strong>Top Bottleneck:</strong> {summary.topBottleneck}
          </div>
        </div>
      ) : null}

      {/* FIRST-LOGIN ORIENTATION */}
      {data?.context.isFirstLoginOrientationPending ? (
        <Alert tone="info" title="Welcome to Your Workspace">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
            <div>
              Signed in as <strong>{data.context.activeRoles.map(formatToken).join(', ')}</strong>.
              Your active queues and step-by-step next actions appear here automatically.
            </div>
            <div>
              <Button size="sm" variant="secondary" onClick={() => void onAcknowledgeOrientation()}>
                Got it
              </Button>
            </div>
          </div>
        </Alert>
      ) : null}

      {loading && !data ? <LoadingState message="Checking active workflows..." /> : null}
      {error ? <ErrorState description={error} onAction={() => void onRefresh()} /> : null}

      {/* CONCURRENT WORKSTREAM TABS (only shown when 2+ tracks exist, or multiple items in one track) */}
      {workstreams.length > 1 ? (
        <div className="wk-guidance-tabs" aria-label="Concurrent Workstreams">
          <button
            type="button"
            className={`wk-guidance-tab ${selectedStreamKey === 'all' ? 'wk-guidance-tab--active' : ''}`}
            onClick={() => {
              setSelectedStreamKey('all');
              setSelectedItemId(null);
            }}
          >
            Top Priority ({data?.unresolvedCount ?? 0})
          </button>
          {workstreams.map((ws) => (
            <button
              key={ws.key}
              type="button"
              className={`wk-guidance-tab ${selectedStreamKey === ws.key ? 'wk-guidance-tab--active' : ''}`}
              onClick={() => {
                setSelectedStreamKey(ws.key);
                setSelectedItemId(ws.items[0]?.id ?? null);
              }}
            >
              {ws.label} ({ws.pendingCount})
            </button>
          ))}
        </div>
      ) : null}

      {visibleItems.length > 1 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 110, overflowY: 'auto' }}>
          {visibleItems.slice(0, 6).map((item) => {
            const isSelected = focusedItem?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedItemId(item.id)}
                style={{
                  textAlign: 'left',
                  padding: '6px 10px',
                  borderRadius: 8,
                  border: isSelected ? '1px solid #1d4ed8' : '1px solid #e2e8f0',
                  backgroundColor: isSelected ? '#eff6ff' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12,
                }}
              >
                <span style={{ fontWeight: isSelected ? 600 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#0f172a' }}>
                  {item.actionTitle}
                </span>
                <span style={{ fontSize: 11, color: '#64748b', flexShrink: 0 }}>
                  {formatModuleLabel(item.sourceModule)}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* ALL CLEAR STATE */}
      {data && !focusedItem ? (
        <section className="wk-guidance-hero" aria-label="All Clear">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#15803d', fontWeight: 700, fontSize: 14 }}>
            <CheckCircle2 size={18} />
            All Active Workstreams Clear
          </div>
          <p className="wk-guidance-hero__desc">
            {data.emptyStateMessage ?? 'Everything in this warehouse and client scope is caught up.'}
          </p>
          {nextInitiable.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="wk-guidance-steps__label">Start Next</span>
              {nextInitiable.map((act) => (
                <button
                  key={act.deepLink + act.title}
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(act.deepLink);
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '9px 11px',
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    backgroundColor: '#f8fafc',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: '#1d4ed8' }}>
                    {act.title} →
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{act.description}</div>
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* B. HERO ACTION CARD */}
      {focusedItem ? (
        <section className={`wk-guidance-hero ${heroToneClass}`} aria-label="Primary Next Action">
          <div className="wk-guidance-hero__meta">
            <StatusBadge tone={CATEGORY_TONE[focusedItem.category]}>
              {formatToken(focusedItem.category.toLowerCase())}
            </StatusBadge>
            <span className="wk-guidance-hero__module">
              {formatModuleLabel(focusedItem.sourceModule)} · {formatToken(focusedItem.currentWorkflowState)}
            </span>
          </div>

          <div>
            <h3 className="wk-guidance-hero__title">{focusedItem.actionTitle}</h3>
            <p className="wk-guidance-hero__desc" style={{ marginTop: 4 }}>
              {focusedItem.actionDescription}
            </p>
          </div>

          {focusedItem.blockerReason ? (
            <div className="wk-guidance-callout wk-guidance-callout--danger">
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <strong>Blocked:</strong> {focusedItem.blockerReason}
              </div>
            </div>
          ) : focusedItem.intelligenceReason ? (
            <div className="wk-guidance-callout wk-guidance-callout--info">
              <Sparkles size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>{focusedItem.intelligenceReason}</div>
            </div>
          ) : null}

          {focusedItem.stepByStepInstructions && focusedItem.stepByStepInstructions.length > 0 ? (
            <div className="wk-guidance-steps">
              <span className="wk-guidance-steps__label">How to resolve</span>
              {focusedItem.stepByStepInstructions.map((step, i) => (
                <div key={i} className="wk-guidance-step">
                  <span className="wk-guidance-step__num">{i + 1}</span>
                  <span>{step.replace(/^\d+\.\s*/, '')}</span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="wk-guidance-owner">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <UserCheck size={14} color="#64748b" />
              <span>
                Owner: <strong style={{ color: '#0f172a' }}>{formatToken(focusedItem.responsibleRole)}</strong>
                {focusedItem.responsibleEmployeeName ? ` (${focusedItem.responsibleEmployeeName})` : ''}
              </span>
            </div>
            {focusedItem.dueAt ? (
              <span style={{ fontSize: 11, color: '#64748b' }}>
                Due {new Date(focusedItem.dueAt).toLocaleDateString()}
              </span>
            ) : null}
          </div>

          <div className="wk-guidance-actions">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                onClose();
                navigate(focusedItem.deepLink);
              }}
            >
              {focusedItem.isExecutableByCurrentUser
                ? `Open ${formatModuleLabel(focusedItem.sourceModule)}`
                : `View in ${formatModuleLabel(focusedItem.sourceModule)}`}
              <ArrowRight size={13} style={{ marginLeft: 5 }} />
            </Button>
            <button
              type="button"
              className="wk-guidance-link"
              onClick={() => {
                onClose();
                navigate('/work');
              }}
            >
              All Tasks →
            </button>
          </div>
        </section>
      ) : null}

      {/* C. CONDITIONAL RESPONSIBILITY HANDOFF (only when roles actually hand off) */}
      {hasRealHandoff && focusedItem ? (
        <div className="wk-guidance-handoff" aria-label="Responsibility Handoff">
          <strong>Handoff:</strong>
          {focusedItem.initiatingRole ? (
            <span>{formatToken(focusedItem.initiatingRole)} →</span>
          ) : null}
          <strong>{formatToken(focusedItem.responsibleRole)}</strong>
          {focusedItem.nextExpectedRole && focusedItem.nextExpectedRole !== focusedItem.responsibleRole ? (
            <span>→ {formatToken(focusedItem.nextExpectedRole)}</span>
          ) : null}
        </div>
      ) : null}

      {/* D. INITIAL SETUP (compact, only when relevant) */}
      {setupItems.length > 0 && focusedItem?.category !== 'SETUP_REQUIRED' ? (
        <div className="wk-guidance-handoff" aria-label="Initial Setup Guidance" style={{ justifyContent: 'space-between' }}>
          <span>
            <strong>Setup pending ({setupItems.length}):</strong> {setupItems[0]!.actionTitle}
          </span>
          <button
            type="button"
            className="wk-guidance-link"
            onClick={() => {
              onClose();
              navigate(setupItems[0]!.deepLink);
            }}
          >
            Configure →
          </button>
        </div>
      ) : null}
      </div>
    </div>
  );
}
