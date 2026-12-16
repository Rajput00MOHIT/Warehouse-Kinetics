import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import {
  AssignPutawayTaskSchema,
  CancelPutawayTaskSchema,
  RecordPutawayPlacementSchema,
  ReportPutawayExceptionSchema,
  ResolvePutawayExceptionSchema,
  WH05_EXECUTE_ROLES,
  WH05_MANAGE_ROLES,
  type Client,
  type Location,
  type ProductDetail,
  type PutawayException,
  type PutawayExceptionType,
  type PutawayOperator,
  type PutawayPlacement,
  type PutawayPriority,
  type PutawayTaskDetail,
  type PutawayTrackingEntryInput,
  type Warehouse,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmationDialog,
  DataTable,
  Drawer,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  Textarea,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { LocationLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listLocations, listWarehouses } from '../../services/wh01Client.js';
import { listClients } from '../../services/wh02Client.js';
import { getProductDetail } from '../../services/wh03Client.js';
import {
  assignPutawayTask,
  cancelPutawayTask,
  claimPutawayTask,
  getPutawayTaskDetail,
  listPutawayOperators,
  recordPutawayPlacement,
  reportPutawayException,
  resolvePutawayException,
  startPutawayTask,
} from '../../services/wh05Client.js';
import {
  formatDateTime,
  PUTAWAY_EXCEPTION_RESOLUTION_LABEL,
  PUTAWAY_EXCEPTION_RESOLUTION_TONE,
  PUTAWAY_EXCEPTION_TYPE_LABEL,
  PUTAWAY_PRIORITY_LABEL,
  PUTAWAY_PRIORITY_TONE,
  PUTAWAY_TASK_STATUS_LABEL,
  PUTAWAY_TASK_STATUS_TONE,
  WH06_POSTING_STATUS_LABEL,
  WH06_POSTING_STATUS_TONE,
} from './putawayStatus.js';

interface TrackingDraftRow {
  batchNumber: string;
  serialNumber: string;
  expiryDate: string;
  qtyBase: string;
}

function makePlacementKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `place-${crypto.randomUUID()}`;
  }
  return `place-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PutawayTaskDetailPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canExecute = hasAnyRole(WH05_EXECUTE_ROLES);
  const canManage = hasAnyRole(WH05_MANAGE_ROLES);

  const [task, setTask] = useState<PutawayTaskDetail | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [operators, setOperators] = useState<PutawayOperator[]>([]);
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Assign Drawer
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignTo, setAssignTo] = useState('');
  const [assignPlannedLocId, setAssignPlannedLocId] = useState('');
  const [assignPriority, setAssignPriority] = useState<PutawayPriority>('normal');
  const [assignError, setAssignError] = useState<string | null>(null);

  // Record Placement Drawer
  const [placeOpen, setPlaceOpen] = useState(false);
  const [actualLocationId, setActualLocationId] = useState('');
  const [placedUomCode, setPlacedUomCode] = useState('unit');
  const [placedQty, setPlacedQty] = useState('');
  const [confirmAdvisoryCapacity, setConfirmAdvisoryCapacity] = useState(false);
  const [placementIdempotencyKey, setPlacementIdempotencyKey] = useState('');
  const [trackingRows, setTrackingRows] = useState<TrackingDraftRow[]>([]);
  const [placeError, setPlaceError] = useState<string | null>(null);

  // Report Exception Drawer
  const [excOpen, setExcOpen] = useState(false);
  const [excType, setExcType] = useState<PutawayExceptionType>('shortfall');
  const [excQty, setExcQty] = useState('');
  const [excQuarantineLocId, setExcQuarantineLocId] = useState('');
  const [excReason, setExcReason] = useState('');
  const [excError, setExcError] = useState<string | null>(null);

  // Resolve Exception Drawer
  const [resolveTarget, setResolveTarget] = useState<PutawayException | null>(null);
  const [resolveStatus, setResolveStatus] = useState<
    'reopened' | 'quarantined' | 'escalated_to_wh06' | 'rejected'
  >('reopened');
  const [resolveQuarantineLocId, setResolveQuarantineLocId] = useState('');
  const [resolveNotes, setResolveNotes] = useState('');
  const [resolveError, setResolveError] = useState<string | null>(null);

  // Cancel Remainder Drawer/Confirm
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await getPutawayTaskDetail(taskId);
      setTask(detail);

      const [whRes, clRes, locRes, prodRes, opRes] = await Promise.allSettled([
        listWarehouses({ pageSize: 100 }),
        listClients({ pageSize: 100 }),
        listLocations(detail.warehouseId, { pageSize: 100 }),
        detail.productId ? getProductDetail(detail.productId) : Promise.resolve(null),
        canManage ? listPutawayOperators(detail.warehouseId) : Promise.resolve({ items: [] }),
      ]);
      if (whRes.status === 'fulfilled') setWarehouses(whRes.value.items);
      if (clRes.status === 'fulfilled') setClients(clRes.value.items);
      if (locRes.status === 'fulfilled') setLocations(locRes.value.items);
      if (prodRes.status === 'fulfilled' && prodRes.value) setProduct(prodRes.value);
      if (opRes.status === 'fulfilled') setOperators(opRes.value.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load putaway task.');
    } finally {
      setLoading(false);
    }
  }, [taskId, canManage]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const locationMap = useMemo(
    () => new Map(locations.map((l) => [l.id, `${l.locationCode} (${l.locationType})`])),
    [locations],
  );
  const warehouseLabel = useMemo(() => {
    if (!task) return '—';
    const w = warehouses.find((item) => item.id === task.warehouseId);
    return w ? `${w.code} — ${w.name}` : task.warehouseId;
  }, [task, warehouses]);
  const clientLabel = useMemo(() => {
    if (!task) return '—';
    const c = clients.find((item) => item.id === task.clientId);
    return c ? `${c.code} — ${c.displayName}` : task.clientId;
  }, [task, clients]);

  const storageLocations = useMemo(
    () => locations.filter((l) => l.status === 'active' && l.isLeafStorable && l.isPutawayEligible),
    [locations],
  );
  const quarantineLocations = useMemo(
    () => locations.filter((l) => l.status === 'active' && l.locationType === 'quarantine'),
    [locations],
  );

  const uomOptions = useMemo(() => {
    if (product?.uoms && product.uoms.length > 0) {
      return product.uoms.map((u) => ({
        code: u.uomCode,
        multiplier: u.baseQuantityMultiplier,
        label: `${u.uomCode} (×${u.baseQuantityMultiplier})`,
      }));
    }
    const base = task?.baseUom ?? 'unit';
    return [{ code: base, multiplier: 1, label: `${base} (×1)` }];
  }, [product, task]);

  const selectedUomMultiplier = useMemo(() => {
    const found = uomOptions.find((u) => u.code === placedUomCode);
    return found ? found.multiplier : 1;
  }, [uomOptions, placedUomCode]);

  const calculatedBaseQty = useMemo(() => {
    const n = Number(placedQty);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.round(n * selectedUomMultiplier * 10000) / 10000;
  }, [placedQty, selectedUomMultiplier]);

  function openAssignDrawer() {
    if (!task) return;
    setAssignTo(task.assignedTo ?? '');
    setAssignPlannedLocId(task.plannedLocationId ?? '');
    setAssignPriority(task.priority);
    setAssignError(null);
    setAssignOpen(true);
  }

  function openPlaceDrawer() {
    if (!task) return;
    const defaultBin =
      (task.plannedLocationId &&
        storageLocations.some((l) => l.id === task.plannedLocationId) &&
        task.plannedLocationId) ||
      storageLocations[0]?.id ||
      '';
    const defaultUom = task.baseUom ?? product?.baseUom ?? 'unit';
    setActualLocationId(defaultBin);
    setPlacedUomCode(defaultUom);
    setPlacedQty(String(task.outstandingQtyBase));
    setConfirmAdvisoryCapacity(false);
    setPlacementIdempotencyKey(makePlacementKey());
    setPlaceError(null);

    if (product?.trackSerial) {
      const count = Math.min(Math.max(Math.floor(task.outstandingQtyBase), 1), 25);
      setTrackingRows(
        Array.from({ length: count }, () => ({
          batchNumber: '',
          serialNumber: '',
          expiryDate: '',
          qtyBase: '1',
        })),
      );
    } else if (product?.trackBatch || product?.trackExpiry) {
      setTrackingRows([
        {
          batchNumber: '',
          serialNumber: '',
          expiryDate: '',
          qtyBase: String(task.outstandingQtyBase),
        },
      ]);
    } else {
      setTrackingRows([]);
    }
    setPlaceOpen(true);
  }

  function openExceptionDrawer() {
    if (!task) return;
    setExcType('shortfall');
    setExcQty(String(task.outstandingQtyBase));
    setExcQuarantineLocId(quarantineLocations[0]?.id ?? '');
    setExcReason('');
    setExcError(null);
    setExcOpen(true);
  }

  function openResolveDrawer(exc: PutawayException) {
    setResolveTarget(exc);
    setResolveStatus('reopened');
    setResolveQuarantineLocId(exc.quarantineLocationId ?? quarantineLocations[0]?.id ?? '');
    setResolveNotes('');
    setResolveError(null);
  }

  async function handleClaim() {
    if (!task) return;
    setActionBusy(true);
    try {
      await claimPutawayTask(task.id, task.version);
      pushToast({ title: 'Task claimed', tone: 'success' });
      await loadDetail();
    } catch (err) {
      pushToast({
        title: 'Claim failed',
        description: err instanceof Error ? err.message : 'Unable to claim task.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleStart() {
    if (!task) return;
    setActionBusy(true);
    try {
      await startPutawayTask(task.id, task.version);
      pushToast({ title: 'Putaway started', tone: 'success' });
      await loadDetail();
    } catch (err) {
      pushToast({
        title: 'Start failed',
        description: err instanceof Error ? err.message : 'Unable to start task.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAssignSubmit(e: FormEvent) {
    e.preventDefault();
    if (!task) return;
    setAssignError(null);
    const parsed = AssignPutawayTaskSchema.safeParse({
      assignedTo: assignTo.trim() || null,
      plannedLocationId: assignPlannedLocId || null,
      priority: assignPriority,
      version: task.version,
    });
    if (!parsed.success) {
      setAssignError(parsed.error.issues[0]?.message ?? 'Invalid assignment details.');
      return;
    }
    setActionBusy(true);
    try {
      await assignPutawayTask(task.id, parsed.data);
      pushToast({ title: 'Assignment updated', tone: 'success' });
      setAssignOpen(false);
      await loadDetail();
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Unable to assign task.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePlacementSubmit(e: FormEvent) {
    e.preventDefault();
    if (!task) return;
    setPlaceError(null);

    if (calculatedBaseQty > task.outstandingQtyBase + 0.0001) {
      setPlaceError(
        `Calculated base quantity (${calculatedBaseQty}) exceeds outstanding quantity (${task.outstandingQtyBase}).`,
      );
      return;
    }

    const trackingPayload: PutawayTrackingEntryInput[] | undefined =
      trackingRows.length > 0
        ? trackingRows.map((row) => ({
          batchNumber: row.batchNumber.trim() || null,
          serialNumber: row.serialNumber.trim() || null,
          expiryDate: row.expiryDate.trim() || null,
          qtyBase: Number(row.qtyBase),
        }))
        : undefined;

    if (product?.trackSerial) {
      if (
        !trackingPayload ||
        trackingPayload.length === 0 ||
        !trackingPayload.every((t) => t.serialNumber && t.qtyBase === 1)
      ) {
        setPlaceError('Serial-tracked products require a serial number and qtyBase = 1 on every row.');
        return;
      }
      const sum = trackingPayload.reduce((acc, row) => acc + row.qtyBase, 0);
      if (Math.abs(sum - calculatedBaseQty) > 0.0001) {
        setPlaceError(
          `Sum of serial tracking quantities (${sum}) must equal placed base quantity (${calculatedBaseQty}).`,
        );
        return;
      }
    }

    if (product?.trackBatch) {
      if (!trackingPayload || trackingPayload.length === 0 || !trackingPayload.every((t) => t.batchNumber)) {
        setPlaceError('Batch-tracked products require a batch number on every tracking row.');
        return;
      }
    }

    if (product?.trackExpiry) {
      if (!trackingPayload || trackingPayload.length === 0 || !trackingPayload.every((t) => t.expiryDate)) {
        setPlaceError('Expiry-tracked products require an expiry date (YYYY-MM-DD) on every row.');
        return;
      }
    }

    const parsed = RecordPutawayPlacementSchema.safeParse({
      actualLocationId: actualLocationId.trim(),
      placedUomCode,
      placedQty: Number(placedQty),
      confirmAdvisoryCapacity,
      idempotencyKey: placementIdempotencyKey,
      expectedTaskVersion: task.version,
      tracking: trackingPayload,
    });
    if (!parsed.success) {
      setPlaceError(parsed.error.issues[0]?.message ?? 'Invalid placement input.');
      return;
    }

    setActionBusy(true);
    try {
      await recordPutawayPlacement(task.id, parsed.data);
      pushToast({
        title: 'Physical placement recorded',
        description: `${calculatedBaseQty} ${task.baseUom ?? 'unit'} placed.`,
        tone: 'success',
      });
      setPlaceOpen(false);
      await loadDetail();
    } catch (err) {
      setPlaceError(
        err instanceof ApiClientError ? err.message : 'Unable to record placement.',
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleExceptionSubmit(e: FormEvent) {
    e.preventDefault();
    if (!task) return;
    setExcError(null);
    const parsed = ReportPutawayExceptionSchema.safeParse({
      exceptionType: excType,
      affectedQtyBase: Number(excQty),
      quarantineLocationId: excQuarantineLocId || null,
      reason: excReason,
      expectedTaskVersion: task.version,
    });
    if (!parsed.success) {
      setExcError(parsed.error.issues[0]?.message ?? 'Invalid exception payload.');
      return;
    }
    setActionBusy(true);
    try {
      await reportPutawayException(task.id, parsed.data);
      pushToast({
        title: 'Exception reported',
        description: 'Task placed on exception hold pending supervisor review.',
        tone: 'warning',
      });
      setExcOpen(false);
      await loadDetail();
    } catch (err) {
      setExcError(err instanceof Error ? err.message : 'Unable to report exception.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleResolveSubmit(e: FormEvent) {
    e.preventDefault();
    if (!task || !resolveTarget) return;
    setResolveError(null);
    const parsed = ResolvePutawayExceptionSchema.safeParse({
      resolutionStatus: resolveStatus,
      resolutionNotes: resolveNotes,
      quarantineLocationId: resolveQuarantineLocId || null,
    });
    if (!parsed.success) {
      setResolveError(parsed.error.issues[0]?.message ?? 'Invalid resolution payload.');
      return;
    }
    setActionBusy(true);
    try {
      await resolvePutawayException(task.id, resolveTarget.id, parsed.data);
      pushToast({
        title: 'Exception resolved',
        description: `Resolution: ${PUTAWAY_EXCEPTION_RESOLUTION_LABEL[resolveStatus]}.`,
        tone: 'success',
      });
      setResolveTarget(null);
      await loadDetail();
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : 'Unable to resolve exception.');
    } finally {
      setActionBusy(false);
    }
  }

  function handleCancelPrecheck(e: FormEvent) {
    e.preventDefault();
    if (!task) return;
    setCancelError(null);
    const parsed = CancelPutawayTaskSchema.safeParse({
      reason: cancelReason,
      version: task.version,
    });
    if (!parsed.success) {
      setCancelError(parsed.error.issues[0]?.message ?? 'Cancellation reason must be at least 5 characters.');
      return;
    }
    setCancelConfirmOpen(true);
  }

  async function handleCancelConfirmed() {
    if (!task) return;
    setCancelConfirmOpen(false);
    setActionBusy(true);
    try {
      await cancelPutawayTask(task.id, { reason: cancelReason.trim(), version: task.version });
      pushToast({ title: 'Putaway task cancelled', tone: 'warning' });
      setCancelOpen(false);
      setCancelReason('');
      await loadDetail();
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Unable to cancel task.');
    } finally {
      setActionBusy(false);
    }
  }

  const placementColumns: ColumnDef<PutawayPlacement>[] = [
    {
      key: 'placedAt',
      header: 'Placed At',
      render: (row) => formatDateTime(row.placedAt),
    },
    {
      key: 'actualLocationId',
      header: 'Actual Bin',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 500 }}>
            {locationMap.get(row.actualLocationId) ?? row.actualLocationId.slice(0, 8)}
          </div>
          {row.capacityOverrideAdvisory ? (
            <div className="ops-cell-sub" style={{ color: 'var(--color-warning)' }}>
              Advisory capacity confirmed
            </div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Placed Quantity',
      render: (row) => (
        <div>
          <strong>
            {row.placedQty} {row.placedUomCode}
          </strong>
          <div className="ops-cell-sub">
            {row.placedBaseQty} {task?.baseUom ?? 'unit'} (×{row.uomMultiplierSnapshot})
          </div>
        </div>
      ),
    },
    {
      key: 'tracking',
      header: 'Tracking Evidence',
      render: (row) => {
        if (!row.tracking || row.tracking.length === 0) {
          return <span className="ops-cell-sub">None</span>;
        }
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {row.tracking.map((t) => (
              <span key={t.id} style={{ fontSize: 'var(--text-xs)' }}>
                {t.serialNumber ? `SN: ${t.serialNumber}` : ''}
                {t.batchNumber ? `Lot: ${t.batchNumber}` : ''}
                {t.expiryDate ? ` Exp: ${t.expiryDate}` : ''} ({t.qtyBase})
              </span>
            ))}
          </div>
        );
      },
    },
    {
      key: 'wh06',
      header: 'WH-06 Inventory Posting',
      render: (row) => (
        <div>
          <StatusBadge tone={WH06_POSTING_STATUS_TONE[row.wh06PostingStatus]}>{WH06_POSTING_STATUS_LABEL[row.wh06PostingStatus]}</StatusBadge>
          {row.wh06LedgerRefId ? (
            <div className="ops-cell-sub">Ledger: {row.wh06LedgerRefId.slice(0, 8)}</div>
          ) : null}
        </div>
      ),
    },
  ];

  const exceptionColumns: ColumnDef<PutawayException>[] = [
    {
      key: 'type',
      header: 'Type',
      render: (row) => PUTAWAY_EXCEPTION_TYPE_LABEL[row.exceptionType],
    },
    {
      key: 'qty',
      header: 'Affected Qty',
      render: (row) => `${row.affectedQtyBase} ${task?.baseUom ?? 'unit'}`,
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => (
        <div>
          <div>{row.reason}</div>
          {row.quarantineLocationId ? (
            <div className="ops-cell-sub">
              Quarantine: {locationMap.get(row.quarantineLocationId) ?? row.quarantineLocationId.slice(0, 8)}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Resolution Status',
      render: (row) => (
        <div>
          <StatusBadge tone={PUTAWAY_EXCEPTION_RESOLUTION_TONE[row.resolutionStatus]}>{PUTAWAY_EXCEPTION_RESOLUTION_LABEL[row.resolutionStatus]}</StatusBadge>
          {row.resolutionNotes ? <div className="ops-cell-sub">{row.resolutionNotes}</div> : null}
          {row.wh06ReconciliationRefId ? (
            <div className="ops-cell-sub">WH-06 Ref: {row.wh06ReconciliationRefId.slice(0, 8)}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (row) => {
        if (row.resolutionStatus !== 'pending' || !canManage) return null;
        const isSelfReporter = Boolean(user && row.reportedBy === user.id);
        return (
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 'var(--space-2)' }}>
            {isSelfReporter ? (
              <span className="ops-cell-sub">Self-resolution blocked</span>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => openResolveDrawer(row)}>
                Resolve
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  if (loading) {
    return (
      <AppShell
        title="Putaway Task"
        breadcrumbs={[{ label: 'Putaway & Storage', href: '/putaway' }, { label: 'Loading...' }]}
      >
        <LoadingState message="Loading putaway task details..." />
      </AppShell>
    );
  }

  if (error || !task) {
    return (
      <AppShell
        title="Putaway Task"
        breadcrumbs={[{ label: 'Putaway & Storage', href: '/putaway' }, { label: 'Error' }]}
      >
        <ErrorState
          title="Unable to load putaway task"
          description={error ?? 'Putaway task was not found.'}
          onAction={() => void loadDetail()}
        />
      </AppShell>
    );
  }

  const isAssignedToMe = Boolean(user && task.assignedTo === user.id);
  const canStart =
    canExecute && task.status === 'assigned' && (!task.assignedTo || isAssignedToMe || canManage);
  const canRecordPlacement =
    canExecute &&
    task.status === 'in_progress' &&
    task.outstandingQtyBase > 0 &&
    (!task.assignedTo || isAssignedToMe || canManage);
  const canReportException =
    canExecute &&
    (task.status === 'assigned' || task.status === 'in_progress') &&
    task.outstandingQtyBase > 0;
  const canCancel =
    canManage &&
    task.placedQtyBase === 0 &&
    ['pending', 'assigned', 'in_progress', 'exception_hold'].includes(task.status);

  const physicalStateLabel =
    task.status === 'completed'
      ? 'Putaway Task Completed'
      : task.placedQtyBase > 0
        ? 'Physical Placement Recorded'
        : 'Awaiting Physical Placement';
  const allPlacementsPosted =
    task.placements.length > 0 && task.placements.every((p) => p.wh06PostingStatus === 'posted');

  return (
    <AppShell
      title={task.taskNumber}
      subtitle={`${task.skuCode ?? 'SKU'} — ${task.productName ?? 'Product'}`}
      breadcrumbs={[
        { label: 'Putaway & Storage', href: '/putaway' },
        { label: task.taskNumber },
      ]}
      headerActions={
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          {canExecute && task.status === 'pending' ? (
            <Button variant="primary" size="sm" disabled={actionBusy} onClick={() => void handleClaim()}>
              Claim Task
            </Button>
          ) : null}
          {canManage && ['pending', 'assigned', 'in_progress'].includes(task.status) ? (
            <Button variant="secondary" size="sm" disabled={actionBusy} onClick={openAssignDrawer}>
              Assign / Reassign
            </Button>
          ) : null}
          {canStart ? (
            <Button variant="primary" size="sm" disabled={actionBusy} onClick={() => void handleStart()}>
              Start Task
            </Button>
          ) : null}
          {canRecordPlacement ? (
            <Button variant="primary" size="sm" disabled={actionBusy} onClick={openPlaceDrawer}>
              Record Placement
            </Button>
          ) : null}
          {canReportException ? (
            <Button variant="secondary" size="sm" disabled={actionBusy} onClick={openExceptionDrawer}>
              Report Exception
            </Button>
          ) : null}
          {canCancel ? (
            <Button
              variant="danger"
              size="sm"
              disabled={actionBusy}
              onClick={() => {
                setCancelReason('');
                setCancelError(null);
                setCancelOpen(true);
              }}
            >
              Cancel Remainder
            </Button>
          ) : null}
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {/* Status & Handoff Separation Banner */}
        <Card>
          <CardHeader
            title="Execution & WH-06 Handoff State"
            actions={
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <StatusBadge tone={PUTAWAY_PRIORITY_TONE[task.priority]}>{PUTAWAY_PRIORITY_LABEL[task.priority]}</StatusBadge>
                <StatusBadge tone={PUTAWAY_TASK_STATUS_TONE[task.status]}>{PUTAWAY_TASK_STATUS_LABEL[task.status]}</StatusBadge>
              </div>
            }
          />
          <CardBody>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: 'var(--space-3)',
              }}
            >
              <div>
                <div className="ops-cell-sub">Target Qty</div>
                <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>
                  {task.targetQtyBase} {task.baseUom ?? 'unit'}
                </div>
              </div>
              <div>
                <div className="ops-cell-sub">Placed Qty (Physical)</div>
                <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>
                  {task.placedQtyBase} {task.baseUom ?? 'unit'}
                </div>
              </div>
              <div>
                <div className="ops-cell-sub">Outstanding Qty</div>
                <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>
                  {task.outstandingQtyBase} {task.baseUom ?? 'unit'}
                </div>
              </div>
              <div>
                <div className="ops-cell-sub">Adjustment Pending / Reconciled</div>
                <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>
                  {task.adjustmentPendingQtyBase} / {task.reconciledQtyBase}
                </div>
              </div>
              <div>
                <div className="ops-cell-sub">Physical Execution</div>
                <StatusBadge tone={task.status === 'completed' ? 'success' : 'info'}>{physicalStateLabel}</StatusBadge>
              </div>
              <div>
                <div className="ops-cell-sub">WH-06 Inventory Posting</div>
                <StatusBadge tone={task.wh06ReconciliationRefId || allPlacementsPosted ? 'success' : 'warning'}>{
                  task.wh06ReconciliationRefId || allPlacementsPosted
                    ? 'WH-06 Posting Confirmed'
                    : 'WH-06 Posting Pending'
                }</StatusBadge>
              </div>
            </div>
          </CardBody>
        </Card>

        {/* Task Context */}
        <Card>
          <CardHeader title="Task & Product Context" />
          <CardBody>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 'var(--space-3)',
              }}
            >
              <div>
                <div className="ops-cell-sub">Warehouse</div>
                <div>{warehouseLabel}</div>
              </div>
              <div>
                <div className="ops-cell-sub">Client</div>
                <div>{clientLabel}</div>
              </div>
              <div>
                <div className="ops-cell-sub">Source GRN / Receipt Line</div>
                <div>
                  <Link to={`/inbound/receipts/${task.receiptId}`} className="ops-link">
                    {task.grnNumber ?? task.receiptId.slice(0, 8)}
                  </Link>{' '}
                  <span className="ops-cell-sub">({task.receiptLineId.slice(0, 8)})</span>
                </div>
              </div>
              <div>
                <div className="ops-cell-sub">Source Receiving Location</div>
                <div>
                  {task.sourceLocationCode ??
                    locationMap.get(task.sourceLocationId) ??
                    task.sourceLocationId}
                </div>
              </div>
              <div>
                <div className="ops-cell-sub">Planned Destination (Advisory)</div>
                <div>
                  {task.plannedLocationCode ??
                    (task.plannedLocationId
                      ? locationMap.get(task.plannedLocationId) ?? task.plannedLocationId
                      : 'Unplanned')}
                </div>
              </div>
              <div>
                <div className="ops-cell-sub">Assigned Operator</div>
                <div>
                  {!task.assignedTo
                    ? 'Unassigned'
                    : isAssignedToMe
                      ? `Me${task.assignedToName ? ` (${task.assignedToName})` : ''}`
                      : task.assignedToName ?? task.assignedTo}
                </div>
              </div>
              {product ? (
                <div>
                  <div className="ops-cell-sub">Handling & Tracking</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '2px' }}>
                    <StatusBadge tone="info">{product.environmentType}</StatusBadge>
                    <StatusBadge tone="neutral">{product.hazardClass}</StatusBadge>
                    {product.trackBatch ? <StatusBadge tone="warning">Batch</StatusBadge> : null}
                    {product.trackSerial ? <StatusBadge tone="warning">Serial</StatusBadge> : null}
                    {product.trackExpiry ? <StatusBadge tone="warning">Expiry</StatusBadge> : null}
                  </div>
                </div>
              ) : null}
            </div>
            {task.cancelReason ? (
              <div style={{ marginTop: 'var(--space-3)' }}>
                <Alert tone="danger" title="Cancelled">
                  {task.cancelReason} ({formatDateTime(task.cancelledAt)})
                </Alert>
              </div>
            ) : null}
          </CardBody>
        </Card>

        {/* Immutable Physical Placement History */}
        <Card>
          <CardHeader
            title={`Physical Placement History (${task.placements.length})`}
            description="Authoritative, immutable physical execution evidence. Completed placements cannot be edited."
          />
          <CardBody>
            <DataTable
              columns={placementColumns}
              rows={task.placements}
              getRowKey={(row) => row.id}
              emptyTitle="No physical placements recorded yet"
              emptyDescription="Start the task and record one or more bin placements."
            />
          </CardBody>
        </Card>

        {/* Exceptions */}
        <Card>
          <CardHeader
            title={`Exceptions & Holds (${task.exceptions.length})`}
            description="Supervisor exception review governs putaway workflow; inventory adjustment reconciliation remains under WH-06 authority."
          />
          <CardBody>
            <DataTable
              columns={exceptionColumns}
              rows={task.exceptions}
              getRowKey={(row) => row.id}
              emptyTitle="No exceptions reported"
              emptyDescription="Shortfalls, damaged staging stock, tracking mismatches, or blocked destinations appear here."
            />
          </CardBody>
        </Card>
      </div>

      {/* Assign / Reassign Drawer */}
      <Drawer open={assignOpen} title="Assign / Reassign Putaway Task" onClose={() => setAssignOpen(false)}>
        <form
          onSubmit={(e) => void handleAssignSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
        >
          {assignError ? (
            <Alert tone="danger" title="Assignment error">
              {assignError}
            </Alert>
          ) : null}
          <FormField
            label="Operator"
            id="assign-operator-id"
            helperText="Eligible execution operators scoped to this warehouse."
          >
            <Select
              id="assign-operator-id"
              value={assignTo}
              onChange={(e) => setAssignTo(e.target.value)}
              options={[
                { value: '', label: 'Unassigned' },
                ...operators.map((op) => ({
                  value: op.id,
                  label: `${op.fullName} (${op.roles.join(', ')})`,
                })),
              ]}
            />
          </FormField>
          <FormField label="Planned Destination (Advisory)" id="assign-planned-loc">
            <Select
              id="assign-planned-loc"
              value={assignPlannedLocId}
              onChange={(e) => setAssignPlannedLocId(e.target.value)}
              options={[
                { value: '', label: 'None' },
                ...storageLocations.map((l) => ({
                  value: l.id,
                  label: `${l.locationCode} (${l.locationType})`,
                })),
              ]}
            />
          </FormField>
          <FormField label="Priority" id="assign-priority">
            <Select
              id="assign-priority"
              value={assignPriority}
              onChange={(e) => setAssignPriority(e.target.value as PutawayPriority)}
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'high', label: 'High' },
                { value: 'urgent', label: 'Urgent' },
              ]}
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionBusy}>
              {actionBusy ? 'Saving...' : 'Save Assignment'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Record Placement Drawer */}
      <Drawer open={placeOpen} title="Record Physical Placement" onClose={() => setPlaceOpen(false)}>
        <form
          onSubmit={(e) => void handlePlacementSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
        >
          <Alert tone="info" title={`Outstanding: ${task.outstandingQtyBase} ${task.baseUom ?? 'unit'}`}>
            Multi-bin putaway is supported: record partial quantities across multiple storage bins.
            Environment &amp; hazard mismatches are hard-blocked by the backend.
          </Alert>

          {placeError ? (
            <Alert tone="danger" title="Placement rejected">
              {placeError}
            </Alert>
          ) : null}

          <FormField label="Actual Destination Bin" id="place-location">
            {storageLocations.length > 0 ? (
              <Select
                id="place-location"
                value={actualLocationId}
                onChange={(e) => setActualLocationId(e.target.value)}
                options={storageLocations.map((l) => ({
                  value: l.id,
                  label: `${l.locationCode} — ${l.locationType} (${l.capacityEnforcement})`,
                }))}
              />
            ) : (
              <LocationLookup
                id="place-location"
                warehouseId={task?.warehouseId ?? ''}
                value={actualLocationId}
                onChange={setActualLocationId}
                emptyOptionLabel="Select destination bin..."
              />
            )}
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField label="Placed UOM" id="place-uom">
              <Select
                id="place-uom"
                value={placedUomCode}
                onChange={(e) => setPlacedUomCode(e.target.value)}
                options={uomOptions.map((u) => ({ value: u.code, label: u.label }))}
              />
            </FormField>
            <FormField
              label="Placed Quantity"
              id="place-qty"
              helperText={`Base equivalent: ${calculatedBaseQty} ${task.baseUom ?? 'unit'}`}
            >
              <Input
                id="place-qty"
                type="number"
                step="any"
                min="0.0001"
                value={placedQty}
                onChange={(e) => setPlacedQty(e.target.value)}
                required
              />
            </FormField>
          </div>

          <Checkbox
            label="Confirm advisory capacity override (only applies to advisory-capacity bins)"
            checked={confirmAdvisoryCapacity}
            onChange={(e) => setConfirmAdvisoryCapacity(e.target.checked)}
          />

          {/* Tracking Section */}
          {(product?.trackBatch || product?.trackSerial || product?.trackExpiry || trackingRows.length > 0) ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 'var(--text-sm)' }}>Tracking Entries</strong>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setTrackingRows((prev) => [
                      ...prev,
                      {
                        batchNumber: '',
                        serialNumber: '',
                        expiryDate: '',
                        qtyBase: product?.trackSerial ? '1' : String(calculatedBaseQty || 1),
                      },
                    ])
                  }
                >
                  <Plus size={14} aria-hidden="true" /> Add Row
                </Button>
              </div>
              {trackingRows.map((row, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr 1fr 80px auto',
                    gap: 'var(--space-2)',
                    alignItems: 'center',
                  }}
                >
                  <Input
                    aria-label={`Tracking row ${idx + 1} batch`}
                    placeholder="Batch"
                    value={row.batchNumber}
                    onChange={(e) =>
                      setTrackingRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, batchNumber: e.target.value } : r)),
                      )
                    }
                  />
                  <Input
                    aria-label={`Tracking row ${idx + 1} serial`}
                    placeholder="Serial"
                    value={row.serialNumber}
                    onChange={(e) =>
                      setTrackingRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, serialNumber: e.target.value } : r)),
                      )
                    }
                  />
                  <Input
                    aria-label={`Tracking row ${idx + 1} expiry`}
                    placeholder="YYYY-MM-DD"
                    value={row.expiryDate}
                    onChange={(e) =>
                      setTrackingRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, expiryDate: e.target.value } : r)),
                      )
                    }
                  />
                  <Input
                    aria-label={`Tracking row ${idx + 1} qty`}
                    type="number"
                    step="any"
                    value={row.qtyBase}
                    disabled={Boolean(product?.trackSerial)}
                    onChange={(e) =>
                      setTrackingRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, qtyBase: e.target.value } : r)),
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove tracking row ${idx + 1}`}
                    onClick={() =>
                      setTrackingRows((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
            </div>
          ) : null}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setPlaceOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionBusy}>
              {actionBusy ? 'Recording...' : 'Submit Placement'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Report Exception Drawer */}
      <Drawer open={excOpen} title="Report Putaway Exception" onClose={() => setExcOpen(false)}>
        <form
          onSubmit={(e) => void handleExceptionSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
        >
          {excError ? (
            <Alert tone="danger" title="Exception report failed">
              {excError}
            </Alert>
          ) : null}
          <FormField label="Exception Type" id="exc-type">
            <Select
              id="exc-type"
              value={excType}
              onChange={(e) => setExcType(e.target.value as PutawayExceptionType)}
              options={[
                { value: 'shortfall', label: 'Shortfall' },
                { value: 'damaged_in_staging', label: 'Damaged in Staging' },
                { value: 'tracking_mismatch', label: 'Tracking Mismatch' },
                { value: 'destination_blocked', label: 'Destination Blocked' },
              ]}
            />
          </FormField>
          <FormField label="Affected Qty (Base)" id="exc-qty">
            <Input
              id="exc-qty"
              type="number"
              step="any"
              min="0.0001"
              value={excQty}
              onChange={(e) => setExcQty(e.target.value)}
              required
            />
          </FormField>
          {quarantineLocations.length > 0 ? (
            <FormField label="Quarantine Location (Optional)" id="exc-quarantine">
              <Select
                id="exc-quarantine"
                value={excQuarantineLocId}
                onChange={(e) => setExcQuarantineLocId(e.target.value)}
                options={[
                  { value: '', label: 'None' },
                  ...quarantineLocations.map((l) => ({
                    value: l.id,
                    label: `${l.locationCode} (${l.locationType})`,
                  })),
                ]}
              />
            </FormField>
          ) : null}
          <FormField label="Reason" id="exc-reason">
            <Textarea
              id="exc-reason"
              value={excReason}
              onChange={(e) => setExcReason(e.target.value)}
              placeholder="Describe the physical discrepancy or blockage (min 5 chars)"
              required
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setExcOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionBusy}>
              {actionBusy ? 'Submitting...' : 'Report Exception'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Resolve Exception Drawer */}
      <Drawer
        open={resolveTarget !== null}
        title="Resolve Putaway Exception"
        onClose={() => setResolveTarget(null)}
      >
        <form
          onSubmit={(e) => void handleResolveSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
        >
          <Alert tone="info" title="Authority Boundary">
            Supervisor resolution updates the putaway task workflow only; it does not perform WH-06
            inventory ledger reconciliation.
          </Alert>
          {resolveError ? (
            <Alert tone="danger" title="Resolution failed">
              {resolveError}
            </Alert>
          ) : null}
          <FormField label="Resolution Outcome" id="resolve-status">
            <Select
              id="resolve-status"
              value={resolveStatus}
              onChange={(e) =>
                setResolveStatus(
                  e.target.value as 'reopened' | 'quarantined' | 'escalated_to_wh06' | 'rejected',
                )
              }
              options={[
                { value: 'reopened', label: 'Reopen Task for Putaway' },
                { value: 'quarantined', label: 'Move to Quarantine' },
                { value: 'escalated_to_wh06', label: 'Send to inventory review' },
                { value: 'rejected', label: 'Reject Exception' },
              ]}
            />
          </FormField>
          {resolveStatus === 'quarantined' && quarantineLocations.length > 0 ? (
            <FormField label="Quarantine Location" id="resolve-quarantine">
              <Select
                id="resolve-quarantine"
                value={resolveQuarantineLocId}
                onChange={(e) => setResolveQuarantineLocId(e.target.value)}
                options={[
                  { value: '', label: 'Select quarantine location' },
                  ...quarantineLocations.map((l) => ({
                    value: l.id,
                    label: `${l.locationCode}`,
                  })),
                ]}
              />
            </FormField>
          ) : null}
          <FormField label="Resolution Notes" id="resolve-notes">
            <Textarea
              id="resolve-notes"
              value={resolveNotes}
              onChange={(e) => setResolveNotes(e.target.value)}
              placeholder="Supervisor verification notes (min 5 chars)"
              required
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setResolveTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionBusy}>
              {actionBusy ? 'Resolving...' : 'Confirm Resolution'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Cancel Remainder Drawer + Confirmation */}
      <Drawer
        open={cancelOpen}
        title="Cancel Unplaced Remainder"
        onClose={() => setCancelOpen(false)}
      >
        <form
          onSubmit={handleCancelPrecheck}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
        >
          <Alert tone="warning" title="Irreversible Action">
            Cancelling stops further placements on the unplaced remainder ({task.outstandingQtyBase}{' '}
            {task.baseUom ?? 'unit'}). Already recorded placements remain immutable.
          </Alert>
          {cancelError ? (
            <Alert tone="danger" title="Validation error">
              {cancelError}
            </Alert>
          ) : null}
          <FormField label="Cancellation Reason" id="cancel-reason">
            <Textarea
              id="cancel-reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Enter cancellation reason (min 5 chars)"
              required
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Back
            </Button>
            <Button type="submit" variant="danger" disabled={actionBusy}>
              Review Cancellation
            </Button>
          </div>
        </form>
      </Drawer>

      <ConfirmationDialog
        open={cancelConfirmOpen}
        title="Confirm Putaway Task Cancellation"
        description={`Cancel remaining unplaced quantity on ${task.taskNumber}? This action cannot be undone.`}
        confirmLabel="Cancel Task"
        destructive
        onCancel={() => setCancelConfirmOpen(false)}
        onConfirm={() => void handleCancelConfirmed()}
      />
    </AppShell>
  );
}
