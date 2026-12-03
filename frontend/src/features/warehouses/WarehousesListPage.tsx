import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal, Plus } from 'lucide-react';
import {
  WH01_STATUS_ROLES,
  WH01_WRITE_ROLES,
  type Warehouse,
  type WarehouseStatus,
  type WarehouseType,
} from '@ops/contracts';
import {
  Button,
  Checkbox,
  ConfirmationDialog,
  DataTable,
  Drawer,
  DropdownMenu,
  FormField,
  IconButton,
  Input,
  Pagination,
  Select,
  StatusBadge,
  Switch,
  TableToolbar,
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import {
  changeWarehouseStatus,
  createWarehouse,
  listWarehouses,
} from '../../services/wh01Client.js';

const STATUS_TONE: Record<WarehouseStatus, StatusTone> = {
  active: 'success',
  draft: 'neutral',
  maintenance: 'warning',
  inactive: 'danger',
};

const WAREHOUSE_TYPE_OPTIONS: { value: WarehouseType; label: string }[] = [
  { value: '3pl_multi_client', label: '3PL Multi-Client' },
  { value: 'fulfilment_centre', label: 'Fulfilment Centre' },
  { value: 'distribution_centre', label: 'Distribution Centre' },
  { value: 'cold_storage', label: 'Cold Storage' },
  { value: 'manufacturing', label: 'Manufacturing' },
  { value: 'cross_dock', label: 'Cross-Dock' },
  { value: 'general_storage', label: 'General Storage' },
];

const WORKING_DAYS = [
  { id: 'mon', label: 'Mon' },
  { id: 'tue', label: 'Tue' },
  { id: 'wed', label: 'Wed' },
  { id: 'thu', label: 'Thu' },
  { id: 'fri', label: 'Fri' },
  { id: 'sat', label: 'Sat' },
  { id: 'sun', label: 'Sun' },
] as const;

export function WarehousesListPage() {
  const { hasAnyRole } = useAuth();
  const canWrite = hasAnyRole(WH01_WRITE_ROLES);
  const canChangeStatus = hasAnyRole(WH01_STATUS_ROLES);
  const { pushToast } = useToast();
  const [items, setItems] = useState<Warehouse[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [warehouseType, setWarehouseType] = useState<WarehouseType>('3pl_multi_client');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [workingDays, setWorkingDays] = useState<string[]>([
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
    'sat',
  ]);
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('18:00');
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [dockCount, setDockCount] = useState('4');
  const [activateImmediately, setActivateImmediately] = useState(true);

  // Status Confirmation
  const [statusTarget, setStatusTarget] = useState<{
    warehouse: Warehouse;
    nextStatus: WarehouseStatus;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listWarehouses({
        page,
        pageSize: 25,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter as WarehouseStatus } : {}),
        ...(typeFilter ? { warehouseType: typeFilter as WarehouseType } : {}),
      });
      setItems(res.items);
      setTotalPages(res.pagination.totalPages);
      setTotalItems(res.pagination.totalItems);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load warehouses.');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, typeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      await createWarehouse({
        code,
        name,
        warehouseType,
        timezone,
        workingDays: workingDays as ('mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun')[],
        shifts: [{ name: 'Primary Shift', startTime: shiftStart, endTime: shiftEnd }],
        addressLine1,
        city,
        state: stateName,
        postalCode,
        country: 'IN',
        dockCount: Number(dockCount) || 0,
        activateImmediately,
      });
      pushToast({ title: 'Warehouse created', description: `${code.toUpperCase()} is ready.`, tone: 'success' });
      setCreateOpen(false);
      setCode('');
      setName('');
      setAddressLine1('');
      setCity('');
      setStateName('');
      setPostalCode('');
      await load();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to create warehouse.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmStatus = async () => {
    if (!statusTarget) return;
    try {
      await changeWarehouseStatus(statusTarget.warehouse.id, {
        status: statusTarget.nextStatus,
        reason: `Status changed to ${statusTarget.nextStatus} via Warehouses list.`,
      });
      pushToast({
        title: 'Status updated',
        description: `${statusTarget.warehouse.code} is now ${statusTarget.nextStatus}.`,
        tone: 'success',
      });
      setStatusTarget(null);
      await load();
    } catch (err: unknown) {
      pushToast({
        title: 'Status update blocked',
        description: err instanceof Error ? err.message : 'Action failed.',
        tone: 'danger',
      });
      setStatusTarget(null);
    }
  };

  const columns: ColumnDef<Warehouse>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (row) => (
        <Link
          to={`/warehouses/${row.id}`}
          style={{
            fontWeight: 600,
            fontFamily: 'var(--font-mono)',
            color: 'var(--color-primary)',
            textDecoration: 'none',
          }}
        >
          {row.code}
        </Link>
      ),
    },
    { key: 'name', header: 'Name', render: (row) => row.name },
    {
      key: 'type',
      header: 'Type',
      render: (row) =>
        WAREHOUSE_TYPE_OPTIONS.find((t) => t.value === row.warehouseType)?.label ??
        row.warehouseType,
    },
    { key: 'city', header: 'Location', render: (row) => `${row.city}, ${row.state}` },
    {
      key: 'zones',
      header: 'Zones',
      numeric: true,
      render: (row) => row.zoneCount ?? 0,
    },
    {
      key: 'locations',
      header: 'Locations',
      numeric: true,
      render: (row) => row.locationCount ?? 0,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge tone={STATUS_TONE[row.status]}>{row.status}</StatusBadge>,
    },
    ...(canChangeStatus
      ? [
        {
          key: 'actions',
          header: '',
          render: (row: Warehouse) => (
            <DropdownMenu
              trigger={
                <IconButton label={`Actions for ${row.code}`} size="sm">
                  <MoreHorizontal size={16} />
                </IconButton>
              }
              items={[
                {
                  id: 'maintenance',
                  label: 'Set Maintenance',
                  disabled: row.status === 'maintenance',
                  onSelect: () => setStatusTarget({ warehouse: row, nextStatus: 'maintenance' }),
                },
                {
                  id: 'activate',
                  label: 'Activate',
                  disabled: row.status === 'active',
                  onSelect: () => setStatusTarget({ warehouse: row, nextStatus: 'active' }),
                },
                {
                  id: 'deactivate',
                  label: 'Deactivate',
                  destructive: true,
                  disabled: row.status === 'inactive',
                  onSelect: () => setStatusTarget({ warehouse: row, nextStatus: 'inactive' }),
                },
              ]}
            />
          ),
        },
      ]
      : []),
  ];

  return (
    <AppShell
      title="Warehouses"
      subtitle="Configure facilities, operating calendars, zones, and physical location hierarchies."
      breadcrumbs={[{ label: 'Operations' }, { label: 'Warehouse & Location Management' }]}
      workspaceContext="Warehouse & Location Management"
      {...(canWrite
        ? {
          headerActions: (
            <Button
              variant="primary"
              size="md"
              leftIcon={<Plus size={16} />}
              onClick={() => setCreateOpen(true)}
            >
              Create Warehouse
            </Button>
          ),
        }
        : {})}
    >
      <TableToolbar
        searchValue={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Search warehouse code or name..."
        filters={
          <>
            <Select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Statuses' },
                { value: 'active', label: 'Active' },
                { value: 'draft', label: 'Draft' },
                { value: 'maintenance', label: 'Maintenance' },
                { value: 'inactive', label: 'Inactive' },
              ]}
            />
            <Select
              aria-label="Filter by warehouse type"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Types' },
                ...WAREHOUSE_TYPE_OPTIONS,
              ]}
            />
          </>
        }
      />

      <DataTable
        columns={columns}
        rows={items}
        getRowKey={(row) => row.id}
        loading={loading}
        {...(error ? { error } : {})}
        onRetry={() => void load()}
        emptyTitle="No warehouses configured"
        emptyDescription="Create your first warehouse to begin setting up zones and locations."
      />

      <Pagination
        page={page}
        totalPages={totalPages}
        totalItems={totalItems}
        onPageChange={setPage}
      />

      <Drawer open={createOpen} title="Create Warehouse" onClose={() => setCreateOpen(false)}>
        <form
          onSubmit={(e) => void handleCreate(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}
        >
          {formError ? (
            <div className="ops-error-text" role="alert">
              {formError}
            </div>
          ) : null}

          <FormField id="wh-code" label="Warehouse Code" required helperText="e.g. WH-BLR-01">
            <Input
              id="wh-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="WH-BLR-01"
            />
          </FormField>

          <FormField id="wh-name" label="Warehouse Name" required>
            <Input
              id="wh-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Bengaluru Peenya 3PL Hub"
            />
          </FormField>

          <FormField id="wh-type" label="Warehouse Type" required>
            <Select
              id="wh-type"
              value={warehouseType}
              onChange={(e) => setWarehouseType(e.target.value as WarehouseType)}
              options={WAREHOUSE_TYPE_OPTIONS}
            />
          </FormField>

          <FormField id="wh-tz" label="Timezone" required>
            <Input
              id="wh-tz"
              required
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            />
          </FormField>

          <div className="ops-field">
            <span className="ops-label">Working Days</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              {WORKING_DAYS.map((day) => (
                <Checkbox
                  key={day.id}
                  label={day.label}
                  checked={workingDays.includes(day.id)}
                  onChange={(e) => {
                    setWorkingDays((prev) =>
                      e.target.checked ? [...prev, day.id] : prev.filter((d) => d !== day.id),
                    );
                  }}
                />
              ))}
            </div>
          </div>

          <div className="grid-2">
            <FormField id="wh-shift-start" label="Shift Start (24h)">
              <Input
                id="wh-shift-start"
                value={shiftStart}
                onChange={(e) => setShiftStart(e.target.value)}
              />
            </FormField>
            <FormField id="wh-shift-end" label="Shift End (24h)">
              <Input
                id="wh-shift-end"
                value={shiftEnd}
                onChange={(e) => setShiftEnd(e.target.value)}
              />
            </FormField>
          </div>

          <FormField id="wh-addr" label="Address Line 1" required>
            <Input
              id="wh-addr"
              required
              value={addressLine1}
              onChange={(e) => setAddressLine1(e.target.value)}
            />
          </FormField>

          <div className="grid-2">
            <FormField id="wh-city" label="City" required>
              <Input id="wh-city" required value={city} onChange={(e) => setCity(e.target.value)} />
            </FormField>
            <FormField id="wh-state" label="State" required>
              <Input
                id="wh-state"
                required
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid-2">
            <FormField id="wh-pin" label="Postal Code" required>
              <Input
                id="wh-pin"
                required
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
              />
            </FormField>
            <FormField id="wh-docks" label="Dock Count">
              <Input
                id="wh-docks"
                type="number"
                min={0}
                value={dockCount}
                onChange={(e) => setDockCount(e.target.value)}
              />
            </FormField>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Switch
              label="Activate immediately"
              checked={activateImmediately}
              onCheckedChange={setActivateImmediately}
            />
            <span style={{ fontSize: 'var(--text-sm)' }}>Activate immediately</span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              Create Warehouse
            </Button>
          </div>
        </form>
      </Drawer>

      <ConfirmationDialog
        open={Boolean(statusTarget)}
        title={`Change status to ${statusTarget?.nextStatus ?? ''}?`}
        description={`Confirm transitioning warehouse ${statusTarget?.warehouse.code ?? ''} to ${statusTarget?.nextStatus ?? ''}.`}
        destructive={statusTarget?.nextStatus === 'inactive'}
        confirmLabel="Confirm"
        onConfirm={() => void handleConfirmStatus()}
        onCancel={() => setStatusTarget(null)}
      />
    </AppShell>
  );
}
