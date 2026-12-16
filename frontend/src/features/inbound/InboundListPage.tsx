import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { EyeOff, MoreHorizontal, Plus } from 'lucide-react';
import {
  CreateInboundOrderSchema,
  StartReceiptSchema,
  WH04_BLIND_ROLES,
  WH04_PLAN_ROLES,
  WH04_RECEIVE_ROLES,
  type Client,
  type InboundOrder,
  type InboundReferenceType,
  type InboundStatus,
  type Location,
} from '@ops/contracts';
import {
  Alert,
  Button,
  DataTable,
  Drawer,
  DropdownMenu,
  FormField,
  IconButton,
  Input,
  Pagination,
  Select,
  StatusBadge,
  TableToolbar,
  Textarea,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { useSyncedClientFilter } from '../../app/ClientContext.js';
import { useSyncedWarehouseFilter } from '../../app/WarehouseContext.js';
import { ClientLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listLocations } from '../../services/wh01Client.js';
import { listClients } from '../../services/wh02Client.js';
import {
  cancelInbound,
  checkInInbound,
  completeInboundOrder,
  createInboundOrder,
  listInboundOrders,
  releaseInboundOrder,
  startReceivingSession,
} from '../../services/wh04Client.js';
import {
  formatDateTime,
  INBOUND_STATUS_LABEL,
  INBOUND_STATUS_TONE,
} from './inboundStatus.js';

export function InboundListPage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const { hasAnyRole, canAccessWarehouse } = useAuth();
  const canPlan = hasAnyRole(WH04_PLAN_ROLES);
  const canBlind = hasAnyRole(WH04_BLIND_ROLES);
  const canReceive = hasAnyRole(WH04_RECEIVE_ROLES);

  const [items, setItems] = useState<InboundOrder[]>([]);
  const { warehouses: allWarehouses, warehouseFilter, setWarehouseFilter } = useSyncedWarehouseFilter();
  const warehouses = allWarehouses.filter((w) => canAccessWarehouse(w.id));
  const [clients, setClients] = useState<Client[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const [search, setSearch] = useState('');
  const { clientFilter, setClientFilter } = useSyncedClientFilter();
  const [statusFilter, setStatusFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Draft Inbound Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [formWarehouseId, setFormWarehouseId] = useState('');
  const [formClientId, setFormClientId] = useState('');
  const [referenceType, setReferenceType] = useState<InboundReferenceType>('PO');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [expectedArrivalAt, setExpectedArrivalAt] = useState('');
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Start Blind Receiving Drawer
  const [blindOpen, setBlindOpen] = useState(false);
  const [blindWarehouseId, setBlindWarehouseId] = useState('');
  const [blindClientId, setBlindClientId] = useState('');
  const [blindLocations, setBlindLocations] = useState<Location[]>([]);
  const [blindLocationId, setBlindLocationId] = useState('');
  const [blindQuarantineId, setBlindQuarantineId] = useState('');
  const [blindSubmitting, setBlindSubmitting] = useState(false);
  const [blindError, setBlindError] = useState<string | null>(null);

  // Cancel reason dialog/drawer
  const [cancelTarget, setCancelTarget] = useState<InboundOrder | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const loadReferenceData = useCallback(async () => {
    try {
      const clRes = await listClients({
        pageSize: 100,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
      });
      setClients(clRes.items);
      if (formClientId && !clRes.items.some((c) => c.id === formClientId)) {
        setFormClientId(clRes.items[0]?.id ?? '');
      } else if (!formClientId && clRes.items[0]) {
        setFormClientId(clRes.items[0].id);
      }
      if (blindClientId && !clRes.items.some((c) => c.id === blindClientId)) {
        setBlindClientId(clRes.items[0]?.id ?? '');
      } else if (!blindClientId && clRes.items[0]) {
        setBlindClientId(clRes.items[0].id);
      }
    } catch {
      // Non-fatal for table; listInboundOrders surfaces primary error
    }
  }, [warehouseFilter, formClientId, blindClientId]);

  useEffect(() => {
    const defaultWh = warehouseFilter || warehouses[0]?.id || '';
    if (defaultWh) {
      setFormWarehouseId(defaultWh);
      setBlindWarehouseId(defaultWh);
    }
  }, [warehouseFilter, warehouses]);

  const loadInboundOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listInboundOrders({
        page,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(clientFilter ? { clientId: clientFilter } : {}),
        ...(statusFilter ? { status: statusFilter as InboundStatus } : {}),
      });
      setItems(res.items);
      setTotalPages(res.pagination.totalPages);
      setTotalItems(res.pagination.totalItems);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load inbound orders.');
    } finally {
      setLoading(false);
    }
  }, [page, warehouseFilter, clientFilter, statusFilter]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    void loadInboundOrders();
  }, [loadInboundOrders]);

  useEffect(() => {
    if (!blindOpen || !blindWarehouseId) return;
    void listLocations(blindWarehouseId, { pageSize: 100, status: 'active' })
      .then((res) => {
        setBlindLocations(res.items);
        const rcv = res.items.find((l) => l.isReceivingEligible);
        if (rcv) setBlindLocationId(rcv.id);
      })
      .catch(() => setBlindLocations([]));
  }, [blindOpen, blindWarehouseId]);

  const warehouseNameById = new Map(warehouses.map((w) => [w.id, `${w.code} — ${w.name}`]));
  const clientNameById = new Map(clients.map((c) => [c.id, `${c.code} — ${c.displayName}`]));

  const filteredItems = search.trim()
    ? items.filter((row) => {
        const q = search.trim().toLowerCase();
        return (
          row.inboundNumber.toLowerCase().includes(q) ||
          row.referenceNumber.toLowerCase().includes(q) ||
          (row.supplierName ?? '').toLowerCase().includes(q)
        );
      })
    : items;

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = CreateInboundOrderSchema.safeParse({
      warehouseId: formWarehouseId,
      clientId: formClientId,
      referenceType,
      referenceNumber,
      supplierName: supplierName.trim() || null,
      expectedArrivalAt: expectedArrivalAt ? new Date(expectedArrivalAt).toISOString() : null,
      notes: notes.trim() || null,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Invalid inbound order input.');
      return;
    }

    setCreating(true);
    try {
      const created = await createInboundOrder(parsed.data);
      pushToast({
        title: `Inbound ${created.inboundNumber} created`,
        description: 'Draft inbound order saved.',
        tone: 'success',
      });
      setCreateOpen(false);
      setReferenceNumber('');
      setSupplierName('');
      setExpectedArrivalAt('');
      setNotes('');
      navigate(`/inbound/${created.id}`);
    } catch (err: unknown) {
      setFormError(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Failed to create inbound order.',
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleStartBlindSubmit(e: FormEvent) {
    e.preventDefault();
    setBlindError(null);
    const parsed = StartReceiptSchema.safeParse({
      warehouseId: blindWarehouseId,
      clientId: blindClientId,
      isBlindReceiving: true,
      receivingLocationId: blindLocationId,
      quarantineLocationId: blindQuarantineId || null,
    });
    if (!parsed.success) {
      setBlindError(parsed.error.issues[0]?.message ?? 'Invalid blind receiving input.');
      return;
    }

    setBlindSubmitting(true);
    try {
      const receipt = await startReceivingSession(parsed.data);
      pushToast({
        title: `Blind receiving ${receipt.grnNumber} started`,
        description: 'Expected quantities are hidden during physical count.',
        tone: 'info',
      });
      setBlindOpen(false);
      navigate(`/inbound/receipts/${receipt.id}`);
    } catch (err: unknown) {
      setBlindError(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Failed to start blind receiving session.',
      );
    } finally {
      setBlindSubmitting(false);
    }
  }

  async function handleQuickRelease(row: InboundOrder) {
    try {
      await releaseInboundOrder(row.id, row.version);
      pushToast({ title: `${row.inboundNumber} released`, tone: 'success' });
      void loadInboundOrders();
    } catch (err: unknown) {
      pushToast({
        title: 'Release failed',
        description: err instanceof Error ? err.message : 'Unable to release order.',
        tone: 'danger',
      });
    }
  }

  async function handleQuickComplete(row: InboundOrder) {
    try {
      await completeInboundOrder(row.id, row.version);
      pushToast({ title: `${row.inboundNumber} completed`, tone: 'success' });
      void loadInboundOrders();
    } catch (err: unknown) {
      pushToast({
        title: 'Completion failed',
        description: err instanceof Error ? err.message : 'Unable to complete order.',
        tone: 'danger',
      });
    }
  }

  async function handleQuickStartReceiving(row: InboundOrder) {
    try {
      const locRes = await listLocations(row.warehouseId, {
        page: 1,
        pageSize: 50,
        status: 'active',
      });
      const recLoc =
        locRes.items.find((l) => l.locationType === 'receiving') ??
        locRes.items.find((l) => l.locationType === 'dock') ??
        locRes.items.find((l) => l.locationType === 'staging');
      if (!recLoc) {
        pushToast({
          title: 'Receiving location required',
          description: 'No active receiving, dock, or staging location found in this warehouse.',
          tone: 'warning',
        });
        navigate(`/inbound/${row.id}`);
        return;
      }
      if (row.status === 'expected') {
        await checkInInbound(row.id, { version: row.version });
      }
      const receipt = await startReceivingSession({
        warehouseId: row.warehouseId,
        clientId: row.clientId,
        inboundOrderId: row.id,
        receivingLocationId: recLoc.id,
        isBlindReceiving: false,
      });
      pushToast({
        title: `Receiving ${receipt.grnNumber} started`,
        description: `Checked in at ${recLoc.locationCode}. Ready to count stock.`,
        tone: 'success',
      });
      navigate(`/inbound/receipts/${receipt.id}`);
    } catch (err: unknown) {
      pushToast({
        title: 'Unable to start receiving',
        description: err instanceof Error ? err.message : 'Please open the order to receive.',
        tone: 'danger',
      });
    }
  }

  async function handleCancelSubmit(e: FormEvent) {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelError(null);
    setCancelSubmitting(true);
    try {
      await cancelInbound(cancelTarget.id, {
        reason: cancelReason,
        version: cancelTarget.version,
      });
      pushToast({ title: `${cancelTarget.inboundNumber} cancelled`, tone: 'success' });
      setCancelTarget(null);
      setCancelReason('');
      void loadInboundOrders();
    } catch (err: unknown) {
      setCancelError(err instanceof Error ? err.message : 'Unable to cancel inbound order.');
    } finally {
      setCancelSubmitting(false);
    }
  }

  const columns: ColumnDef<InboundOrder>[] = [
    {
      key: 'inboundNumber',
      header: 'Inbound #',
      render: (row) => (
        <Link to={`/inbound/${row.id}`} className="table-link">
          {row.inboundNumber}
        </Link>
      ),
    },
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => `${row.referenceType}: ${row.referenceNumber}`,
    },
    {
      key: 'warehouse',
      header: 'Warehouse',
      render: (row) => row.warehouseCode ?? warehouseNameById.get(row.warehouseId) ?? row.warehouseId,
    },
    {
      key: 'client',
      header: 'Client',
      render: (row) => row.clientName ?? clientNameById.get(row.clientId) ?? row.clientId,
    },
    {
      key: 'supplier',
      header: 'Supplier',
      render: (row) => row.supplierName ?? '—',
    },
    {
      key: 'expectedArrival',
      header: 'Expected Arrival',
      render: (row) => formatDateTime(row.expectedArrivalAt),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={INBOUND_STATUS_TONE[row.status]}>
          {INBOUND_STATUS_LABEL[row.status]}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => {
        const menuItems = [
          {
            id: 'open',
            label: 'Open Workspace',
            onSelect: () => navigate(`/inbound/${row.id}`),
          },
          ...(canPlan && row.status === 'draft'
            ? [
                {
                  id: 'release',
                  label: 'Release to Dock',
                  onSelect: () => void handleQuickRelease(row),
                },
              ]
            : []),
          ...(canReceive && (row.status === 'expected' || row.status === 'arrived')
            ? [
                {
                  id: 'quick-receive',
                  label: row.status === 'expected' ? 'Arrive & Start Receiving' : 'Start Receiving',
                  onSelect: () => void handleQuickStartReceiving(row),
                },
              ]
            : []),
          ...(canPlan && row.status === 'closed_short'
            ? [
                {
                  id: 'complete',
                  label: 'Complete Short-Closed',
                  onSelect: () => void handleQuickComplete(row),
                },
              ]
            : []),
          ...(canPlan && !['completed', 'cancelled'].includes(row.status)
            ? [
                {
                  id: 'cancel',
                  label: 'Cancel Inbound',
                  destructive: true,
                  onSelect: () => {
                    setCancelError(null);
                    setCancelReason('');
                    setCancelTarget(row);
                  },
                },
              ]
            : []),
        ];

        return (
          <DropdownMenu
            trigger={
              <IconButton label={`Actions for ${row.inboundNumber}`} size="sm">
                <MoreHorizontal size={16} />
              </IconButton>
            }
            items={menuItems}
          />
        );
      },
    },
  ];

  const receivingLocations = blindLocations.filter((l) => l.isReceivingEligible);
  const quarantineLocations = blindLocations.filter((l) => l.locationType === 'quarantine');

  return (
    <AppShell
      title="Inbound & Receiving"
      subtitle="Expected shipments, dock check-in, receiving sessions, and GRN completion."
      breadcrumbs={[{ label: 'Operations', href: '/inbound' }, { label: 'Inbound & Receiving' }]}
      headerActions={
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          {canBlind ? (
            <Button variant="secondary" onClick={() => setBlindOpen(true)}>
              <EyeOff size={15} style={{ marginRight: 'var(--space-1)' }} />
              Start Blind Receiving
            </Button>
          ) : null}
          {canPlan ? (
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus size={15} style={{ marginRight: 'var(--space-1)' }} />
              Create Inbound Order
            </Button>
          ) : null}
        </div>
      }
    >
      <TableToolbar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Filter by Inbound #, Reference, or Supplier..."
        filters={
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <Select
              aria-label="Filter by warehouse"
              value={warehouseFilter}
              onChange={(e) => {
                setPage(1);
                setWarehouseFilter(e.target.value);
              }}
              options={[
                { value: '', label: 'All Warehouses' },
                ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
              ]}
            />
            <Select
              aria-label="Filter by client"
              value={clientFilter}
              onChange={(e) => {
                setPage(1);
                setClientFilter(e.target.value);
              }}
              options={[
                { value: '', label: 'All Clients' },
                ...clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` })),
              ]}
            />
            <Select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
              options={[
                { value: '', label: 'All Statuses' },
                ...Object.entries(INBOUND_STATUS_LABEL).map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
        }
      />

      <DataTable
        columns={columns}
        rows={filteredItems}
        getRowKey={(row) => row.id}
        loading={loading}
        {...(error ? { error } : {})}
        onRetry={() => void loadInboundOrders()}
        emptyTitle="No inbound orders found"
        emptyDescription="Create a draft inbound order or adjust your warehouse/client/status filters."
      />

      <Pagination
        page={page}
        totalPages={totalPages}
        totalItems={totalItems}
        onPageChange={setPage}
      />

      {/* Create Draft Inbound Drawer */}
      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Draft Inbound Order"
        >
        <form id="create-inbound-form" onSubmit={handleCreateSubmit} className="stack-form">
          {formError ? <Alert tone="danger" title="Validation / API Error">{formError}</Alert> : null}
          <FormField id="wh04-f-1" label="Warehouse" required>
            <Select
              value={formWarehouseId}
              onChange={(e) => {
                setFormWarehouseId(e.target.value);
                setFormClientId('');
              }}
              options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))}
            />
          </FormField>
          <FormField id="wh04-f-2" label="Client" required>
            <ClientLookup
              id="wh04-f-2"
              warehouseId={formWarehouseId || undefined}
              value={formClientId}
              onChange={setFormClientId}
              required
            />
          </FormField>
          <FormField id="wh04-f-3" label="Reference Type" required>
            <Select
              value={referenceType}
              onChange={(e) => setReferenceType(e.target.value as InboundReferenceType)}
              options={[
                { value: 'PO', label: 'Purchase Order (PO)' },
                { value: 'ASN', label: 'Advance Shipping Notice (ASN)' },
                { value: 'transfer', label: 'Inter-Warehouse Transfer' },
                { value: 'manual', label: 'Manual Inbound' },
              ]}
            />
          </FormField>
          <FormField id="wh04-f-4" label="Reference Number" required>
            <Input
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="e.g. PO-2026-0042"
            />
          </FormField>
          <FormField id="wh04-f-5" label="Supplier Name">
            <Input
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder="Optional supplier / sender"
            />
          </FormField>
          <FormField id="wh04-f-6" label="Expected Arrival">
            <Input
              type="datetime-local"
              value={expectedArrivalAt}
              onChange={(e) => setExpectedArrivalAt(e.target.value)}
            />
          </FormField>
          <FormField id="wh04-f-7" label="Notes">
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Dock handling notes"
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-inbound-form" variant="primary" disabled={creating}>
              {creating ? 'Creating...' : 'Create Draft'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Start Blind Receiving Drawer (Supervisor/Manager/Controller/Admin only) */}
      <Drawer
        open={blindOpen}
        onClose={() => setBlindOpen(false)}
        title="Start Blind Receiving Session"
        >
        <form id="blind-receiving-form" onSubmit={handleStartBlindSubmit} className="stack-form">
          <Alert tone="info" title="Blind Receiving">
            Expected quantities are omitted and hidden from receiving operators during count.
          </Alert>
          {blindError ? <Alert tone="danger" title="Error">{blindError}</Alert> : null}
          <FormField id="wh04-f-8" label="Warehouse" required>
            <Select
              value={blindWarehouseId}
              onChange={(e) => {
                setBlindWarehouseId(e.target.value);
                setBlindClientId('');
              }}
              options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))}
            />
          </FormField>
          <FormField id="wh04-f-9" label="Client" required>
            <ClientLookup
              id="wh04-f-9"
              warehouseId={blindWarehouseId || undefined}
              value={blindClientId}
              onChange={setBlindClientId}
              required
            />
          </FormField>
          <FormField id="wh04-f-10" label="Receiving Location (Dock / Receiving Bay)" required>
            <Select
              value={blindLocationId}
              onChange={(e) => setBlindLocationId(e.target.value)}
              options={[
                { value: '', label: 'Select receiving location...' },
                ...receivingLocations.map((l) => ({
                  value: l.id,
                  label: `${l.locationCode} (${l.locationType})`,
                })),
              ]}
            />
          </FormField>
          <FormField id="wh04-f-11" label="Quarantine Location (for damaged goods)">
            <Select
              value={blindQuarantineId}
              onChange={(e) => setBlindQuarantineId(e.target.value)}
              options={[
                { value: '', label: 'None' },
                ...quarantineLocations.map((l) => ({
                  value: l.id,
                  label: `${l.locationCode}`,
                })),
              ]}
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setBlindOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="blind-receiving-form"
              variant="primary"
              disabled={blindSubmitting}
            >
              {blindSubmitting ? 'Starting...' : 'Start Blind Session'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Cancel Inbound Drawer */}
      <Drawer
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Cancel ${cancelTarget?.inboundNumber ?? 'Inbound'}`}
        >
        <form id="cancel-inbound-form" onSubmit={handleCancelSubmit} className="stack-form">
          {cancelError ? <Alert tone="danger" title="Error">{cancelError}</Alert> : null}
          <FormField id="wh04-f-12" label="Cancellation Reason" required helperText="Minimum 5 characters.">
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Explain why this inbound order is being cancelled"
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setCancelTarget(null)}>
              Keep Order
            </Button>
            <Button
              type="submit"
              form="cancel-inbound-form"
              variant="danger"
              disabled={cancelSubmitting}
            >
              {cancelSubmitting ? 'Cancelling...' : 'Confirm Cancel'}
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
