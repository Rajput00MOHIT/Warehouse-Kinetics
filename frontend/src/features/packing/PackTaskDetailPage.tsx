import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  WH10_EXECUTE_ROLES,
  WH10_MANAGE_ROLES,
  type PackException,
  type PackExceptionResolutionAction,
  type PackExceptionType,
  type PackPackage,
  type PackPackageStatus,
  type PackTask,
  type PackTaskLine,
  type PackTaskStatus,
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
import { ApiClientError } from '../../services/apiClient.js';
import {
  assignPackTask,
  cancelPackTask,
  claimPackTask,
  completePackTask,
  createPackPackage,
  getCartonRecommendation,
  getPackTask,
  listPackExceptions,
  listPackingOperators,
  packItem,
  reportPackException,
  resolvePackException,
  sealPackPackage,
  startPackTask,
  voidPackPackage,
  type CartonizationRecommendation,
  type PackingOperatorOption,
} from '../../services/wh10Client.js';

const TASK_STATUS_TONE: Record<PackTaskStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  pending: 'neutral',
  assigned: 'info',
  in_progress: 'info',
  packed: 'success',
  exception_hold: 'warning',
  cancelled: 'danger',
};

const PACKAGE_STATUS_TONE: Record<PackPackageStatus, 'info' | 'success' | 'danger'> = {
  open: 'info',
  sealed: 'success',
  voided: 'danger',
};

function createPackIdempotencyKey(lineId: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `wh10-pack-${lineId.slice(0, 8)}-${crypto.randomUUID()}`;
  }
  return `wh10-pack-${lineId.slice(0, 8)}-${Date.now()}`;
}

function parseOptionalPositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 ? num : Number.NaN;
}

