import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CreateRmaSchema,
  WH12_EXECUTE_ROLES,
  WH12_MANAGE_ROLES,
  type Client,
  type Product,
  type ReturnException,
  type ReturnExceptionResolutionAction,
  type ReturnExceptionResolutionStatus,
  type RmaRequest,
  type RmaReturnType,
  type RmaStatus,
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
import { useClientContext } from '../../app/ClientContext.js';
import { useSyncedWarehouseFilter } from '../../app/WarehouseContext.js';
import { OrderLookup, ShipmentLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listClients } from '../../services/wh02Client.js';
import { listProducts } from '../../services/wh03Client.js';
import {
  createRma,
  listReturnExceptions,
  listRmas,
  resolveReturnException,
} from '../../services/wh12Client.js';

import { ReverseShipmentsTab } from './ReverseShipmentsTab.js';

type WorkspaceTab = 'rmas' | 'exceptions' | 'reverse';

const RMA_STATUS_TONE: Record<RmaStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  expected: 'neutral',
  partially_received: 'info',
  received: 'info',
  inspecting: 'info',
  dispositioned: 'success',
  exception_hold: 'warning',
  cancelled: 'danger',
};

const EXCEPTION_STATUS_TONE: Record<
  ReturnExceptionResolutionStatus,
  'warning' | 'success' | 'info' | 'neutral'
> = {
  open: 'warning',
  resolved_mapped: 'success',
  reopened: 'info',
  cancelled: 'neutral',
};

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

interface DraftRmaLine {
  key: string;
  mode: 'known' | 'unknown';
  productId: string;
  unknownSkuDescription: string;
  expectedBaseQty: string;
  batchNumber: string;
}

function makeEmptyLine(idx: number): DraftRmaLine {
  return {
    key: `line-${Date.now()}-${idx}`,
    mode: 'known',
    productId: '',
    unknownSkuDescription: '',
    expectedBaseQty: '1',
    batchNumber: '',
  };
}

