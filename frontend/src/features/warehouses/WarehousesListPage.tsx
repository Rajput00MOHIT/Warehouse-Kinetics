import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, MoreHorizontal, Plus, X } from 'lucide-react';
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
  Textarea,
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
import {
  autoBootstrapWarehouseLayout,
  getDefaultTimezone,
  getTimezoneOptions,
} from './warehouseBootstrap.js';

const STATUS_TONE: Record<WarehouseStatus, StatusTone> = {
  active: 'success',
  draft: 'neutral',
  maintenance: 'warning',
  inactive: 'danger',
};

function localDateTimeToUtcIso(dateStr: string, timeStr: string, timeZone: string): string {
  const [y, m, d] = dateStr.split('-').map((v) => parseInt(v, 10));
  const [hh, mm] = timeStr.split(':').map((v) => parseInt(v, 10));
  const targetUtcMs = Date.UTC(y!, m! - 1, d!, hh!, mm!, 0, 0);
  const getWallMs = (ms: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const h = parseInt(map.hour ?? '0', 10);
    return Date.UTC(
      parseInt(map.year ?? '1970', 10),
      parseInt(map.month ?? '1', 10) - 1,
      parseInt(map.day ?? '1', 10),
      h === 24 ? 0 : h,
      parseInt(map.minute ?? '0', 10),
      parseInt(map.second ?? '0', 10),
      0,
    );
  };
  let candidate = targetUtcMs - (getWallMs(targetUtcMs) - targetUtcMs);
  candidate += targetUtcMs - getWallMs(candidate);
  return new Date(candidate).toISOString();
}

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
  const navigate = useNavigate();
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
  const [timezone, setTimezone] = useState(() => getDefaultTimezone());
  const [workingDays, setWorkingDays] = useState<string[]>([
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
    'sat',
  ]);
  const [shifts, setShifts] = useState<Array<{ name: string; startTime: string; endTime: string }>>([
    { name: 'General Shift', startTime: '09:00', endTime: '18:00' },
  ]);
  const [autoSetupLayout, setAutoSetupLayout] = useState(true);
  const [createdBanner, setCreatedBanner] = useState<{
    warehouse: Warehouse;
    zonesCreated: number;
    locationsCreated: number;
    warnings: string[];
  } | null>(null);
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [dockCount, setDockCount] = useState('4');
  const [gln, setGln] = useState('');
  const [description, setDescription] = useState('');
  const [activateImmediately, setActivateImmediately] = useState(true);

  // Status Confirmation (Activate / Deactivate)
  const [statusTarget, setStatusTarget] = useState<{
    warehouse: Warehouse;
    nextStatus: WarehouseStatus;
  } | null>(null);

  // Maintenance Drawer State
  const [maintenanceTarget, setMaintenanceTarget] = useState<Warehouse | null>(null);
  const [maintenanceReason, setMaintenanceReason] = useState('');
  const [maintenanceMode, setMaintenanceMode] = useState<'scheduled' | 'indefinite'>('scheduled');
  const [maintenanceEndDate, setMaintenanceEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [maintenanceEndTime, setMaintenanceEndTime] = useState('18:00');
  const [maintenanceError, setMaintenanceError] = useState<string | null>(null);
  const [maintenanceSubmitting, setMaintenanceSubmitting] = useState(false);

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
      const created = await createWarehouse({
        code,
        name,
        warehouseType,
        timezone,
        workingDays: workingDays as ('mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun')[],
        shifts: shifts.map((s) => ({
          name: s.name.trim(),
          startTime: s.startTime.trim(),
          endTime: s.endTime.trim(),
        })),
        addressLine1,
        city,
        state: stateName,
        postalCode,
        country: 'IN',
        dockCount: Number(dockCount) || 0,
        ...(gln.trim() ? { gln: gln.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
        activateImmediately,
      });
      let zonesCreated = 0;
      let locationsCreated = 0;
      let warnings: string[] = [];

      if (autoSetupLayout) {
        const boot = await autoBootstrapWarehouseLayout(created.id);
        zonesCreated = boot.zonesCreated;
        locationsCreated = boot.locationsCreated;
        warnings = boot.warnings;
      }

      setCreatedBanner({
        warehouse: created,
        zonesCreated,
        locationsCreated,
        warnings,
      });

      if (warnings.length > 0) {
        pushToast({
          title: `Warehouse ${created.code} created`,
          description: `Created with ${zonesCreated} zones & ${locationsCreated} locations (${warnings.length} layout note).`,
          tone: 'warning',
        });
      } else {
        pushToast({
          title: 'Warehouse created',
          description: autoSetupLayout
            ? `${created.code} created with ${zonesCreated} zones & ${locationsCreated} starter locations.`
            : `${created.code} is ready.`,
          tone: 'success',
        });
      }
      setCreateOpen(false);
      setCode('');
      setName('');
      setAddressLine1('');
      setCity('');
      setStateName('');
      setPostalCode('');
      setGln('');
      setDescription('');
      setShifts([{ name: 'General Shift', startTime: '09:00', endTime: '18:00' }]);
      await load();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to create warehouse.');
    } finally {
      setSubmitting(false);
    }
  };

  const openMaintenanceDrawer = (warehouse: Warehouse) => {
    setMaintenanceTarget(warehouse);
    setMaintenanceReason(warehouse.maintenanceReason ?? '');
    setMaintenanceMode('scheduled');
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    setMaintenanceEndDate(tomorrow);
    setMaintenanceEndTime('18:00');
    setMaintenanceError(null);
  };

  const handleSubmitMaintenance = async (e: FormEvent) => {
    e.preventDefault();
    if (!maintenanceTarget) return;
    const reason = maintenanceReason.trim();
    if (reason.length < 5) {
      setMaintenanceError('Please provide a maintenance reason (at least 5 characters).');
      return;
    }

    let maintenanceUntil: string | null = null;
    if (maintenanceMode === 'scheduled') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(maintenanceEndDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(maintenanceEndTime)) {
        setMaintenanceError('Please enter a valid end date and 24-hour time (HH:MM).');
        return;
      }
      maintenanceUntil = localDateTimeToUtcIso(
        maintenanceEndDate,
        maintenanceEndTime,
        maintenanceTarget.timezone || 'UTC',
      );
      if (new Date(maintenanceUntil).getTime() <= Date.now()) {
        setMaintenanceError('Maintenance end date & time must be in the future.');
        return;
      }
    }

    setMaintenanceSubmitting(true);
    setMaintenanceError(null);
    try {
      await changeWarehouseStatus(maintenanceTarget.id, {
        status: 'maintenance',
        reason,
        maintenanceUntil,
      });
      pushToast({
        title: 'Maintenance enabled',
        description: maintenanceUntil
          ? `${maintenanceTarget.code} set to maintenance until ${maintenanceEndDate} ${maintenanceEndTime}.`
          : `${maintenanceTarget.code} set to maintenance until manually resumed.`,
        tone: 'success',
      });
      setMaintenanceTarget(null);
      await load();
    } catch (err: unknown) {
      setMaintenanceError(err instanceof Error ? err.message : 'Failed to set maintenance.');
    } finally {
      setMaintenanceSubmitting(false);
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
      render: (row) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <StatusBadge tone={STATUS_TONE[row.status]}>{row.status}</StatusBadge>
          {row.status === 'maintenance' && row.maintenanceUntil && (
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
              Until{' '}
              {new Date(row.maintenanceUntil).toLocaleString([], {
                timeZone: row.timezone || 'UTC',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })}
            </span>
          )}
        </div>
      ),
    },
    ...(canChangeStatus
      ? [
        {
          key: 'actions',
          header: '',
          render: (row: Warehouse) => {
            const actionItems = [
              ...(row.status !== 'maintenance'
                ? [
                    {
                      id: 'maintenance',
                      label: 'Set Maintenance',
                      onSelect: () => openMaintenanceDrawer(row),
                    },
                  ]
                : []),
              ...(row.status !== 'active'
                ? [
                    {
                      id: 'activate',
                      label: 'Activate',
                      onSelect: () => setStatusTarget({ warehouse: row, nextStatus: 'active' }),
                    },
                  ]
                : []),
              ...(row.status !== 'inactive'
                ? [
                    {
                      id: 'deactivate',
                      label: 'Deactivate',
                      destructive: true,
                      onSelect: () => setStatusTarget({ warehouse: row, nextStatus: 'inactive' }),
                    },
                  ]
                : []),
            ];
            return (
              <DropdownMenu
                trigger={
                  <IconButton label={`Actions for ${row.code}`} size="sm">
                    <MoreHorizontal size={16} />
                  </IconButton>
                }
                items={actionItems}
              />
            );
          },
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
      {createdBanner ? (
        <div className="wk-created-card" role="status" aria-live="polite">
          <div className="wk-created-card__left">
            <div className="wk-created-card__icon">
              <CheckCircle2 size={20} />
            </div>
            <div>
              <h3 className="wk-created-card__title">
                Warehouse {createdBanner.warehouse.code} Created
              </h3>
              <p className="wk-created-card__desc">
                <strong>{createdBanner.warehouse.name}</strong> is ready
                {createdBanner.zonesCreated > 0 || createdBanner.locationsCreated > 0
                  ? ` with ${createdBanner.zonesCreated} starter zone(s) and ${createdBanner.locationsCreated} operational location(s).`
                  : '.'}{' '}
                <strong>Next step:</strong> Review zones & bins or onboard a client for this warehouse.
                {createdBanner.warnings.length > 0 ? ` (${createdBanner.warnings[0]})` : ''}
              </p>
              <div className="wk-created-card__actions">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => navigate(`/warehouses/${createdBanner.warehouse.id}`)}
                >
                  Open {createdBanner.warehouse.code}
                  <ArrowRight size={14} style={{ marginLeft: 4 }} />
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate('/clients')}
                >
                  Onboard Client
                </Button>
              </div>
            </div>
          </div>
          <button
            type="button"
            className="wk-created-card__close"
            aria-label="Dismiss created warehouse card"
            onClick={() => setCreatedBanner(null)}
          >
            <X size={16} />
          </button>
        </div>
      ) : null}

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
        <form onSubmit={(e) => void handleCreate(e)} className="wk-drawer-form">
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
            <Select
              id="wh-tz"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              options={getTimezoneOptions()}
            />
          </FormField>

          <div className="ops-field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="ops-label">Working Days</span>
              <div className="wk-wh-preset-row">
                <Button type="button" size="sm" variant="ghost" onClick={() => setWorkingDays(['mon', 'tue', 'wed', 'thu', 'fri'])}>
                  Mon–Fri
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setWorkingDays(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'])}>
                  Mon–Sat
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setWorkingDays(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])}>
                  24×7
                </Button>
              </div>
            </div>
            <div className="wk-wh-days-row">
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

          <div className="field-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <label className="field-label">Configured Shifts (24h) *</label>
              <div className="wk-wh-preset-row">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShifts([{ name: 'General Shift', startTime: '09:00', endTime: '18:00' }])}
                >
                  9–6
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setShifts([
                      { name: 'Morning', startTime: '06:00', endTime: '14:00' },
                      { name: 'Evening', startTime: '14:00', endTime: '22:00' },
                    ])
                  }
                >
                  2-Shift
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setShifts([
                      { name: 'Morning', startTime: '06:00', endTime: '14:00' },
                      { name: 'Evening', startTime: '14:00', endTime: '22:00' },
                      { name: 'Night', startTime: '22:00', endTime: '06:00' },
                    ])
                  }
                >
                  3-Shift 24×7
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setShifts((prev) => [...prev, { name: '', startTime: '14:00', endTime: '22:00' }])
                  }
                >
                  + Add Shift
                </Button>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {shifts.map((shift, idx) => {
                const isTimeFmt = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
                const validTimes = isTimeFmt(shift.startTime) && isTimeFmt(shift.endTime) && shift.startTime !== shift.endTime;
                const isOvernight = validTimes && shift.endTime < shift.startTime;
                return (
                  <div key={idx} className="wk-wh-shift-row">
                    <FormField id={`wh-shift-name-${idx}`} label={idx === 0 ? 'Shift Name' : ''} required>
                      <Input
                        id={`wh-shift-name-${idx}`}
                        required
                        placeholder="e.g. Morning, Evening, Night, General Shift"
                        value={shift.name}
                        onChange={(e) =>
                          setShifts((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                          )
                        }
                      />
                    </FormField>
                    <FormField id={`wh-shift-start-${idx}`} label={idx === 0 ? 'Start (24h)' : ''} required>
                      <Input
                        id={`wh-shift-start-${idx}`}
                        required
                        placeholder="09:00"
                        pattern="^([01]\d|2[0-3]):[0-5]\d$"
                        value={shift.startTime}
                        onChange={(e) =>
                          setShifts((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, startTime: e.target.value } : item)),
                          )
                        }
                      />
                    </FormField>
                    <FormField id={`wh-shift-end-${idx}`} label={idx === 0 ? 'End (24h)' : ''} required>
                      <Input
                        id={`wh-shift-end-${idx}`}
                        required
                        placeholder="18:00"
                        pattern="^([01]\d|2[0-3]):[0-5]\d$"
                        value={shift.endTime}
                        onChange={(e) =>
                          setShifts((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, endTime: e.target.value } : item)),
                          )
                        }
                      />
                    </FormField>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', paddingBottom: '2px' }}>
                      {isOvernight && (
                        <StatusBadge tone="info">Overnight (+1d)</StatusBadge>
                      )}
                      {shifts.length > 1 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setShifts((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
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

          <div className="grid-2">
            <FormField id="wh-gln" label="External GS1 GLN (Optional, 13 digits)">
              <Input
                id="wh-gln"
                value={gln}
                onChange={(e) => setGln(e.target.value.replace(/\D/g, '').slice(0, 13))}
                placeholder="Leave blank if unassigned"
              />
            </FormField>
            <FormField id="wh-desc" label="Operational Description (Optional)">
              <Input
                id="wh-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Primary regional hub"
              />
            </FormField>
          </div>

          <Checkbox
            label="Auto-setup starter zones & operational locations (Dock, Receiving, Staging, Quarantine, Dispatch, Bin)"
            checked={autoSetupLayout}
            onChange={(e) => setAutoSetupLayout(e.target.checked)}
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Switch
              label="Activate immediately"
              checked={activateImmediately}
              onCheckedChange={setActivateImmediately}
            />
            <span style={{ fontSize: 'var(--text-sm)' }}>Activate immediately</span>
          </div>

          <div className="wk-drawer-footer">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              Create Warehouse
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(maintenanceTarget)}
        title={`Set Maintenance — ${maintenanceTarget?.code ?? ''}`}
        onClose={() => setMaintenanceTarget(null)}
      >
        <form onSubmit={handleSubmitMaintenance} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: 0 }}>
            Pause normal operations for {maintenanceTarget?.name ?? ''} and optionally schedule an expected end time ({maintenanceTarget?.timezone ?? 'UTC'}).
          </p>
          {maintenanceError && (
            <div className="badge badge-danger" style={{ padding: 'var(--space-2) var(--space-3)' }}>
              {maintenanceError}
            </div>
          )}

          <FormField id="wh-maint-reason" label="Maintenance Reason" required>
            <Textarea
              id="wh-maint-reason"
              required
              rows={3}
              placeholder="e.g. Scheduled electrical inspection, dock door repair, annual stock audit..."
              value={maintenanceReason}
              onChange={(e) => setMaintenanceReason(e.target.value)}
            />
          </FormField>

          <FormField id="wh-maint-mode" label="Maintenance Duration">
            <Select
              id="wh-maint-mode"
              value={maintenanceMode}
              onChange={(e) => setMaintenanceMode(e.target.value as 'scheduled' | 'indefinite')}
              options={[
                { value: 'scheduled', label: 'Schedule end date & time' },
                { value: 'indefinite', label: 'Until manually resumed' },
              ]}
            />
          </FormField>

          {maintenanceMode === 'scheduled' && (
            <div className="grid-2">
              <FormField
                id="wh-maint-end-date"
                label={`End Date (${maintenanceTarget?.timezone ?? 'UTC'})`}
                required
              >
                <Input
                  id="wh-maint-end-date"
                  type="date"
                  required
                  value={maintenanceEndDate}
                  onChange={(e) => setMaintenanceEndDate(e.target.value)}
                />
              </FormField>
              <FormField id="wh-maint-end-time" label="End Time (24h HH:MM)" required>
                <Input
                  id="wh-maint-end-time"
                  type="text"
                  required
                  placeholder="18:00"
                  pattern="^([01]\d|2[0-3]):[0-5]\d$"
                  value={maintenanceEndTime}
                  onChange={(e) => setMaintenanceEndTime(e.target.value)}
                />
              </FormField>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setMaintenanceTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={maintenanceSubmitting}>
              Confirm Maintenance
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