export function PackTaskDetailPage() {
  const { taskId = '' } = useParams<{ taskId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canManage = hasAnyRole(WH10_MANAGE_ROLES);
  const canExecute = hasAnyRole(WH10_EXECUTE_ROLES);

  const [task, setTask] = useState<PackTask | null>(null);
  const [exceptions, setExceptions] = useState<PackException[]>([]);
  const [operators, setOperators] = useState<PackingOperatorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);

  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedOperatorId, setSelectedOperatorId] = useState('');
  const [assignError, setAssignError] = useState<string | null>(null);

  const [createPkgOpen, setCreatePkgOpen] = useState(false);
  const [cartonTypeCode, setCartonTypeCode] = useState('');
  const [pkgWeight, setPkgWeight] = useState('');
  const [pkgLength, setPkgLength] = useState('');
  const [pkgWidth, setPkgWidth] = useState('');
  const [pkgHeight, setPkgHeight] = useState('');
  const [createPkgError, setCreatePkgError] = useState<string | null>(null);

  const [sealingPkg, setSealingPkg] = useState<PackPackage | null>(null);
  const [sealWeight, setSealWeight] = useState('');
  const [sealLength, setSealLength] = useState('');
  const [sealWidth, setSealWidth] = useState('');
  const [sealHeight, setSealHeight] = useState('');
  const [sealError, setSealError] = useState<string | null>(null);

  const [voidingPkg, setVoidingPkg] = useState<PackPackage | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);

  const [packingLine, setPackingLine] = useState<PackTaskLine | null>(null);
  const [packPkgId, setPackPkgId] = useState('');
  const [packScanInput, setPackScanInput] = useState('');
  const [packQty, setPackQty] = useState('');
  const [packBatch, setPackBatch] = useState('');
  const [packSerial, setPackSerial] = useState('');
  const [packIdemKey, setPackIdemKey] = useState('');
  const [packError, setPackError] = useState<string | null>(null);

  const [excDrawerOpen, setExcDrawerOpen] = useState(false);
  const [excLineId, setExcLineId] = useState('');
  const [excPackageId, setExcPackageId] = useState('');
  const [excType, setExcType] = useState<PackExceptionType>('damaged_at_pack');
  const [excQty, setExcQty] = useState('1');
  const [excReason, setExcReason] = useState('');
  const [excError, setExcError] = useState<string | null>(null);

  const [resolvingExc, setResolvingExc] = useState<PackException | null>(null);
  const [resAction, setResAction] = useState<PackExceptionResolutionAction>('short_close');
  const [resNotes, setResNotes] = useState('');
  const [resError, setResError] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cartonRec, setCartonRec] = useState<CartonizationRecommendation | null>(null);

  const loadAll = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const [t, excRes] = await Promise.all([
        getPackTask(taskId),
        listPackExceptions({ taskId, page: 1, pageSize: 50 }),
      ]);
      setTask(t);
      setExceptions(excRes.items);
      getCartonRecommendation(taskId)
        .then(setCartonRec)
        .catch(() => setCartonRec(null));
      if (canManage) {
        listPackingOperators(t.warehouseId)
          .then((res) => setOperators(res.items))
          .catch(() => {
            // Optional operator list
          });
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load pack task.');
    } finally {
      setLoading(false);
    }
  }, [taskId, canManage]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function runTaskAction(
    label: string,
    fn: () => Promise<PackTask>,
  ) {
    if (actionPending) return;
    setActionPending(true);
    try {
      await fn();
      pushToast({ tone: 'success', title: `${label} succeeded` });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: `${label} failed`,
        description: err instanceof ApiClientError ? err.message : 'Operation failed.',
      });
    } finally {
      setActionPending(false);
    }
  }

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    if (!task || !selectedOperatorId || actionPending) return;
    setAssignError(null);
    setActionPending(true);
    try {
      await assignPackTask(task.id, {
        assignToUserId: selectedOperatorId,
        version: task.version,
      });
      pushToast({ tone: 'success', title: 'Pack task assigned' });
      setAssignOpen(false);
      await loadAll();
    } catch (err) {
      setAssignError(err instanceof ApiClientError ? err.message : 'Failed to assign task.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleCreatePackage(e: FormEvent) {
    e.preventDefault();
    if (!task || actionPending) return;
    setCreatePkgError(null);

    const w = parseOptionalPositiveNumber(pkgWeight);
    const l = parseOptionalPositiveNumber(pkgLength);
    const wd = parseOptionalPositiveNumber(pkgWidth);
    const h = parseOptionalPositiveNumber(pkgHeight);
    if ([w, l, wd, h].some((v) => Number.isNaN(v))) {
      setCreatePkgError('Weight and dimensions must be positive numbers when provided.');
      return;
    }

    setActionPending(true);
    try {
      const created = await createPackPackage(task.id, {
        cartonTypeCode: cartonTypeCode.trim() || null,
        weightKg: w,
        lengthCm: l,
        widthCm: wd,
        heightCm: h,
        version: task.version,
      });
      pushToast({
        tone: 'success',
        title: 'Package created',
        description: `${created.packageNumber} (${created.lpnCode})`,
      });
      setCreatePkgOpen(false);
      setCartonTypeCode('');
      setPkgWeight('');
      setPkgLength('');
      setPkgWidth('');
      setPkgHeight('');
      await loadAll();
    } catch (err) {
      setCreatePkgError(err instanceof ApiClientError ? err.message : 'Failed to create package.');
    } finally {
      setActionPending(false);
    }
  }

  function openPackItemDrawer(line: PackTaskLine) {
    const openPackages = (task?.packages ?? []).filter((p) => p.status === 'open');
    const remaining = Math.max(0, Math.round((line.pickedBaseQty - line.packedBaseQty) * 10000) / 10000);
    setPackingLine(line);
    setPackPkgId(openPackages[0]?.id ?? '');
    setPackScanInput(line.skuCode ?? line.productId);
    setPackQty(line.serialNumber ? '1' : String(remaining));
    setPackBatch(line.batchNumber ?? '');
    setPackSerial(line.serialNumber ?? '');
    setPackIdemKey(createPackIdempotencyKey(line.id));
    setPackError(null);
  }

  async function handlePackItem(e: FormEvent) {
    e.preventDefault();
    if (!task || !packingLine || actionPending) return;
    setPackError(null);

    if (!packPkgId) {
      setPackError('Select an open package first (or create one).');
      return;
    }

    const scanVal = packScanInput.trim();
    const expectedSku = packingLine.skuCode?.trim();
    if (
      scanVal !== packingLine.productId &&
      (!expectedSku || scanVal.toLowerCase() !== expectedSku.toLowerCase())
    ) {
      setPackError(
        `Scanned SKU/Product (${scanVal || 'empty'}) does not match line ${expectedSku ?? packingLine.productId}.`,
      );
      return;
    }

    const qty = Number(packQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setPackError('Packed quantity must be greater than zero.');
      return;
    }

    setActionPending(true);
    try {
      const result = await packItem(task.id, {
        packageId: packPkgId,
        taskLineId: packingLine.id,
        productId: packingLine.productId,
        packedQtyBase: qty,
        batchNumber: packBatch.trim() || null,
        serialNumber: packSerial.trim() || null,
        idempotencyKey: packIdemKey,
        version: task.version,
      });
      pushToast({
        tone: 'success',
        title: result.idempotentReplay ? 'Pack confirmation replayed' : 'Item packed into package',
        description: `${result.packedQtyBase} ${result.baseUom} confirmed.`,
      });
      setPackingLine(null);
      await loadAll();
    } catch (err) {
      setPackError(err instanceof ApiClientError ? err.message : 'Failed to pack item.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleSealPackage(e: FormEvent) {
    e.preventDefault();
    if (!sealingPkg || actionPending) return;
    setSealError(null);

    const w = parseOptionalPositiveNumber(sealWeight);
    const l = parseOptionalPositiveNumber(sealLength);
    const wd = parseOptionalPositiveNumber(sealWidth);
    const h = parseOptionalPositiveNumber(sealHeight);
    if ([w, l, wd, h].some((v) => Number.isNaN(v))) {
      setSealError('Weight and dimensions must be positive numbers when provided.');
      return;
    }

    setActionPending(true);
    try {
      const sealed = await sealPackPackage(sealingPkg.id, {
        weightKg: w,
        lengthCm: l,
        widthCm: wd,
        heightCm: h,
        version: sealingPkg.version,
      });
      pushToast({
        tone: 'success',
        title: 'Package sealed',
        description: `${sealed.packageNumber} (${sealed.lpnCode}) is ready for dispatch.`,
      });
      setSealingPkg(null);
      await loadAll();
    } catch (err) {
      setSealError(err instanceof ApiClientError ? err.message : 'Failed to seal package.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleVoidPackage(e: FormEvent) {
    e.preventDefault();
    if (!voidingPkg || actionPending) return;
    setVoidError(null);
    if (voidReason.trim().length < 3) {
      setVoidError('Void reason must be at least 3 characters.');
      return;
    }

    setActionPending(true);
    try {
      const voided = await voidPackPackage(voidingPkg.id, {
        voidReason: voidReason.trim(),
        version: voidingPkg.version,
      });
      pushToast({
        tone: 'warning',
        title: 'Package voided',
        description: `${voided.packageNumber} voided. Packed quantities returned to task lines.`,
      });
      setVoidingPkg(null);
      setVoidReason('');
      await loadAll();
    } catch (err) {
      setVoidError(err instanceof ApiClientError ? err.message : 'Failed to void package.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleReportException(e: FormEvent) {
    e.preventDefault();
    if (!task || actionPending) return;
    setExcError(null);

    const qty = Number(excQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setExcError('Affected quantity must be greater than zero.');
      return;
    }
    if (excReason.trim().length < 3) {
      setExcError('Reason must be at least 3 characters.');
      return;
    }

    setActionPending(true);
    try {
      await reportPackException(task.id, {
        taskLineId: excLineId || null,
        packageId: excPackageId || null,
        exceptionType: excType,
        affectedQtyBase: qty,
        reason: excReason.trim(),
        version: task.version,
      });
      pushToast({
        tone: 'warning',
        title: 'Pack exception reported',
        description: 'Task placed on exception_hold pending supervisor resolution.',
      });
      setExcDrawerOpen(false);
      setExcReason('');
      await loadAll();
    } catch (err) {
      setExcError(err instanceof ApiClientError ? err.message : 'Failed to report exception.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleResolveException(e: FormEvent) {
    e.preventDefault();
    if (!resolvingExc || actionPending) return;
    setResError(null);
    if (resNotes.trim().length < 3) {
      setResError('Resolution notes must be at least 3 characters.');
      return;
    }
    setActionPending(true);
    try {
      await resolvePackException(resolvingExc.id, {
        resolutionAction: resAction,
        resolutionNotes: resNotes.trim(),
      });
      pushToast({ tone: 'success', title: 'Exception resolved' });
      setResolvingExc(null);
      setResNotes('');
      await loadAll();
    } catch (err) {
      setResError(err instanceof ApiClientError ? err.message : 'Failed to resolve exception.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleCancelTask(e: FormEvent) {
    e.preventDefault();
    if (!task || actionPending) return;
    setCancelError(null);
    if (cancelReason.trim().length < 3) {
      setCancelError('Cancel reason must be at least 3 characters.');
      return;
    }
    setActionPending(true);
    try {
      await cancelPackTask(task.id, {
        cancelReason: cancelReason.trim(),
        version: task.version,
      });
      pushToast({ tone: 'warning', title: 'Pack task cancelled' });
      setCancelOpen(false);
      setCancelReason('');
      await loadAll();
    } catch (err) {
      setCancelError(err instanceof ApiClientError ? err.message : 'Failed to cancel task.');
    } finally {
      setActionPending(false);
    }
  }

  if (loading) {
    return (
      <AppShell
        title="Pack Task"
        breadcrumbs={[{ label: 'Operations' }, { label: 'Packing' }, { label: 'Task' }]}
      >
        <LoadingState message="Loading pack task details..." />
      </AppShell>
    );
  }

  if (error || !task) {
    return (
      <AppShell
        title="Pack Task"
        breadcrumbs={[{ label: 'Operations' }, { label: 'Packing' }, { label: 'Task' }]}
      >
        <ErrorState
          title="Could not load pack task"
          description={error ?? 'Pack task not found.'}
          actionLabel="Retry"
          onAction={() => void loadAll()}
        />
      </AppShell>
    );
  }

  const lines = task.lines ?? [];
  const pkgs = task.packages ?? [];
  const openPackages = pkgs.filter((p) => p.status === 'open');
  const sealedPackages = pkgs.filter((p) => p.status === 'sealed');
  const totalPacked = lines.reduce((sum, l) => sum + l.packedBaseQty, 0);
  const allLinesSatisfied = lines.every((l) => ['packed', 'short_closed', 'cancelled'].includes(l.status));
  const canCompleteTask =
    canExecute &&
    task.status === 'in_progress' &&
    allLinesSatisfied &&
    openPackages.length === 0 &&
    (totalPacked === 0 || sealedPackages.length > 0);
  const canCancelTask =
    canManage &&
    !['packed', 'cancelled'].includes(task.status) &&
    totalPacked === 0 &&
    pkgs.every((p) => p.status === 'voided');

  const lineColumns: ColumnDef<PackTaskLine>[] = [
    { key: 'skuCode', header: 'SKU', render: (l) => l.skuCode ?? l.productId.slice(0, 8) },
    { key: 'productName', header: 'Product', render: (l) => l.productName ?? '—' },
    { key: 'pickedBaseQty', header: 'Picked', render: (l) => `${l.pickedBaseQty} ${l.baseUom}` },
    { key: 'packedBaseQty', header: 'Packed', render: (l) => `${l.packedBaseQty} ${l.baseUom}` },
    {
      key: 'remainingQty',
      header: 'Remaining',
      render: (l) => {
        const rem = Math.max(0, Math.round((l.pickedBaseQty - l.packedBaseQty) * 10000) / 10000);
        return `${rem} ${l.baseUom}`;
      },
    },
    {
      key: 'tracking',
      header: 'Batch / Serial',
      render: (l) => [l.batchNumber, l.serialNumber].filter(Boolean).join(' / ') || '—',
    },
    {
      key: 'status',
      header: 'Status',
      render: (l) => (
        <StatusBadge tone={l.status === 'packed' ? 'success' : l.status === 'cancelled' ? 'danger' : 'info'}>
          {l.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (l) => {
        const canPackLine =
          canExecute &&
          task.status === 'in_progress' &&
          ['pending', 'in_progress'].includes(l.status) &&
          l.packedBaseQty < l.pickedBaseQty;
        return (
          <div className="flex items-center gap-2">
            {canPackLine && (
              <Button
                size="sm"
                variant="primary"
                disabled={openPackages.length === 0 || actionPending}
                title={openPackages.length === 0 ? 'Create an open package first' : undefined}
                onClick={() => openPackItemDrawer(l)}
              >
                Pack Item
              </Button>
            )}
            {canExecute && ['assigned', 'in_progress', 'exception_hold'].includes(task.status) && (
              <Button
                size="sm"
                variant="secondary"
                disabled={actionPending}
                onClick={() => {
                  setExcLineId(l.id);
                  setExcPackageId('');
                  setExcQty('1');
                  setExcReason('');
                  setExcError(null);
                  setExcDrawerOpen(true);
                }}
              >
                Exception
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const exceptionColumns: ColumnDef<PackException>[] = [
    { key: 'exceptionType', header: 'Type', render: (ex) => ex.exceptionType.replace(/_/g, ' ') },
    { key: 'affectedQtyBase', header: 'Qty', render: (ex) => String(ex.affectedQtyBase) },
    { key: 'reason', header: 'Reason', render: (ex) => ex.reason },
    {
      key: 'resolutionStatus',
      header: 'Status',
      render: (ex) => <StatusBadge tone={ex.resolutionStatus === 'open' ? 'warning' : 'success'}>{ex.resolutionStatus}</StatusBadge>,
    },
    {
      key: 'actions',
      header: 'Action',
      render: (ex) => {
        const isSelf = ex.reportedBy === user?.id;
        return canManage && ex.resolutionStatus === 'open' ? (
          <Button
            size="sm"
            variant="primary"
            disabled={isSelf || actionPending}
            onClick={() => {
              setResolvingExc(ex);
              setResNotes('');
              setResError(null);
            }}
          >
            {isSelf ? 'Self-Resolve Blocked' : 'Resolve'}
          </Button>
        ) : (
          <span>{ex.resolutionNotes ?? '—'}</span>
        );
      },
    },
  ];

  return (
    <AppShell
      title={task.taskNumber}
      subtitle={`Order ${task.orderNumber ?? task.orderId} • ${task.warehouseCode ?? ''} • ${task.clientCode ?? ''}`}
      breadcrumbs={[
        { label: 'Operations' },
        { label: 'Packing & Cartonization' },
        { label: task.taskNumber },
      ]}
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => navigate('/packing')}>
            Back to Queue
          </Button>
          {canManage && ['pending', 'assigned'].includes(task.status) && (
            <Button
              variant="secondary"
              disabled={actionPending}
              onClick={() => {
                setSelectedOperatorId(task.assignedTo ?? operators[0]?.id ?? '');
                setAssignError(null);
                setAssignOpen(true);
              }}
            >
              Assign
            </Button>
          )}
          {canExecute && task.status === 'pending' && (
            <Button
              variant="primary"
              disabled={actionPending}
              onClick={() => void runTaskAction('Claim task', () => claimPackTask(task.id, { version: task.version }))}
            >
              Claim
            </Button>
          )}
          {canExecute && ['pending', 'assigned'].includes(task.status) && (
            <Button
              variant="primary"
              disabled={actionPending}
              onClick={() => void runTaskAction('Start task', () => startPackTask(task.id, { version: task.version }))}
            >
              Start Packing
            </Button>
          )}
          {canExecute && task.status === 'in_progress' && (
            <Button
              variant="primary"
              disabled={!canCompleteTask || actionPending}
              title={
                !canCompleteTask
                  ? 'All lines must be packed/short-closed and all open packages sealed or voided'
                  : undefined
              }
              onClick={() =>
                void runTaskAction('Complete packing', () => completePackTask(task.id, { version: task.version }))
              }
            >
              Complete Packing
            </Button>
          )}
          {canCancelTask && (
            <Button
              variant="danger"
              disabled={actionPending}
              onClick={() => {
                setCancelReason('');
                setCancelError(null);
                setCancelOpen(true);
              }}
            >
              Cancel Task
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-5">
          <div>
            <div className="text-xs text-slate-500">Status</div>
            <div className="mt-1">
              <StatusBadge tone={TASK_STATUS_TONE[task.status]}>{task.status.replace(/_/g, ' ')}</StatusBadge>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Priority</div>
            <div className="mt-1 font-medium capitalize">{task.priority}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Assigned Operator</div>
            <div className="mt-1 font-medium">{task.assignedToName ?? 'Unassigned'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Staging Bay</div>
            <div className="mt-1 font-medium">{task.stagingLocationCode ?? '—'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Version</div>
            <div className="mt-1 font-medium">v{task.version}</div>
          </div>
        </div>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">Task Lines (Picked vs Packed)</h2>
            {canExecute && ['assigned', 'in_progress', 'exception_hold'].includes(task.status) && (
              <Button
                size="sm"
                variant="secondary"
                disabled={actionPending}
                onClick={() => {
                  setExcLineId('');
                  setExcPackageId('');
                  setExcQty('1');
                  setExcReason('');
                  setExcError(null);
                  setExcDrawerOpen(true);
                }}
              >
                Report Task Exception
              </Button>
            )}
          </div>
          {lines.length === 0 ? (
            <EmptyState title="No task lines" description="No picked lines are attached to this pack task." />
          ) : (
            <DataTable columns={lineColumns} rows={lines} getRowKey={(l) => l.id} />
          )}
        </section>

        {cartonRec && cartonRec.recommendedBoxes.length > 0 ? (
          <section className="rounded-lg border border-blue-200 bg-blue-50/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Smart 3D Cartonization Recommendation ({cartonRec.recommendedBoxes.length} box{cartonRec.recommendedBoxes.length === 1 ? '' : 'es'})
                </h2>
                <p className="text-xs text-slate-600">
                  Total items: {cartonRec.totalItems} · Total volume: {cartonRec.totalVolumeCm3} cm³ · Est. item weight: {cartonRec.totalWeightKg} kg
                  {cartonRec.missingDimensionsSkus.length > 0
                    ? ` · Default 10×10×10 cm used for: ${cartonRec.missingDimensionsSkus.join(', ')}`
                    : ''}
                </p>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {cartonRec.recommendedBoxes.map((box) => (
                <div key={box.boxIndex} className="rounded-md border border-slate-200 bg-white p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        Box #{box.boxIndex}: {box.boxName}
                      </div>
                      <div className="text-xs text-slate-500">
                        {box.lengthCm}×{box.widthCm}×{box.heightCm} cm · Fill: {box.volumeUtilizationPct}% · Est. Gross: {box.estimatedWeightKg} kg
                      </div>
                    </div>
                    {canExecute && task.status === 'in_progress' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setCartonTypeCode(box.cartonTypeCode);
                          setCreatePkgError(null);
                          setCreatePkgOpen(true);
                        }}
                      >
                        Use Box
                      </Button>
                    ) : null}
                  </div>
                  <div className="text-xs text-slate-600">
                    {box.items.map((it) => `${it.sku} ×${it.quantity}`).join(', ')}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">Packages / Cartons ({pkgs.length})</h2>
            {canExecute && task.status === 'in_progress' && (
              <Button
                size="sm"
                variant="primary"
                disabled={actionPending}
                onClick={() => {
                  setCreatePkgError(null);
                  setCreatePkgOpen(true);
                }}
              >
                Create Package
              </Button>
            )}
          </div>

          {pkgs.length === 0 ? (
            <EmptyState
              title="No packages yet"
              description="Start packing and create a carton/package to assign picked items."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {pkgs.map((pkg) => {
                const pkgItems = pkg.items ?? [];
                const activeItems = pkgItems.filter((i) => !i.isVoided);
                return (
                  <div key={pkg.id} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-semibold text-slate-900">{pkg.packageNumber}</div>
                        <div className="text-xs text-slate-500">
                          LPN: {pkg.lpnCode} • Type: {pkg.cartonTypeCode ?? 'Standard'}
                        </div>
                      </div>
                      <StatusBadge tone={PACKAGE_STATUS_TONE[pkg.status]}>{pkg.status}</StatusBadge>
                    </div>

                    <div className="text-xs text-slate-600">
                      Weight: {pkg.weightKg !== null ? `${pkg.weightKg} kg` : '—'} • Dimensions:{' '}
                      {pkg.lengthCm && pkg.widthCm && pkg.heightCm
                        ? `${pkg.lengthCm} × ${pkg.widthCm} × ${pkg.heightCm} cm`
                        : '—'}
                    </div>

                    {pkg.voidReason && (
                      <Alert tone="warning" title="Voided Package">
                        Reason: {pkg.voidReason}
                      </Alert>
                    )}

                    <div className="space-y-1 border-t border-slate-100 pt-2">
                      <div className="text-xs font-medium text-slate-500">
                        Contents ({activeItems.length} active item{activeItems.length === 1 ? '' : 's'})
                      </div>
                      {pkgItems.length === 0 ? (
                        <div className="text-xs text-slate-400">Empty carton</div>
                      ) : (
                        <ul className="space-y-1 text-sm">
                          {pkgItems.map((item) => (
                            <li
                              key={item.id}
                              className={`flex items-center justify-between ${
                                item.isVoided ? 'text-slate-400 line-through' : 'text-slate-800'
                              }`}
                            >
                              <span>
                                {item.skuCode ?? item.productId.slice(0, 8)} — {item.packedQtyBase} {item.baseUom}
                              </span>
                              {item.isVoided && <StatusBadge tone="danger">voided</StatusBadge>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {canExecute && !['packed', 'cancelled'].includes(task.status) && pkg.status !== 'voided' && (
                      <div className="flex items-center gap-2 pt-1">
                        {pkg.status === 'open' && (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={activeItems.length === 0 || actionPending}
                            title={activeItems.length === 0 ? 'Add at least one item before sealing' : undefined}
                            onClick={() => {
                              setSealingPkg(pkg);
                              setSealWeight(pkg.weightKg !== null ? String(pkg.weightKg) : '');
                              setSealLength(pkg.lengthCm !== null ? String(pkg.lengthCm) : '');
                              setSealWidth(pkg.widthCm !== null ? String(pkg.widthCm) : '');
                              setSealHeight(pkg.heightCm !== null ? String(pkg.heightCm) : '');
                              setSealError(null);
                            }}
                          >
                            Seal Package
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={actionPending}
                          onClick={() => {
                            setVoidingPkg(pkg);
                            setVoidReason('');
                            setVoidError(null);
                          }}
                        >
                          Void Package
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">Exceptions ({exceptions.length})</h2>
          {exceptions.length === 0 ? (
            <EmptyState title="No exceptions" description="No packing exceptions reported for this task." />
          ) : (
            <DataTable columns={exceptionColumns} rows={exceptions} getRowKey={(ex) => ex.id} />
          )}
        </section>
      </div>

      {/* Assign Drawer */}
      <Drawer open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Pack Task">
        <form className="space-y-4" onSubmit={(e) => void handleAssign(e)}>
          {assignError && <Alert tone="danger" title="Assign Failed">{assignError}</Alert>}
          <FormField id="assign-pack-op" label="Operator" required>
            <Select
              value={selectedOperatorId}
              onChange={(e) => setSelectedOperatorId(e.target.value)}
              options={[
                { value: '', label: 'Select operator...' },
                ...operators.map((op) => ({ value: op.id, label: `${op.fullName} (${op.email})` })),
              ]}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending || !selectedOperatorId}>
              Confirm Assignment
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Create Package Drawer */}
      <Drawer
        open={createPkgOpen}
        onClose={() => setCreatePkgOpen(false)}
        title="Create Package / Carton"
      >
        <p className="mb-3 text-sm text-slate-600">
          Manual carton creation. Weight and dimensions are optional.
        </p>
        <form className="space-y-4" onSubmit={(e) => void handleCreatePackage(e)}>
          {createPkgError && <Alert tone="danger" title="Error">{createPkgError}</Alert>}
          <FormField id="pkg-carton-type" label="Carton Type Code (Optional)">
            <Input
              value={cartonTypeCode}
              onChange={(e) => setCartonTypeCode(e.target.value)}
              placeholder="e.g. CTN-MED"
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="pkg-weight" label="Weight (kg)">
              <Input value={pkgWeight} onChange={(e) => setPkgWeight(e.target.value)} placeholder="Optional" />
            </FormField>
            <FormField id="pkg-length" label="Length (cm)">
              <Input value={pkgLength} onChange={(e) => setPkgLength(e.target.value)} placeholder="Optional" />
            </FormField>
            <FormField id="pkg-width" label="Width (cm)">
              <Input value={pkgWidth} onChange={(e) => setPkgWidth(e.target.value)} placeholder="Optional" />
            </FormField>
            <FormField id="pkg-height" label="Height (cm)">
              <Input value={pkgHeight} onChange={(e) => setPkgHeight(e.target.value)} placeholder="Optional" />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreatePkgOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Creating...' : 'Create Package'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Pack Item Drawer */}
      <Drawer
        open={Boolean(packingLine)}
        onClose={() => setPackingLine(null)}
        title="Pack Item into Carton"
      >
        {packingLine && (
          <p className="mb-3 text-sm text-slate-600">
            Line SKU: {packingLine.skuCode ?? packingLine.productId}
          </p>
        )}
        <form className="space-y-4" onSubmit={(e) => void handlePackItem(e)}>
          {packError && <Alert tone="danger" title="Pack Failed">{packError}</Alert>}
          <FormField id="pack-target-pkg" label="Target Open Package" required>
            <Select
              value={packPkgId}
              onChange={(e) => setPackPkgId(e.target.value)}
              options={openPackages.map((p) => ({
                value: p.id,
                label: `${p.packageNumber} (${p.lpnCode})`,
              }))}
            />
          </FormField>
          <FormField id="pack-scan-sku" label="Verify SKU / Product ID" required>
            <Input
              value={packScanInput}
              onChange={(e) => setPackScanInput(e.target.value)}
              placeholder="Scan or enter SKU code..."
              required
            />
          </FormField>
          <FormField id="pack-qty" label="Quantity to Pack" required>
            <Input
              type="number"
              step="any"
              value={packQty}
              disabled={Boolean(packingLine?.serialNumber)}
              onChange={(e) => setPackQty(e.target.value)}
              required
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="pack-batch" label="Batch #">
              <Input value={packBatch} onChange={(e) => setPackBatch(e.target.value)} placeholder="Optional" />
            </FormField>
            <FormField id="pack-serial" label="Serial #">
              <Input value={packSerial} onChange={(e) => setPackSerial(e.target.value)} placeholder="Optional" />
            </FormField>
          </div>
          <div className="text-xs text-slate-500">Idempotency Key: {packIdemKey}</div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPackingLine(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Packing...' : 'Confirm Pack'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Seal Package Drawer */}
      <Drawer
        open={Boolean(sealingPkg)}
        onClose={() => setSealingPkg(null)}
        title={`Seal ${sealingPkg?.packageNumber ?? 'Package'}`}
      >
        <p className="mb-3 text-sm text-slate-600">
          Sealing locks package contents for dispatch readiness.
        </p>
        <form className="space-y-4" onSubmit={(e) => void handleSealPackage(e)}>
          {sealError && <Alert tone="danger" title="Seal Failed">{sealError}</Alert>}
          <div className="grid grid-cols-2 gap-3">
            <FormField id="seal-weight" label="Weight (kg)">
              <Input value={sealWeight} onChange={(e) => setSealWeight(e.target.value)} placeholder="Optional" />
            </FormField>
            <FormField id="seal-length" label="Length (cm)">
              <Input value={sealLength} onChange={(e) => setSealLength(e.target.value)} placeholder="Optional" />
            </FormField>
            <FormField id="seal-width" label="Width (cm)">
              <Input value={sealWidth} onChange={(e) => setSealWidth(e.target.value)} placeholder="Optional" />
            </FormField>
            <FormField id="seal-height" label="Height (cm)">
              <Input value={sealHeight} onChange={(e) => setSealHeight(e.target.value)} placeholder="Optional" />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setSealingPkg(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Sealing...' : 'Confirm Seal'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Void Package Confirmation Drawer */}
      <Drawer
        open={Boolean(voidingPkg)}
        onClose={() => setVoidingPkg(null)}
        title={`Void ${voidingPkg?.packageNumber ?? 'Package'}`}
      >
        <p className="mb-3 text-sm text-slate-600">LPN: {voidingPkg?.lpnCode ?? ''}</p>
        <form className="space-y-4" onSubmit={(e) => void handleVoidPackage(e)}>
          <Alert tone="warning" title="Irreversible Package Void">
            Voiding {voidingPkg?.packageNumber} ({voidingPkg?.lpnCode}) marks all its packed items as voided
            for audit history and returns those quantities to the task lines for repacking. WH-06 inventory
            balances are not modified.
          </Alert>
          {voidError && <Alert tone="danger" title="Void Failed">{voidError}</Alert>}
          <FormField id="void-pkg-reason" label="Void Reason" required>
            <Input
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Explain why this carton is being voided..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setVoidingPkg(null)}>
              Keep Package
            </Button>
            <Button type="submit" variant="danger" disabled={actionPending}>
              {actionPending ? 'Voiding...' : 'Confirm Void Package'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Report Exception Drawer */}
      <Drawer open={excDrawerOpen} onClose={() => setExcDrawerOpen(false)} title="Report Pack Exception">
        <form className="space-y-4" onSubmit={(e) => void handleReportException(e)}>
          {excError && <Alert tone="danger" title="Error">{excError}</Alert>}
          <FormField id="exc-type" label="Exception Type" required>
            <Select
              value={excType}
              onChange={(e) => setExcType(e.target.value as PackExceptionType)}
              options={[
                { value: 'damaged_at_pack', label: 'Damaged at Pack' },
                { value: 'missing_from_tote', label: 'Missing from Tote' },
                { value: 'excess_item', label: 'Excess Item' },
                { value: 'sku_mismatch', label: 'SKU Mismatch' },
                { value: 'other', label: 'Other' },
              ]}
            />
          </FormField>
          <FormField id="exc-qty" label="Affected Quantity" required>
            <Input
              type="number"
              step="any"
              value={excQty}
              onChange={(e) => setExcQty(e.target.value)}
              required
            />
          </FormField>
          <FormField id="exc-reason" label="Reason" required>
            <Input
              value={excReason}
              onChange={(e) => setExcReason(e.target.value)}
              placeholder="Describe the packing discrepancy..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setExcDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Submitting...' : 'Submit Exception'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Resolve Exception Drawer */}
      <Drawer
        open={Boolean(resolvingExc)}
        onClose={() => setResolvingExc(null)}
        title="Resolve Pack Exception"
      >
        <form className="space-y-4" onSubmit={(e) => void handleResolveException(e)}>
          {resError && <Alert tone="danger" title="Resolution Failed">{resError}</Alert>}
          <FormField id="detail-res-action" label="Resolution Action" required>
            <Select
              value={resAction}
              onChange={(e) => setResAction(e.target.value as PackExceptionResolutionAction)}
              options={[
                { value: 'short_close', label: 'Short Close Line & Resume' },
                { value: 'reopen', label: 'Reopen for Repacking' },
                { value: 'cancel', label: 'Cancel Task (only if 0 packed)' },
              ]}
            />
          </FormField>
          <FormField id="detail-res-notes" label="Resolution Notes" required>
            <Input
              value={resNotes}
              onChange={(e) => setResNotes(e.target.value)}
              placeholder="Supervisor resolution notes..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResolvingExc(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              Confirm Resolution
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Cancel Task Drawer */}
      <Drawer open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Pack Task">
        <form className="space-y-4" onSubmit={(e) => void handleCancelTask(e)}>
          {cancelError && <Alert tone="danger" title="Cancel Failed">{cancelError}</Alert>}
          <FormField id="cancel-pack-reason" label="Cancellation Reason" required>
            <Input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancelling pack task..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Back
            </Button>
            <Button type="submit" variant="danger" disabled={actionPending}>
              Confirm Cancel
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
