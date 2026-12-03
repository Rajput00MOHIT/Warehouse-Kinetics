import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Edit,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  Wrench,
} from 'lucide-react';
import {
  EQUIPMENT_EXECUTE_ROLES,
  EQUIPMENT_MANAGE_ROLES,
  type AssignEquipmentInput,
  type CreateEquipmentInput,
  type CreateInspectionInput,
  type CreateMaintenanceLogInput,
  type Equipment,
  type EquipmentCategory,
  type EquipmentCondition,
  type EquipmentInspection,
  type EquipmentInspectionResult,
  type EquipmentInspectionType,
  type EquipmentMaintenanceLog,
  type EquipmentMaintenancePriority,
  type EquipmentMaintenanceStatus,
  type EquipmentMaintenanceType,
  type EquipmentStatus,
  type EquipmentSummary,
  type ReturnEquipmentInput,
  type UpdateMaintenanceLogInput,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  DataTable,
  Drawer,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { WarehouseLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import {
  assignEquipment,
  createEquipment,
  createInspection,
  createMaintenanceLog,
  getEquipmentSummary,
  listEquipment,
  listInspections,
  listMaintenanceLogs,
  returnEquipment,
  updateMaintenanceLog,
} from '../../services/equipmentClient.js';

type TabKey = 'fleet' | 'inspections' | 'maintenance';

function getStatusTone(status: EquipmentStatus): StatusTone {
  switch (status) {
    case 'available':
      return 'success';
    case 'assigned':
    case 'in_use':
      return 'info';
    case 'under_maintenance':
      return 'warning';
    case 'damaged':
      return 'danger';
    case 'decommissioned':
    default:
      return 'neutral';
  }
}

function getConditionTone(condition: EquipmentCondition): StatusTone {
  switch (condition) {
    case 'excellent':
    case 'good':
      return 'success';
    case 'fair':
      return 'warning';
    case 'poor':
    case 'critical':
      return 'danger';
    default:
      return 'neutral';
  }
}

function getInspectionResultTone(result: EquipmentInspectionResult): StatusTone {
  switch (result) {
    case 'pass':
      return 'success';
    case 'conditional_pass':
      return 'warning';
    case 'fail':
      return 'danger';
    default:
      return 'neutral';
  }
}

function getMaintenancePriorityTone(priority: EquipmentMaintenancePriority): StatusTone {
  switch (priority) {
    case 'critical':
      return 'danger';
    case 'high':
      return 'warning';
    case 'medium':
      return 'info';
    case 'low':
    default:
      return 'neutral';
  }
}

const CATEGORY_OPTIONS: { value: EquipmentCategory; label: string }[] = [
  { value: 'forklift', label: 'Forklift' },
  { value: 'reach_truck', label: 'Reach Truck' },
  { value: 'pallet_jack', label: 'Pallet Jack' },
  { value: 'order_picker', label: 'Order Picker' },
  { value: 'rf_scanner', label: 'RF Scanner' },
  { value: 'scale', label: 'Scale' },
  { value: 'cart_trolley', label: 'Cart / Trolley' },
  { value: 'packaging_station', label: 'Packaging Station' },
  { value: 'other_mhe', label: 'Other MHE' },
];

export function EquipmentWorkspacePage() {
  const { user, hasAnyRole } = useAuth();
  const { pushToast } = useToast();

  const canManage = hasAnyRole(EQUIPMENT_MANAGE_ROLES);
  const canExecute = hasAnyRole(EQUIPMENT_EXECUTE_ROLES);

  // Filters & Selected Warehouse Scope
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<TabKey>('fleet');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Summary KPIs
  const [summary, setSummary] = useState<EquipmentSummary | null>(null);

  // Fleet & Asset List State
  const [equipmentList, setEquipmentList] = useState<Equipment[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [fleetLoading, setFleetLoading] = useState(false);

  // Inspections State
  const [inspections, setInspections] = useState<EquipmentInspection[]>([]);
  const [selectedEquipmentForInspections, setSelectedEquipmentForInspections] = useState<string>('');
  const [inspectionsLoading, setInspectionsLoading] = useState(false);

  // Maintenance State
  const [maintenanceLogs, setMaintenanceLogs] = useState<EquipmentMaintenanceLog[]>([]);
  const [maintStatusFilter, setMaintStatusFilter] = useState<string>('');
  const [maintLoading, setMaintLoading] = useState(false);

  // Drawers State
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [isReturnOpen, setIsReturnOpen] = useState(false);
  const [isInspectionOpen, setIsInspectionOpen] = useState(false);
  const [isMaintenanceOpen, setIsMaintenanceOpen] = useState(false);
  const [isUpdateMaintenanceOpen, setIsUpdateMaintenanceOpen] = useState(false);
  const [activeEquipment, setActiveEquipment] = useState<Equipment | null>(null);
  const [activeMaintLog, setActiveMaintLog] = useState<EquipmentMaintenanceLog | null>(null);

  // Register Asset Form Fields
  const [newAssetTag, setNewAssetTag] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<EquipmentCategory>('forklift');
  const [newCondition, setNewCondition] = useState<EquipmentCondition>('good');
  const [newSerial, setNewSerial] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newManufacturer, setNewManufacturer] = useState('');
  const [newHours, setNewHours] = useState<string>('0');
  const [newBattery, setNewBattery] = useState<string>('100');
  const [newNotes, setNewNotes] = useState('');

  // Checkout / Assign Form Fields
  const [assignUserId, setAssignUserId] = useState('');
  const [assignHours, setAssignHours] = useState<string>('0');
  const [assignCondition, setAssignCondition] = useState<EquipmentCondition>('good');
  const [assignNotes, setAssignNotes] = useState('');

  // Return Form Fields
  const [returnHours, setReturnHours] = useState<string>('0');
  const [returnCondition, setReturnCondition] = useState<EquipmentCondition>('good');
  const [returnNotes, setReturnNotes] = useState('');

  // Pre-Shift Inspection Form Fields
  const [inspType, setInspType] = useState<EquipmentInspectionType>('pre_shift');
  const [inspResult, setInspResult] = useState<EquipmentInspectionResult>('pass');
  const [checkBrakes, setCheckBrakes] = useState(true);
  const [checkSteering, setCheckSteering] = useState(true);
  const [checkHydraulics, setCheckHydraulics] = useState(true);
  const [checkBattery, setCheckBattery] = useState(true);
  const [checkHorn, setCheckHorn] = useState(true);
  const [checkTires, setCheckTires] = useState(true);
  const [checkEmergencyStop, setCheckEmergencyStop] = useState(true);
  const [inspOdometer, setInspOdometer] = useState<string>('0');
  const [inspDefects, setInspDefects] = useState('');
  const [inspNotes, setInspNotes] = useState('');

  // Maintenance Form Fields
  const [maintType, setMaintType] = useState<EquipmentMaintenanceType>('breakdown');
  const [maintPriority, setMaintPriority] = useState<EquipmentMaintenancePriority>('high');
  const [maintTitle, setMaintTitle] = useState('');
  const [maintDescription, setMaintDescription] = useState('');
  const [maintVendor, setMaintVendor] = useState('');
  const [maintTechnician, setMaintTechnician] = useState('');
  const [maintDate, setMaintDate] = useState(new Date().toISOString().slice(0, 10));
  const [maintCost, setMaintCost] = useState('0');
  const [maintNotes, setMaintNotes] = useState('');

  // Update Maintenance Form Fields
  const [upMaintStatus, setUpMaintStatus] = useState<EquipmentMaintenanceStatus>('completed');
  const [upMaintParts, setUpMaintParts] = useState('');
  const [upMaintDowntime, setUpMaintDowntime] = useState('0');
  const [upMaintCost, setUpMaintCost] = useState('0');
  const [upMaintNotes, setUpMaintNotes] = useState('');

  // Load KPI Summary
  const loadSummary = useCallback(async () => {
    try {
      const data = await getEquipmentSummary(selectedWarehouseId || undefined);
      setSummary(data);
      setErrorBanner(null);
    } catch (err) {
      console.error('Failed to load equipment summary', err);
    }
  }, [selectedWarehouseId]);

  // Load Fleet Equipment List
  const loadEquipment = useCallback(async () => {
    setFleetLoading(true);
    try {
      const res = await listEquipment({
        warehouseId: selectedWarehouseId || undefined,
        category: (categoryFilter as EquipmentCategory) || undefined,
        status: (statusFilter as EquipmentStatus) || undefined,
        search: searchQuery.trim() || undefined,
        page,
        pageSize: 25,
      });
      setEquipmentList(res.items);
      setTotal(res.pagination.totalItems);
      setErrorBanner(null);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to fetch equipment list';
      setErrorBanner(msg);
      pushToast({ title: 'Error Loading Equipment', description: msg, tone: 'danger' });
    } finally {
      setFleetLoading(false);
    }
  }, [selectedWarehouseId, categoryFilter, statusFilter, searchQuery, page, pushToast]);

  // Load Inspections
  const loadInspectionsList = useCallback(async () => {
    if (!selectedEquipmentForInspections) {
      setInspections([]);
      return;
    }
    setInspectionsLoading(true);
    try {
      const res = await listInspections(selectedEquipmentForInspections);
      setInspections(res);
      setErrorBanner(null);
    } catch (err) {
      console.error('Failed to load inspections', err);
    } finally {
      setInspectionsLoading(false);
    }
  }, [selectedEquipmentForInspections]);

  // Load Maintenance Logs
  const loadMaintenanceList = useCallback(async () => {
    setMaintLoading(true);
    try {
      const query: { warehouseId?: string; status?: string } = {};
      if (selectedWarehouseId) query.warehouseId = selectedWarehouseId;
      if (maintStatusFilter) query.status = maintStatusFilter;
      const res = await listMaintenanceLogs(query);
      setMaintenanceLogs(res);
      setErrorBanner(null);
    } catch (err) {
      console.error('Failed to load maintenance logs', err);
    } finally {
      setMaintLoading(false);
    }
  }, [selectedWarehouseId, maintStatusFilter]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (activeTab === 'fleet') {
      void loadEquipment();
    } else if (activeTab === 'inspections') {
      void loadInspectionsList();
    } else if (activeTab === 'maintenance') {
      void loadMaintenanceList();
    }
  }, [activeTab, loadEquipment, loadInspectionsList, loadMaintenanceList]);

  // Handle Register Asset
  const handleRegisterAsset = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedWarehouseId) {
      pushToast({ title: 'Warehouse Scope Required', description: 'Please select a specific warehouse scope first.', tone: 'warning' });
      return;
    }
    if (!newAssetTag.trim() || !newName.trim()) {
      pushToast({ title: 'Validation Error', description: 'Asset Tag and Name are required.', tone: 'warning' });
      return;
    }
    try {
      const input: CreateEquipmentInput = {
        warehouseId: selectedWarehouseId,
        assetTag: newAssetTag.trim().toUpperCase(),
        name: newName.trim(),
        category: newCategory,
        condition: newCondition,
        serialNumber: newSerial.trim() || undefined,
        modelNumber: newModel.trim() || undefined,
        manufacturer: newManufacturer.trim() || undefined,
        operatingHours: Number(newHours) || 0,
        batteryChargePercent: Number(newBattery) || undefined,
        notes: newNotes.trim() || undefined,
      };
      await createEquipment(input);
      pushToast({ title: 'Asset Registered', description: `Equipment ${input.assetTag} created successfully.`, tone: 'success' });
      setIsRegisterOpen(false);
      setNewAssetTag('');
      setNewName('');
      setNewSerial('');
      setNewModel('');
      setNewManufacturer('');
      setNewNotes('');
      void loadEquipment();
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Registration Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not register equipment asset.',
        tone: 'danger',
      });
    }
  };

  // Open Checkout Drawer
  const openCheckoutDrawer = (item: Equipment) => {
    setActiveEquipment(item);
    setAssignUserId(user?.id || '');
    setAssignHours(String(item.operatingHours || 0));
    setAssignCondition(item.condition);
    setAssignNotes('');
    setIsAssignOpen(true);
  };

  // Handle Checkout / Assign
  const handleAssignEquipment = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeEquipment) return;
    try {
      const input: AssignEquipmentInput = {
        userId: assignUserId.trim() || user?.id || '',
        operatingHours: Number(assignHours) || undefined,
        condition: assignCondition,
        notes: assignNotes.trim() || undefined,
      };
      await assignEquipment(activeEquipment.id, input);
      pushToast({ title: 'Equipment Checked Out', description: `Asset ${activeEquipment.assetTag} assigned successfully.`, tone: 'success' });
      setIsAssignOpen(false);
      void loadEquipment();
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Checkout Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not check out equipment.',
        tone: 'danger',
      });
    }
  };

  // Open Return Drawer
  const openReturnDrawer = (item: Equipment) => {
    setActiveEquipment(item);
    setReturnHours(String(item.operatingHours || 0));
    setReturnCondition(item.condition);
    setReturnNotes('');
    setIsReturnOpen(true);
  };

  // Handle Return
  const handleReturnEquipment = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeEquipment) return;
    try {
      const input: ReturnEquipmentInput = {
        operatingHours: Number(returnHours) || undefined,
        condition: returnCondition,
        notes: returnNotes.trim() || undefined,
      };
      await returnEquipment(activeEquipment.id, input);
      pushToast({ title: 'Equipment Returned', description: `Asset ${activeEquipment.assetTag} returned to available fleet.`, tone: 'success' });
      setIsReturnOpen(false);
      void loadEquipment();
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Return Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not return equipment.',
        tone: 'danger',
      });
    }
  };

  // Open Inspection Drawer
  const openInspectionDrawer = (item?: Equipment) => {
    if (item) {
      setActiveEquipment(item);
      setInspOdometer(String(item.operatingHours || 0));
    }
    setInspType('pre_shift');
    setInspResult('pass');
    setCheckBrakes(true);
    setCheckSteering(true);
    setCheckHydraulics(true);
    setCheckBattery(true);
    setCheckHorn(true);
    setCheckTires(true);
    setCheckEmergencyStop(true);
    setInspDefects('');
    setInspNotes('');
    setIsInspectionOpen(true);
  };

  // Handle Submit Inspection
  const handleInspectionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeEquipment) {
      pushToast({ title: 'Error', description: 'No equipment asset selected.', tone: 'warning' });
      return;
    }
    try {
      const checklist = {
        brakes: checkBrakes ? 'pass' : 'fail',
        steering: checkSteering ? 'pass' : 'fail',
        hydraulics: checkHydraulics ? 'pass' : 'fail',
        batteryOrFuel: checkBattery ? 'pass' : 'fail',
        hornAndAlarms: checkHorn ? 'pass' : 'fail',
        tiresAndWheels: checkTires ? 'pass' : 'fail',
        emergencyStop: checkEmergencyStop ? 'pass' : 'fail',
      };

      const hasFailure = !checkBrakes || !checkSteering || !checkHydraulics || !checkEmergencyStop;
      const computedResult: EquipmentInspectionResult = hasFailure ? 'fail' : inspResult;

      const input: CreateInspectionInput = {
        inspectionType: inspType,
        result: computedResult,
        checklist,
        odometerHours: Number(inspOdometer) || undefined,
        defectsReported: inspDefects.trim() || undefined,
        notes: inspNotes.trim() || undefined,
      };

      await createInspection(activeEquipment.id, input);
      pushToast({
        title: 'Inspection Recorded',
        description: computedResult === 'fail'
          ? `Inspection failed. Equipment ${activeEquipment.assetTag} flagged as damaged.`
          : `Inspection passed for ${activeEquipment.assetTag}.`,
        tone: computedResult === 'fail' ? 'danger' : 'success',
      });
      setIsInspectionOpen(false);
      void loadEquipment();
      void loadSummary();
      if (activeTab === 'inspections') void loadInspectionsList();
    } catch (err) {
      pushToast({
        title: 'Inspection Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not submit inspection.',
        tone: 'danger',
      });
    }
  };

  // Open Log Maintenance Drawer
  const openMaintenanceDrawer = (item?: Equipment) => {
    if (item) setActiveEquipment(item);
    setMaintType('breakdown');
    setMaintPriority('high');
    setMaintTitle('');
    setMaintDescription('');
    setMaintVendor('');
    setMaintTechnician('');
    setMaintCost('0');
    setMaintNotes('');
    setIsMaintenanceOpen(true);
  };

  // Handle Submit Maintenance
  const handleMaintenanceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeEquipment) {
      pushToast({ title: 'Validation Error', description: 'Please select an equipment asset.', tone: 'warning' });
      return;
    }
    if (!maintTitle.trim()) {
      pushToast({ title: 'Validation Error', description: 'Maintenance title is required.', tone: 'warning' });
      return;
    }
    try {
      const input: CreateMaintenanceLogInput = {
        equipmentId: activeEquipment.id,
        type: maintType,
        priority: maintPriority,
        title: maintTitle.trim(),
        description: maintDescription.trim() || undefined,
        vendorName: maintVendor.trim() || undefined,
        technicianName: maintTechnician.trim() || undefined,
        scheduledDate: maintDate || undefined,
        cost: Number(maintCost) || 0,
        notes: maintNotes.trim() || undefined,
      };

      await createMaintenanceLog(input);
      pushToast({
        title: 'Maintenance Logged',
        description: (maintType === 'breakdown' || maintType === 'corrective')
          ? `Work order created. Asset placed under maintenance.`
          : 'Preventive maintenance work order scheduled.',
        tone: 'success',
      });
      setIsMaintenanceOpen(false);
      void loadEquipment();
      void loadSummary();
      if (activeTab === 'maintenance') void loadMaintenanceList();
    } catch (err) {
      pushToast({
        title: 'Creation Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not create maintenance log.',
        tone: 'danger',
      });
    }
  };

  // Open Update Maintenance Drawer
  const openUpdateMaintDrawer = (log: EquipmentMaintenanceLog) => {
    setActiveMaintLog(log);
    setUpMaintStatus(log.status);
    setUpMaintParts(log.partsReplaced || '');
    setUpMaintDowntime(String(log.downtimeMinutes || 0));
    setUpMaintCost(String(log.cost || 0));
    setUpMaintNotes(log.notes || '');
    setIsUpdateMaintenanceOpen(true);
  };

  // Handle Save Maintenance Update
  const handleUpdateMaintSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeMaintLog) return;
    try {
      const input: UpdateMaintenanceLogInput = {
        status: upMaintStatus,
        partsReplaced: upMaintParts.trim() || undefined,
        downtimeMinutes: Number(upMaintDowntime) || undefined,
        cost: Number(upMaintCost) || undefined,
        notes: upMaintNotes.trim() || undefined,
        completedAt: upMaintStatus === 'completed' ? new Date().toISOString() : undefined,
      };
      await updateMaintenanceLog(activeMaintLog.id, input);
      pushToast({
        title: 'Maintenance Updated',
        description: upMaintStatus === 'completed'
          ? 'Work order completed and asset returned to service.'
          : 'Maintenance record updated.',
        tone: 'success',
      });
      setIsUpdateMaintenanceOpen(false);
      void loadMaintenanceList();
      void loadEquipment();
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Update Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not update maintenance record.',
        tone: 'danger',
      });
    }
  };

  // Table Columns: Fleet & Assets
  const fleetColumns: ColumnDef<Equipment>[] = [
    {
      key: 'assetTag',
      header: 'Asset Tag / Name',
      render: (row) => (
        <div>
          <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{row.assetTag}</span>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            {row.name} {row.modelNumber ? `• ${row.modelNumber}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => (
        <span style={{ textTransform: 'capitalize', fontWeight: 500 }}>
          {row.category.replace('_', ' ')}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={getStatusTone(row.status)}>
          {row.status.replace('_', ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'condition',
      header: 'Condition',
      render: (row) => (
        <StatusBadge tone={getConditionTone(row.condition)}>
          {row.condition}
        </StatusBadge>
      ),
    },
    {
      key: 'assignment',
      header: 'Operator / Zone',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 500 }}>{row.assignedUserName || 'Unassigned'}</div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            {row.assignedZoneCode ? `Zone: ${row.assignedZoneCode}` : 'Facility-wide'}
          </div>
        </div>
      ),
    },
    {
      key: 'metrics',
      header: 'Hours / Battery',
      render: (row) => (
        <div style={{ fontSize: 'var(--text-xs)', fontFamily: 'var(--font-mono)' }}>
          <div>{row.operatingHours ?? 0} hrs</div>
          {row.batteryChargePercent !== null && row.batteryChargePercent !== undefined && (
            <div style={{ color: row.batteryChargePercent < 20 ? 'var(--color-danger-600)' : 'var(--color-text-secondary)' }}>
              {row.batteryChargePercent}% battery
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap', alignItems: 'center' }}>
          {canExecute && row.status === 'available' && (
            <Button size="sm" variant="secondary" onClick={() => openCheckoutDrawer(row)}>
              <LogIn size={13} style={{ marginRight: 4 }} /> Checkout
            </Button>
          )}
          {canExecute && (row.status === 'assigned' || row.status === 'in_use') && (
            <Button size="sm" variant="secondary" onClick={() => openReturnDrawer(row)}>
              <LogOut size={13} style={{ marginRight: 4 }} /> Return
            </Button>
          )}
          {canExecute && (
            <Button size="sm" variant="ghost" onClick={() => openInspectionDrawer(row)} title="Pre-Shift Inspection">
              <ClipboardCheck size={13} />
            </Button>
          )}
          {canExecute && (
            <Button size="sm" variant="ghost" onClick={() => openMaintenanceDrawer(row)} title="Report Breakdown">
              <Wrench size={13} />
            </Button>
          )}
        </div>
      ),
    },
  ];

  // Table Columns: Inspections
  const inspectionColumns: ColumnDef<EquipmentInspection>[] = [
    {
      key: 'date',
      header: 'Inspection Time',
      render: (row) => new Date(row.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }),
    },
    {
      key: 'type',
      header: 'Inspection Type',
      render: (row) => (
        <span style={{ textTransform: 'capitalize', fontWeight: 500 }}>
          {row.inspectionType.replace('_', ' ')}
        </span>
      ),
    },
    {
      key: 'result',
      header: 'Result',
      render: (row) => (
        <StatusBadge tone={getInspectionResultTone(row.result)}>
          {row.result.replace('_', ' ').toUpperCase()}
        </StatusBadge>
      ),
    },
    {
      key: 'inspector',
      header: 'Inspector',
      render: (row) => row.inspectorName || row.inspectorUserId.slice(0, 8),
    },
    {
      key: 'odometer',
      header: 'Odometer (Hours)',
      render: (row) => (row.odometerHours !== null && row.odometerHours !== undefined ? `${row.odometerHours} hrs` : '—'),
    },
    {
      key: 'defects',
      header: 'Defects / Remarks',
      render: (row) => row.defectsReported || row.notes || 'No issues found',
    },
  ];

  // Table Columns: Maintenance
  const maintenanceColumns: ColumnDef<EquipmentMaintenanceLog>[] = [
    {
      key: 'asset',
      header: 'Equipment',
      render: (row) => (
        <div>
          <span style={{ fontWeight: 600 }}>{row.equipmentAssetTag || '—'}</span>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            {row.equipmentName || ''}
          </div>
        </div>
      ),
    },
    {
      key: 'title',
      header: 'Work Order Title',
      render: (row) => (
        <div>
          <span style={{ fontWeight: 600 }}>{row.title}</span>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            {row.description || ''}
          </div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (row) => <span style={{ textTransform: 'capitalize' }}>{row.type}</span>,
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => (
        <StatusBadge tone={getMaintenancePriorityTone(row.priority)}>
          {row.priority.toUpperCase()}
        </StatusBadge>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={row.status === 'completed' ? 'success' : row.status === 'in_progress' ? 'warning' : 'neutral'}>
          {row.status.replace('_', ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'vendor',
      header: 'Vendor / Technician',
      render: (row) => (
        <div>
          <div>{row.vendorName || row.technicianName || 'In-House Maintenance'}</div>
          {row.downtimeMinutes ? (
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
              Downtime: {row.downtimeMinutes} mins
            </div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'cost',
      header: 'Cost',
      render: (row) => (row.cost ? `$${row.cost.toFixed(2)}` : '—'),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        canManage && row.status !== 'completed' && row.status !== 'cancelled' ? (
          <Button size="sm" variant="secondary" onClick={() => openUpdateMaintDrawer(row)}>
            <Edit size={12} style={{ marginRight: 4 }} /> Update
          </Button>
        ) : null
      ),
    },
  ];

  return (
    <AppShell
      title="Equipment & Asset Management"
      subtitle="MHE and tool tracking, operator checkout/returns, pre-shift safety checklists, and breakdown maintenance."
      workspaceContext="Inbound & Inventory"
      breadcrumbs={[{ label: 'Equipment & Asset Management' }]}
      headerActions={
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          {canExecute && (
            <Button size="sm" variant="secondary" onClick={() => openInspectionDrawer()}>
              <ClipboardCheck size={14} style={{ marginRight: 6 }} /> Safety Check
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="primary" onClick={() => setIsRegisterOpen(true)}>
              <Plus size={14} style={{ marginRight: 6 }} /> Register Asset
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void loadSummary();
              if (activeTab === 'fleet') void loadEquipment();
              else if (activeTab === 'inspections') void loadInspectionsList();
              else if (activeTab === 'maintenance') void loadMaintenanceList();
            }}
          >
            <RefreshCw size={14} />
          </Button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {errorBanner && (
          <Alert tone="danger" title="Operation Error">
            {errorBanner}
          </Alert>
        )}

        {/* Warehouse Filter */}
        <Card>
          <CardBody>
            <div style={{ display: 'flex', gap: 'var(--space-4)', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ minWidth: 320, flex: 1 }}>
                <WarehouseLookup
                  id="equipment-wh-lookup"
                  ariaLabel="Filter by warehouse"
                  value={selectedWarehouseId}
                  onChange={(val) => {
                    setSelectedWarehouseId(val);
                    setPage(1);
                  }}
                  emptyOptionLabel="All Authorized Warehouses"
                />
              </div>
            </div>
          </CardBody>
        </Card>

        {/* KPI Summary Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 'var(--space-3)',
          }}
        >
          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Boxes size={18} style={{ color: 'var(--color-primary-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  TOTAL ASSETS
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)' }}>
                {summary ? summary.totalAssets : 0}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <CheckCircle2 size={18} style={{ color: 'var(--color-success-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  AVAILABLE
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)', color: 'var(--color-success-600)' }}>
                {summary ? summary.availableCount : 0}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <UserCheck size={18} style={{ color: 'var(--color-primary-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  ASSIGNED / IN-USE
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)' }}>
                {summary ? summary.assignedCount : 0}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Wrench size={18} style={{ color: 'var(--color-warning-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  UNDER MAINTENANCE
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)', color: 'var(--color-warning-600)' }}>
                {summary ? summary.underMaintenanceCount : 0}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <AlertTriangle size={18} style={{ color: 'var(--color-danger-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  DAMAGED
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)', color: 'var(--color-danger-600)' }}>
                {summary ? summary.damagedCount : 0}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <ClipboardCheck size={18} style={{ color: 'var(--color-info-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  INSPECTION DUE
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)' }}>
                {summary ? summary.inspectionsDueCount : 0}
              </div>
            </CardBody>
          </Card>
        </div>

        {/* Workspace Navigation Tabs */}
        <Card>
          <CardBody>
            <Tabs
              activeId={activeTab}
              onChange={(key) => setActiveTab(key as TabKey)}
              items={[
                { id: 'fleet', label: 'Fleet & Asset Registry' },
                { id: 'inspections', label: 'Safety Inspections' },
                { id: 'maintenance', label: 'Maintenance & Repairs' },
              ]}
            />
          </CardBody>
        </Card>

        {/* Tab 1: Fleet & Asset Registry */}
        {activeTab === 'fleet' && (
          <Card>
            <CardBody>
              {/* Filter controls */}
              <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ minWidth: 220, flex: 1 }}>
                  <FormField id="fleet-search" label="Search Fleet">
                    <Input
                      id="fleet-search"
                      placeholder="Search asset tag, model, serial..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      leftIcon={<Search size={14} />}
                    />
                  </FormField>
                </div>
                <div style={{ width: 180 }}>
                  <FormField id="category-filter" label="Category">
                    <Select
                      id="category-filter"
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      options={[
                        { label: 'All Categories', value: '' },
                        ...CATEGORY_OPTIONS.map((c) => ({ label: c.label, value: c.value })),
                      ]}
                    />
                  </FormField>
                </div>
                <div style={{ width: 180 }}>
                  <FormField id="status-filter" label="Status">
                    <Select
                      id="status-filter"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      options={[
                        { label: 'All Statuses', value: '' },
                        { label: 'Available', value: 'available' },
                        { label: 'Assigned', value: 'assigned' },
                        { label: 'Under Maintenance', value: 'under_maintenance' },
                        { label: 'Damaged', value: 'damaged' },
                        { label: 'Decommissioned', value: 'decommissioned' },
                      ]}
                    />
                  </FormField>
                </div>
                <div style={{ marginTop: 'auto', marginBottom: 'var(--space-1)' }}>
                  <Button size="sm" variant="secondary" onClick={() => void loadEquipment()}>
                    Filter
                  </Button>
                </div>
              </div>

              {fleetLoading ? (
                <LoadingState message="Loading equipment fleet..." />
              ) : equipmentList.length === 0 ? (
                <EmptyState
                  title="No Equipment Assets Found"
                  description="Register assets to track forklifts, pallet jacks, and warehouse devices."
                  {...(canManage
                    ? {
                        actionLabel: 'Register Asset',
                        onAction: () => setIsRegisterOpen(true),
                      }
                    : {})}
                />
              ) : (
                <>
                  <DataTable
                    columns={fleetColumns as ColumnDef<any>[]}
                    rows={equipmentList}
                    getRowKey={(row) => row.id}
                  />
                  <div style={{ marginTop: 'var(--space-3)', display: 'flex', justifyContent: 'flex-end' }}>
                    <Pagination
                      page={page}
                      totalPages={Math.max(1, Math.ceil(total / 25))}
                      totalItems={total}
                      onPageChange={(p) => setPage(p)}
                    />
                  </div>
                </>
              )}
            </CardBody>
          </Card>
        )}

        {/* Tab 2: Safety Inspections */}
        {activeTab === 'inspections' && (
          <Card>
            <CardBody>
              <div style={{ marginBottom: 'var(--space-4)', display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div style={{ minWidth: 300, flex: 1 }}>
                  <FormField id="inspections-asset-select" label="Select Equipment Asset">
                    <Select
                      id="inspections-asset-select"
                      value={selectedEquipmentForInspections}
                      onChange={(e) => setSelectedEquipmentForInspections(e.target.value)}
                      options={[
                        { label: 'Select equipment asset to view checks...', value: '' },
                        ...equipmentList.map((eq) => ({
                          label: `${eq.assetTag} — ${eq.name}`,
                          value: eq.id,
                        })),
                      ]}
                    />
                  </FormField>
                </div>
                {selectedEquipmentForInspections && canExecute && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const item = equipmentList.find((e) => e.id === selectedEquipmentForInspections);
                      if (item) openInspectionDrawer(item);
                    }}
                  >
                    <ClipboardCheck size={14} style={{ marginRight: 6 }} /> New Inspection
                  </Button>
                )}
              </div>

              {!selectedEquipmentForInspections ? (
                <EmptyState
                  title="Select an Equipment Asset"
                  description="Choose an asset tag from the dropdown above to inspect pre-shift safety checklists and defect history."
                />
              ) : inspectionsLoading ? (
                <LoadingState message="Loading inspections..." />
              ) : inspections.length === 0 ? (
                <EmptyState
                  title="No Inspections Recorded"
                  description="No pre-shift or routine inspections recorded for this asset yet."
                  {...(canExecute
                    ? {
                        actionLabel: 'Conduct Pre-Shift Check',
                        onAction: () => {
                          const item = equipmentList.find((e) => e.id === selectedEquipmentForInspections);
                          if (item) openInspectionDrawer(item);
                        },
                      }
                    : {})}
                />
              ) : (
                <DataTable
                  columns={inspectionColumns as ColumnDef<any>[]}
                  rows={inspections}
                  getRowKey={(row) => row.id}
                />
              )}
            </CardBody>
          </Card>
        )}

        {/* Tab 3: Maintenance & Repairs */}
        {activeTab === 'maintenance' && (
          <Card>
            <CardBody>
              <div style={{ display: 'flex', gap: 'var(--space-3)', marginBottom: 'var(--space-4)', alignItems: 'flex-end' }}>
                <div style={{ width: 180 }}>
                  <FormField id="maint-status-filter" label="Filter Status">
                    <Select
                      id="maint-status-filter"
                      value={maintStatusFilter}
                      onChange={(e) => setMaintStatusFilter(e.target.value)}
                      options={[
                        { label: 'All Statuses', value: '' },
                        { label: 'Scheduled', value: 'scheduled' },
                        { label: 'In Progress', value: 'in_progress' },
                        { label: 'Completed', value: 'completed' },
                        { label: 'Cancelled', value: 'cancelled' },
                      ]}
                    />
                  </FormField>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void loadMaintenanceList()}>
                  Filter
                </Button>
              </div>

              {maintLoading ? (
                <LoadingState message="Loading maintenance work orders..." />
              ) : maintenanceLogs.length === 0 ? (
                <EmptyState
                  title="No Maintenance Records Found"
                  description="No preventive maintenance or breakdown logs found for this warehouse."
                />
              ) : (
                <DataTable
                  columns={maintenanceColumns as ColumnDef<any>[]}
                  rows={maintenanceLogs}
                  getRowKey={(row) => row.id}
                />
              )}
            </CardBody>
          </Card>
        )}
      </div>

      {/* Drawer: Register Asset */}
      <Drawer
        open={isRegisterOpen}
        onClose={() => setIsRegisterOpen(false)}
        title="Register Equipment Asset"
      >
        <form onSubmit={handleRegisterAsset} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <FormField id="reg-asset-tag" label="Asset Tag (Barcode / Asset ID)" required>
            <Input
              id="reg-asset-tag"
              value={newAssetTag}
              onChange={(e) => setNewAssetTag(e.target.value)}
              placeholder="e.g. FL-01, RT-04, SCAN-12"
              required
            />
          </FormField>

          <FormField id="reg-name" label="Equipment Name" required>
            <Input
              id="reg-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Toyota Electric 2.5T Forklift"
              required
            />
          </FormField>

          <FormField id="reg-category" label="Category" required>
            <Select
              id="reg-category"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as EquipmentCategory)}
              options={CATEGORY_OPTIONS}
            />
          </FormField>

          <FormField id="reg-condition" label="Initial Condition">
            <Select
              id="reg-condition"
              value={newCondition}
              onChange={(e) => setNewCondition(e.target.value as EquipmentCondition)}
              options={[
                { label: 'Excellent', value: 'excellent' },
                { label: 'Good', value: 'good' },
                { label: 'Fair', value: 'fair' },
                { label: 'Poor', value: 'poor' },
                { label: 'Critical', value: 'critical' },
              ]}
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField id="reg-serial" label="Serial Number">
              <Input
                id="reg-serial"
                value={newSerial}
                onChange={(e) => setNewSerial(e.target.value)}
                placeholder="Serial Number"
              />
            </FormField>

            <FormField id="reg-model" label="Model Number">
              <Input
                id="reg-model"
                value={newModel}
                onChange={(e) => setNewModel(e.target.value)}
                placeholder="Model Number"
              />
            </FormField>
          </div>

          <FormField id="reg-manufacturer" label="Manufacturer">
            <Input
              id="reg-manufacturer"
              value={newManufacturer}
              onChange={(e) => setNewManufacturer(e.target.value)}
              placeholder="e.g. Crown, Toyota, Zebra, Raymond"
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField id="reg-hours" label="Operating Hours Meter">
              <Input
                id="reg-hours"
                type="number"
                step="0.1"
                value={newHours}
                onChange={(e) => setNewHours(e.target.value)}
              />
            </FormField>

            <FormField id="reg-battery" label="Battery Charge (%)">
              <Input
                id="reg-battery"
                type="number"
                min="0"
                max="100"
                value={newBattery}
                onChange={(e) => setNewBattery(e.target.value)}
              />
            </FormField>
          </div>

          <FormField id="reg-notes" label="Notes & Specifications">
            <Textarea
              id="reg-notes"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Special attachments, charger location, mast height..."
              rows={3}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button variant="ghost" onClick={() => setIsRegisterOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Register Asset
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Checkout / Assign Equipment */}
      <Drawer
        open={isAssignOpen}
        onClose={() => setIsAssignOpen(false)}
        title={`Checkout Asset: ${activeEquipment?.assetTag ?? ''}`}
      >
        <form onSubmit={handleAssignEquipment} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            Assign this equipment to an operator. Current status: <strong>{activeEquipment?.status}</strong>
          </div>

          <FormField id="assign-user-id" label="Operator User ID / Current User" required>
            <Input
              id="assign-user-id"
              value={assignUserId}
              onChange={(e) => setAssignUserId(e.target.value)}
              placeholder="Operator User ID"
              required
            />
          </FormField>

          <FormField id="assign-hours" label="Checkout Operating Hours Meter">
            <Input
              id="assign-hours"
              type="number"
              step="0.1"
              value={assignHours}
              onChange={(e) => setAssignHours(e.target.value)}
            />
          </FormField>

          <FormField id="assign-condition" label="Checkout Condition">
            <Select
              id="assign-condition"
              value={assignCondition}
              onChange={(e) => setAssignCondition(e.target.value as EquipmentCondition)}
              options={[
                { label: 'Excellent', value: 'excellent' },
                { label: 'Good', value: 'good' },
                { label: 'Fair', value: 'fair' },
                { label: 'Poor', value: 'poor' },
              ]}
            />
          </FormField>

          <FormField id="assign-notes" label="Checkout Notes">
            <Textarea
              id="assign-notes"
              value={assignNotes}
              onChange={(e) => setAssignNotes(e.target.value)}
              placeholder="Assigned task or zone..."
              rows={3}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="ghost" onClick={() => setIsAssignOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Confirm Checkout
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Return Equipment */}
      <Drawer
        open={isReturnOpen}
        onClose={() => setIsReturnOpen(false)}
        title={`Return Asset: ${activeEquipment?.assetTag ?? ''}`}
      >
        <form onSubmit={handleReturnEquipment} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            Return asset to available pool. Enter ending operating hours and post-shift condition.
          </div>

          <FormField id="return-hours" label="Final Operating Hours Meter" required>
            <Input
              id="return-hours"
              type="number"
              step="0.1"
              value={returnHours}
              onChange={(e) => setReturnHours(e.target.value)}
              required
            />
          </FormField>

          <FormField id="return-condition" label="Check-in Condition">
            <Select
              id="return-condition"
              value={returnCondition}
              onChange={(e) => setReturnCondition(e.target.value as EquipmentCondition)}
              options={[
                { label: 'Excellent', value: 'excellent' },
                { label: 'Good', value: 'good' },
                { label: 'Fair', value: 'fair' },
                { label: 'Poor', value: 'poor' },
                { label: 'Critical (Damaged)', value: 'critical' },
              ]}
            />
          </FormField>

          <FormField id="return-notes" label="Return Notes">
            <Textarea
              id="return-notes"
              value={returnNotes}
              onChange={(e) => setReturnNotes(e.target.value)}
              placeholder="Parking location, battery plugged in..."
              rows={3}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="ghost" onClick={() => setIsReturnOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Confirm Return
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Pre-Shift Safety Checklist */}
      <Drawer
        open={isInspectionOpen}
        onClose={() => setIsInspectionOpen(false)}
        title={`Safety Inspection: ${activeEquipment?.assetTag ?? 'Select Asset'}`}
      >
        <form onSubmit={handleInspectionSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <FormField id="insp-type" label="Inspection Type">
            <Select
              id="insp-type"
              value={inspType}
              onChange={(e) => setInspType(e.target.value as EquipmentInspectionType)}
              options={[
                { label: 'Pre-Shift Daily Check', value: 'pre_shift' },
                { label: 'Post-Shift Daily Check', value: 'post_shift' },
                { label: 'Routine Safety Inspection', value: 'routine_safety' },
                { label: 'Post-Repair Validation', value: 'post_repair' },
              ]}
            />
          </FormField>

          {/* Interactive Checklist */}
          <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: 'var(--space-3)' }}>
            <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', marginBottom: 'var(--space-2)' }}>
              Mandatory Safety Checklist
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={checkBrakes}
                  onChange={(e) => setCheckBrakes(e.target.checked)}
                />
                <span style={{ fontSize: 'var(--text-sm)' }}>Brakes & Parking Brake Functional</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={checkSteering}
                  onChange={(e) => setCheckSteering(e.target.checked)}
                />
                <span style={{ fontSize: 'var(--text-sm)' }}>Steering & Drive Controls Responsive</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={checkHydraulics}
                  onChange={(e) => setCheckHydraulics(e.target.checked)}
                />
                <span style={{ fontSize: 'var(--text-sm)' }}>Hydraulic Lift / Lower / Tilt Operates Smoothly</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={checkEmergencyStop}
                  onChange={(e) => setCheckEmergencyStop(e.target.checked)}
                />
                <span style={{ fontSize: 'var(--text-sm)' }}>Emergency Power Cut-Off / Belly Button Functional</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={checkHorn}
                  onChange={(e) => setCheckHorn(e.target.checked)}
                />
                <span style={{ fontSize: 'var(--text-sm)' }}>Horn & Reverse Audible Alarms Active</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={checkTires}
                  onChange={(e) => setCheckTires(e.target.checked)}
                />
                <span style={{ fontSize: 'var(--text-sm)' }}>Tires / Wheels / Casters Free of Cuts & Debris</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={checkBattery}
                  onChange={(e) => setCheckBattery(e.target.checked)}
                />
                <span style={{ fontSize: 'var(--text-sm)' }}>Battery Connectors Clean, No Acid Leak</span>
              </label>
            </div>
          </div>

          <FormField id="insp-odometer" label="Current Hour Meter">
            <Input
              id="insp-odometer"
              type="number"
              step="0.1"
              value={inspOdometer}
              onChange={(e) => setInspOdometer(e.target.value)}
            />
          </FormField>

          <FormField id="insp-defects" label="Defects Reported (if any)">
            <Textarea
              id="insp-defects"
              value={inspDefects}
              onChange={(e) => setInspDefects(e.target.value)}
              placeholder="Describe any warning lights, noises, leaks..."
              rows={2}
            />
          </FormField>

          <FormField id="insp-notes" label="Inspector Notes">
            <Textarea
              id="insp-notes"
              value={inspNotes}
              onChange={(e) => setInspNotes(e.target.value)}
              placeholder="General observations..."
              rows={2}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="ghost" onClick={() => setIsInspectionOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Submit Checklist
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Log Maintenance / Breakdown */}
      <Drawer
        open={isMaintenanceOpen}
        onClose={() => setIsMaintenanceOpen(false)}
        title={`Report Maintenance: ${activeEquipment?.assetTag ?? ''}`}
      >
        <form onSubmit={handleMaintenanceSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <FormField id="maint-type" label="Maintenance Type" required>
            <Select
              id="maint-type"
              value={maintType}
              onChange={(e) => setMaintType(e.target.value as EquipmentMaintenanceType)}
              options={[
                { label: 'Breakdown (Immediate Repair)', value: 'breakdown' },
                { label: 'Corrective Work Order', value: 'corrective' },
                { label: 'Scheduled Preventive Maintenance', value: 'preventive' },
                { label: 'Safety Inspection Defect Repair', value: 'inspection_repair' },
              ]}
            />
          </FormField>

          <FormField id="maint-priority" label="Priority" required>
            <Select
              id="maint-priority"
              value={maintPriority}
              onChange={(e) => setMaintPriority(e.target.value as EquipmentMaintenancePriority)}
              options={[
                { label: 'Critical (Operations Halted)', value: 'critical' },
                { label: 'High', value: 'high' },
                { label: 'Medium', value: 'medium' },
                { label: 'Low', value: 'low' },
              ]}
            />
          </FormField>

          <FormField id="maint-title" label="Work Order Title" required>
            <Input
              id="maint-title"
              value={maintTitle}
              onChange={(e) => setMaintTitle(e.target.value)}
              placeholder="e.g. Hydraulic fluid leaking at mast base"
              required
            />
          </FormField>

          <FormField id="maint-desc" label="Description of Defect">
            <Textarea
              id="maint-desc"
              value={maintDescription}
              onChange={(e) => setMaintDescription(e.target.value)}
              placeholder="Detailed description of symptoms..."
              rows={3}
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField id="maint-vendor" label="Vendor / Service Company">
              <Input
                id="maint-vendor"
                value={maintVendor}
                onChange={(e) => setMaintVendor(e.target.value)}
                placeholder="Vendor Name"
              />
            </FormField>

            <FormField id="maint-date" label="Scheduled Date">
              <Input
                id="maint-date"
                type="date"
                value={maintDate}
                onChange={(e) => setMaintDate(e.target.value)}
              />
            </FormField>
          </div>

          <FormField id="maint-cost" label="Estimated Cost ($)">
            <Input
              id="maint-cost"
              type="number"
              step="0.01"
              value={maintCost}
              onChange={(e) => setMaintCost(e.target.value)}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="ghost" onClick={() => setIsMaintenanceOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Work Order
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Update / Complete Maintenance */}
      <Drawer
        open={isUpdateMaintenanceOpen}
        onClose={() => setIsUpdateMaintenanceOpen(false)}
        title={`Update Maintenance: ${activeMaintLog?.title ?? ''}`}
      >
        <form onSubmit={handleUpdateMaintSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <FormField id="upmaint-status" label="Work Order Status" required>
            <Select
              id="upmaint-status"
              value={upMaintStatus}
              onChange={(e) => setUpMaintStatus(e.target.value as EquipmentMaintenanceStatus)}
              options={[
                { label: 'In Progress', value: 'in_progress' },
                { label: 'Completed (Restore to Available)', value: 'completed' },
                { label: 'Cancelled', value: 'cancelled' },
              ]}
            />
          </FormField>

          <FormField id="upmaint-parts" label="Parts Replaced">
            <Input
              id="upmaint-parts"
              value={upMaintParts}
              onChange={(e) => setUpMaintParts(e.target.value)}
              placeholder="e.g. Hydraulic seal kit, filter, hose"
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField id="upmaint-downtime" label="Downtime (Minutes)">
              <Input
                id="upmaint-downtime"
                type="number"
                value={upMaintDowntime}
                onChange={(e) => setUpMaintDowntime(e.target.value)}
              />
            </FormField>

            <FormField id="upmaint-cost" label="Final Cost ($)">
              <Input
                id="upmaint-cost"
                type="number"
                step="0.01"
                value={upMaintCost}
                onChange={(e) => setUpMaintCost(e.target.value)}
              />
            </FormField>
          </div>

          <FormField id="upmaint-notes" label="Technician Notes & Test Verification">
            <Textarea
              id="upmaint-notes"
              value={upMaintNotes}
              onChange={(e) => setUpMaintNotes(e.target.value)}
              placeholder="Load test results, safety verified..."
              rows={3}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="ghost" onClick={() => setIsUpdateMaintenanceOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Work Order
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
