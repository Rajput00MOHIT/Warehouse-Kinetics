import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  WH11_EXECUTE_ROLES,
  WH11_MANAGE_ROLES,
  type DispatchException,
  type DispatchExceptionResolutionAction,
  type DispatchExceptionType,
  type DispatchSummary,
  type PackPackage,
  type Shipment,
  type ShipmentPackage,
  type ShipmentStatus,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Checkbox,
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
import { DispatchLoadLookup, LocationLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { CarrierBookingPanel } from './CarrierBookingPanel.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listPackPackages } from '../../services/wh10Client.js';
import {
  assignShipment,
  assignShipmentPackages,
  cancelShipment,
  confirmDispatch,
  getDispatchSummary,
  getShipment,
  listDispatchExceptions,
  listDispatchOperators,
  reportDispatchException,
  resolveDispatchException,
  startShipmentLoading,
  updateShipmentMetadata,
  verifyShipmentPackageLpn,
  type DispatchOperatorOption,
} from '../../services/wh11Client.js';

const SHIPMENT_STATUS_TONE: Record<
  ShipmentStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  staged: 'neutral',
  loading: 'info',
  dispatched: 'success',
  exception_hold: 'warning',
  cancelled: 'danger',
};

function createDispatchIdempotencyKey(shipmentId: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `wh11-disp-${shipmentId.slice(0, 8)}-${crypto.randomUUID()}`;
  }
  return `wh11-disp-${shipmentId.slice(0, 8)}-${Date.now()}`;
}

