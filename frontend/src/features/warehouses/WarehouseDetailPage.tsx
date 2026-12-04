import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { Layers, MoreHorizontal, Pencil, Plus } from 'lucide-react';
import {
  WH01_STATUS_ROLES,
  WH01_WRITE_ROLES,
  type AuditLog,
  type BulkLocationPreviewResult,
  type CapacityEnforcement,
  type ClientAllocationMode,
  type EnvironmentType,
  type HazardClass,
  type Location,
  type LocationLevelType,
  type LocationStatus,
  type LocationType,
  type Warehouse,
  type Zone,
  type ZoneStatus,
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
  changeZoneStatus,
  createLocation,
  createZone,
  getWarehouse,
  listAuditLogs,
  listLocations,
  listZones,
  previewBulkLocations,
  updateLocation,
  updateWarehouse,
  updateZone,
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

  // Edit Warehouse Drawer
  const [editWhOpen, setEditWhOpen] = useState(false);
  const [editWhName, setEditWhName] = useState('');
  const [editWhAddr, setEditWhAddr] = useState('');
  const [editWhCity, setEditWhCity] = useState('');
  const [editWhState, setEditWhState] = useState('');
  const [editWhPostal, setEditWhPostal] = useState('');
  const [editWhTz, setEditWhTz] = useState('');
  const [editWhErr, setEditWhErr] = useState<string | null>(null);

  // Edit Zone Drawer & Status Confirm
  const [editZoneTarget, setEditZoneTarget] = useState<Zone | null>(null);
  const [editZoneName, setEditZoneName] = useState('');
  const [editZoneEnv, setEditZoneEnv] = useState<EnvironmentType>('ambient');
  const [editZoneHazard, setEditZoneHazard] = useState<HazardClass>('non_hazardous');
  const [editZoneMode, setEditZoneMode] = useState<ClientAllocationMode>('shared');
  const [editZoneClientId, setEditZoneClientId] = useState('');
  const [editZoneErr, setEditZoneErr] = useState<string | null>(null);
  const [zoneStatusTarget, setZoneStatusTarget] = useState<{
    zone: Zone;
    nextStatus: ZoneStatus;
  } | null>(null);

  // Edit Location Drawer
  const [editLocTarget, setEditLocTarget] = useState<Location | null>(null);
  const [editLocBarcode, setEditLocBarcode] = useState('');
  const [editLocType, setEditLocType] = useState<LocationType>('storage');
  const [editLocPutaway, setEditLocPutaway] = useState(true);
  const [editLocPicking, setEditLocPicking] = useState(true);
  const [editLocReplen, setEditLocReplen] = useState(true);
  const [editLocReceiving, setEditLocReceiving] = useState(false);
  const [editLocDispatch, setEditLocDispatch] = useState(false);
  const [editLocCapMode, setEditLocCapMode] = useState<CapacityEnforcement>('advisory');
  const [editLocMaxUnits, setEditLocMaxUnits] = useState('');
  const [editLocMaxWeight, setEditLocMaxWeight] = useState('');
  const [editLocErr, setEditLocErr] = useState<string | null>(null);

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

  const openEditWarehouse = () => {
    if (!warehouse) return;
    setEditWhName(warehouse.name);
    setEditWhAddr(warehouse.addressLine1);
    setEditWhCity(warehouse.city);
    setEditWhState(warehouse.state);
    setEditWhPostal(warehouse.postalCode);
    setEditWhTz(warehouse.timezone);
    setEditWhErr(null);
    setEditWhOpen(true);
  };

  const handleSaveWarehouse = async (e: FormEvent) => {
    e.preventDefault();
    setEditWhErr(null);
    try {
      await updateWarehouse(warehouseId, {
        name: editWhName.trim(),
        addressLine1: editWhAddr.trim(),
        city: editWhCity.trim(),
        state: editWhState.trim(),
        postalCode: editWhPostal.trim(),
        timezone: editWhTz.trim(),
      });
      pushToast({ title: 'Warehouse updated', tone: 'success' });
      setEditWhOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setEditWhErr(err instanceof Error ? err.message : 'Unable to update warehouse.');
    }
  };

  const openEditZone = (z: Zone) => {
    setEditZoneTarget(z);
    setEditZoneName(z.name);
    setEditZoneEnv(z.environmentType);
    setEditZoneHazard(z.hazardClass);
    setEditZoneMode(z.clientAllocationMode);
    setEditZoneClientId(z.defaultClientId ?? '');
    setEditZoneErr(null);
  };

  const handleSaveZone = async (e: FormEvent) => {
    e.preventDefault();
    if (!editZoneTarget) return;
    setEditZoneErr(null);
    try {
      await updateZone(warehouseId, editZoneTarget.id, {
        name: editZoneName.trim(),
        environmentType: editZoneEnv,
        hazardClass: editZoneHazard,
        clientAllocationMode: editZoneMode,
        defaultClientId: editZoneMode === 'dedicated' ? editZoneClientId.trim() : null,
      });
      pushToast({ title: 'Zone updated', description: editZoneTarget.code, tone: 'success' });
      setEditZoneTarget(null);
      await loadAll();
    } catch (err: unknown) {
      setEditZoneErr(err instanceof Error ? err.message : 'Unable to update zone.');
    }
  };

  const handleConfirmZoneStatus = async () => {
    if (!zoneStatusTarget) return;
    try {
      await changeZoneStatus(warehouseId, zoneStatusTarget.zone.id, {
        status: zoneStatusTarget.nextStatus,
        reason: `Zone status changed to ${zoneStatusTarget.nextStatus} by operator.`,
      });
      pushToast({
        title: 'Zone updated',
        description: `${zoneStatusTarget.zone.code} is now ${zoneStatusTarget.nextStatus}.`,
        tone: 'success',
      });
      setZoneStatusTarget(null);
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        title: 'Action blocked',
        description: err instanceof Error ? err.message : 'Zone status update failed.',
        tone: 'danger',
      });
      setZoneStatusTarget(null);
    }
  };

  const openEditLocation = (loc: Location) => {
    setEditLocTarget(loc);
    setEditLocBarcode(loc.barcodeValue);
    setEditLocType(loc.locationType);
    setEditLocPutaway(loc.isPutawayEligible);
    setEditLocPicking(loc.isPickingEligible);
    setEditLocReplen(loc.isReplenishmentEligible);
    setEditLocReceiving(loc.isReceivingEligible);
    setEditLocDispatch(loc.isDispatchEligible);
    setEditLocCapMode(loc.capacityEnforcement);
    setEditLocMaxUnits(loc.maxUnits !== null ? String(loc.maxUnits) : '');
    setEditLocMaxWeight(loc.maxWeight !== null ? String(loc.maxWeight) : '');
    setEditLocErr(null);
  };

  const handleSaveLocation = async (e: FormEvent) => {
    e.preventDefault();
    if (!editLocTarget) return;
    setEditLocErr(null);
    try {
      await updateLocation(warehouseId, editLocTarget.id, {
        barcodeValue: editLocBarcode.trim().toUpperCase(),
        locationType: editLocType,
        isPutawayEligible: editLocPutaway,
        isPickingEligible: editLocPicking,
        isReplenishmentEligible: editLocReplen,
        isReceivingEligible: editLocReceiving,
        isDispatchEligible: editLocDispatch,
        capacity: {
          capacityEnforcement: editLocCapMode,
          ...(editLocMaxUnits ? { maxUnits: Number(editLocMaxUnits), unitOfMeasure: 'unit' } : { maxUnits: null }),
          ...(editLocMaxWeight ? { maxWeight: Number(editLocMaxWeight), weightUnit: 'kg' } : { maxWeight: null }),
        },
        capacityChangeReason: 'Updated via Warehouse Location Manager.',
      });
      pushToast({ title: 'Location updated', description: editLocTarget.locationCode, tone: 'success' });
      setEditLocTarget(null);
      await loadAll();
    } catch (err: unknown) {
      setEditLocErr(err instanceof Error ? err.message : 'Unable to update location.');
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
    ...(canWrite || canChangeStatus
      ? [
          {
            key: 'actions',
            header: '',
            render: (r: Zone) => (
              <DropdownMenu
                trigger={
                  <IconButton label={`Actions for zone ${r.code}`} size="sm">
                    <MoreHorizontal size={16} />
                  </IconButton>
                }
                items={[
                  ...(canWrite
                    ? [
                        {
                          id: 'edit-zone',
                          label: 'Edit Zone',
                          onSelect: () => openEditZone(r),
                        },
                      ]
                    : []),
                  ...(canChangeStatus
                    ? [
                        {
                          id: 'block-zone',
                          label: 'Block Zone',
                          disabled: r.status === 'blocked',
                          onSelect: () => setZoneStatusTarget({ zone: r, nextStatus: 'blocked' }),
                        },
                        {
                          id: 'activate-zone',
                          label: 'Activate Zone',
                          disabled: r.status === 'active',
                          onSelect: () => setZoneStatusTarget({ zone: r, nextStatus: 'active' }),
                        },
                        {
                          id: 'deactivate-zone',
                          label: 'Deactivate',
                          destructive: true,
                          disabled: r.status === 'inactive',
                          onSelect: () => setZoneStatusTarget({ zone: r, nextStatus: 'inactive' }),
                        },
                      ]
                    : []),
                ]}
              />
            ),
          },
        ]
      : []),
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
    ...(canWrite || canChangeStatus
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
                  ...(canWrite
                    ? [
                        {
                          id: 'edit-loc',
                          label: 'Edit Location',
                          onSelect: () => openEditLocation(r),
                        },
                      ]
                    : []),
                  ...(canChangeStatus
                    ? [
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
                      ]
                    : []),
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
              leftIcon={<Pencil size={14} />}
              onClick={openEditWarehouse}
            >
              Edit Warehouse
            </Button>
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

      <ConfirmationDialog
        open={Boolean(zoneStatusTarget)}
        title={`Set zone ${zoneStatusTarget?.zone.code ?? ''} to ${zoneStatusTarget?.nextStatus ?? ''}?`}
        description="This action is recorded in the immutable warehouse audit log."
        destructive={zoneStatusTarget?.nextStatus === 'inactive'}
        confirmLabel="Confirm"
        onConfirm={() => void handleConfirmZoneStatus()}
        onCancel={() => setZoneStatusTarget(null)}
      />

      {/* Edit Warehouse Drawer */}
      <Drawer open={editWhOpen} title={`Edit Warehouse ${warehouse.code}`} onClose={() => setEditWhOpen(false)}>
        <form onSubmit={(e) => void handleSaveWarehouse(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {editWhErr ? <div className="ops-error-text" role="alert">{editWhErr}</div> : null}
          <FormField id="ew-name" label="Warehouse Name" required>
            <Input id="ew-name" required value={editWhName} onChange={(e) => setEditWhName(e.target.value)} />
          </FormField>
          <FormField id="ew-addr" label="Address Line 1" required>
            <Input id="ew-addr" required value={editWhAddr} onChange={(e) => setEditWhAddr(e.target.value)} />
          </FormField>
          <div className="grid-2">
            <FormField id="ew-city" label="City" required>
              <Input id="ew-city" required value={editWhCity} onChange={(e) => setEditWhCity(e.target.value)} />
            </FormField>
            <FormField id="ew-state" label="State" required>
              <Input id="ew-state" required value={editWhState} onChange={(e) => setEditWhState(e.target.value)} />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField id="ew-postal" label="Postal Code" required>
              <Input id="ew-postal" required value={editWhPostal} onChange={(e) => setEditWhPostal(e.target.value)} />
            </FormField>
            <FormField id="ew-tz" label="Timezone" required>
              <Input id="ew-tz" required value={editWhTz} onChange={(e) => setEditWhTz(e.target.value)} />
            </FormField>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setEditWhOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Warehouse</Button>
          </div>
        </form>
      </Drawer>

      {/* Edit Zone Drawer */}
      <Drawer
        open={Boolean(editZoneTarget)}
        title={`Edit Zone ${editZoneTarget?.code ?? ''}`}
        onClose={() => setEditZoneTarget(null)}
      >
        <form onSubmit={(e) => void handleSaveZone(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {editZoneErr ? <div className="ops-error-text" role="alert">{editZoneErr}</div> : null}
          <FormField id="ez-name" label="Zone Name" required>
            <Input id="ez-name" required value={editZoneName} onChange={(e) => setEditZoneName(e.target.value)} />
          </FormField>
          <FormField id="ez-env" label="Environment">
            <Select
              id="ez-env"
              value={editZoneEnv}
              onChange={(e) => setEditZoneEnv(e.target.value as EnvironmentType)}
              options={[
                { value: 'ambient', label: 'Ambient' },
                { value: 'chilled', label: 'Chilled' },
                { value: 'frozen', label: 'Frozen' },
                { value: 'climate_controlled', label: 'Climate Controlled' },
              ]}
            />
          </FormField>
          <FormField id="ez-haz" label="Hazard Class">
            <Select
              id="ez-haz"
              value={editZoneHazard}
              onChange={(e) => setEditZoneHazard(e.target.value as HazardClass)}
              options={[
                { value: 'non_hazardous', label: 'Non-Hazardous' },
                { value: 'flammable', label: 'Flammable' },
                { value: 'corrosive', label: 'Corrosive' },
                { value: 'fragile', label: 'Fragile' },
                { value: 'high_value', label: 'High Value' },
              ]}
            />
          </FormField>
          <FormField id="ez-mode" label="Client Ownership Mode">
            <Select
              id="ez-mode"
              value={editZoneMode}
              onChange={(e) => setEditZoneMode(e.target.value as ClientAllocationMode)}
              options={[
                { value: 'shared', label: 'Shared (Multi-Client)' },
                { value: 'dedicated', label: 'Dedicated (Single Client)' },
              ]}
            />
          </FormField>
          {editZoneMode === 'dedicated' ? (
            <FormField id="ez-client" label="Default Client ID" required>
              <Input id="ez-client" required value={editZoneClientId} onChange={(e) => setEditZoneClientId(e.target.value)} />
            </FormField>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setEditZoneTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Zone</Button>
          </div>
        </form>
      </Drawer>

      {/* Edit Location Drawer */}
      <Drawer
        open={Boolean(editLocTarget)}
        title={`Edit Location ${editLocTarget?.locationCode ?? ''}`}
        onClose={() => setEditLocTarget(null)}
      >
        <form onSubmit={(e) => void handleSaveLocation(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {editLocErr ? <div className="ops-error-text" role="alert">{editLocErr}</div> : null}
          <FormField id="el-barcode" label="Barcode Value" required>
            <Input id="el-barcode" required value={editLocBarcode} onChange={(e) => setEditLocBarcode(e.target.value.toUpperCase())} />
          </FormField>
          <FormField id="el-type" label="Operational Type">
            <Select
              id="el-type"
              value={editLocType}
              onChange={(e) => {
                const nextType = e.target.value as LocationType;
                setEditLocType(nextType);
                const isStructural = !editLocTarget?.isLeafStorable;
                const isStorage = !isStructural && (nextType === 'storage' || nextType === 'picking');
                setEditLocPutaway(isStorage);
                setEditLocPicking(isStorage);
                setEditLocReplen(isStorage);
                setEditLocReceiving(!isStructural && (nextType === 'receiving' || nextType === 'dock'));
                setEditLocDispatch(!isStructural && (nextType === 'dispatch' || nextType === 'staging'));
              }}
              options={LOCATION_TYPE_OPTIONS}
            />
          </FormField>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            {[
              { label: 'Putaway Eligible', checked: editLocPutaway, onChange: setEditLocPutaway },
              { label: 'Picking Eligible', checked: editLocPicking, onChange: setEditLocPicking },
              { label: 'Replenishment Eligible', checked: editLocReplen, onChange: setEditLocReplen },
              { label: 'Receiving Eligible', checked: editLocReceiving, onChange: setEditLocReceiving },
              { label: 'Dispatch Eligible', checked: editLocDispatch, onChange: setEditLocDispatch },
            ].map((item) => (
              <div
                key={item.label}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 0' }}
              >
                <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text)' }}>{item.label}</span>
                <Switch checked={item.checked} onCheckedChange={item.onChange} label={item.label} />
              </div>
            ))}
          </div>
          <FormField id="el-cap-mode" label="Capacity Enforcement">
            <Select
              id="el-cap-mode"
              value={editLocCapMode}
              onChange={(e) => setEditLocCapMode(e.target.value as CapacityEnforcement)}
              options={[
                { value: 'none', label: 'None' },
                { value: 'advisory', label: 'Advisory' },
                { value: 'strict', label: 'Strict' },
              ]}
            />
          </FormField>
          <div className="grid-2">
            <FormField id="el-max-u" label="Max Units">
              <Input id="el-max-u" type="number" min={1} value={editLocMaxUnits} onChange={(e) => setEditLocMaxUnits(e.target.value)} />
            </FormField>
            <FormField id="el-max-w" label="Max Weight (kg)">
              <Input id="el-max-w" type="number" min={0} step="0.1" value={editLocMaxWeight} onChange={(e) => setEditLocMaxWeight(e.target.value)} />
            </FormField>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setEditLocTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Location</Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