export function ReturnsWorkspacePage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const { user, hasAnyRole } = useAuth();
  const canExecute = hasAnyRole(WH12_EXECUTE_ROLES);
  const canManage = hasAnyRole(WH12_MANAGE_ROLES);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('rmas');
  const { warehouses, warehouseFilter, setWarehouseFilter } = useSyncedWarehouseFilter();
  const [clients, setClients] = useState<Client[]>([]);

  const [rmas, setRmas] = useState<RmaRequest[]>([]);
  const [rmaPage, setRmaPage] = useState(1);
  const [rmaTotalPages, setRmaTotalPages] = useState(1);
  const [rmaTotalItems, setRmaTotalItems] = useState(0);
  const [rmaLoading, setRmaLoading] = useState(true);
  const [rmaError, setRmaError] = useState<string | null>(null);
  const [rmaForbidden, setRmaForbidden] = useState(false);

  const [statusFilter, setStatusFilter] = useState('');
  const [returnTypeFilter, setReturnTypeFilter] = useState('');
  const [searchFilter, setSearchFilter] = useState('');

  const [exceptions, setExceptions] = useState<ReturnException[]>([]);
  const [excPage, setExcPage] = useState(1);
  const [excTotalPages, setExcTotalPages] = useState(1);
  const [excTotalItems, setExcTotalItems] = useState(0);
  const [excStatusFilter, setExcStatusFilter] = useState('');
  const [excLoading, setExcLoading] = useState(false);
  const [excError, setExcError] = useState<string | null>(null);

  const clientCtx = useClientContext();
  const globalClientId = clientCtx?.selectedClientId ?? '';
  const [createOpen, setCreateOpen] = useState(false);
  const [createWarehouseId, setCreateWarehouseId] = useState('');
  const [createClientId, setCreateClientId] = useState(globalClientId);

  useEffect(() => {
    if (globalClientId) {
      setCreateClientId((prev) => prev || globalClientId);
    }
  }, [globalClientId]);
  const [createReturnType, setCreateReturnType] = useState<RmaReturnType>('customer_return');
  const [createIsUnplanned, setCreateIsUnplanned] = useState(false);
  const [createOrderId, setCreateOrderId] = useState('');
  const [createShipmentId, setCreateShipmentId] = useState('');
  const [createLpnCode, setCreateLpnCode] = useState('');
  const [createCarrierName, setCreateCarrierName] = useState('');
  const [createTrackingNumber, setCreateTrackingNumber] = useState('');
  const [createReasonCode, setCreateReasonCode] = useState('');
  const [createNotes, setCreateNotes] = useState('');
  const [createLines, setCreateLines] = useState<DraftRmaLine[]>([makeEmptyLine(0)]);
  const [clientProducts, setClientProducts] = useState<Product[]>([]);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [resolvingExc, setResolvingExc] = useState<ReturnException | null>(null);
  const [resolveAction, setResolveAction] = useState<ReturnExceptionResolutionAction>('reopen');
  const [resolveMappedProductId, setResolveMappedProductId] = useState('');
  const [resolveProducts, setResolveProducts] = useState<Product[]>([]);
  const [resolveNotes, setResolveNotes] = useState('');
  const [resolveSubmitting, setResolveSubmitting] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  useEffect(() => {
    void listClients({
      page: 1,
      pageSize: 100,
      ...(createWarehouseId ? { warehouseId: createWarehouseId } : {}),
    })
      .then((res) => {
        const list = res.items ?? [];
        setClients(list);
        if (createClientId && !list.some((c) => c.id === createClientId)) {
          setCreateClientId('');
        }
      })
      .catch(() => setClients([]));
  }, [createWarehouseId]);

  useEffect(() => {
    if (!createClientId) {
      setClientProducts([]);
      return;
    }
    void listProducts({ clientId: createClientId, status: 'active', page: 1, pageSize: 100 })
      .then((res) => setClientProducts(res.items ?? []))
      .catch(() => setClientProducts([]));
  }, [createClientId]);

  const loadRmas = useCallback(async () => {
    setRmaLoading(true);
    setRmaError(null);
    setRmaForbidden(false);
    try {
      const res = await listRmas({
        page: rmaPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(statusFilter ? { status: statusFilter as RmaStatus } : {}),
        ...(returnTypeFilter ? { returnType: returnTypeFilter as RmaReturnType } : {}),
        ...(searchFilter.trim() ? { search: searchFilter.trim() } : {}),
      });
      setRmas(res.items);
      setRmaTotalPages(res.pagination.totalPages);
      setRmaTotalItems(res.pagination.totalItems);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setRmaForbidden(true);
      }
      setRmaError(err instanceof Error ? err.message : 'Failed to load RMAs');
    } finally {
      setRmaLoading(false);
    }
  }, [rmaPage, warehouseFilter, statusFilter, returnTypeFilter, searchFilter]);

  const loadExceptions = useCallback(async () => {
    setExcLoading(true);
    setExcError(null);
    try {
      const res = await listReturnExceptions({
        page: excPage,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(excStatusFilter
          ? { resolutionStatus: excStatusFilter as ReturnExceptionResolutionStatus }
          : {}),
      });
      setExceptions(res.items);
      setExcTotalPages(res.pagination.totalPages);
      setExcTotalItems(res.pagination.totalItems);
    } catch (err) {
      setExcError(err instanceof Error ? err.message : 'Failed to load return exceptions');
    } finally {
      setExcLoading(false);
    }
  }, [excPage, warehouseFilter, excStatusFilter]);

  useEffect(() => {
    if (activeTab === 'rmas') {
      void loadRmas();
    } else {
      void loadExceptions();
    }
  }, [activeTab, loadRmas, loadExceptions]);

  async function handleCreateRma(e: FormEvent) {
    e.preventDefault();
    if (createSubmitting) return;
    setCreateError(null);

    const payload = {
      warehouseId: createWarehouseId,
      clientId: createClientId,
      returnType: createReturnType,
      isUnplanned: createIsUnplanned,
      orderId: createOrderId.trim() || null,
      shipmentId: createShipmentId.trim() || null,
      lpnCode: createLpnCode.trim() || null,
      carrierName: createCarrierName.trim() || null,
      trackingNumber: createTrackingNumber.trim() || null,
      reasonCode: createReasonCode.trim() || null,
      notes: createNotes.trim() || null,
      lines: createLines.map((l) => ({
        productId: l.mode === 'known' ? l.productId || null : null,
        unknownSkuDescription: l.mode === 'unknown' ? l.unknownSkuDescription.trim() || null : null,
        expectedBaseQty: Number(l.expectedBaseQty || 0),
        batchNumber: l.batchNumber.trim() || null,
      })),
    };

    const parsed = CreateRmaSchema.safeParse(payload);
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? 'Invalid RMA intake input.');
      return;
    }

    setCreateSubmitting(true);
    try {
      const created = await createRma(parsed.data);
      pushToast({
        title:
          created.status === 'exception_hold'
            ? `RMA ${created.rmaNumber} created in Exception Hold (unknown SKU)`
            : `RMA ${created.rmaNumber} created`,
        tone: created.status === 'exception_hold' ? 'warning' : 'success',
      });
      setCreateOpen(false);
      navigate(`/returns/rmas/${created.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create RMA');
    } finally {
      setCreateSubmitting(false);
    }
  }

  function openResolveDrawer(ex: ReturnException) {
    setResolvingExc(ex);
    setResolveAction(ex.exceptionType === 'unknown_sku' ? 'map_sku' : 'reopen');
    setResolveMappedProductId('');
    setResolveNotes('');
    setResolveError(null);
    if (ex.exceptionType === 'unknown_sku') {
      void listProducts({ status: 'active', page: 1, pageSize: 100 })
        .then((res) => setResolveProducts(res.items ?? []))
        .catch(() => setResolveProducts([]));
    }
  }

  async function handleResolveException(e: FormEvent) {
    e.preventDefault();
    if (!resolvingExc || resolveSubmitting) return;
    setResolveError(null);
    if (!resolveNotes.trim()) {
      setResolveError('Resolution notes are required.');
      return;
    }
    if (resolveAction === 'map_sku' && !resolveMappedProductId) {
      setResolveError('Select a mapped product for map_sku resolution.');
      return;
    }

    setResolveSubmitting(true);
    try {
      await resolveReturnException(resolvingExc.id, {
        resolutionAction: resolveAction,
        mappedProductId: resolveAction === 'map_sku' ? resolveMappedProductId : null,
        resolutionNotes: resolveNotes.trim(),
      });
      pushToast({ title: 'Return exception resolved', tone: 'success' });
      setResolvingExc(null);
      void loadExceptions();
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : 'Failed to resolve exception');
    } finally {
      setResolveSubmitting(false);
    }
  }

  const warehouseFilterOptions = [
    { value: '', label: 'All accessible warehouses' },
    ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
  ];

  const warehouseSelectOptions = [
    { value: '', label: 'Select warehouse...' },
    ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
  ];

  const clientSelectOptions = [
    { value: '', label: 'Select client...' },
    ...clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` })),
  ];

  const productSelectOptions = [
    { value: '', label: 'Select product...' },
    ...clientProducts.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name} (${p.baseUom})` })),
  ];

  const resolveProductOptions = [
    { value: '', label: 'Select product...' },
    ...resolveProducts.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` })),
  ];

  const rmaColumns: ColumnDef<RmaRequest>[] = [
    {
      key: 'rmaNumber',
      header: 'RMA #',
      render: (r) => (
        <Link to={`/returns/rmas/${r.id}`} className="ops-link">
          {r.rmaNumber}
        </Link>
      ),
    },
    {
      key: 'returnType',
      header: 'Return Type',
      render: (r) => (
        <div className="flex items-center gap-2">
          <span>{r.returnType === 'carrier_rto' ? 'Carrier RTO' : 'Customer Return'}</span>
          {r.isUnplanned ? <StatusBadge tone="info">Unplanned</StatusBadge> : null}
        </div>
      ),
    },
    {
      key: 'context',
      header: 'Warehouse / Client',
      render: (r) => (
        <span>
          {r.warehouseCode ?? r.warehouseId.slice(0, 8)} · {r.clientName ?? r.clientId.slice(0, 8)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={RMA_STATUS_TONE[r.status]}>
          {r.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'carrier',
      header: 'Carrier / Tracking',
      render: (r) => (
        <span>{[r.carrierName, r.trackingNumber].filter(Boolean).join(' · ') || '—'}</span>
      ),
    },
    {
      key: 'assigned',
      header: 'Assigned',
      render: (r) => <span>{r.assignedToName ?? '—'}</span>,
    },
    {
      key: 'createdAt',
      header: 'Created',
      render: (r) => <span>{formatDateTime(r.createdAt)}</span>,
    },
  ];

  const exceptionColumns: ColumnDef<ReturnException>[] = [
    {
      key: 'rma',
      header: 'RMA #',
      render: (ex) => (
        <Link to={`/returns/rmas/${ex.rmaId}`} className="ops-link">
          {ex.rmaNumber ?? ex.rmaId.slice(0, 8)}
        </Link>
      ),
    },
    {
      key: 'type',
      header: 'Exception Type',
      render: (ex) => <span>{ex.exceptionType.replace(/_/g, ' ')}</span>,
    },
    {
      key: 'qty',
      header: 'Affected Qty',
      render: (ex) => <span>{ex.affectedQtyBase}</span>,
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (ex) => <span className="block max-w-xs truncate">{ex.reason}</span>,
    },
    {
      key: 'status',
      header: 'Resolution Status',
      render: (ex) => (
        <StatusBadge tone={EXCEPTION_STATUS_TONE[ex.resolutionStatus]}>
          {ex.resolutionStatus.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'reported',
      header: 'Reported',
      render: (ex) => (
        <span>
          {ex.reportedByName ?? ex.reportedBy.slice(0, 8)} · {formatDateTime(ex.reportedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (ex) => {
        if (ex.resolutionStatus !== 'open') {
          return (
            <span className="text-xs text-slate-400">
              {ex.resolutionAction ? ex.resolutionAction.replace(/_/g, ' ') : 'Closed'}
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
          <Button size="sm" variant="secondary" onClick={() => openResolveDrawer(ex)}>
            Resolve
          </Button>
        );
      },
    },
  ];

  return (
    <AppShell
      title="Returns & Reverse Logistics (RMA)"
      subtitle="RMA intake, quarantined dock receipt, grading/disposition, and exception holds"
      breadcrumbs={[{ label: 'Returns & RMA' }]}
      headerActions={
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              if (activeTab === 'rmas') void loadRmas();
              else void loadExceptions();
            }}
          >
            Refresh
          </Button>
          {canExecute ? (
            <Button
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              Create RMA
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="space-y-4">
        <Tabs
          activeId={activeTab}
          onChange={(id) => setActiveTab(id as WorkspaceTab)}
          items={[
            { id: 'rmas', label: `RMA Queue (${rmaTotalItems})` },
            { id: 'exceptions', label: `Return Exceptions (${excTotalItems})` },
            { id: 'reverse', label: 'Reverse Logistics' },
          ]}
        />

        {activeTab === 'rmas' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <FormField id="rma-wh-filter" label="Warehouse">
                <Select
                  id="rma-wh-filter"
                  value={warehouseFilter}
                  onChange={(e) => {
                    setWarehouseFilter(e.target.value);
                    setRmaPage(1);
                  }}
                  options={warehouseFilterOptions}
                />
              </FormField>
              <FormField id="rma-status-filter" label="Status">
                <Select
                  id="rma-status-filter"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setRmaPage(1);
                  }}
                  options={[
                    { value: '', label: 'All statuses' },
                    { value: 'expected', label: 'Expected' },
                    { value: 'partially_received', label: 'Partially Received' },
                    { value: 'received', label: 'Received' },
                    { value: 'inspecting', label: 'Inspecting' },
                    { value: 'exception_hold', label: 'Exception Hold' },
                    { value: 'dispositioned', label: 'Dispositioned' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                />
              </FormField>
              <FormField id="rma-type-filter" label="Return Type">
                <Select
                  id="rma-type-filter"
                  value={returnTypeFilter}
                  onChange={(e) => {
                    setReturnTypeFilter(e.target.value);
                    setRmaPage(1);
                  }}
                  options={[
                    { value: '', label: 'All return types' },
                    { value: 'customer_return', label: 'Customer Return' },
                    { value: 'carrier_rto', label: 'Carrier RTO' },
                  ]}
                />
              </FormField>
              <FormField id="rma-search-filter" label="Search RMA / Tracking / LPN">
                <Input
                  id="rma-search-filter"
                  placeholder="RMA-..., AWB, LPN"
                  value={searchFilter}
                  onChange={(e) => {
                    setSearchFilter(e.target.value);
                    setRmaPage(1);
                  }}
                />
              </FormField>
            </div>

            {rmaLoading ? (
              <LoadingState message="Loading RMAs..." />
            ) : rmaForbidden ? (
              <ErrorState
                title="Permission Denied"
                description={rmaError ?? 'You do not have permission to view returns.'}
              />
            ) : rmaError ? (
              <ErrorState
                title="Failed to load RMAs"
                description={rmaError}
                actionLabel="Retry"
                onAction={() => void loadRmas()}
              />
            ) : rmas.length === 0 ? (
              <EmptyState
                title="No RMAs found"
                description="No return authorizations match the current filters."
              />
            ) : (
              <>
                <DataTable columns={rmaColumns} rows={rmas} getRowKey={(r) => r.id} />
                <Pagination
                  page={rmaPage}
                  totalPages={rmaTotalPages}
                  totalItems={rmaTotalItems}
                  onPageChange={setRmaPage}
                />
              </>
            )}
          </div>
        ) : activeTab === 'exceptions' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <FormField id="exc-wh-filter" label="Warehouse">
                <Select
                  id="exc-wh-filter"
                  value={warehouseFilter}
                  onChange={(e) => {
                    setWarehouseFilter(e.target.value);
                    setExcPage(1);
                  }}
                  options={warehouseFilterOptions}
                />
              </FormField>
              <FormField id="exc-status-filter" label="Resolution Status">
                <Select
                  id="exc-status-filter"
                  value={excStatusFilter}
                  onChange={(e) => {
                    setExcStatusFilter(e.target.value);
                    setExcPage(1);
                  }}
                  options={[
                    { value: '', label: 'All statuses' },
                    { value: 'open', label: 'Open' },
                    { value: 'resolved_mapped', label: 'Resolved Mapped' },
                    { value: 'reopened', label: 'Reopened' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                />
              </FormField>
            </div>

            {excLoading ? (
              <LoadingState message="Loading return exceptions..." />
            ) : excError ? (
              <ErrorState
                title="Failed to load return exceptions"
                description={excError}
                actionLabel="Retry"
                onAction={() => void loadExceptions()}
              />
            ) : exceptions.length === 0 ? (
              <EmptyState
                title="No return exceptions"
                description="No return exceptions match the current filters."
              />
            ) : (
              <>
                <DataTable
                  columns={exceptionColumns}
                  rows={exceptions}
                  getRowKey={(ex) => ex.id}
                />
                <Pagination
                  page={excPage}
                  totalPages={excTotalPages}
                  totalItems={excTotalItems}
                  onPageChange={setExcPage}
                />
              </>
            )}
          </div>
        ) : activeTab === 'reverse' ? (
          <ReverseShipmentsTab warehouseId={warehouseFilter} />
        ) : null}
      </div>

      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create RMA / Return Intake"
      >
        <form onSubmit={handleCreateRma} className="space-y-4">
          {createError ? (
            <Alert tone="danger" title="Validation Error">
              {createError}
            </Alert>
          ) : null}

          <FormField id="create-rma-wh" label="Warehouse" required>
            <Select
              id="create-rma-wh"
              aria-label="Warehouse"
              value={createWarehouseId}
              onChange={(e) => setCreateWarehouseId(e.target.value)}
              options={warehouseSelectOptions}
              required
            />
          </FormField>

          <FormField id="create-rma-client" label="Client" required>
            <Select
              id="create-rma-client"
              aria-label="Client"
              value={createClientId}
              onChange={(e) => setCreateClientId(e.target.value)}
              options={clientSelectOptions}
              required
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="create-rma-type" label="Return Type" required>
              <Select
                id="create-rma-type"
                aria-label="Return Type"
                value={createReturnType}
                onChange={(e) => setCreateReturnType(e.target.value as RmaReturnType)}
                options={[
                  { value: 'customer_return', label: 'Customer Return' },
                  { value: 'carrier_rto', label: 'Carrier RTO' },
                ]}
              />
            </FormField>
            <div className="flex items-end pb-2">
              <Checkbox
                label="Unplanned / Blind Return"
                checked={createIsUnplanned}
                onChange={(e) => setCreateIsUnplanned(e.target.checked)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="create-rma-order" label="Outbound Order (Optional)">
              <OrderLookup
                id="create-rma-order"
                warehouseId={createWarehouseId || undefined}
                value={createOrderId}
                onChange={setCreateOrderId}
                emptyOptionLabel="Select order..."
              />
            </FormField>
            <FormField id="create-rma-ship" label="Shipment (Optional)">
              <ShipmentLookup
                id="create-rma-ship"
                warehouseId={createWarehouseId || undefined}
                value={createShipmentId}
                onChange={setCreateShipmentId}
                emptyOptionLabel="Select shipment..."
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField id="create-rma-carrier" label="Carrier Name">
              <Input
                id="create-rma-carrier"
                value={createCarrierName}
                onChange={(e) => setCreateCarrierName(e.target.value)}
              />
            </FormField>
            <FormField id="create-rma-track" label="Tracking Number">
              <Input
                id="create-rma-track"
                value={createTrackingNumber}
                onChange={(e) => setCreateTrackingNumber(e.target.value)}
              />
            </FormField>
            <FormField id="create-rma-lpn" label="LPN Code">
              <Input
                id="create-rma-lpn"
                value={createLpnCode}
                onChange={(e) => setCreateLpnCode(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="create-rma-reason" label="Reason Code">
              <Input
                id="create-rma-reason"
                placeholder="wrong_size, rto_undeliverable"
                value={createReasonCode}
                onChange={(e) => setCreateReasonCode(e.target.value)}
              />
            </FormField>
            <FormField id="create-rma-notes" label="Notes">
              <Input
                id="create-rma-notes"
                value={createNotes}
                onChange={(e) => setCreateNotes(e.target.value)}
              />
            </FormField>
          </div>

          <div className="space-y-3 border-t border-slate-800 pt-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-200">RMA Lines</h4>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setCreateLines((prev) => [...prev, makeEmptyLine(prev.length)])
                }
              >
                Add Line
              </Button>
            </div>

            {createLines.map((line, idx) => (
              <div key={line.key} className="space-y-2 rounded border border-slate-800 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">Line #{idx + 1}</span>
                  {createLines.length > 1 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setCreateLines((prev) => prev.filter((item) => item.key !== line.key))
                      }
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
                <FormField id={`line-mode-${line.key}`} label="SKU Identification">
                  <Select
                    id={`line-mode-${line.key}`}
                    value={line.mode}
                    onChange={(e) =>
                      setCreateLines((prev) =>
                        prev.map((item) =>
                          item.key === line.key
                            ? { ...item, mode: e.target.value as 'known' | 'unknown' }
                            : item,
                        ),
                      )
                    }
                    options={[
                      { value: 'known', label: 'Known Product SKU' },
                      {
                        value: 'unknown',
                        label: 'Unknown SKU (Places RMA in Exception Hold)',
                      },
                    ]}
                  />
                </FormField>

                {line.mode === 'known' ? (
                  <FormField id={`line-prod-${line.key}`} label="Product">
                    <Select
                      id={`line-prod-${line.key}`}
                      aria-label="Product"
                      value={line.productId}
                      onChange={(e) =>
                        setCreateLines((prev) =>
                          prev.map((item) =>
                            item.key === line.key ? { ...item, productId: e.target.value } : item,
                          ),
                        )
                      }
                      options={productSelectOptions}
                    />
                  </FormField>
                ) : (
                  <FormField id={`line-unk-${line.key}`} label="Unknown SKU Description">
                    <Input
                      id={`line-unk-${line.key}`}
                      placeholder="Describe unlabeled item / carton"
                      value={line.unknownSkuDescription}
                      onChange={(e) =>
                        setCreateLines((prev) =>
                          prev.map((item) =>
                            item.key === line.key
                              ? { ...item, unknownSkuDescription: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </FormField>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <FormField id={`line-qty-${line.key}`} label="Expected Base Qty">
                    <Input
                      id={`line-qty-${line.key}`}
                      type="number"
                      min="0"
                      step="0.0001"
                      value={line.expectedBaseQty}
                      onChange={(e) =>
                        setCreateLines((prev) =>
                          prev.map((item) =>
                            item.key === line.key
                              ? { ...item, expectedBaseQty: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </FormField>
                  <FormField id={`line-batch-${line.key}`} label="Batch Number">
                    <Input
                      id={`line-batch-${line.key}`}
                      value={line.batchNumber}
                      onChange={(e) =>
                        setCreateLines((prev) =>
                          prev.map((item) =>
                            item.key === line.key ? { ...item, batchNumber: e.target.value } : item,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createSubmitting}>
              {createSubmitting ? 'Creating...' : 'Create RMA'}
            </Button>
          </div>
        </form>
      </Drawer>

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
            <div className="rounded border border-slate-800 p-3 text-sm text-slate-300">
              <div>
                <strong>Type:</strong> {resolvingExc.exceptionType.replace(/_/g, ' ')}
              </div>
              <div>
                <strong>Affected Qty:</strong> {resolvingExc.affectedQtyBase}
              </div>
              <div>
                <strong>Reason:</strong> {resolvingExc.reason}
              </div>
            </div>
            <FormField id="ws-res-action" label="Resolution Action" required>
              <Select
                id="ws-res-action"
                aria-label="Resolution Action"
                value={resolveAction}
                onChange={(e) =>
                  setResolveAction(e.target.value as ReturnExceptionResolutionAction)
                }
                options={[
                  { value: 'map_sku', label: 'Map SKU (Resolve Unknown SKU)' },
                  { value: 'accept_overage', label: 'Accept Overage (Increase Expected Qty)' },
                  { value: 'reopen', label: 'Reopen RMA' },
                  { value: 'cancel', label: 'Cancel Exception' },
                ]}
              />
            </FormField>

            {resolveAction === 'map_sku' ? (
              <FormField id="ws-res-prod" label="Mapped Product" required>
                <Select
                  id="ws-res-prod"
                  aria-label="Mapped Product"
                  value={resolveMappedProductId}
                  onChange={(e) => setResolveMappedProductId(e.target.value)}
                  options={resolveProductOptions}
                />
              </FormField>
            ) : null}

            <FormField id="ws-res-notes" label="Resolution Notes" required>
              <Input
                id="ws-res-notes"
                aria-label="Resolution Notes"
                value={resolveNotes}
                onChange={(e) => setResolveNotes(e.target.value)}
                placeholder="Explain resolution decision"
              />
            </FormField>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setResolvingExc(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={resolveSubmitting}>
                {resolveSubmitting ? 'Resolving...' : 'Confirm Resolution'}
              </Button>
            </div>
          </form>
        ) : null}
      </Drawer>
    </AppShell>
  );
}