export function ShipmentDetailPage() {
  const { shipmentId = '' } = useParams<{ shipmentId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canManage = hasAnyRole(WH11_MANAGE_ROLES);
  const canExecute = hasAnyRole(WH11_EXECUTE_ROLES);

  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [exceptions, setExceptions] = useState<DispatchException[]>([]);
  const [operators, setOperators] = useState<DispatchOperatorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);

  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedOperatorId, setSelectedOperatorId] = useState('');
  const [assignError, setAssignError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editLocId, setEditLocId] = useState('');
  const [editLoadId, setEditLoadId] = useState('');
  const [editConsignee, setEditConsignee] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editCarrier, setEditCarrier] = useState('');
  const [editService, setEditService] = useState('');
  const [editTracking, setEditTracking] = useState('');
  const [editVehicle, setEditVehicle] = useState('');
  const [editDriver, setEditDriver] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [assignPkgOpen, setAssignPkgOpen] = useState(false);
  const [sealedPackages, setSealedPackages] = useState<PackPackage[]>([]);
  const [selectedPkgIds, setSelectedPkgIds] = useState<string[]>([]);
  const [loadingSealedPkgs, setLoadingSealedPkgs] = useState(false);
  const [assignPkgError, setAssignPkgError] = useState<string | null>(null);

  useEffect(() => {
    if (!assignPkgOpen || !shipment) return;
    setLoadingSealedPkgs(true);
    void listPackPackages({
      warehouseId: shipment.warehouseId,
      orderId: shipment.orderId,
      status: 'sealed',
      page: 1,
      pageSize: 100,
    })
      .then((res) => {
        const assigned = new Set((shipment.packages ?? []).map((p) => p.packageId));
        const available = (res.items ?? []).filter((p) => !assigned.has(p.id));
        setSealedPackages(available);
        setSelectedPkgIds(available.map((p) => p.id));
      })
      .catch(() => setSealedPackages([]))
      .finally(() => setLoadingSealedPkgs(false));
  }, [assignPkgOpen, shipment]);

  const [verifyingPkg, setVerifyingPkg] = useState<ShipmentPackage | null>(null);
  const [scanLpn, setScanLpn] = useState('');
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [handoverNotes, setHandoverNotes] = useState('');
  const [confirmIdemKey, setConfirmIdemKey] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [excDrawerOpen, setExcDrawerOpen] = useState(false);
  const [excPackageId, setExcPackageId] = useState('');
  const [excType, setExcType] = useState<DispatchExceptionType>('damaged_at_dock');
  const [excReason, setExcReason] = useState('');
  const [excError, setExcError] = useState<string | null>(null);

  const [resolvingExc, setResolvingExc] = useState<DispatchException | null>(null);
  const [resAction, setResAction] = useState<DispatchExceptionResolutionAction>('reopen');
  const [resNotes, setResNotes] = useState('');
  const [resError, setResError] = useState<string | null>(null);

  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryData, setSummaryData] = useState<DispatchSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!shipmentId) return;
    setLoading(true);
    setError(null);
    try {
      const [s, excRes] = await Promise.all([
        getShipment(shipmentId),
        listDispatchExceptions({ shipmentId, page: 1, pageSize: 50 }),
      ]);
      setShipment(s);
      setExceptions(excRes.items);
      if (canManage) {
        listDispatchOperators(s.warehouseId)
          .then((res) => setOperators(res.items))
          .catch(() => {
            // Optional operator lookup
          });
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load shipment.');
    } finally {
      setLoading(false);
    }
  }, [shipmentId, canManage]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleStartLoading() {
    if (!shipment || actionPending) return;
    setActionPending(true);
    try {
      await startShipmentLoading(shipment.id, { version: shipment.version });
      pushToast({ tone: 'success', title: 'Shipment loading started' });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Start loading failed',
        description: err instanceof ApiClientError ? err.message : 'Operation failed.',
      });
    } finally {
      setActionPending(false);
    }
  }

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    if (!shipment || !selectedOperatorId || actionPending) return;
    setAssignError(null);
    setActionPending(true);
    try {
      await assignShipment(shipment.id, {
        assignToUserId: selectedOperatorId,
        version: shipment.version,
      });
      pushToast({ tone: 'success', title: 'Shipment assigned' });
      setAssignOpen(false);
      await loadAll();
    } catch (err) {
      setAssignError(err instanceof ApiClientError ? err.message : 'Failed to assign shipment.');
    } finally {
      setActionPending(false);
    }
  }

  function openEditDrawer() {
    if (!shipment) return;
    setEditLocId(shipment.dispatchLocationId ?? '');
    setEditLoadId(shipment.loadId ?? '');
    setEditConsignee(shipment.consigneeName ?? '');
    setEditPhone(shipment.consigneePhone ?? '');
    setEditAddress(shipment.deliveryAddressLine1 ?? '');
    setEditCity(shipment.deliveryCity ?? '');
    setEditCarrier(shipment.carrierName ?? '');
    setEditService(shipment.serviceLevel ?? '');
    setEditTracking(shipment.trackingNumber ?? '');
    setEditVehicle(shipment.vehicleNumber ?? '');
    setEditDriver(shipment.driverName ?? '');
    setEditError(null);
    setEditOpen(true);
  }

  async function handleUpdateMetadata(e: FormEvent) {
    e.preventDefault();
    if (!shipment || actionPending) return;
    setEditError(null);
    setActionPending(true);
    try {
      await updateShipmentMetadata(shipment.id, {
        dispatchLocationId: editLocId.trim() || null,
        loadId: editLoadId.trim() || null,
        consigneeName: editConsignee.trim() || null,
        consigneePhone: editPhone.trim() || null,
        deliveryAddressLine1: editAddress.trim() || null,
        deliveryCity: editCity.trim() || null,
        carrierName: editCarrier.trim() || null,
        serviceLevel: editService.trim() || null,
        trackingNumber: editTracking.trim() || null,
        vehicleNumber: editVehicle.trim() || null,
        driverName: editDriver.trim() || null,
        version: shipment.version,
      });
      pushToast({ tone: 'success', title: 'Shipment details updated' });
      setEditOpen(false);
      await loadAll();
    } catch (err) {
      setEditError(err instanceof ApiClientError ? err.message : 'Failed to update shipment.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleAssignPackages(e: FormEvent) {
    e.preventDefault();
    if (!shipment || actionPending) return;
    setAssignPkgError(null);
    if (selectedPkgIds.length === 0) {
      setAssignPkgError('Select at least one sealed package.');
      return;
    }
    setActionPending(true);
    try {
      await assignShipmentPackages(shipment.id, { packageIds: selectedPkgIds, version: shipment.version });
      pushToast({ tone: 'success', title: `${selectedPkgIds.length} package(s) assigned to shipment` });
      setAssignPkgOpen(false);
      setSelectedPkgIds([]);
      await loadAll();
    } catch (err) {
      setAssignPkgError(err instanceof ApiClientError ? err.message : 'Failed to assign packages.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleVerifyLpn(e: FormEvent) {
    e.preventDefault();
    if (!shipment || !verifyingPkg || actionPending) return;
    setVerifyError(null);
    if (!scanLpn.trim()) {
      setVerifyError('LPN code is required.');
      return;
    }
    setActionPending(true);
    try {
      await verifyShipmentPackageLpn(shipment.id, {
        packageId: verifyingPkg.packageId,
        lpnCode: scanLpn.trim(),
        version: shipment.version,
      });
      pushToast({
        tone: 'success',
        title: 'Package LPN verified',
        description: `${verifyingPkg.lpnCode} verified.`,
      });
      setVerifyingPkg(null);
      setScanLpn('');
      await loadAll();
    } catch (err) {
      setVerifyError(err instanceof ApiClientError ? err.message : 'LPN verification failed.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleConfirmDispatch(e: FormEvent) {
    e.preventDefault();
    if (!shipment || actionPending) return;
    setConfirmError(null);
    setActionPending(true);
    try {
      const updated = await confirmDispatch(shipment.id, {
        idempotencyKey: confirmIdemKey,
        handoverNotes: handoverNotes.trim() || null,
        version: shipment.version,
      });
      pushToast({
        tone: 'success',
        title: updated.idempotentReplay ? 'Dispatch confirmation replayed' : 'Shipment dispatched',
        description: `${updated.shipmentNumber} custody transferred.`,
      });
      setConfirmOpen(false);
      await loadAll();
    } catch (err) {
      setConfirmError(err instanceof ApiClientError ? err.message : 'Dispatch confirmation failed.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleCancelShipment(e: FormEvent) {
    e.preventDefault();
    if (!shipment || actionPending) return;
    setCancelError(null);
    if (cancelReason.trim().length < 3) {
      setCancelError('Cancel reason must be at least 3 characters.');
      return;
    }
    setActionPending(true);
    try {
      await cancelShipment(shipment.id, {
        cancelReason: cancelReason.trim(),
        version: shipment.version,
      });
      pushToast({
        tone: 'warning',
        title: 'Shipment cancelled',
        description: 'Assigned packages have been released for re-shipment.',
      });
      setCancelOpen(false);
      setCancelReason('');
      await loadAll();
    } catch (err) {
      setCancelError(err instanceof ApiClientError ? err.message : 'Cancellation failed.');
    } finally {
      setActionPending(false);
    }
  }

  async function handleReportException(e: FormEvent) {
    e.preventDefault();
    if (!shipment || actionPending) return;
    setExcError(null);
    if (excReason.trim().length < 3) {
      setExcError('Reason must be at least 3 characters.');
      return;
    }
    setActionPending(true);
    try {
      await reportDispatchException(shipment.id, {
        packageId: excPackageId || null,
        exceptionType: excType,
        reason: excReason.trim(),
        version: shipment.version,
      });
      pushToast({
        tone: 'warning',
        title: 'Dispatch exception reported',
        description: 'Shipment placed on exception_hold.',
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
      await resolveDispatchException(resolvingExc.id, {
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

  async function handleOpenSummary() {
    if (!shipment) return;
    setSummaryOpen(true);
    setSummaryError(null);
    try {
      const data = await getDispatchSummary(shipment.id);
      setSummaryData(data);
    } catch (err) {
      setSummaryError(err instanceof ApiClientError ? err.message : 'Failed to load dispatch summary.');
    }
  }

  if (loading) {
    return (
      <AppShell
        title="Shipment"
        breadcrumbs={[{ label: 'Operations' }, { label: 'Dispatch' }, { label: 'Shipment' }]}
      >
        <LoadingState message="Loading shipment details..." />
      </AppShell>
    );
  }

  if (error || !shipment) {
    return (
      <AppShell
        title="Shipment"
        breadcrumbs={[{ label: 'Operations' }, { label: 'Dispatch' }, { label: 'Shipment' }]}
      >
        <ErrorState
          title="Could not load shipment"
          description={error ?? 'Shipment not found.'}
          actionLabel="Retry"
          onAction={() => void loadAll()}
        />
      </AppShell>
    );
  }

  const pkgs = shipment.packages ?? [];
  const activePkgs = pkgs.filter((p) => p.isActive);
  const verifiedCount = activePkgs.filter((p) => p.verifiedAt !== null).length;
  const isEditable = ['staged', 'loading'].includes(shipment.status);
  const isTerminal = ['dispatched', 'cancelled'].includes(shipment.status);
  const allPackagesVerified = activePkgs.length > 0 && verifiedCount === activePkgs.length;
  const openExceptionsCount = exceptions.filter((ex) => ex.resolutionStatus === 'open').length;

  const pkgColumns: ColumnDef<ShipmentPackage>[] = [
    { key: 'packageNumber', header: 'Package #', render: (p) => p.packageNumber ?? p.packageId.slice(0, 8) },
    { key: 'lpnCode', header: 'LPN', render: (p) => p.lpnCode },
    { key: 'cartonTypeCode', header: 'Carton', render: (p) => p.cartonTypeCode ?? 'Standard' },
    {
      key: 'weightKg',
      header: 'Weight',
      render: (p) => (p.weightKg !== null && p.weightKg !== undefined ? `${p.weightKg} kg` : '—'),
    },
    {
      key: 'isActive',
      header: 'Assignment',
      render: (p) => (
        <StatusBadge tone={p.isActive ? 'info' : 'neutral'}>
          {p.isActive ? 'Active' : 'Released'}
        </StatusBadge>
      ),
    },
    {
      key: 'verification',
      header: 'LPN Verification',
      render: (p) =>
        p.verifiedAt ? (
          <div className="text-xs">
            <StatusBadge tone="success">Verified</StatusBadge>
            <div className="mt-1 text-slate-500">
              {p.verifiedBy?.slice(0, 8)} • {new Date(p.verifiedAt).toLocaleString()}
            </div>
          </div>
        ) : (
          <StatusBadge tone="warning">Pending Scan</StatusBadge>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (p) =>
        canExecute && isEditable && p.isActive && !p.verifiedAt ? (
          <Button
            size="sm"
            variant="primary"
            disabled={actionPending}
            onClick={() => {
              setVerifyingPkg(p);
              setScanLpn('');
              setVerifyError(null);
            }}
          >
            Verify LPN
          </Button>
        ) : (
          <span>—</span>
        ),
    },
  ];

  const exceptionColumns: ColumnDef<DispatchException>[] = [
    { key: 'exceptionType', header: 'Type', render: (ex) => ex.exceptionType.replace(/_/g, ' ') },
    { key: 'reason', header: 'Reason', render: (ex) => ex.reason },
    {
      key: 'resolutionStatus',
      header: 'Status',
      render: (ex) => (
        <StatusBadge tone={ex.resolutionStatus === 'open' ? 'warning' : 'success'}>
          {ex.resolutionStatus}
        </StatusBadge>
      ),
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
      title={shipment.shipmentNumber}
      subtitle={`Order ${shipment.orderNumber ?? shipment.orderId} • ${shipment.warehouseCode ?? ''} • ${shipment.clientCode ?? ''}`}
      breadcrumbs={[
        { label: 'Operations' },
        { label: 'Dispatch & Shipping' },
        { label: shipment.shipmentNumber },
      ]}
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => navigate('/dispatch')}>
            Back to Queue
          </Button>
          <Button variant="secondary" onClick={() => void handleOpenSummary()}>
            Dispatch Summary
          </Button>
          {canManage && isEditable && (
            <Button
              variant="secondary"
              disabled={actionPending}
              onClick={() => {
                setSelectedOperatorId(shipment.assignedTo ?? operators[0]?.id ?? '');
                setAssignError(null);
                setAssignOpen(true);
              }}
            >
              Assign
            </Button>
          )}
          {canExecute && isEditable && (
            <Button variant="secondary" disabled={actionPending} onClick={openEditDrawer}>
              Edit Carrier / Consignee
            </Button>
          )}
          {canExecute && shipment.status === 'staged' && (
            <Button variant="primary" disabled={actionPending} onClick={() => void handleStartLoading()}>
              Start Loading
            </Button>
          )}
          {canExecute && isEditable && (
            <Button
              variant="primary"
              disabled={actionPending}
              onClick={() => {
                setHandoverNotes(shipment.handoverNotes ?? '');
                setConfirmIdemKey(createDispatchIdempotencyKey(shipment.id));
                setConfirmError(null);
                setConfirmOpen(true);
              }}
            >
              Confirm Dispatch
            </Button>
          )}
          {canManage && !isTerminal && (
            <Button
              variant="danger"
              disabled={actionPending}
              onClick={() => {
                setCancelReason('');
                setCancelError(null);
                setCancelOpen(true);
              }}
            >
              Cancel Shipment
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        {isTerminal && (
          <Alert tone={shipment.status === 'dispatched' ? 'success' : 'warning'} title="Terminal Shipment">
            {shipment.status === 'dispatched'
              ? `Dispatched at ${shipment.dispatchedAt ? new Date(shipment.dispatchedAt).toLocaleString() : '—'}. Records are strictly immutable.`
              : `Cancelled: ${shipment.cancelReason ?? '—'}.`}
          </Alert>
        )}

        <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-5">
          <div>
            <div className="text-xs text-slate-500">Status</div>
            <div className="mt-1">
              <StatusBadge tone={SHIPMENT_STATUS_TONE[shipment.status]}>
                {shipment.status.replace(/_/g, ' ')}
              </StatusBadge>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Dispatch Dock</div>
            <div className="mt-1 font-medium">{shipment.dispatchLocationCode ?? 'Optional / Unassigned'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Dispatch Load</div>
            <div className="mt-1 font-medium">{shipment.loadNumber ?? 'Standalone'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">LPN Verification</div>
            <div className="mt-1 font-medium">
              {verifiedCount} / {activePkgs.length} verified
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Version</div>
            <div className="mt-1 font-medium">v{shipment.version}</div>
          </div>
        </div>

        <div className="grid gap-4 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-2">
          <div className="space-y-1 text-sm">
            <div className="font-semibold text-slate-900">Consignee & Delivery (Read-Only View)</div>
            <div>Consignee: {shipment.consigneeName ?? '—'}</div>
            <div>Phone / Email: {[shipment.consigneePhone, shipment.consigneeEmail].filter(Boolean).join(' / ') || '—'}</div>
            <div>
              Address:{' '}
              {[
                shipment.deliveryAddressLine1,
                shipment.deliveryAddressLine2,
                shipment.deliveryCity,
                shipment.deliveryState,
                shipment.deliveryPostalCode,
                shipment.deliveryCountry,
              ]
                .filter(Boolean)
                .join(', ') || '—'}
            </div>
          </div>
          <div className="space-y-1 text-sm">
            <div className="font-semibold text-slate-900">Carrier & Handover (Manual Capture)</div>
            <div>Carrier / Service: {[shipment.carrierName, shipment.serviceLevel].filter(Boolean).join(' • ') || '—'}</div>
            <div>Tracking / AWB: {shipment.trackingNumber ?? '—'}</div>
            <div>Vehicle / Driver: {[shipment.vehicleNumber, shipment.driverName].filter(Boolean).join(' • ') || '—'}</div>
            <div>Handover Notes: {shipment.handoverNotes ?? '—'}</div>
          </div>
        </div>

        <CarrierBookingPanel
          shipmentId={shipment.id}
          shipmentStatus={shipment.status}
          onShipmentUpdated={loadAll}
        />

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">
              Assigned Packages & LPN Verification ({pkgs.length})
            </h2>
            <div className="flex items-center gap-2">
              {canExecute && isEditable && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={actionPending}
                  onClick={() => {
                    setSelectedPkgIds([]);
                    setAssignPkgError(null);
                    setAssignPkgOpen(true);
                  }}
                >
                  Assign Packages
                </Button>
              )}
              {canExecute && ['staged', 'loading', 'exception_hold'].includes(shipment.status) && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={actionPending}
                  onClick={() => {
                    setExcPackageId('');
                    setExcReason('');
                    setExcError(null);
                    setExcDrawerOpen(true);
                  }}
                >
                  Report Exception
                </Button>
              )}
            </div>
          </div>

          {pkgs.length === 0 ? (
            <EmptyState title="No packages assigned" description="Assign sealed packages from the packed order." />
          ) : (
            <DataTable columns={pkgColumns} rows={pkgs} getRowKey={(p) => p.id} />
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">Exceptions ({exceptions.length})</h2>
          {exceptions.length === 0 ? (
            <EmptyState title="No exceptions" description="No dispatch exceptions reported for this shipment." />
          ) : (
            <DataTable columns={exceptionColumns} rows={exceptions} getRowKey={(ex) => ex.id} />
          )}
        </section>
      </div>

      {/* Assign Operator Drawer */}
      <Drawer open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Shipment">
        <form className="space-y-4" onSubmit={(e) => void handleAssign(e)}>
          {assignError && <Alert tone="danger" title="Error">{assignError}</Alert>}
          <FormField id="assign-disp-op" label="Operator" required>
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

      {/* Edit Metadata Drawer */}
      <Drawer open={editOpen} onClose={() => setEditOpen(false)} title="Edit Consignee, Dock & Carrier">
        <form className="space-y-3" onSubmit={(e) => void handleUpdateMetadata(e)}>
          {editError && <Alert tone="danger" title="Update Failed">{editError}</Alert>}
          <div className="grid grid-cols-2 gap-3">
            <FormField id="edit-loc" label="Dispatch Dock Location">
              <LocationLookup
                id="edit-loc"
                warehouseId={shipment?.warehouseId}
                locationType="dock"
                value={editLocId}
                onChange={setEditLocId}
                emptyOptionLabel="Select dock..."
              />
            </FormField>
            <FormField id="edit-load" label="Dispatch Load">
              <DispatchLoadLookup
                id="edit-load"
                warehouseId={shipment?.warehouseId}
                value={editLoadId}
                onChange={setEditLoadId}
                emptyOptionLabel="Select load..."
              />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="edit-consignee" label="Consignee Name">
              <Input value={editConsignee} onChange={(e) => setEditConsignee(e.target.value)} />
            </FormField>
            <FormField id="edit-phone" label="Consignee Phone">
              <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="edit-addr" label="Delivery Address">
              <Input value={editAddress} onChange={(e) => setEditAddress(e.target.value)} />
            </FormField>
            <FormField id="edit-city" label="City">
              <Input value={editCity} onChange={(e) => setEditCity(e.target.value)} />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="edit-carrier" label="Carrier">
              <Input value={editCarrier} onChange={(e) => setEditCarrier(e.target.value)} />
            </FormField>
            <FormField id="edit-service" label="Service Level">
              <Input value={editService} onChange={(e) => setEditService(e.target.value)} />
            </FormField>
            <FormField id="edit-tracking" label="Tracking / AWB">
              <Input value={editTracking} onChange={(e) => setEditTracking(e.target.value)} />
            </FormField>
            <FormField id="edit-vehicle" label="Vehicle #">
              <Input value={editVehicle} onChange={(e) => setEditVehicle(e.target.value)} />
            </FormField>
          </div>
          <FormField id="edit-driver" label="Driver Name">
            <Input value={editDriver} onChange={(e) => setEditDriver(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Assign Packages Drawer */}
      <Drawer open={assignPkgOpen} onClose={() => setAssignPkgOpen(false)} title="Assign Sealed Packages">
        <form className="wk-drawer-form" onSubmit={(e) => void handleAssignPackages(e)}>
          {assignPkgError && <Alert tone="danger" title="Error">{assignPkgError}</Alert>}
          {loadingSealedPkgs ? (
            <LoadingState message="Loading sealed packages for this order..." />
          ) : sealedPackages.length === 0 ? (
            <Alert tone="info" title="No unassigned sealed packages">
              Seal packages in Packing (WH-10) for this order first, then assign them here.
            </Alert>
          ) : (
            <div className="wk-stack-md">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>
                  {selectedPkgIds.length} of {sealedPackages.length} sealed package(s) selected
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setSelectedPkgIds(
                      selectedPkgIds.length === sealedPackages.length
                        ? []
                        : sealedPackages.map((p) => p.id),
                    )
                  }
                >
                  {selectedPkgIds.length === sealedPackages.length ? 'Clear All' : 'Select All'}
                </Button>
              </div>
              {sealedPackages.map((pkg) => (
                <Checkbox
                  key={pkg.id}
                  label={`${pkg.lpnCode ?? pkg.packageNumber} · ${pkg.cartonTypeCode ?? 'Carton'}`}
                  checked={selectedPkgIds.includes(pkg.id)}
                  onChange={(e) =>
                    setSelectedPkgIds((prev) =>
                      e.target.checked ? [...prev, pkg.id] : prev.filter((id) => id !== pkg.id),
                    )
                  }
                />
              ))}
            </div>
          )}
          <div className="wk-drawer-footer">
            <Button type="button" variant="secondary" onClick={() => setAssignPkgOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              Assign Packages
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Verify LPN Drawer */}
      <Drawer
        open={Boolean(verifyingPkg)}
        onClose={() => setVerifyingPkg(null)}
        title={`Verify Package LPN (${verifyingPkg?.packageNumber ?? ''})`}
      >
        <p className="mb-3 text-sm text-slate-600">
          Scan or enter the exact LPN ({verifyingPkg?.lpnCode}) to confirm physical custody before dispatch.
        </p>
        <form className="space-y-4" onSubmit={(e) => void handleVerifyLpn(e)}>
          {verifyError && <Alert tone="danger" title="Verification Failed">{verifyError}</Alert>}
          <FormField id="verify-lpn-input" label="LPN Code" required>
            <Input
              value={scanLpn}
              onChange={(e) => setScanLpn(e.target.value)}
              placeholder={verifyingPkg?.lpnCode ?? 'LPN-...'}
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setVerifyingPkg(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Verifying...' : 'Confirm LPN Verification'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Confirm Dispatch Drawer */}
      <Drawer open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirm Dispatch Handover">
        <form className="space-y-4" onSubmit={(e) => void handleConfirmDispatch(e)}>
          {!allPackagesVerified && (
            <Alert tone="warning" title="Readiness Warning">
              {verifiedCount} of {activePkgs.length} active packages verified. Backend requires all packages to be LPN-verified before dispatch.
            </Alert>
          )}
          {openExceptionsCount > 0 && (
            <Alert tone="warning" title="Open Exceptions">
              {openExceptionsCount} open exception(s) must be resolved before dispatch.
            </Alert>
          )}
          {confirmError && <Alert tone="danger" title="Dispatch Rejected">{confirmError}</Alert>}
          <div className="rounded border border-slate-200 bg-slate-50 p-3 text-sm space-y-1">
            <div>Shipment: {shipment.shipmentNumber}</div>
            <div>Packages: {verifiedCount} / {activePkgs.length} LPN-verified</div>
            <div>Carrier: {shipment.carrierName ?? 'Unspecified'}</div>
          </div>
          <FormField id="confirm-handover-notes" label="Handover Notes (Optional)">
            <Input
              value={handoverNotes}
              onChange={(e) => setHandoverNotes(e.target.value)}
              placeholder="Dock handover / seal remarks..."
            />
          </FormField>
          <div className="text-xs text-slate-500">Idempotency Key: {confirmIdemKey}</div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              {actionPending ? 'Dispatching...' : 'Submit Dispatch Confirmation'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Cancel Shipment Confirmation Drawer */}
      <Drawer open={cancelOpen} onClose={() => setCancelOpen(false)} title={`Cancel ${shipment.shipmentNumber}`}>
        <form className="space-y-4" onSubmit={(e) => void handleCancelShipment(e)}>
          <Alert tone="warning" title="Pre-Dispatch Cancellation">
            Cancelling {shipment.shipmentNumber} is permitted pre-dispatch only and releases its active package
            assignments for eligible re-shipment. WH-06 inventory is not modified.
          </Alert>
          {cancelError && <Alert tone="danger" title="Cancel Failed">{cancelError}</Alert>}
          <FormField id="cancel-ship-reason" label="Cancellation Reason" required>
            <Input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Explain why this shipment is being cancelled..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Keep Shipment
            </Button>
            <Button type="submit" variant="danger" disabled={actionPending}>
              {actionPending ? 'Cancelling...' : 'Confirm Cancel Shipment'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Report Exception Drawer */}
      <Drawer open={excDrawerOpen} onClose={() => setExcDrawerOpen(false)} title="Report Dispatch Exception">
        <form className="space-y-4" onSubmit={(e) => void handleReportException(e)}>
          {excError && <Alert tone="danger" title="Error">{excError}</Alert>}
          <FormField id="disp-exc-type" label="Exception Type" required>
            <Select
              value={excType}
              onChange={(e) => setExcType(e.target.value as DispatchExceptionType)}
              options={[
                { value: 'damaged_at_dock', label: 'Damaged at Dock' },
                { value: 'missing_package', label: 'Missing Package' },
                { value: 'lpn_mismatch', label: 'LPN Mismatch' },
                { value: 'carrier_no_show', label: 'Carrier No-Show' },
                { value: 'failed_handover', label: 'Failed Handover' },
                { value: 'other', label: 'Other' },
              ]}
            />
          </FormField>
          <FormField id="disp-exc-pkg" label="Package (Optional)">
            <Select
              value={excPackageId}
              onChange={(e) => setExcPackageId(e.target.value)}
              options={[
                { value: '', label: 'Shipment-wide' },
                ...activePkgs.map((p) => ({
                  value: p.packageId,
                  label: `${p.packageNumber ?? p.packageId} (${p.lpnCode})`,
                })),
              ]}
            />
          </FormField>
          <FormField id="disp-exc-reason" label="Reason" required>
            <Input
              value={excReason}
              onChange={(e) => setExcReason(e.target.value)}
              placeholder="Describe the dock / handover issue..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setExcDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              Submit Exception
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Resolve Exception Drawer */}
      <Drawer open={Boolean(resolvingExc)} onClose={() => setResolvingExc(null)} title="Resolve Dispatch Exception">
        <form className="space-y-4" onSubmit={(e) => void handleResolveException(e)}>
          {resError && <Alert tone="danger" title="Resolution Failed">{resError}</Alert>}
          <FormField id="disp-detail-res-action" label="Resolution Action" required>
            <Select
              value={resAction}
              onChange={(e) => setResAction(e.target.value as DispatchExceptionResolutionAction)}
              options={[
                { value: 'reopen', label: 'Reopen Shipment' },
                { value: 'cancel', label: 'Cancel Shipment & Release Packages' },
              ]}
            />
          </FormField>
          <FormField id="disp-detail-res-notes" label="Resolution Notes" required>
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

      {/* Internal Dispatch Summary Drawer */}
      <Drawer open={summaryOpen} onClose={() => setSummaryOpen(false)} title="Internal Dispatch Summary">
        <p className="mb-3 text-sm text-slate-600">
          Internal handover summary (Phase 1 JSON/UI view; no external carrier manifest or PDF/ZPL).
        </p>
        {summaryError ? (
          <Alert tone="danger" title="Error">{summaryError}</Alert>
        ) : !summaryData ? (
          <LoadingState message="Loading summary..." />
        ) : (
          <div className="space-y-3 text-sm">
            <div className="rounded border border-slate-200 bg-slate-50 p-3 space-y-1">
              <div className="font-semibold">{summaryData.shipmentNumber} ({summaryData.status})</div>
              <div>Order: {summaryData.orderNumber ?? summaryData.orderId}</div>
              <div>Packages: {summaryData.verifiedPackageCount} / {summaryData.packageCount} verified</div>
              <div>Total Weight: {summaryData.totalWeightKg} kg</div>
              <div>Carrier / Tracking: {[summaryData.carrierName, summaryData.trackingNumber].filter(Boolean).join(' • ') || '—'}</div>
              <div>Consignee: {summaryData.consigneeName ?? '—'}</div>
              <div>Handover Notes: {summaryData.handoverNotes ?? '—'}</div>
            </div>
            <ul className="space-y-1">
              {summaryData.packages.map((p) => (
                <li key={p.id} className="flex justify-between border-b border-slate-100 py-1">
                  <span>{p.lpnCode}</span>
                  <span>{p.verifiedAt ? 'Verified' : 'Unverified'}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Drawer>
    </AppShell>
  );
}
