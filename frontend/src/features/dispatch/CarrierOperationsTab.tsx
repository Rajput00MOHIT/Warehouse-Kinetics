import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  CARRIER_MANAGE_ROLES,
  type CarrierAccount,
  type CarrierBooking,
  type CarrierBookingStatus,
  type CarrierEnvironment,
  type CarrierProviderCode,
  type CarrierTrackingStatus,
  type PaginationMeta,
  type Warehouse,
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
  Pagination,
  Select,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ApiClientError } from '../../services/apiClient.js';
import {
  createCarrierAccount,
  listCarrierAccounts,
  listCarrierBookings,
  syncCarrierBookingTracking,
  updateCarrierAccount,
} from '../../services/carrierClient.js';

export interface CarrierOperationsTabProps {
  warehouseId: string;
  warehouses: Warehouse[];
}

export function CarrierOperationsTab({ warehouseId, warehouses }: CarrierOperationsTabProps) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const canManage = CARRIER_MANAGE_ROLES.some((r) => (user?.roles ?? []).includes(r));

  const [accounts, setAccounts] = useState<CarrierAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [accountsError, setAccountsError] = useState<string | null>(null);

  const [bookings, setBookings] = useState<CarrierBooking[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [bookingsLoading, setBookingsLoading] = useState(true);
  const [bookingsError, setBookingsError] = useState<string | null>(null);
  const [bookingStatusFilter, setBookingStatusFilter] = useState('');
  const [trackingStatusFilter, setTrackingStatusFilter] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [acctWarehouseId, setAcctWarehouseId] = useState('');
  const [providerCode, setProviderCode] = useState<CarrierProviderCode>('shiprocket');
  const [accountName, setAccountName] = useState('');
  const [accountCode, setAccountCode] = useState('');
  const [environment, setEnvironment] = useState<CarrierEnvironment>('sandbox');
  const [apiEmail, setApiEmail] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    setAccountsLoading(true);
    setAccountsError(null);
    try {
      const items = await listCarrierAccounts(warehouseId || undefined);
      setAccounts(items);
    } catch (err) {
      setAccountsError(
        err instanceof ApiClientError ? err.message : 'Failed to load carrier accounts',
      );
    } finally {
      setAccountsLoading(false);
    }
  }, [warehouseId]);

  const loadBookings = useCallback(async () => {
    setBookingsLoading(true);
    setBookingsError(null);
    try {
      const res = await listCarrierBookings({
        page,
        pageSize: 20,
        ...(warehouseId ? { warehouseId } : {}),
        ...(bookingStatusFilter
          ? { bookingStatus: bookingStatusFilter as CarrierBookingStatus }
          : {}),
        ...(trackingStatusFilter
          ? { trackingStatus: trackingStatusFilter as CarrierTrackingStatus }
          : {}),
        ...(searchFilter.trim() ? { search: searchFilter.trim() } : {}),
      });
      setBookings(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setBookingsError(
        err instanceof ApiClientError ? err.message : 'Failed to load carrier bookings',
      );
    } finally {
      setBookingsLoading(false);
    }
  }, [warehouseId, page, bookingStatusFilter, trackingStatusFilter, searchFilter]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const handleToggleAccount = async (acct: CarrierAccount) => {
    try {
      await updateCarrierAccount(acct.id, {
        isActive: !acct.isActive,
        version: acct.version,
      });
      pushToast({
        tone: 'success',
        title: `Account ${acct.isActive ? 'disabled' : 'enabled'}`,
      });
      await loadAccounts();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Failed to update account',
      });
    }
  };

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    const targetWarehouse = acctWarehouseId || warehouses[0]?.id;
    if (!targetWarehouse) {
      setCreateError('Select a warehouse.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await createCarrierAccount({
        warehouseId: targetWarehouse,
        providerCode,
        accountName,
        accountCode,
        environment,
        ...(apiEmail.trim() ? { apiEmail: apiEmail.trim() } : {}),
        ...(apiToken.trim() ? { apiTokenOrKey: apiToken.trim() } : {}),
        ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
        supportedServices: [],
      });
      pushToast({ tone: 'success', title: 'Carrier account configured' });
      setCreateOpen(false);
      setAccountName('');
      setAccountCode('');
      setApiEmail('');
      setApiToken('');
      setWebhookSecret('');
      await loadAccounts();
    } catch (err) {
      setCreateError(
        err instanceof ApiClientError ? err.message : 'Failed to create carrier account',
      );
    } finally {
      setCreating(false);
    }
  };

  const handleSyncRow = async (bookingId: string) => {
    try {
      const updated = await syncCarrierBookingTracking(bookingId);
      pushToast({
        tone: 'success',
        title: `Synced tracking (${updated.carrierTrackingStatus.replace(/_/g, ' ')})`,
      });
      await loadBookings();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Sync failed',
      });
    }
  };

  const accountColumns: ColumnDef<CarrierAccount>[] = [
    {
      key: 'name',
      header: 'Account',
      render: (a) => (
        <div>
          <div className="font-medium text-slate-900">{a.accountName}</div>
          <div className="text-xs text-slate-500">
            {a.accountCode} • {a.warehouseCode ?? a.warehouseId}
          </div>
        </div>
      ),
    },
    {
      key: 'provider',
      header: 'Provider',
      render: (a) => (
        <span className="font-medium uppercase">{a.providerCode}</span>
      ),
    },
    {
      key: 'env',
      header: 'Environment',
      render: (a) => (
        <StatusBadge tone={a.environment === 'production' ? 'warning' : 'info'}>
          {a.environment}
        </StatusBadge>
      ),
    },
    {
      key: 'hint',
      header: 'Credential Hint',
      render: (a) => <span className="font-mono text-xs">{a.maskedHint ?? 'Sandbox Fixture'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (a) => (
        <StatusBadge tone={a.isActive ? 'success' : 'neutral'}>
          {a.isActive ? 'Active' : 'Disabled'}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (a) =>
        canManage ? (
          <Button size="sm" variant="secondary" onClick={() => void handleToggleAccount(a)}>
            {a.isActive ? 'Disable' : 'Enable'}
          </Button>
        ) : null,
    },
  ];

  const bookingColumns: ColumnDef<CarrierBooking>[] = [
    {
      key: 'shipment',
      header: 'Shipment',
      render: (b) => (
        <Link
          to={`/dispatch/shipments/${b.shipmentId}`}
          className="font-medium text-blue-600 hover:underline"
        >
          {b.shipmentNumber ?? b.shipmentId}
        </Link>
      ),
    },
    {
      key: 'provider',
      header: 'Carrier / Service',
      render: (b) => (
        <div>
          <div className="font-medium">
            {b.providerCode.toUpperCase()} • {b.serviceCode}
          </div>
          <div className="text-xs text-slate-500">{b.executionMode}</div>
        </div>
      ),
    },
    {
      key: 'awb',
      header: 'AWB / Ref',
      render: (b) => <span className="font-mono text-xs">{b.awbTrackingNumber ?? '—'}</span>,
    },
    {
      key: 'bookingStatus',
      header: 'Booking',
      render: (b) => (
        <StatusBadge
          tone={
            b.bookingStatus === 'label_ready' || b.bookingStatus === 'booked'
              ? 'success'
              : b.bookingStatus === 'failed'
                ? 'danger'
                : 'neutral'
          }
        >
          {b.bookingStatus.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'trackingStatus',
      header: 'Tracking',
      render: (b) => (
        <StatusBadge
          tone={
            b.carrierTrackingStatus === 'delivered'
              ? 'success'
              : b.carrierTrackingStatus === 'delivery_exception' ||
                  b.carrierTrackingStatus === 'returned_to_origin'
                ? 'danger'
                : 'info'
          }
        >
          {b.carrierTrackingStatus.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (b) =>
        b.bookingStatus !== 'cancelled' ? (
          <Button size="sm" variant="secondary" onClick={() => void handleSyncRow(b.id)}>
            Sync
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Carrier Accounts</h2>
            <p className="text-xs text-slate-500">
              Configured logistics connectors (credentials encrypted at rest via WH-15 AES-256-GCM).
            </p>
          </div>
          {canManage && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setAcctWarehouseId(warehouseId || warehouses[0]?.id || '');
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              Add Carrier Account
            </Button>
          )}
        </div>

        {accountsLoading ? (
          <LoadingState message="Loading carrier accounts..." />
        ) : accountsError ? (
          <ErrorState
            title="Failed to load carrier accounts"
            description={accountsError}
            actionLabel="Retry"
            onAction={() => void loadAccounts()}
          />
        ) : accounts.length === 0 ? (
          <EmptyState
            title="No carrier accounts configured"
            description="Add a Shiprocket sandbox or production account to start booking shipments."
          />
        ) : (
          <DataTable columns={accountColumns} rows={accounts} getRowKey={(a) => a.id} />
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Carrier Bookings &amp; Tracking Monitor</h2>
            <p className="text-xs text-slate-500">
              Live AWB bookings, label readiness, and normalized carrier tracking status.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-40">
              <FormField id="cb-booking-filter" label="Booking Status">
                <Select
                  value={bookingStatusFilter}
                  onChange={(e) => {
                    setBookingStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: 'All' },
                    { value: 'booked', label: 'Booked' },
                    { value: 'label_ready', label: 'Label Ready' },
                    { value: 'cancelled', label: 'Cancelled' },
                    { value: 'failed', label: 'Failed' },
                  ]}
                />
              </FormField>
            </div>
            <div className="w-44">
              <FormField id="cb-tracking-filter" label="Tracking Status">
                <Select
                  value={trackingStatusFilter}
                  onChange={(e) => {
                    setTrackingStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: 'All' },
                    { value: 'shipment_created', label: 'Created' },
                    { value: 'picked_up', label: 'Picked Up' },
                    { value: 'in_transit', label: 'In Transit' },
                    { value: 'out_for_delivery', label: 'Out For Delivery' },
                    { value: 'delivered', label: 'Delivered' },
                    { value: 'delivery_exception', label: 'Exception' },
                  ]}
                />
              </FormField>
            </div>
            <div className="w-52">
              <FormField id="cb-search" label="Search AWB / Shipment">
                <Input
                  value={searchFilter}
                  onChange={(e) => {
                    setSearchFilter(e.target.value);
                    setPage(1);
                  }}
                  placeholder="AWB or SHP-..."
                />
              </FormField>
            </div>
          </div>
        </div>

        {bookingsLoading ? (
          <LoadingState message="Loading carrier bookings..." />
        ) : bookingsError ? (
          <ErrorState
            title="Failed to load carrier bookings"
            description={bookingsError}
            actionLabel="Retry"
            onAction={() => void loadBookings()}
          />
        ) : bookings.length === 0 ? (
          <EmptyState
            title="No carrier bookings found"
            description="Open a shipment and book a carrier AWB to monitor tracking here."
          />
        ) : (
          <>
            <DataTable columns={bookingColumns} rows={bookings} getRowKey={(b) => b.id} />
            {pagination && (
              <Pagination
                page={pagination.page}
                totalPages={pagination.totalPages}
                totalItems={pagination.totalItems}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </section>

      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Carrier Account"
      >
        <form className="space-y-4" onSubmit={(e) => void handleCreateAccount(e)}>
          {createError && (
            <Alert tone="danger" title="Error">
              {createError}
            </Alert>
          )}
          <FormField id="ca-wh" label="Warehouse" required>
            <Select
              value={acctWarehouseId}
              onChange={(e) => setAcctWarehouseId(e.target.value)}
              options={warehouses.map((w) => ({
                value: w.id,
                label: `${w.code} — ${w.name}`,
              }))}
            />
          </FormField>
          <FormField id="ca-provider" label="Carrier Provider" required>
            <Select
              value={providerCode}
              onChange={(e) => setProviderCode(e.target.value as CarrierProviderCode)}
              options={[
                { value: 'shiprocket', label: 'Shiprocket' },
                { value: 'delhivery', label: 'Delhivery' },
                { value: 'bluedart', label: 'Blue Dart' },
                { value: 'dhl', label: 'DHL' },
                { value: 'fedex', label: 'FedEx' },
              ]}
            />
          </FormField>
          <FormField id="ca-name" label="Account Name" required>
            <Input
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="Shiprocket Sandbox Main"
              required
            />
          </FormField>
          <FormField id="ca-code" label="Account Code" required>
            <Input
              value={accountCode}
              onChange={(e) => setAccountCode(e.target.value)}
              placeholder="SR-SANDBOX-01"
              required
            />
          </FormField>
          <FormField id="ca-env" label="Environment" required>
            <Select
              value={environment}
              onChange={(e) => setEnvironment(e.target.value as CarrierEnvironment)}
              options={[
                { value: 'sandbox', label: 'Sandbox (Fixture if no token)' },
                { value: 'production', label: 'Production (Live API)' },
              ]}
            />
          </FormField>
          <FormField id="ca-email" label="API Email (Optional for Sandbox)">
            <Input
              type="email"
              value={apiEmail}
              onChange={(e) => setApiEmail(e.target.value)}
              placeholder="ops@company.com"
            />
          </FormField>
          <FormField id="ca-token" label="API Token / Password (Optional for Sandbox)">
            <Input
              type="password"
              value={apiToken}
              onChange={(e) => setApiToken(e.target.value)}
              placeholder="Encrypted at rest"
            />
          </FormField>
          <FormField id="ca-webhook" label="Webhook HMAC Secret (Optional)">
            <Input
              type="password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="Min 8 chars"
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={creating}>
              {creating ? 'Saving...' : 'Save Account'}
            </Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
