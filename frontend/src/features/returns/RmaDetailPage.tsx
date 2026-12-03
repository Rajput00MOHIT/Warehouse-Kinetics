import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  WH12_EXECUTE_ROLES,
  WH12_MANAGE_ROLES,
  type Location,
  type Product,
  type ReturnDispositionAction,
  type ReturnException,
  type ReturnExceptionResolutionAction,
  type ReturnExceptionType,
  type ReturnGrade,
  type ReturnInspection,
  type ReturnReceipt,
  type RmaLine,
  type RmaRequest,
  type RmaStatus,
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
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ReverseShipmentPanel } from './ReverseShipmentPanel.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listLocations } from '../../services/wh01Client.js';
import { listProducts } from '../../services/wh03Client.js';
import {
  cancelRma,
  dispositionInspection,
  getRma,
  inspectRmaLine,
  receiveRmaLine,
  reportReturnException,
  resolveReturnException,
} from '../../services/wh12Client.js';

const RMA_STATUS_TONE: Record<RmaStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  expected: 'neutral',
  partially_received: 'info',
  received: 'info',
  inspecting: 'info',
  dispositioned: 'success',
  exception_hold: 'warning',
  cancelled: 'danger',
};

const HIGH_RISK_DISPOSITIONS: ReadonlySet<ReturnDispositionAction> = new Set([
  'restock_available',
  'rtv',
  'scrap',
]);

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}`;
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

export function RmaDetailPage() {
  const { rmaId = '' } = useParams<{ rmaId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canExecute = hasAnyRole(WH12_EXECUTE_ROLES);
  const canManage = hasAnyRole(WH12_MANAGE_ROLES);

  const [rma, setRma] = useState<RmaRequest | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const [receiveLine, setReceiveLine] = useState<RmaLine | null>(null);
  const [receiveLocationId, setReceiveLocationId] = useState('');
  const [receiveQty, setReceiveQty] = useState('');
  const [receiveBatch, setReceiveBatch] = useState('');
  const [receiveSerial, setReceiveSerial] = useState('');
  const [receiveExpiry, setReceiveExpiry] = useState('');
  const [receiveIdemKey, setReceiveIdemKey] = useState('');
  const [receivePending, setReceivePending] = useState(false);
  const [receiveError, setReceiveError] = useState<string | null>(null);

  const [inspectLine, setInspectLine] = useState<RmaLine | null>(null);
  const [inspectSourceLocId, setInspectSourceLocId] = useState('');
  const [inspectQty, setInspectQty] = useState('');
  const [inspectGrade, setInspectGrade] = useState<ReturnGrade>('grade_a_sellable');
  const [inspectNotes, setInspectNotes] = useState('');
  const [inspectPending, setInspectPending] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  const [dispInspection, setDispInspection] = useState<ReturnInspection | null>(null);
  const [dispAction, setDispAction] = useState<ReturnDispositionAction>('keep_quarantined');
  const [dispTargetLocId, setDispTargetLocId] = useState('');
  const [dispNotes, setDispNotes] = useState('');
  const [dispIdemKey, setDispIdemKey] = useState('');
  const [dispPending, setDispPending] = useState(false);
  const [dispError, setDispError] = useState<string | null>(null);

  const [reportExcOpen, setReportExcOpen] = useState(false);
  const [reportExcLineId, setReportExcLineId] = useState('');
  const [reportExcType, setReportExcType] = useState<ReturnExceptionType>('damaged_unsafe');
  const [reportExcQty, setReportExcQty] = useState('1');
  const [reportExcReason, setReportExcReason] = useState('');
  const [reportExcPending, setReportExcPending] = useState(false);
  const [reportExcError, setReportExcError] = useState<string | null>(null);

  const [resolvingExc, setResolvingExc] = useState<ReturnException | null>(null);
  const [resolveAction, setResolveAction] = useState<ReturnExceptionResolutionAction>('reopen');
  const [resolveProductId, setResolveProductId] = useState('');
  const [resolveNotes, setResolveNotes] = useState('');
  const [resolvePending, setResolvePending] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelPending, setCancelPending] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const data = await getRma(rmaId);
      setRma(data);
      const [locRes, prodRes] = await Promise.all([
        listLocations(data.warehouseId, { status: 'active', page: 1, pageSize: 100 }).catch(() => ({
          items: [],
        })),
        listProducts({ clientId: data.clientId, status: 'active', page: 1, pageSize: 100 }).catch(
          () => ({ items: [] }),
        ),
      ]);
      setLocations(locRes.items ?? []);
      setProducts(prodRes.items ?? []);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setForbidden(true);
      }
      setError(err instanceof Error ? err.message : 'Failed to load RMA');
    } finally {
      setLoading(false);
    }
  }, [rmaId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  function openReceiveDrawer(line: RmaLine) {
    const remaining = Math.max(line.expectedBaseQty - line.receivedBaseQty, 1);
    setReceiveLine(line);
    setReceiveLocationId(locations[0]?.id ?? '');
    setReceiveQty(String(remaining));
    setReceiveBatch(line.batchNumber ?? '');
    setReceiveSerial(line.serialNumber ?? '');
    setReceiveExpiry(line.expiryDate ?? '');
    setReceiveIdemKey(makeIdempotencyKey('wh12-rec'));
    setReceiveError(null);
  }

  async function handleReceive(e: FormEvent) {
    e.preventDefault();
    if (!rma || !receiveLine || receivePending) return;
    setReceiveError(null);
    const qty = Number(receiveQty);
    if (!receiveLocationId || !Number.isFinite(qty) || qty <= 0) {
      setReceiveError('Valid receiving location and positive quantity are required.');
      return;
    }

    setReceivePending(true);
    try {
      const updated = await receiveRmaLine(rma.id, {
        rmaLineId: receiveLine.id,
        locationId: receiveLocationId,
        receivedQtyBase: qty,
        batchNumber: receiveBatch.trim() || null,
        serialNumber: receiveSerial.trim() || null,
        expiryDate: receiveExpiry.trim() || null,
        idempotencyKey: receiveIdemKey,
        version: rma.version,
      });
      setRma(updated);
      setReceiveLine(null);
      if (updated.status === 'exception_hold') {
        pushToast({
          title: 'Over-return detected — RMA placed in Exception Hold (not posted to WH-06)',
          tone: 'warning',
        });
      } else {
        pushToast({
          title: 'Physical receipt posted to WH-06 quarantined inventory',
          tone: 'success',
        });
      }
    } catch (err) {
      setReceiveError(err instanceof Error ? err.message : 'Failed to post receipt');
    } finally {
      setReceivePending(false);
    }
  }

  function openInspectDrawer(line: RmaLine) {
    const remaining = Math.max(line.receivedBaseQty - line.inspectedBaseQty, 0);
    const lastReceiptLoc =
      rma?.receipts?.find((r) => r.rmaLineId === line.id)?.locationId ?? locations[0]?.id ?? '';
    setInspectLine(line);
    setInspectSourceLocId(lastReceiptLoc);
    setInspectQty(String(remaining));
    setInspectGrade('grade_a_sellable');
    setInspectNotes('');
    setInspectError(null);
  }

  async function handleInspect(e: FormEvent) {
    e.preventDefault();
    if (!rma || !inspectLine || inspectPending) return;
    setInspectError(null);
    const qty = Number(inspectQty);
    if (!inspectSourceLocId || !Number.isFinite(qty) || qty <= 0) {
      setInspectError('Source quarantined location and positive quantity are required.');
      return;
    }

    setInspectPending(true);
    try {
      const updated = await inspectRmaLine(rma.id, {
        rmaLineId: inspectLine.id,
        sourceLocationId: inspectSourceLocId,
        inspectedQtyBase: qty,
        grade: inspectGrade,
        conditionNotes: inspectNotes.trim() || null,
        version: rma.version,
      });
      setRma(updated);
      setInspectLine(null);
      pushToast({ title: 'Inspection recorded', tone: 'success' });
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Failed to record inspection');
    } finally {
      setInspectPending(false);
    }
  }

  function openDispositionDrawer(insp: ReturnInspection) {
    setDispInspection(insp);
    setDispAction(insp.grade === 'grade_a_sellable' ? 'restock_available' : 'keep_quarantined');
    setDispTargetLocId(locations[0]?.id ?? '');
    setDispNotes('');
    setDispIdemKey(makeIdempotencyKey('wh12-disp'));
    setDispError(null);
  }

  const dispRequiresApproval = HIGH_RISK_DISPOSITIONS.has(dispAction);
  const dispSelfBlocked =
    Boolean(dispInspection) && dispRequiresApproval && dispInspection?.inspectedBy === user?.id;
  const dispRoleBlocked = dispRequiresApproval && !canManage;

  async function handleDisposition(e: FormEvent) {
    e.preventDefault();
    if (!dispInspection || dispPending || dispSelfBlocked || dispRoleBlocked) return;
    setDispError(null);

    if (dispAction === 'restock_available' && !dispTargetLocId) {
      setDispError('Target available location is required for restock_available.');
      return;
    }

    setDispPending(true);
    try {
      const updated = await dispositionInspection(dispInspection.id, {
        dispositionAction: dispAction,
        targetLocationId:
          dispAction === 'restock_available' ||
          dispAction === 'mark_damaged' ||
          dispAction === 'rework'
            ? dispTargetLocId || null
            : null,
        notes: dispNotes.trim() || null,
        idempotencyKey: dispIdemKey,
        version: dispInspection.version,
      });
      setRma(updated);
      setDispInspection(null);
      pushToast({
        title: `Disposition ${dispAction.replace(/_/g, ' ')} applied`,
        tone: 'success',
      });
    } catch (err) {
      setDispError(err instanceof Error ? err.message : 'Failed to apply disposition');
    } finally {
      setDispPending(false);
    }
  }

  async function handleReportException(e: FormEvent) {
    e.preventDefault();
    if (!rma || reportExcPending) return;
    setReportExcError(null);
    const qty = Number(reportExcQty);
    if (!reportExcReason.trim() || !Number.isFinite(qty) || qty <= 0) {
      setReportExcError('Positive affected quantity and reason are required.');
      return;
    }

    setReportExcPending(true);
    try {
      const updated = await reportReturnException(rma.id, {
        rmaLineId: reportExcLineId || null,
        exceptionType: reportExcType,
        affectedQtyBase: qty,
        reason: reportExcReason.trim(),
        version: rma.version,
      });
      setRma(updated);
      setReportExcOpen(false);
      pushToast({ title: 'Exception reported — RMA placed on hold', tone: 'warning' });
    } catch (err) {
      setReportExcError(err instanceof Error ? err.message : 'Failed to report exception');
    } finally {
      setReportExcPending(false);
    }
  }

  async function handleResolveException(e: FormEvent) {
    e.preventDefault();
    if (!resolvingExc || resolvePending) return;
    setResolveError(null);
    if (!resolveNotes.trim()) {
      setResolveError('Resolution notes are required.');
      return;
    }
    if (resolveAction === 'map_sku' && !resolveProductId) {
      setResolveError('Select a product to map this SKU.');
      return;
    }

    setResolvePending(true);
    try {
      const updated = await resolveReturnException(resolvingExc.id, {
        resolutionAction: resolveAction,
        mappedProductId: resolveAction === 'map_sku' ? resolveProductId : null,
        resolutionNotes: resolveNotes.trim(),
      });
      setRma(updated);
      setResolvingExc(null);
      pushToast({ title: 'Exception resolved', tone: 'success' });
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : 'Failed to resolve exception');
    } finally {
      setResolvePending(false);
    }
  }

  async function handleCancelRma(e: FormEvent) {
    e.preventDefault();
    if (!rma || cancelPending) return;
    setCancelError(null);
    if (!cancelReason.trim()) {
      setCancelError('Cancellation reason is required.');
      return;
    }

    setCancelPending(true);
    try {
      const updated = await cancelRma(rma.id, {
        reason: cancelReason.trim(),
        version: rma.version,
      });
      setRma(updated);
      setCancelOpen(false);
      pushToast({ title: `RMA ${updated.rmaNumber} cancelled`, tone: 'info' });
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Failed to cancel RMA');
    } finally {
      setCancelPending(false);
    }
  }

  if (loading) {
    return (
      <AppShell
        title="RMA Detail"
        breadcrumbs={[{ label: 'Returns & RMA' }, { label: 'Loading...' }]}
      >
        <LoadingState message="Loading RMA details..." />
      </AppShell>
    );
  }

  if (forbidden) {
    return (
      <AppShell
        title="RMA Detail"
        breadcrumbs={[{ label: 'Returns & RMA' }, { label: 'Permission Denied' }]}
      >
        <ErrorState
          title="Permission Denied"
          description={error ?? 'You do not have access to this RMA.'}
          actionLabel="Back to Returns"
          onAction={() => navigate('/returns')}
        />
      </AppShell>
    );
  }

  if (error || !rma) {
    return (
      <AppShell
        title="RMA Detail"
        breadcrumbs={[{ label: 'Returns & RMA' }, { label: 'Error' }]}
      >
        <ErrorState
          title="Unable to load RMA"
          description={error ?? 'RMA not found.'}
          actionLabel="Retry"
          onAction={() => void loadDetail()}
        />
      </AppShell>
    );
  }

  const lines = rma.lines ?? [];
  const receipts = rma.receipts ?? [];
  const inspections = rma.inspections ?? [];
  const exceptions = rma.exceptions ?? [];
  const totalReceived = lines.reduce((sum, l) => sum + l.receivedBaseQty, 0);
  const canReceiveRma =
    canExecute &&
    ['expected', 'partially_received', 'received', 'inspecting'].includes(rma.status);
  const canInspectRma =
    canExecute && ['partially_received', 'received', 'inspecting'].includes(rma.status);
  const canCancelRma =
    canManage &&
    ['expected', 'exception_hold'].includes(rma.status) &&
    totalReceived === 0;

  const locationOptions = [
    { value: '', label: 'Select location...' },
    ...locations.map((loc) => ({
      value: loc.id,
      label: `${loc.locationCode} (${loc.levelType})`,
    })),
  ];

  const productOptions = [
    { value: '', label: 'Select product...' },
    ...products.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` })),
  ];

  const lineColumns: ColumnDef<RmaLine>[] = [
    {
      key: 'sku',
      header: 'SKU / Description',
      render: (l) =>
        l.productId ? (
          <div>
            <div className="font-medium">{l.sku ?? l.productId.slice(0, 8)}</div>
            <div className="text-xs text-slate-400">{l.productName ?? ''}</div>
          </div>
        ) : (
          <div>
            <StatusBadge tone="warning">Unknown SKU — Hold</StatusBadge>
            <div className="mt-1 text-xs text-slate-300">{l.unknownSkuDescription}</div>
          </div>
        ),
    },
    {
      key: 'quantities',
      header: 'Exp / Rec / Insp / Disp',
      render: (l) => (
        <span>
          {l.expectedBaseQty} / {l.receivedBaseQty} / {l.inspectedBaseQty} / {l.dispositionedBaseQty}{' '}
          {l.baseUom ?? ''}
        </span>
      ),
    },
    {
      key: 'tracking',
      header: 'Tracking',
      render: (l) => (
        <span className="text-xs text-slate-300">
          {[
            l.batchNumber ? `B:${l.batchNumber}` : null,
            l.serialNumber ? `S:${l.serialNumber}` : null,
            l.expiryDate ? `E:${l.expiryDate}` : null,
          ]
            .filter(Boolean)
            .join(' · ') || '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (l) => <StatusBadge tone="info">{l.status.replace(/_/g, ' ')}</StatusBadge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (l) => (
        <div className="flex flex-wrap gap-2">
          {canReceiveRma && l.productId ? (
            <Button size="sm" variant="secondary" onClick={() => openReceiveDrawer(l)}>
              Receive
            </Button>
          ) : null}
          {canInspectRma && l.productId && l.receivedBaseQty > l.inspectedBaseQty ? (
            <Button size="sm" onClick={() => openInspectDrawer(l)}>
              Inspect
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const receiptColumns: ColumnDef<ReturnReceipt>[] = [
    { key: 'num', header: 'Receipt #', render: (r) => <span>{r.receiptNumber}</span> },
    { key: 'sku', header: 'SKU', render: (r) => <span>{r.sku ?? r.productId.slice(0, 8)}</span> },
    {
      key: 'loc',
      header: 'Quarantine Location',
      render: (r) => <span>{r.locationCode ?? r.locationId.slice(0, 8)}</span>,
    },
    {
      key: 'qty',
      header: 'Qty (WH-06 Quarantined)',
      render: (r) => (
        <span>
          {r.receivedQtyBase} {r.baseUom}
        </span>
      ),
    },
    {
      key: 'ledger',
      header: 'WH-06 Ledger Entry',
      render: (r) => <span className="font-mono text-xs">{r.ledgerEntryId.slice(0, 8)}</span>,
    },
    {
      key: 'by',
      header: 'Received By / At',
      render: (r) => (
        <span>
          {r.receivedByName ?? r.receivedBy.slice(0, 8)} · {formatDateTime(r.receivedAt)}
        </span>
      ),
    },
  ];

  const inspectionColumns: ColumnDef<ReturnInspection>[] = [
    { key: 'num', header: 'Inspection #', render: (i) => <span>{i.inspectionNumber}</span> },
    { key: 'sku', header: 'SKU', render: (i) => <span>{i.sku ?? i.productId.slice(0, 8)}</span> },
    { key: 'qty', header: 'Qty', render: (i) => <span>{i.inspectedQtyBase}</span> },
    {
      key: 'grade',
      header: 'Grade',
      render: (i) => <StatusBadge tone="info">{i.grade.replace(/_/g, ' ')}</StatusBadge>,
    },
    {
      key: 'disp',
      header: 'Disposition',
      render: (i) => (
        <span>{i.dispositionAction ? i.dispositionAction.replace(/_/g, ' ') : 'Pending'}</span>
      ),
    },
    {
      key: 'actors',
      header: 'Inspected / Approved By',
      render: (i) => (
        <span className="text-xs">
          {i.inspectedByName ?? i.inspectedBy.slice(0, 8)}
          {i.approvedBy ? ` → ${i.approvedByName ?? i.approvedBy.slice(0, 8)}` : ''}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (i) => {
        if (
          canExecute &&
          ['inspected', 'pending_approval', 'reopened'].includes(i.status) &&
          !['exception_hold', 'cancelled', 'dispositioned'].includes(rma.status)
        ) {
          return (
            <Button size="sm" onClick={() => openDispositionDrawer(i)}>
              Disposition
            </Button>
          );
        }
        return <StatusBadge tone="success">{i.status.replace(/_/g, ' ')}</StatusBadge>;
      },
    },
  ];

  const exceptionColumns: ColumnDef<ReturnException>[] = [
    {
      key: 'type',
      header: 'Type',
      render: (ex) => <span>{ex.exceptionType.replace(/_/g, ' ')}</span>,
    },
    { key: 'qty', header: 'Qty', render: (ex) => <span>{ex.affectedQtyBase}</span> },
    { key: 'reason', header: 'Reason', render: (ex) => <span>{ex.reason}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (ex) => (
        <StatusBadge tone={ex.resolutionStatus === 'open' ? 'warning' : 'success'}>
          {ex.resolutionStatus.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (ex) => {
        if (ex.resolutionStatus !== 'open') {
          return (
            <span className="text-xs text-slate-400">
              {ex.resolutionAction ?? 'Resolved'} ({ex.resolutionNotes ?? ''})
            </span>
          );
        }
        if (!canManage) {
          return <span className="text-xs text-slate-400">Manager/Controller required</span>;
        }
        if (ex.reportedBy === user?.id) {
          return <span className="text-xs text-amber-400">Self-resolution blocked</span>;
        }
        return (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setResolvingExc(ex);
              setResolveAction(ex.exceptionType === 'unknown_sku' ? 'map_sku' : 'reopen');
              setResolveProductId('');
              setResolveNotes('');
              setResolveError(null);
            }}
          >
            Resolve
          </Button>
        );
      },
    },
  ];

  return (
    <AppShell
      title={rma.rmaNumber}
      subtitle={`${rma.returnType === 'carrier_rto' ? 'Carrier RTO' : 'Customer Return'}${
        rma.isUnplanned ? ' · Unplanned / Blind' : ''
      }`}
      breadcrumbs={[
        { label: 'Returns & RMA' },
        { label: rma.rmaNumber },
      ]}
      headerActions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void loadDetail()}>
            Refresh
          </Button>
          {canExecute && !['dispositioned', 'cancelled'].includes(rma.status) ? (
            <Button
              variant="secondary"
              onClick={() => {
                setReportExcLineId('');
                setReportExcType('damaged_unsafe');
                setReportExcQty('1');
                setReportExcReason('');
                setReportExcError(null);
                setReportExcOpen(true);
              }}
            >
              Report Exception
            </Button>
          ) : null}
          {canCancelRma ? (
            <Button
              variant="danger"
              onClick={() => {
                setCancelReason('');
                setCancelError(null);
                setCancelOpen(true);
              }}
            >
              Cancel RMA
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="space-y-6">
        {rma.status === 'exception_hold' ? (
          <Alert tone="warning" title="RMA on Exception Hold">
            Physical receipt and disposition are blocked until all open exceptions are resolved by a
            different manager or inventory controller. Unknown SKUs are never posted to WH-06
            inventory.
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4 md:grid-cols-4">
          <div>
            <div className="text-xs text-slate-400">Status</div>
            <div className="mt-1">
              <StatusBadge tone={RMA_STATUS_TONE[rma.status]}>
                {rma.status.replace(/_/g, ' ')}
              </StatusBadge>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Warehouse / Client</div>
            <div className="mt-1 text-sm text-slate-200">
              {rma.warehouseCode ?? rma.warehouseId.slice(0, 8)} ·{' '}
              {rma.clientName ?? rma.clientId.slice(0, 8)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Carrier / Tracking / LPN</div>
            <div className="mt-1 text-sm text-slate-200">
              {[rma.carrierName, rma.trackingNumber, rma.lpnCode].filter(Boolean).join(' · ') || '—'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">References (Read-Only)</div>
            <div className="mt-1 flex flex-wrap gap-2 text-sm">
              {rma.orderId ? (
                <Link to={`/orders/${rma.orderId}`} className="text-sky-400 hover:underline">
                  Order {rma.orderNumber ?? rma.orderId.slice(0, 8)}
                </Link>
              ) : null}
              {rma.shipmentId ? (
                <Link
                  to={`/dispatch/shipments/${rma.shipmentId}`}
                  className="text-sky-400 hover:underline"
                >
                  Shipment {rma.shipmentNumber ?? rma.shipmentId.slice(0, 8)}
                </Link>
              ) : null}
              {!rma.orderId && !rma.shipmentId ? '—' : null}
            </div>
          </div>
        </div>

        <ReverseShipmentPanel
          rmaId={rma.id}
          warehouseId={rma.warehouseId}
          rmaStatus={rma.status}
          onRmaUpdated={loadDetail}
        />

        <section className="space-y-2">
          <h3 className="text-base font-semibold text-slate-100">RMA Lines</h3>
          {lines.length === 0 ? (
            <EmptyState title="No RMA lines" description="This RMA has no line items." />
          ) : (
            <DataTable columns={lineColumns} rows={lines} getRowKey={(l) => l.id} />
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-base font-semibold text-slate-100">
            Physical Receipts (WH-06 Quarantined)
          </h3>
          {receipts.length === 0 ? (
            <EmptyState
              title="No receipts posted"
              description="Physical receipts post identified SKUs into WH-06 quarantined inventory."
            />
          ) : (
            <DataTable columns={receiptColumns} rows={receipts} getRowKey={(r) => r.id} />
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-base font-semibold text-slate-100">Inspections & Dispositions</h3>
          {inspections.length === 0 ? (
            <EmptyState
              title="No inspections recorded"
              description="Inspect received quarantined inventory to assign grade and disposition."
            />
          ) : (
            <DataTable columns={inspectionColumns} rows={inspections} getRowKey={(i) => i.id} />
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-base font-semibold text-slate-100">Return Exceptions</h3>
          {exceptions.length === 0 ? (
            <EmptyState title="No exceptions" description="No exceptions reported on this RMA." />
          ) : (
            <DataTable columns={exceptionColumns} rows={exceptions} getRowKey={(ex) => ex.id} />
          )}
        </section>
      </div>

      {/* Physical Receipt Drawer */}
      <Drawer
        open={Boolean(receiveLine)}
        onClose={() => setReceiveLine(null)}
        title="Post Physical Return Receipt"
      >
        {receiveLine ? (
          <form onSubmit={handleReceive} className="space-y-4">
            {receiveError ? (
              <Alert tone="danger" title="Receipt Error">
                {receiveError}
              </Alert>
            ) : null}
            <Alert tone="info" title="WH-06 Quarantined Posting">
              Identified SKU {receiveLine.sku ?? receiveLine.productId} will be posted to WH-06
              quarantined inventory.
            </Alert>
            <FormField id="rec-loc" label="Receiving / Quarantine Location" required>
              <Select
                id="rec-loc"
                aria-label="Receiving Location"
                value={receiveLocationId}
                onChange={(e) => setReceiveLocationId(e.target.value)}
                options={locationOptions}
                required
              />
            </FormField>
            <FormField id="rec-qty" label="Received Quantity (Base)" required>
              <Input
                id="rec-qty"
                aria-label="Received Quantity"
                type="number"
                min="0.0001"
                step="0.0001"
                value={receiveQty}
                onChange={(e) => setReceiveQty(e.target.value)}
                required
              />
            </FormField>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FormField id="rec-batch" label="Batch Number">
                <Input
                  id="rec-batch"
                  value={receiveBatch}
                  onChange={(e) => setReceiveBatch(e.target.value)}
                />
              </FormField>
              <FormField id="rec-serial" label="Serial Number">
                <Input
                  id="rec-serial"
                  value={receiveSerial}
                  onChange={(e) => setReceiveSerial(e.target.value)}
                />
              </FormField>
              <FormField id="rec-expiry" label="Expiry Date (YYYY-MM-DD)">
                <Input
                  id="rec-expiry"
                  value={receiveExpiry}
                  onChange={(e) => setReceiveExpiry(e.target.value)}
                />
              </FormField>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setReceiveLine(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={receivePending}>
                {receivePending ? 'Posting...' : 'Confirm Receipt'}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>

      {/* Inspection Drawer */}
      <Drawer
        open={Boolean(inspectLine)}
        onClose={() => setInspectLine(null)}
        title="Inspect & Grade Returned Goods"
      >
        {inspectLine ? (
          <form onSubmit={handleInspect} className="space-y-4">
            {inspectError ? (
              <Alert tone="danger" title="Inspection Error">
                {inspectError}
              </Alert>
            ) : null}
            <FormField id="insp-loc" label="Source Quarantined Location" required>
              <Select
                id="insp-loc"
                aria-label="Source Quarantined Location"
                value={inspectSourceLocId}
                onChange={(e) => setInspectSourceLocId(e.target.value)}
                options={locationOptions}
                required
              />
            </FormField>
            <FormField id="insp-qty" label="Inspected Quantity" required>
              <Input
                id="insp-qty"
                aria-label="Inspected Quantity"
                type="number"
                min="0.0001"
                step="0.0001"
                value={inspectQty}
                onChange={(e) => setInspectQty(e.target.value)}
                required
              />
            </FormField>
            <FormField id="insp-grade" label="Return Grade" required>
              <Select
                id="insp-grade"
                aria-label="Return Grade"
                value={inspectGrade}
                onChange={(e) => setInspectGrade(e.target.value as ReturnGrade)}
                options={[
                  { value: 'grade_a_sellable', label: 'Grade A — Sellable' },
                  { value: 'grade_b_rework', label: 'Grade B — Rework' },
                  { value: 'grade_c_damaged', label: 'Grade C — Damaged' },
                  { value: 'grade_d_scrap', label: 'Grade D — Scrap' },
                ]}
              />
            </FormField>
            <FormField id="insp-notes" label="Condition Notes">
              <Input
                id="insp-notes"
                value={inspectNotes}
                onChange={(e) => setInspectNotes(e.target.value)}
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setInspectLine(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={inspectPending}>
                {inspectPending ? 'Saving...' : 'Submit Inspection'}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>

      {/* Disposition Drawer */}
      <Drawer
        open={Boolean(dispInspection)}
        onClose={() => setDispInspection(null)}
        title="Apply Return Disposition"
      >
        {dispInspection ? (
          <form onSubmit={handleDisposition} className="space-y-4">
            {dispError ? (
              <Alert tone="danger" title="Disposition Error">
                {dispError}
              </Alert>
            ) : null}
            {dispSelfBlocked ? (
              <Alert tone="warning" title="Non-Self Approval Required">
                You inspected this return. A different manager or inventory controller must approve
                restock_available, rtv, or scrap.
              </Alert>
            ) : dispRoleBlocked ? (
              <Alert tone="warning" title="Manager / Controller Role Required">
                High-risk dispositions (restock_available, rtv, scrap) require a manager or
                inventory controller.
              </Alert>
            ) : null}
            <FormField id="disp-action" label="Disposition Action" required>
              <Select
                id="disp-action"
                aria-label="Disposition Action"
                value={dispAction}
                onChange={(e) => setDispAction(e.target.value as ReturnDispositionAction)}
                options={[
                  {
                    value: 'restock_available',
                    label: 'Restock to Available (High-Risk Approval)',
                  },
                  { value: 'keep_quarantined', label: 'Keep Quarantined' },
                  { value: 'mark_damaged', label: 'Mark Damaged' },
                  { value: 'rework', label: 'Rework (Blocked)' },
                  { value: 'rtv', label: 'Return to Vendor / RTV (High-Risk Approval)' },
                  { value: 'scrap', label: 'Scrap (High-Risk Approval)' },
                ]}
              />
            </FormField>

            {dispAction === 'restock_available' ||
            dispAction === 'mark_damaged' ||
            dispAction === 'rework' ? (
              <FormField
                id="disp-target-loc"
                label="Target Location"
                required={dispAction === 'restock_available'}
              >
                <Select
                  id="disp-target-loc"
                  aria-label="Target Location"
                  value={dispTargetLocId}
                  onChange={(e) => setDispTargetLocId(e.target.value)}
                  options={locationOptions}
                />
              </FormField>
            ) : null}

            <FormField id="disp-notes" label="Disposition Notes">
              <Input
                id="disp-notes"
                value={dispNotes}
                onChange={(e) => setDispNotes(e.target.value)}
              />
            </FormField>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setDispInspection(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={dispPending || dispSelfBlocked || dispRoleBlocked}
              >
                {dispPending ? 'Applying...' : 'Confirm Disposition'}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>

      {/* Report Exception Drawer */}
      <Drawer
        open={reportExcOpen}
        onClose={() => setReportExcOpen(false)}
        title="Report Return Exception"
      >
        <form onSubmit={handleReportException} className="space-y-4">
          {reportExcError ? (
            <Alert tone="danger" title="Report Failed">
              {reportExcError}
            </Alert>
          ) : null}
          <FormField id="rep-exc-line" label="RMA Line (Optional)">
            <Select
              id="rep-exc-line"
              value={reportExcLineId}
              onChange={(e) => setReportExcLineId(e.target.value)}
              options={[
                { value: '', label: 'Whole RMA' },
                ...lines.map((l) => ({
                  value: l.id,
                  label: l.sku ?? l.unknownSkuDescription ?? l.id.slice(0, 8),
                })),
              ]}
            />
          </FormField>
          <FormField id="rep-exc-type" label="Exception Type" required>
            <Select
              id="rep-exc-type"
              aria-label="Exception Type"
              value={reportExcType}
              onChange={(e) => setReportExcType(e.target.value as ReturnExceptionType)}
              options={[
                { value: 'unknown_sku', label: 'Unknown SKU' },
                { value: 'over_return', label: 'Over-Return' },
                { value: 'unexpected_sku', label: 'Unexpected SKU' },
                { value: 'batch_serial_mismatch', label: 'Batch / Serial Mismatch' },
                { value: 'damaged_unsafe', label: 'Damaged / Unsafe' },
                { value: 'other', label: 'Other' },
              ]}
            />
          </FormField>
          <FormField id="rep-exc-qty" label="Affected Qty" required>
            <Input
              id="rep-exc-qty"
              aria-label="Affected Qty"
              type="number"
              min="0.0001"
              step="0.0001"
              value={reportExcQty}
              onChange={(e) => setReportExcQty(e.target.value)}
              required
            />
          </FormField>
          <FormField id="rep-exc-reason" label="Reason" required>
            <Input
              id="rep-exc-reason"
              aria-label="Exception Reason"
              value={reportExcReason}
              onChange={(e) => setReportExcReason(e.target.value)}
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReportExcOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={reportExcPending}>
              {reportExcPending ? 'Reporting...' : 'Place RMA on Hold'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Resolve Exception Drawer */}
      <Drawer
        open={Boolean(resolvingExc)}
        onClose={() => setResolvingExc(null)}
        title="Resolve Return Exception"
      >
        {resolvingExc ? (
          <form onSubmit={handleResolveException} className="space-y-4">
            {resolveError ? (
              <Alert tone="danger" title="Resolution Failed">
                {resolveError}
              </Alert>
            ) : null}
            <FormField id="det-res-action" label="Resolution Action" required>
              <Select
                id="det-res-action"
                aria-label="Resolution Action"
                value={resolveAction}
                onChange={(e) =>
                  setResolveAction(e.target.value as ReturnExceptionResolutionAction)
                }
                options={[
                  { value: 'map_sku', label: 'Map SKU' },
                  { value: 'accept_overage', label: 'Accept Overage' },
                  { value: 'reopen', label: 'Reopen' },
                  { value: 'cancel', label: 'Cancel' },
                ]}
              />
            </FormField>
            {resolveAction === 'map_sku' ? (
              <FormField id="det-res-prod" label="Mapped Product" required>
                <Select
                  id="det-res-prod"
                  aria-label="Mapped Product"
                  value={resolveProductId}
                  onChange={(e) => setResolveProductId(e.target.value)}
                  options={productOptions}
                />
              </FormField>
            ) : null}
            <FormField id="det-res-notes" label="Resolution Notes" required>
              <Input
                id="det-res-notes"
                aria-label="Resolution Notes"
                value={resolveNotes}
                onChange={(e) => setResolveNotes(e.target.value)}
                required
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setResolvingExc(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={resolvePending}>
                {resolvePending ? 'Resolving...' : 'Confirm Resolution'}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>

      {/* Cancel RMA Drawer */}
      <Drawer open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel RMA">
        <form onSubmit={handleCancelRma} className="space-y-4">
          {cancelError ? (
            <Alert tone="danger" title="Cancellation Failed">
              {cancelError}
            </Alert>
          ) : null}
          <FormField id="cancel-rma-reason" label="Cancellation Reason" required>
            <Input
              id="cancel-rma-reason"
              aria-label="Cancellation Reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Customer withdrew return"
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Back
            </Button>
            <Button type="submit" variant="danger" disabled={cancelPending}>
              {cancelPending ? 'Cancelling...' : 'Confirm Cancellation'}
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
