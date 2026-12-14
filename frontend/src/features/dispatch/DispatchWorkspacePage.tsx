import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CreateDispatchLoadSchema,
  CreateShipmentSchema,
  WH11_EXECUTE_ROLES,
  WH11_MANAGE_ROLES,
  type DispatchException,
  type DispatchExceptionResolutionAction,
  type DispatchExceptionResolutionStatus,
  type DispatchLoad,
  type DispatchLoadStatus,
  type Shipment,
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
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { useSyncedWarehouseFilter } from '../../app/WarehouseContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import {
  DispatchLoadLookup,
  LocationLookup,
  OrderLookup,
} from '../../components/EntityLookups.js';
import { ApiClientError } from '../../services/apiClient.js';
import {
  cancelDispatchLoad,
  confirmDispatchLoad,
  createDispatchLoad,
  createShipment,
  listDispatchExceptions,
  listDispatchLoads,
  listShipments,
  resolveDispatchException,
} from '../../services/wh11Client.js';

import { CarrierOperationsTab } from './CarrierOperationsTab.js';

type WorkspaceTab = 'shipments' | 'loads' | 'exceptions' | 'carriers';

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

const LOAD_STATUS_TONE: Record<DispatchLoadStatus, 'neutral' | 'info' | 'success' | 'danger'> = {
  draft: 'neutral',
  loading: 'info',
  dispatched: 'success',
  cancelled: 'danger',
};

const EXCEPTION_STATUS_TONE: Record<
  DispatchExceptionResolutionStatus,
  'warning' | 'success' | 'neutral'
> = {
  open: 'warning',
  reopened: 'success',
  cancelled: 'neutral',
};

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

function createIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}`;
}

export function DispatchWorkspacePage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const { user, hasAnyRole } = useAuth();
  const canManage = hasAnyRole(WH11_MANAGE_ROLES);
  const canExecute = hasAnyRole(WH11_EXECUTE_ROLES);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('shipments');
  const { warehouses, warehouseFilter, setWarehouseFilter } = useSyncedWarehouseFilter();

  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [shipPage, setShipPage] = useState(1);
  const [shipTotalPages, setShipTotalPages] = useState(1);
  const [shipTotalItems, setShipTotalItems] = useState(0);
  const [shipLoading, setShipLoading] = useState(true);
  const [shipError, setShipError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [orderIdFilter, setOrderIdFilter] = useState('');
  const [loadIdFilter, setLoadIdFilter] = useState('');
  const [myShipmentsOnly, setMyShipmentsOnly] = useState(false);

  const [loads, setLoads] = useState<DispatchLoad[]>([]);
  const [loadPage, setLoadPage] = useState(1);
  const [loadTotalPages, setLoadTotalPages] = useState(1);
  const [loadTotalItems, setLoadTotalItems] = useState(0);
  const [loadStatusFilter, setLoadStatusFilter] = useState('');
  const [loadLoading, setLoadLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [exceptions, setExceptions] = useState<DispatchException[]>([]);
  const [excPage, setExcPage] = useState(1);
  const [excTotalPages, setExcTotalPages] = useState(1);
  const [excTotalItems, setExcTotalItems] = useState(0);
  const [excStatusFilter, setExcStatusFilter] = useState('');
  const [excLoading, setExcLoading] = useState(false);
  const [excError, setExcError] = useState<string | null>(null);

  const [createShipOpen, setCreateShipOpen] = useState(false);
  const [shipOrderId, setShipOrderId] = useState('');
  const [shipLocId, setShipLocId] = useState('');
  const [shipLoadId, setShipLoadId] = useState('');
  const [shipConsignee, setShipConsignee] = useState('');
  const [shipAddress, setShipAddress] = useState('');
  const [shipCity, setShipCity] = useState('');
  const [shipCarrier, setShipCarrier] = useState('');
  const [shipTracking, setShipTracking] = useState('');
  const [shipSubmitting, setShipSubmitting] = useState(false);
  const [createShipError, setCreateShipError] = useState<string | null>(null);

  const [createLoadOpen, setCreateLoadOpen] = useState(false);
  const [loadWhId, setLoadWhId] = useState('');
  const [loadLocId, setLoadLocId] = useState('');
  const [loadCarrier, setLoadCarrier] = useState('');
  const [loadVehicle, setLoadVehicle] = useState('');
  const [loadDriver, setLoadDriver] = useState('');
  const [loadSubmitting, setLoadSubmitting] = useState(false);
  const [createLoadError, setCreateLoadError] = useState<string | null>(null);

  const [cancellingLoad, setCancellingLoad] = useState<DispatchLoad | null>(null);
  const [cancelLoadReason, setCancelLoadReason] = useState('');
  const [cancelLoadError, setCancelLoadError] = useState<string | null>(null);
  const [confirmingLoadId, setConfirmingLoadId] = useState<string | null>(null);

  const [resolvingExc, setResolvingExc] = useState<DispatchException | null>(null);
  const [resAction, setResAction] = useState<DispatchExceptionResolutionAction>('reopen');
  const [resNotes, setResNotes] = useState('');
  const [resSubmitting, setResSubmitting] = useState(false);
  const [resError, setResError] = useState<string | null>(null);

  useEffect(() => {
    if (!loadWhId && (warehouseFilter || warehouses[0])) {
      setLoadWhId(warehouseFilter || warehouses[0]!.id);
    }
  }, [loadWhId, warehouseFilter, warehouses]);

  const loadShipments = useCallback(async () => {
    setShipLoading(true);
    setShipError(null);
    try {
      const res = await listShipments({
        page: shipPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(statusFilter ? { status: statusFilter as ShipmentStatus } : {}),
        ...(orderIdFilter.trim() ? { orderId: orderIdFilter.trim() } : {}),
        ...(loadIdFilter.trim() ? { loadId: loadIdFilter.trim() } : {}),
        ...(myShipmentsOnly && user?.id ? { assignedTo: user.id } : {}),
      });
      setShipments(res.items);
      setShipTotalPages(res.pagination.totalPages);
      setShipTotalItems(res.pagination.totalItems);
    } catch (err) {
      setShipError(err instanceof ApiClientError ? err.message : 'Failed to load shipments.');
    } finally {
      setShipLoading(false);
    }
  }, [shipPage, warehouseFilter, statusFilter, orderIdFilter, loadIdFilter, myShipmentsOnly, user?.id]);

  const loadLoads = useCallback(async () => {
    setLoadLoading(true);
    setLoadError(null);
    try {
      const res = await listDispatchLoads({
        page: loadPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(loadStatusFilter ? { status: loadStatusFilter as DispatchLoadStatus } : {}),
      });
      setLoads(res.items);
      setLoadTotalPages(res.pagination.totalPages);
      setLoadTotalItems(res.pagination.totalItems);
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : 'Failed to load dispatch loads.');
    } finally {
      setLoadLoading(false);
    }
  }, [loadPage, warehouseFilter, loadStatusFilter]);

  const loadExceptions = useCallback(async () => {
    setExcLoading(true);
    setExcError(null);
    try {
      const res = await listDispatchExceptions({
        page: excPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(excStatusFilter ? { resolutionStatus: excStatusFilter as DispatchExceptionResolutionStatus } : {}),
      });
      setExceptions(res.items);
      setExcTotalPages(res.pagination.totalPages);
      setExcTotalItems(res.pagination.totalItems);
    } catch (err) {
      setExcError(err instanceof ApiClientError ? err.message : 'Failed to load dispatch exceptions.');
    } finally {
      setExcLoading(false);
    }
  }, [excPage, warehouseFilter, excStatusFilter]);

  useEffect(() => {
    if (activeTab === 'shipments') void loadShipments();
    if (activeTab === 'loads') void loadLoads();
    if (activeTab === 'exceptions') void loadExceptions();
  }, [activeTab, loadShipments, loadLoads, loadExceptions]);

  async function handleCreateShipment(e: FormEvent) {
    e.preventDefault();
    if (shipSubmitting) return;
    setCreateShipError(null);

    const parsed = CreateShipmentSchema.safeParse({
      orderId: shipOrderId.trim(),
      dispatchLocationId: shipLocId.trim() || null,
      loadId: shipLoadId.trim() || null,
      consigneeName: shipConsignee.trim() || null,
      deliveryAddressLine1: shipAddress.trim() || null,
      deliveryCity: shipCity.trim() || null,
      carrierName: shipCarrier.trim() || null,
      trackingNumber: shipTracking.trim() || null,
    });
    if (!parsed.success) {
      setCreateShipError(parsed.error.issues[0]?.message ?? 'Invalid shipment input.');
      return;
    }

    setShipSubmitting(true);
    try {
      const created = await createShipment(parsed.data);
      pushToast({
        tone: 'success',
        title: created.idempotentReplay ? 'Existing active shipment returned' : 'Shipment created',
        description: `${created.shipmentNumber} (${created.packages?.length ?? 0} packages)`,
      });
      setCreateShipOpen(false);
      setShipOrderId('');
      setShipLocId('');
      setShipLoadId('');
      setShipConsignee('');
      setShipAddress('');
      setShipCity('');
      setShipCarrier('');
      setShipTracking('');
      await loadShipments();
      navigate(`/dispatch/shipments/${created.id}`);
    } catch (err) {
      setCreateShipError(err instanceof ApiClientError ? err.message : 'Failed to create shipment.');
    } finally {
      setShipSubmitting(false);
    }
  }

  async function handleCreateLoad(e: FormEvent) {
    e.preventDefault();
    if (loadSubmitting) return;
    setCreateLoadError(null);

    const parsed = CreateDispatchLoadSchema.safeParse({
      warehouseId: loadWhId.trim(),
      dispatchLocationId: loadLocId.trim() || null,
      carrierName: loadCarrier.trim() || null,
      vehicleNumber: loadVehicle.trim() || null,
      driverName: loadDriver.trim() || null,
    });
    if (!parsed.success) {
      setCreateLoadError(parsed.error.issues[0]?.message ?? 'Invalid load input.');
      return;
    }

    setLoadSubmitting(true);
    try {
      const created = await createDispatchLoad(parsed.data);
      pushToast({
        tone: 'success',
        title: 'Dispatch load created',
        description: created.loadNumber,
      });
      setCreateLoadOpen(false);
      setLoadLocId('');
      setLoadCarrier('');
      setLoadVehicle('');
      setLoadDriver('');
      await loadLoads();
    } catch (err) {
      setCreateLoadError(err instanceof ApiClientError ? err.message : 'Failed to create dispatch load.');
    } finally {
      setLoadSubmitting(false);
    }
  }

  async function handleConfirmLoad(load: DispatchLoad) {
    if (confirmingLoadId) return;
    setConfirmingLoadId(load.id);
    try {
      const updated = await confirmDispatchLoad(load.id, {
        idempotencyKey: createIdempotencyKey(`wh11-load-${load.id.slice(0, 8)}`),
        version: load.version,
      });
      pushToast({
        tone: 'success',
        title: 'Dispatch load confirmed',
        description: `${updated.loadNumber} dispatched.`,
      });
      await loadLoads();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Load dispatch failed',
        description: err instanceof ApiClientError ? err.message : 'Could not confirm load dispatch.',
      });
    } finally {
      setConfirmingLoadId(null);
    }
  }

  async function handleCancelLoad(e: FormEvent) {
    e.preventDefault();
    if (!cancellingLoad || loadSubmitting) return;
    setCancelLoadError(null);
    if (cancelLoadReason.trim().length < 3) {
      setCancelLoadError('Cancel reason must be at least 3 characters.');
      return;
    }
    setLoadSubmitting(true);
    try {
      await cancelDispatchLoad(cancellingLoad.id, {
        cancelReason: cancelLoadReason.trim(),
        version: cancellingLoad.version,
      });
      pushToast({ tone: 'warning', title: 'Dispatch load cancelled' });
      setCancellingLoad(null);
      setCancelLoadReason('');
      await loadLoads();
    } catch (err) {
      setCancelLoadError(err instanceof ApiClientError ? err.message : 'Failed to cancel load.');
    } finally {
      setLoadSubmitting(false);
    }
  }

  async function handleResolveException(e: FormEvent) {
    e.preventDefault();
    if (!resolvingExc || resSubmitting) return;
    setResError(null);
    if (resNotes.trim().length < 3) {
      setResError('Resolution notes must be at least 3 characters.');
      return;
    }
    setResSubmitting(true);
    try {
      await resolveDispatchException(resolvingExc.id, {
        resolutionAction: resAction,
        resolutionNotes: resNotes.trim(),
      });
      pushToast({ tone: 'success', title: 'Dispatch exception resolved' });
      setResolvingExc(null);
      setResNotes('');
      await loadExceptions();
    } catch (err) {
      setResError(err instanceof ApiClientError ? err.message : 'Failed to resolve exception.');
    } finally {
      setResSubmitting(false);
    }
  }

  const shipmentColumns: ColumnDef<Shipment>[] = [
    {
      key: 'shipmentNumber',
      header: 'Shipment #',
      render: (s) => (
        <Link className="ops-link" to={`/dispatch/shipments/${s.id}`}>
          {s.shipmentNumber}
        </Link>
      ),
    },
    {
      key: 'orderNumber',
      header: 'Order',
      render: (s) => (s.orderNumber ? <code>{s.orderNumber}</code> : s.orderId.slice(0, 8)),
    },
    { key: 'warehouseCode', header: 'Warehouse', render: (s) => s.warehouseCode ?? '—' },
    { key: 'loadNumber', header: 'Load', render: (s) => s.loadNumber ?? 'Standalone' },
    {
      key: 'carrier',
      header: 'Carrier / Tracking',
      render: (s) =>
        [s.carrierName, s.trackingNumber].filter(Boolean).join(' • ') || '—',
    },
    {
      key: 'status',
      header: 'Status',
      render: (s) => (
        <StatusBadge tone={SHIPMENT_STATUS_TONE[s.status]}>{s.status.replace(/_/g, ' ')}</StatusBadge>
      ),
    },
    { key: 'dispatchedAt', header: 'Dispatched At', render: (s) => formatDateTime(s.dispatchedAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (s) => (
        <Button size="sm" variant="secondary" onClick={() => navigate(`/dispatch/shipments/${s.id}`)}>
          Open Shipment
        </Button>
      ),
    },
  ];

  const loadColumns: ColumnDef<DispatchLoad>[] = [
    { key: 'loadNumber', header: 'Load #', render: (l) => l.loadNumber },
    { key: 'warehouseCode', header: 'Warehouse', render: (l) => l.warehouseCode ?? '—' },
    {
      key: 'carrier',
      header: 'Carrier / Vehicle',
      render: (l) => [l.carrierName, l.vehicleNumber].filter(Boolean).join(' • ') || '—',
    },
    {
      key: 'status',
      header: 'Status',
      render: (l) => <StatusBadge tone={LOAD_STATUS_TONE[l.status]}>{l.status}</StatusBadge>,
    },
    { key: 'dispatchedAt', header: 'Dispatched At', render: (l) => formatDateTime(l.dispatchedAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (l) => (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setLoadIdFilter(l.id);
              setShipPage(1);
              setActiveTab('shipments');
            }}
          >
            View Shipments
          </Button>
          {canExecute && ['draft', 'loading'].includes(l.status) && (
            <Button
              size="sm"
              variant="primary"
              disabled={confirmingLoadId === l.id}
              onClick={() => void handleConfirmLoad(l)}
            >
              {confirmingLoadId === l.id ? 'Dispatching...' : 'Confirm Load'}
            </Button>
          )}
          {canManage && ['draft', 'loading'].includes(l.status) && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setCancellingLoad(l);
                setCancelLoadReason('');
                setCancelLoadError(null);
              }}
            >
              Cancel
            </Button>
          )}
        </div>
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
        <StatusBadge tone={EXCEPTION_STATUS_TONE[ex.resolutionStatus]}>
          {ex.resolutionStatus}
        </StatusBadge>
      ),
    },
    { key: 'reportedAt', header: 'Reported', render: (ex) => formatDateTime(ex.reportedAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (ex) => {
        const isSelf = ex.reportedBy === user?.id;
        return (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate(`/dispatch/shipments/${ex.shipmentId}`)}
            >
              Open Shipment
            </Button>
            {canManage && ex.resolutionStatus === 'open' && (
              <Button
                size="sm"
                variant="primary"
                disabled={isSelf}
                title={isSelf ? 'Reporter cannot resolve their own exception' : undefined}
                onClick={() => {
                  setResolvingExc(ex);
                  setResNotes('');
                  setResError(null);
                }}
              >
                {isSelf ? 'Self-Resolve Blocked' : 'Resolve'}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const warehouseOptions = [
    { value: '', label: 'All Warehouses' },
    ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
  ];

  return (
    <AppShell
      title="Dispatch & Shipping"
      subtitle="Outbound shipment staging, per-package LPN verification, optional carrier loads, and immutable dispatch handover."
      breadcrumbs={[{ label: 'Operations' }, { label: 'Dispatch & Shipping' }]}
      headerActions={
        canManage ? (
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setCreateLoadOpen(true)}>
              Create Load
            </Button>
            <Button variant="primary" onClick={() => setCreateShipOpen(true)}>
              Create Shipment
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <Tabs
          activeId={activeTab}
          onChange={(k) => setActiveTab(k as WorkspaceTab)}
          items={[
            { id: 'shipments', label: `Shipments (${shipTotalItems})` },
            { id: 'loads', label: 'Dispatch Loads' },
            { id: 'exceptions', label: 'Exceptions' },
            { id: 'carriers', label: 'Carrier & Tracking' },
          ]}
        />

        <div className="flex flex-wrap items-start gap-3 rounded-lg border border-slate-200 bg-white p-4">
          <div className="w-56">
            <FormField id="disp-wh-filter" label="Warehouse">
              <Select
                value={warehouseFilter}
                onChange={(e) => {
                  setWarehouseFilter(e.target.value);
                  setShipPage(1);
                  setLoadPage(1);
                  setExcPage(1);
                }}
                options={warehouseOptions}
              />
            </FormField>
          </div>

          {activeTab === 'shipments' && (
            <>
              <div className="w-44">
                <FormField id="disp-status-filter" label="Status">
                  <Select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setShipPage(1);
                    }}
                    options={[
                      { value: '', label: 'All Statuses' },
                      { value: 'staged', label: 'Staged' },
                      { value: 'loading', label: 'Loading' },
                      { value: 'dispatched', label: 'Dispatched' },
                      { value: 'exception_hold', label: 'Exception Hold' },
                      { value: 'cancelled', label: 'Cancelled' },
                    ]}
                  />
                </FormField>
              </div>
              <div className="w-56">
                <FormField id="disp-order-filter" label="Outbound Order">
                  <OrderLookup
                    id="disp-order-filter"
                    warehouseId={warehouseFilter || undefined}
                    value={orderIdFilter}
                    onChange={(val) => {
                      setOrderIdFilter(val);
                      setShipPage(1);
                    }}
                    emptyOptionLabel="All orders..."
                  />
                </FormField>
              </div>
              <div className="w-56">
                <FormField id="disp-load-filter" label="Dispatch Load">
                  <DispatchLoadLookup
                    id="disp-load-filter"
                    warehouseId={warehouseFilter || undefined}
                    value={loadIdFilter}
                    onChange={(val) => {
                      setLoadIdFilter(val);
                      setShipPage(1);
                    }}
                    emptyOptionLabel="All loads..."
                  />
                </FormField>
              </div>
              <div className="pb-1">
                <Checkbox
                  id="disp-my-shipments"
                  label="My Assigned Shipments"
                  checked={myShipmentsOnly}
                  onChange={(e) => {
                    setMyShipmentsOnly(e.target.checked);
                    setShipPage(1);
                  }}
                />
              </div>
            </>
          )}

          {activeTab === 'loads' && (
            <div className="w-44">
              <FormField id="disp-load-status-filter" label="Load Status">
                <Select
                  value={loadStatusFilter}
                  onChange={(e) => {
                    setLoadStatusFilter(e.target.value);
                    setLoadPage(1);
                  }}
                  options={[
                    { value: '', label: 'All' },
                    { value: 'draft', label: 'Draft' },
                    { value: 'loading', label: 'Loading' },
                    { value: 'dispatched', label: 'Dispatched' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                />
              </FormField>
            </div>
          )}

          {activeTab === 'exceptions' && (
            <div className="w-44">
              <FormField id="disp-exc-status-filter" label="Resolution Status">
                <Select
                  value={excStatusFilter}
                  onChange={(e) => {
                    setExcStatusFilter(e.target.value);
                    setExcPage(1);
                  }}
                  options={[
                    { value: '', label: 'All' },
                    { value: 'open', label: 'Open' },
                    { value: 'reopened', label: 'Reopened' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                />
              </FormField>
            </div>
          )}
        </div>

        {activeTab === 'shipments' && (
          <>
            {shipLoading ? (
              <LoadingState message="Loading shipments..." />
            ) : shipError ? (
              <ErrorState
                title="Failed to load shipments"
                description={shipError}
                actionLabel="Retry"
                onAction={() => void loadShipments()}
              />
            ) : shipments.length === 0 ? (
              <EmptyState
                title="No shipments found"
                description="Create a shipment from a packed outbound order or adjust your filters."
              />
            ) : (
              <>
                <DataTable columns={shipmentColumns} rows={shipments} getRowKey={(s) => s.id} />
                <Pagination
                  page={shipPage}
                  totalPages={shipTotalPages}
                  totalItems={shipTotalItems}
                  onPageChange={setShipPage}
                />
              </>
            )}
          </>
        )}

        {activeTab === 'loads' && (
          <>
            {loadLoading ? (
              <LoadingState message="Loading dispatch loads..." />
            ) : loadError ? (
              <ErrorState
                title="Failed to load dispatch loads"
                description={loadError}
                actionLabel="Retry"
                onAction={() => void loadLoads()}
              />
            ) : loads.length === 0 ? (
              <EmptyState
                title="No dispatch loads found"
                description="Create an optional dispatch load to group multiple shipments for carrier handover."
              />
            ) : (
              <>
                <DataTable columns={loadColumns} rows={loads} getRowKey={(l) => l.id} />
                <Pagination
                  page={loadPage}
                  totalPages={loadTotalPages}
                  totalItems={loadTotalItems}
                  onPageChange={setLoadPage}
                />
              </>
            )}
          </>
        )}

        {activeTab === 'exceptions' && (
          <>
            {excLoading ? (
              <LoadingState message="Loading dispatch exceptions..." />
            ) : excError ? (
              <ErrorState
                title="Failed to load exceptions"
                description={excError}
                actionLabel="Retry"
                onAction={() => void loadExceptions()}
              />
            ) : exceptions.length === 0 ? (
              <EmptyState
                title="No dispatch exceptions"
                description="No dispatch exceptions match your filter."
              />
            ) : (
              <>
                <DataTable columns={exceptionColumns} rows={exceptions} getRowKey={(ex) => ex.id} />
                <Pagination
                  page={excPage}
                  totalPages={excTotalPages}
                  totalItems={excTotalItems}
                  onPageChange={setExcPage}
                />
              </>
            )}
          </>
        )}

        {activeTab === 'carriers' && (
          <CarrierOperationsTab warehouseId={warehouseFilter} warehouses={warehouses} />
        )}
      </div>

      {/* Create Shipment Drawer */}
      <Drawer open={createShipOpen} onClose={() => setCreateShipOpen(false)} title="Create Shipment">
        <p className="mb-3 text-sm text-slate-600">
          Stage a 1:1 shipment for an outbound order whose WH-10 packing task is packed and all active packages are sealed.
        </p>
        <form className="space-y-3" onSubmit={(e) => void handleCreateShipment(e)}>
          {createShipError && <Alert tone="danger" title="Validation / API Error">{createShipError}</Alert>}
          <FormField id="ship-order-id" label="Outbound Order" required>
            <OrderLookup
              id="ship-order-id"
              ariaLabel="Outbound Order"
              value={shipOrderId}
              onChange={setShipOrderId}
              warehouseId={warehouseFilter || undefined}
              emptyOptionLabel="Select outbound order..."
              searchPlaceholder="Search order # or reference..."
              required
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="ship-loc-id" label="Dispatch Dock (Optional)">
              <LocationLookup
                id="ship-loc-id"
                warehouseId={warehouseFilter}
                locationType="dock"
                value={shipLocId}
                onChange={setShipLocId}
                emptyOptionLabel="Select dock..."
              />
            </FormField>
            <FormField id="ship-load-id" label="Dispatch Load (Optional)">
              <DispatchLoadLookup
                id="ship-load-id"
                warehouseId={warehouseFilter || undefined}
                value={shipLoadId}
                onChange={setShipLoadId}
                emptyOptionLabel="Select load..."
              />
            </FormField>
          </div>
          <FormField id="ship-consignee" label="Consignee Name (Optional)">
            <Input value={shipConsignee} onChange={(e) => setShipConsignee(e.target.value)} placeholder="Recipient name" />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="ship-address" label="Delivery Address (Optional)">
              <Input value={shipAddress} onChange={(e) => setShipAddress(e.target.value)} placeholder="Street address" />
            </FormField>
            <FormField id="ship-city" label="City (Optional)">
              <Input value={shipCity} onChange={(e) => setShipCity(e.target.value)} placeholder="City" />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="ship-carrier" label="Carrier Name (Optional)">
              <Input value={shipCarrier} onChange={(e) => setShipCarrier(e.target.value)} placeholder="e.g. BlueDart" />
            </FormField>
            <FormField id="ship-tracking" label="Tracking / AWB (Optional)">
              <Input value={shipTracking} onChange={(e) => setShipTracking(e.target.value)} placeholder="AWB / Tracking #" />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateShipOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={shipSubmitting}>
              {shipSubmitting ? 'Creating...' : 'Create Shipment'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Create Load Drawer */}
      <Drawer open={createLoadOpen} onClose={() => setCreateLoadOpen(false)} title="Create Dispatch Load">
        <p className="mb-3 text-sm text-slate-600">
          Optional carrier load / manifest grouping for batch dock handover.
        </p>
        <form className="space-y-3" onSubmit={(e) => void handleCreateLoad(e)}>
          {createLoadError && <Alert tone="danger" title="Error">{createLoadError}</Alert>}
          <FormField id="load-wh-id" label="Warehouse" required>
            <Select
              value={loadWhId}
              onChange={(e) => setLoadWhId(e.target.value)}
              options={[
                { value: '', label: 'Select warehouse...' },
                ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
              ]}
            />
          </FormField>
          <FormField id="load-loc-id" label="Dispatch Dock (Optional)">
            <LocationLookup
              id="load-loc-id"
              warehouseId={loadWhId}
              locationType="dock"
              value={loadLocId}
              onChange={setLoadLocId}
              emptyOptionLabel="Select dock..."
            />
          </FormField>
          <FormField id="load-carrier" label="Carrier Name">
            <Input value={loadCarrier} onChange={(e) => setLoadCarrier(e.target.value)} placeholder="e.g. DHL" />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="load-vehicle" label="Vehicle #">
              <Input value={loadVehicle} onChange={(e) => setLoadVehicle(e.target.value)} placeholder="Optional" />
            </FormField>
            <FormField id="load-driver" label="Driver Name">
              <Input value={loadDriver} onChange={(e) => setLoadDriver(e.target.value)} placeholder="Optional" />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateLoadOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={loadSubmitting}>
              {loadSubmitting ? 'Creating...' : 'Create Load'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Cancel Load Drawer */}
      <Drawer
        open={Boolean(cancellingLoad)}
        onClose={() => setCancellingLoad(null)}
        title={`Cancel ${cancellingLoad?.loadNumber ?? 'Load'}`}
      >
        <p className="mb-3 text-sm text-slate-600">
          Cancelling a pre-dispatch load detaches its shipments so they can be dispatched standalone or reassigned.
        </p>
        <form className="space-y-4" onSubmit={(e) => void handleCancelLoad(e)}>
          {cancelLoadError && <Alert tone="danger" title="Error">{cancelLoadError}</Alert>}
          <FormField id="cancel-load-reason" label="Cancellation Reason" required>
            <Input
              value={cancelLoadReason}
              onChange={(e) => setCancelLoadReason(e.target.value)}
              placeholder="Reason for cancelling dispatch load..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancellingLoad(null)}>
              Back
            </Button>
            <Button type="submit" variant="danger" disabled={loadSubmitting}>
              Confirm Cancel Load
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Resolve Exception Drawer */}
      <Drawer
        open={Boolean(resolvingExc)}
        onClose={() => setResolvingExc(null)}
        title="Resolve Dispatch Exception"
      >
        <p className="mb-3 text-sm text-slate-600">
          Non-self supervisor resolution required. Cancelling releases package assignments for re-shipment.
        </p>
        <form className="space-y-4" onSubmit={(e) => void handleResolveException(e)}>
          {resError && <Alert tone="danger" title="Resolution Failed">{resError}</Alert>}
          <FormField id="disp-res-action" label="Resolution Action" required>
            <Select
              value={resAction}
              onChange={(e) => setResAction(e.target.value as DispatchExceptionResolutionAction)}
              options={[
                { value: 'reopen', label: 'Reopen Shipment' },
                { value: 'cancel', label: 'Cancel Shipment & Release Packages' },
              ]}
            />
          </FormField>
          <FormField id="disp-res-notes" label="Resolution Notes" required>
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
            <Button type="submit" variant="primary" disabled={resSubmitting}>
              {resSubmitting ? 'Resolving...' : 'Confirm Resolution'}
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
