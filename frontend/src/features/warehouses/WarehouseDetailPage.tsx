import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { Layers, MoreHorizontal, Plus } from 'lucide-react';
import {
  WH01_STATUS_ROLES,
  WH01_WRITE_ROLES,
  type AuditLog,
  type BulkLocationPreviewResult,
  type ClientAllocationMode,
  type EnvironmentType,
  type HazardClass,
  type Location,
  type LocationLevelType,
  type LocationStatus,
  type LocationType,
  type Warehouse,
  type Zone,
} from '@ops/contracts';
import {
  Alert,
  Button,
  ConfirmationDialog,
  DataTable,
  Drawer,
  DropdownMenu,
  ErrorState,
  FormField,
  IconButton,
  Input,
  LoadingState,
  Pagination,
  Select,
  StatusBadge,
  Switch,
  TableToolbar,
  Tabs,
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import {
  bulkCreateLocations,
  changeLocationStatus,
  createLocation,
  createZone,
  getWarehouse,
  listAuditLogs,
  listLocations,
  listZones,
  previewBulkLocations,
} from '../../services/wh01Client.js';

const LOC_STATUS_TONE: Record<LocationStatus, StatusTone> = {
  active: 'success',
  blocked: 'warning',
  inactive: 'danger',
};

const LEVEL_OPTIONS: { value: LocationLevelType; label: string }[] = [
  { value: 'zone_area', label: 'Zone Area (Structural)' },
  { value: 'aisle', label: 'Aisle (Structural)' },
  { value: 'rack', label: 'Rack (Structural)' },
  { value: 'shelf', label: 'Shelf (Structural)' },
  { value: 'bin', label: 'Bin (Storable Leaf)' },
  { value: 'floor_bay', label: 'Floor Bay (Storable Leaf)' },
  { value: 'dock', label: 'Dock (Storable Leaf)' },
  { value: 'staging_bay', label: 'Staging Bay (Storable Leaf)' },
];

const LOCATION_TYPE_OPTIONS: { value: LocationType; label: string }[] = [
  { value: 'storage', label: 'Storage' },
  { value: 'picking', label: 'Picking' },
  { value: 'receiving', label: 'Receiving' },
  { value: 'staging', label: 'Staging' },
  { value: 'quarantine', label: 'Quarantine' },
  { value: 'dispatch', label: 'Dispatch' },
  { value: 'dock', label: 'Dock' },
  { value: 'yard', label: 'Yard' },
];

export function WarehouseDetailPage() {
  const { warehouseId = '' } = useParams();
  const { pushToast } = useToast();
  const { hasAnyRole, canAccessWarehouse } = useAuth();
  const canWrite =
    hasAnyRole(WH01_WRITE_ROLES) && (!warehouseId || canAccessWarehouse(warehouseId));
  const canChangeStatus =
    hasAnyRole(WH01_STATUS_ROLES) && (!warehouseId || canAccessWarehouse(warehouseId));

  const [warehouse, setWarehouse] = useState<Warehouse | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [activeTab, setActiveTab] = useState('locations');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Location filters
  const [locSearch, setLocSearch] = useState('');
  const [locZoneFilter, setLocZoneFilter] = useState('');
  const [locTypeFilter, setLocTypeFilter] = useState('');
  const [compactTable, setCompactTable] = useState(false);
  const [locPage, setLocPage] = useState(1);
  const [locTotalPages, setLocTotalPages] = useState(1);
  const [locTotalItems, setLocTotalItems] = useState(0);

  // Zone Drawer
  const [zoneDrawerOpen, setZoneDrawerOpen] = useState(false);
  const [zoneCode, setZoneCode] = useState('');
  const [zoneName, setZoneName] = useState('');
  const [zoneEnv, setZoneEnv] = useState<EnvironmentType>('ambient');
  const [zoneHazard, setZoneHazard] = useState<HazardClass>('non_hazardous');
  const [zoneClientMode, setZoneClientMode] = useState<ClientAllocationMode>('shared');
  const [zoneClientId, setZoneClientId] = useState('');
  const [zoneErr, setZoneErr] = useState<string | null>(null);

  // Single Location Drawer
  const [locDrawerOpen, setLocDrawerOpen] = useState(false);
  const [locZoneId, setLocZoneId] = useState('');
  const [locParentId, setLocParentId] = useState('');
  const [locCode, setLocCode] = useState('');
  const [locLevel, setLocLevel] = useState<LocationLevelType>('bin');
  const [locType, setLocType] = useState<LocationType>('storage');
  const [maxWeight, setMaxWeight] = useState('');
  const [maxUnits, setMaxUnits] = useState('');
  const [locErr, setLocErr] = useState<string | null>(null);

  // Bulk Location Drawer
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkZoneId, setBulkZoneId] = useState('');
  const [bulkParentId, setBulkParentId] = useState('');
  const [bulkPrefix, setBulkPrefix] = useState('Z01-B');
  const [bulkLevel, setBulkLevel] = useState<LocationLevelType>('floor_bay');
  const [bulkType, setBulkType] = useState<LocationType>('storage');
  const [bulkStart, setBulkStart] = useState('1');
  const [bulkEnd, setBulkEnd] = useState('10');
  const [bulkPreview, setBulkPreview] = useState<BulkLocationPreviewResult | null>(null);
  const [bulkErr, setBulkErr] = useState<string | null>(null);

  // Location Status Confirm
  const [locStatusTarget, setLocStatusTarget] = useState<{
    location: Location;
    nextStatus: LocationStatus;
  } | null>(null);

  const loadAll = useCallback(async () => {
    if (!warehouseId) return;
    setLoading(true);
    setError(null);
    try {
      const [wh, zRes, lRes, aRes] = await Promise.all([
        getWarehouse(warehouseId),
        listZones(warehouseId),
        listLocations(warehouseId, {
          page: locPage,
          pageSize: 25,
          ...(locZoneFilter ? { zoneId: locZoneFilter } : {}),
          ...(locTypeFilter ? { locationType: locTypeFilter as LocationType } : {}),
          ...(locSearch.trim() ? { search: locSearch.trim() } : {}),
        }),
        listAuditLogs(warehouseId, 1, 25),
      ]);
      setWarehouse(wh);
      setZones(zRes.items);
      setLocations(lRes.items);
      setLocTotalPages(lRes.pagination.totalPages);
      setLocTotalItems(lRes.pagination.totalItems);
      setAuditLogs(aRes.items);
      if (zRes.items[0] && !locZoneId) {
        setLocZoneId(zRes.items[0].id);
        setBulkZoneId(zRes.items[0].id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load warehouse details.');
    } finally {
      setLoading(false);
    }
  }, [warehouseId, locPage, locZoneFilter, locTypeFilter, locSearch, locZoneId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateZone = async (e: FormEvent) => {
    e.preventDefault();
    setZoneErr(null);
    try {
      await createZone(warehouseId, {
        code: zoneCode,
        name: zoneName,
        environmentType: zoneEnv,
        hazardClass: zoneHazard,
        clientAllocationMode: zoneClientMode,
        ...(zoneClientMode === 'dedicated' ? { defaultClientId: zoneClientId } : {}),
      });
      pushToast({ title: 'Zone created', description: `${zoneCode.toUpperCase()} added.`, tone: 'success' });
      setZoneDrawerOpen(false);
      setZoneCode('');
      setZoneName('');
      setZoneClientId('');
      await loadAll();
    } catch (err: unknown) {
      setZoneErr(err instanceof Error ? err.message : 'Failed to create zone.');
    }
  };

  const handleCreateLocation = async (e: FormEvent) => {
    e.preventDefault();
    setLocErr(null);
    try {
      await createLocation(warehouseId, {
        zoneId: locZoneId,
        parentLocationId: locParentId || null,
        locationCode: locCode,
        levelType: locLevel,
        locationType: locType,
        clientAllocationOverride: 'inherit',
        ...(maxWeight || maxUnits
          ? {
              capacity: {
                capacityEnforcement: 'advisory',
                ...(maxWeight ? { maxWeight: Number(maxWeight), weightUnit: 'kg' as const } : {}),
                ...(maxUnits ? { maxUnits: Number(maxUnits), unitOfMeasure: 'carton' as const } : {}),
              },
            }
          : {}),
      });
      pushToast({ title: 'Location created', description: `${locCode.toUpperCase()} added.`, tone: 'success' });
      setLocDrawerOpen(false);
      setLocCode('');
      setMaxWeight('');
      setMaxUnits('');
      await loadAll();
    } catch (err: unknown) {
      setLocErr(err instanceof Error ? err.message : 'Failed to create location.');
    }
  };

  const handleBulkPreview = async () => {
    setBulkErr(null);
    try {
      const preview = await previewBulkLocations(warehouseId, {
        zoneId: bulkZoneId,
        parentLocationId: bulkParentId || null,
        prefix: bulkPrefix,
        levelType: bulkLevel,
        locationType: bulkType,
        rangeStart: Number(bulkStart),
        rangeEnd: Number(bulkEnd),
        padWidth: 2,
      });
      setBulkPreview(preview);
    } catch (err: unknown) {
      setBulkErr(err instanceof Error ? err.message : 'Preview failed.');
    }
  };

  const handleBulkCreate = async () => {
    setBulkErr(null);
    try {
      const res = await bulkCreateLocations(warehouseId, {
        zoneId: bulkZoneId,
        parentLocationId: bulkParentId || null,
        prefix: bulkPrefix,
        levelType: bulkLevel,
        locationType: bulkType,
        rangeStart: Number(bulkStart),
        rangeEnd: Number(bulkEnd),
        padWidth: 2,
        skipConflicts: true,
      });
      pushToast({
        title: 'Bulk locations generated',
        description: `Created ${res.createdCount} locations (${res.skippedCount} skipped).`,
        tone: 'success',
      });
      setBulkOpen(false);
      setBulkPreview(null);
      await loadAll();
    } catch (err: unknown) {
      setBulkErr(err instanceof Error ? err.message : 'Bulk generation failed.');
    }
  };

  const handleConfirmLocStatus = async () => {
    if (!locStatusTarget) return;
    try {
      await changeLocationStatus(warehouseId, locStatusTarget.location.id, {
        status: locStatusTarget.nextStatus,
        reason: `Status changed to ${locStatusTarget.nextStatus} by operator.`,
      });
      pushToast({
        title: 'Location updated',
        description: `${locStatusTarget.location.locationCode} is now ${locStatusTarget.nextStatus}.`,
        tone: 'success',
      });
      setLocStatusTarget(null);
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        title: 'Action blocked',
        description: err instanceof Error ? err.message : 'Status update failed.',
        tone: 'danger',
      });
      setLocStatusTarget(null);
    }
  };

  if (loading && !warehouse) {
    return (
      <AppShell
        title="Warehouse Details"
        breadcrumbs={[{ label: 'Operations' }, { label: 'Warehouses', href: '/warehouses' }, { label: '...' }]}
      >
        <LoadingState message="Loading warehouse configuration..." />
      </AppShell>
    );
  }

  if (error || !warehouse) {
    return (
      <AppShell
        title="Warehouse Details"
        breadcrumbs={[{ label: 'Operations' }, { label: 'Warehouses', href: '/warehouses' }, { label: 'Error' }]}
      >
        <ErrorState description={error ?? 'Warehouse not found.'} onAction={() => void loadAll()} />
      </AppShell>
    );
  }

  const zoneColumns: ColumnDef<Zone>[] = [
    { key: 'code', header: 'Code', render: (r) => <code>{r.code}</code> },
    { key: 'name', header: 'Name', render: (r) => r.name },
    { key: 'env', header: 'Environment', render: (r) => r.environmentType },
    { key: 'hazard', header: 'Hazard', render: (r) => r.hazardClass },
    {
      key: 'client',
      header: 'Client Ownership',
      render: (r) =>
        r.clientAllocationMode === 'dedicated'
          ? `Dedicated (${r.defaultClientCode ?? r.defaultClientId})`
          : 'Shared',
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={LOC_STATUS_TONE[r.status]}>{r.status}</StatusBadge>,
    },
  ];

  const locationColumns: ColumnDef<Location>[] = [
    { key: 'code', header: 'Location Code', render: (r) => <code>{r.locationCode}</code> },
    { key: 'level', header: 'Level', render: (r) => r.levelType },
    { key: 'type', header: 'Type', render: (r) => r.locationType },
    {
      key: 'storable',
      header: 'Storable',
      render: (r) => (r.isLeafStorable ? 'Leaf' : 'Structural'),
    },
    {
      key: 'capacity',
      header: 'Configured Capacity',
      render: (r) => {
        const parts: string[] = [];
        if (r.maxWeight) parts.push(`${r.maxWeight} ${r.weightUnit ?? ''}`);
        if (r.maxUnits) parts.push(`${r.maxUnits} ${r.unitOfMeasure ?? ''}`);
        return parts.length > 0 ? `${parts.join(' · ')} (${r.capacityEnforcement})` : r.capacityEnforcement;
      },
    },
    {
      key: 'ownership',
      header: 'Effective Client',
      render: (r) =>
        r.effectiveClientMode === 'dedicated'
          ? `Dedicated (${r.effectiveClientCode ?? r.effectiveClientId})`
          : 'Shared',
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={LOC_STATUS_TONE[r.status]}>{r.status}</StatusBadge>,
    },
    ...(canChangeStatus
      ? [
          {
            key: 'actions',
            header: '',
            render: (r: Location) => (
              <DropdownMenu
                trigger={
                  <IconButton label={`Actions for ${r.locationCode}`} size="sm">
                    <MoreHorizontal size={16} />
                  </IconButton>
                }
                items={[
                  {
                    id: 'block',
                    label: 'Block Location',
                    disabled: r.status === 'blocked',
                    onSelect: () => setLocStatusTarget({ location: r, nextStatus: 'blocked' }),
                  },
                  {
                    id: 'activate',
                    label: 'Activate Location',
                    disabled: r.status === 'active',
                    onSelect: () => setLocStatusTarget({ location: r, nextStatus: 'active' }),
                  },
                  {
                    id: 'deactivate',
                    label: 'Deactivate',
                    destructive: true,
                    disabled: r.status === 'inactive',
                    onSelect: () => setLocStatusTarget({ location: r, nextStatus: 'inactive' }),
                  },
                ]}
              />
            ),
          },
        ]
      : []),
  ];

  const auditColumns: ColumnDef<AuditLog>[] = [
    { key: 'time', header: 'Timestamp', render: (r) => new Date(r.createdAt).toLocaleString() },
    { key: 'entity', header: 'Entity', render: (r) => r.entityType },
    { key: 'action', header: 'Action', render: (r) => <code>{r.action}</code> },
    { key: 'actor', header: 'Actor', render: (r) => `${r.actorId} (${r.actorRole})` },
    { key: 'reason', header: 'Reason', render: (r) => r.reason ?? '—' },
  ];

  return (
    <AppShell
      title={`${warehouse.code} — ${warehouse.name}`}
      subtitle={`${warehouse.city}, ${warehouse.state} · ${warehouse.timezone} · ${warehouse.dockCount} docks`}
      breadcrumbs={[
        { label: 'Operations' },
        { label: 'Warehouses', href: '/warehouses' },
        { label: warehouse.code },
      ]}
      workspaceContext="Warehouse & Location Management"
      warehouseContext={warehouse.code}
      headerActions={
        canWrite ? (
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Plus size={14} />}
              onClick={() => setZoneDrawerOpen(true)}
            >
              Add Zone
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Layers size={14} />}
              onClick={() => setBulkOpen(true)}
            >
              Bulk Generate
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus size={14} />}
              onClick={() => setLocDrawerOpen(true)}
            >
              Add Location
            </Button>
          </div>
        ) : (
          <StatusBadge tone="neutral" withDot={false}>
            Read-Only
          </StatusBadge>
        )
      }
    >
      <Tabs
        activeId={activeTab}
        onChange={setActiveTab}
        items={[
          { id: 'locations', label: `Locations (${locTotalItems})` },
          { id: 'zones', label: `Zones (${zones.length})` },
          { id: 'audit', label: `Audit Log (${auditLogs.length})` },
        ]}
      />

      {activeTab === 'locations' ? (
        <>
          <TableToolbar
            searchValue={locSearch}
            onSearchChange={(val) => {
              setLocSearch(val);
              setLocPage(1);
            }}
            searchPlaceholder="Search location code or barcode..."
            filters={
              <>
                <Select
                  aria-label="Filter by zone"
                  value={locZoneFilter}
                  onChange={(e) => {
                    setLocZoneFilter(e.target.value);
                    setLocPage(1);
                  }}
                  options={[
                    { value: '', label: 'All Zones' },
                    ...zones.map((z) => ({ value: z.id, label: `${z.code} — ${z.name}` })),
                  ]}
                />
                <Select
                  aria-label="Filter by location type"
                  value={locTypeFilter}
                  onChange={(e) => {
                    setLocTypeFilter(e.target.value);
                    setLocPage(1);
                  }}
                  options={[{ value: '', label: 'All Types' }, ...LOCATION_TYPE_OPTIONS]}
                />
              </>
            }
            actions={
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Switch label="Compact table" checked={compactTable} onCheckedChange={setCompactTable} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>Compact</span>
              </div>
            }
          />
          <DataTable
            columns={locationColumns}
            rows={locations}
            getRowKey={(r) => r.id}
            density={compactTable ? 'compact' : 'default'}
            emptyTitle="No locations in this warehouse"
            emptyDescription="Create a Zone first, then add single or bulk-generated locations."
          />
          <Pagination
            page={locPage}
            totalPages={locTotalPages}
            totalItems={locTotalItems}
            onPageChange={setLocPage}
          />
        </>
      ) : null}

      {activeTab === 'zones' ? (
        <DataTable
          columns={zoneColumns}
          rows={zones}
          getRowKey={(r) => r.id}
          emptyTitle="No zones configured"
          emptyDescription="Add a Zone to define environment, hazard, and client ownership defaults."
        />
      ) : null}

      {activeTab === 'audit' ? (
        <DataTable
          columns={auditColumns}
          rows={auditLogs}
          getRowKey={(r) => r.id}
          emptyTitle="No audit events"
          emptyDescription="Changes to warehouses, zones, and locations will appear here."
        />
      ) : null}

      {/* Create Zone Drawer */}
      <Drawer open={zoneDrawerOpen} title="Create Zone" onClose={() => setZoneDrawerOpen(false)}>
        <form onSubmit={(e) => void handleCreateZone(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {zoneErr ? <div className="ops-error-text" role="alert">{zoneErr}</div> : null}
          <FormField id="z-code" label="Zone Code" required>
            <Input id="z-code" required value={zoneCode} onChange={(e) => setZoneCode(e.target.value.toUpperCase())} placeholder="Z01" />
          </FormField>
          <FormField id="z-name" label="Zone Name" required>
            <Input id="z-name" required value={zoneName} onChange={(e) => setZoneName(e.target.value)} placeholder="Ambient Racked Storage" />
          </FormField>
          <FormField id="z-env" label="Environment">
            <Select
              id="z-env"
              value={zoneEnv}
              onChange={(e) => setZoneEnv(e.target.value as EnvironmentType)}
              options={[
                { value: 'ambient', label: 'Ambient' },
                { value: 'chilled', label: 'Chilled' },
                { value: 'frozen', label: 'Frozen' },
                { value: 'climate_controlled', label: 'Climate Controlled' },
              ]}
            />
          </FormField>
          <FormField id="z-haz" label="Hazard Class">
            <Select
              id="z-haz"
              value={zoneHazard}
              onChange={(e) => setZoneHazard(e.target.value as HazardClass)}
              options={[
                { value: 'non_hazardous', label: 'Non-Hazardous' },
                { value: 'flammable', label: 'Flammable' },
                { value: 'corrosive', label: 'Corrosive' },
                { value: 'fragile', label: 'Fragile' },
                { value: 'high_value', label: 'High Value' },
              ]}
            />
          </FormField>
          <FormField id="z-mode" label="Client Ownership Mode">
            <Select
              id="z-mode"
              value={zoneClientMode}
              onChange={(e) => setZoneClientMode(e.target.value as ClientAllocationMode)}
              options={[
                { value: 'shared', label: 'Shared (Multi-Client)' },
                { value: 'dedicated', label: 'Dedicated (Single Client)' },
              ]}
            />
          </FormField>
          {zoneClientMode === 'dedicated' ? (
            <FormField id="z-client" label="Default Client ID" required>
              <Input id="z-client" required value={zoneClientId} onChange={(e) => setZoneClientId(e.target.value)} placeholder="CLIENT-ACME" />
            </FormField>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setZoneDrawerOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Zone</Button>
          </div>
        </form>
      </Drawer>

      {/* Create Single Location Drawer */}
      <Drawer open={locDrawerOpen} title="Create Location" onClose={() => setLocDrawerOpen(false)}>
        <form onSubmit={(e) => void handleCreateLocation(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {locErr ? <div className="ops-error-text" role="alert">{locErr}</div> : null}
          <FormField id="l-zone" label="Zone" required>
            <Select
              id="l-zone"
              value={locZoneId}
              onChange={(e) => setLocZoneId(e.target.value)}
              options={zones.map((z) => ({ value: z.id, label: `${z.code} — ${z.name}` }))}
            />
          </FormField>
          <FormField id="l-level" label="Hierarchy Level Type" required>
            <Select
              id="l-level"
              value={locLevel}
              onChange={(e) => {
                const nextLevel = e.target.value as LocationLevelType;
                setLocLevel(nextLevel);
                if (nextLevel === 'dock' && locType === 'storage') {
                  setLocType('receiving');
                } else if (nextLevel === 'staging_bay' && locType === 'storage') {
                  setLocType('staging');
                }
              }}
              options={LEVEL_OPTIONS}
            />
          </FormField>
          <FormField id="l-parent" label="Parent Location (Optional for Root/Flat)">
            <Select
              id="l-parent"
              value={locParentId}
              onChange={(e) => setLocParentId(e.target.value)}
              options={[
                { value: '', label: 'None (Root / Flat Location)' },
                ...locations
                  .filter((l) => !l.isLeafStorable && l.zoneId === locZoneId)
                  .map((l) => ({ value: l.id, label: `${l.locationCode} (${l.levelType})` })),
              ]}
            />
          </FormField>
          <FormField id="l-code" label="Location Code" required>
            <Input id="l-code" required value={locCode} onChange={(e) => setLocCode(e.target.value.toUpperCase())} placeholder="Z01-A01-R01-S01-B01" />
          </FormField>
          <FormField id="l-type" label="Operational Type" required>
            <Select
              id="l-type"
              value={locType}
              onChange={(e) => setLocType(e.target.value as LocationType)}
              options={LOCATION_TYPE_OPTIONS}
            />
          </FormField>
          <div className="grid-2">
            <FormField id="l-wt" label="Max Weight (kg)">
              <Input id="l-wt" type="number" min={1} value={maxWeight} onChange={(e) => setMaxWeight(e.target.value)} />
            </FormField>
            <FormField id="l-units" label="Max Cartons">
              <Input id="l-units" type="number" min={1} value={maxUnits} onChange={(e) => setMaxUnits(e.target.value)} />
            </FormField>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setLocDrawerOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Location</Button>
          </div>
        </form>
      </Drawer>

      {/* Bulk Generate Drawer */}
      <Drawer open={bulkOpen} title="Bulk Generate Locations" onClose={() => setBulkOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {bulkErr ? <div className="ops-error-text" role="alert">{bulkErr}</div> : null}
          <FormField id="b-zone" label="Zone" required>
            <Select
              id="b-zone"
              value={bulkZoneId}
              onChange={(e) => setBulkZoneId(e.target.value)}
              options={zones.map((z) => ({ value: z.id, label: `${z.code} — ${z.name}` }))}
            />
          </FormField>
          <FormField id="b-level" label="Level Type" required>
            <Select
              id="b-level"
              value={bulkLevel}
              onChange={(e) => setBulkLevel(e.target.value as LocationLevelType)}
              options={LEVEL_OPTIONS}
            />
          </FormField>
          <FormField id="b-parent" label="Parent Location">
            <Select
              id="b-parent"
              value={bulkParentId}
              onChange={(e) => setBulkParentId(e.target.value)}
              options={[
                { value: '', label: 'None (Root / Flat)' },
                ...locations
                  .filter((l) => !l.isLeafStorable && l.zoneId === bulkZoneId)
                  .map((l) => ({ value: l.id, label: `${l.locationCode} (${l.levelType})` })),
              ]}
            />
          </FormField>
          <FormField id="b-type" label="Operational Type">
            <Select
              id="b-type"
              value={bulkType}
              onChange={(e) => setBulkType(e.target.value as LocationType)}
              options={LOCATION_TYPE_OPTIONS}
            />
          </FormField>
          <FormField id="b-prefix" label="Code Prefix" required>
            <Input id="b-prefix" value={bulkPrefix} onChange={(e) => setBulkPrefix(e.target.value.toUpperCase())} />
          </FormField>
          <div className="grid-2">
            <FormField id="b-start" label="Range Start">
              <Input id="b-start" type="number" min={1} value={bulkStart} onChange={(e) => setBulkStart(e.target.value)} />
            </FormField>
            <FormField id="b-end" label="Range End">
              <Input id="b-end" type="number" min={1} value={bulkEnd} onChange={(e) => setBulkEnd(e.target.value)} />
            </FormField>
          </div>
          <Button variant="secondary" onClick={() => void handleBulkPreview()}>
            Preview & Check Conflicts
          </Button>

          {bulkPreview ? (
            <>
              <Alert tone={bulkPreview.conflictCount > 0 ? 'warning' : 'info'}>
                {bulkPreview.totalCount} codes generated · {bulkPreview.conflictCount} conflict(s)
              </Alert>
              <div style={{ maxHeight: 200, overflowY: 'auto', fontSize: 'var(--text-xs)' }}>
                {bulkPreview.items.slice(0, 20).map((item) => (
                  <div
                    key={item.locationCode}
                    style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--color-border)' }}
                  >
                    <code>{item.locationCode}</code>
                    <StatusBadge tone={item.conflict ? 'warning' : 'success'}>
                      {item.conflict ? 'Conflict' : 'Ready'}
                    </StatusBadge>
                  </div>
                ))}
              </div>
              <Button variant="primary" onClick={() => void handleBulkCreate()}>
                Confirm & Create Locations
              </Button>
            </>
          ) : null}
        </div>
      </Drawer>

      <ConfirmationDialog
        open={Boolean(locStatusTarget)}
        title={`Set location ${locStatusTarget?.location.locationCode ?? ''} to ${locStatusTarget?.nextStatus ?? ''}?`}
        description="This action is recorded in the immutable warehouse audit log."
        destructive={locStatusTarget?.nextStatus === 'inactive'}
        confirmLabel="Confirm"
        onConfirm={() => void handleConfirmLocStatus()}
        onCancel={() => setLocStatusTarget(null)}
      />
    </AppShell>
  );
}
