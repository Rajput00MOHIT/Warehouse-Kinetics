import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CheckCircle2,
  Clock,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Truck,
} from 'lucide-react';
import {
  GATE_EXECUTE_ROLES,
  GATE_MANAGE_ROLES,
  type AssignDockInput,
  type CancelGatePassInput,
  type CheckInGatePassInput,
  type CheckOutGatePassInput,
  type CreateGatePassInput,
  type DockSlotOverview,
  type GatePass,
  type GatePassDirection,
  type GatePassStatus,
  type GateSummary,
  type GateVehicleType,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  Checkbox,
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
  assignDock,
  cancelGatePass,
  checkInGatePass,
  checkOutGatePass,
  completeWork,
  createGatePass,
  getGatePass,
  getGateSummary,
  listDockSlots,
  listGatePasses,
  markDockArrived,
} from '../../services/gateClient.js';

type TabKey = 'all' | 'in_yard' | 'at_dock' | 'departed' | 'docks';

const STATUS_TONE: Record<GatePassStatus, StatusTone> = {
  registered: 'neutral',
  checked_in: 'info',
  dock_assigned: 'warning',
  at_dock: 'success',
  work_completed: 'info',
  checked_out: 'neutral',
  cancelled: 'danger',
};

const STATUS_LABELS: Record<GatePassStatus, string> = {
  registered: 'Pre-registered',
  checked_in: 'Checked In',
  dock_assigned: 'Dock Assigned',
  at_dock: 'At Dock',
  work_completed: 'Work Completed',
  checked_out: 'Checked Out',
  cancelled: 'Cancelled',
};

const DIRECTION_LABELS: Record<GatePassDirection, string> = {
  inbound: 'Inbound',
  outbound: 'Outbound',
  both: 'Inbound & Outbound',
  internal_transfer: 'Internal Transfer',
};

function formatDwellTime(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '—';
  if (minutes < 60) return `${minutes}m`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function formatDateTime(val: string | null | undefined): string {
  if (!val) return '—';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? val : d.toLocaleString();
}

export function GateWorkspacePage() {
  const { pushToast } = useToast();
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(GATE_MANAGE_ROLES);
  const canExecute = hasAnyRole(GATE_EXECUTE_ROLES);

  // Filters & Tabs
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [warehouseId, setWarehouseId] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [directionFilter, setDirectionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState<number>(1);
  const pageSize = 20;

  // Data
  const [loading, setLoading] = useState<boolean>(true);
  const [passes, setPasses] = useState<GatePass[]>([]);
  const [totalPasses, setTotalPasses] = useState<number>(0);
  const [summary, setSummary] = useState<GateSummary | null>(null);
  const [dockSlots, setDockSlots] = useState<DockSlotOverview[]>([]);
  const [loadingDocks, setLoadingDocks] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Selected Pass for details
  const [selectedPass, setSelectedPass] = useState<GatePass | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);

  // Modals & Drawers
  const [isRegisterOpen, setIsRegisterOpen] = useState<boolean>(false);
  const [isCheckInOpen, setIsCheckInOpen] = useState<boolean>(false);
  const [isAssignDockOpen, setIsAssignDockOpen] = useState<boolean>(false);
  const [isCheckOutOpen, setIsCheckOutOpen] = useState<boolean>(false);
  const [isCancelOpen, setIsCancelOpen] = useState<boolean>(false);
  const [actionPass, setActionPass] = useState<GatePass | null>(null);
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);

  // Forms
  const [registerForm, setRegisterForm] = useState({
    warehouseId: '',
    direction: 'inbound' as GatePassDirection,
    vehicleNumber: '',
    trailerNumber: '',
    vehicleType: 'truck' as GateVehicleType,
    carrierName: '',
    driverName: '',
    driverPhone: '',
    driverLicenseNumber: '',
    purposeDescription: '',
    yardSlot: '',
    autoCheckIn: true,
    securitySealIn: '',
    odometerIn: '',
  });

  const [checkInForm, setCheckInForm] = useState({
    securitySealIn: '',
    odometerIn: '',
    yardSlot: '',
    notes: '',
  });

  const [assignDockForm, setAssignDockForm] = useState({
    dockLocationId: '',
    yardSlot: '',
    notes: '',
  });

  const [checkOutForm, setCheckOutForm] = useState({
    securitySealOut: '',
    odometerOut: '',
    notes: '',
  });

  const [cancelForm, setCancelForm] = useState({
    cancelReason: '',
  });

  // Load summary and passes
  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let resolvedStatus: GatePassStatus | undefined = undefined;
      if (activeTab === 'at_dock') {
        resolvedStatus = 'at_dock';
      } else if (activeTab === 'departed') {
        resolvedStatus = 'checked_out';
      } else if (statusFilter !== 'all') {
        resolvedStatus = statusFilter as GatePassStatus;
      }

      const [summaryRes, passesRes] = await Promise.all([
        getGateSummary(warehouseId || undefined).catch(() => null),
        listGatePasses({
          warehouseId: warehouseId || undefined,
          search: search.trim() || undefined,
          direction: directionFilter !== 'all' ? (directionFilter as GatePassDirection) : undefined,
          status: resolvedStatus,
          page,
          pageSize,
        }),
      ]);

      if (summaryRes) setSummary(summaryRes);

      if (activeTab === 'in_yard') {
        const yardPasses = passesRes.items.filter((p) =>
          ['checked_in', 'dock_assigned', 'at_dock', 'work_completed'].includes(p.status),
        );
        setPasses(yardPasses);
        setTotalPasses(yardPasses.length);
      } else {
        setPasses(passesRes.items);
        setTotalPasses(passesRes.pagination.totalItems);
      }
    } catch (err: unknown) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to load gate passes.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [warehouseId, search, directionFilter, statusFilter, page, activeTab]);

  const loadDocks = useCallback(async () => {
    if (!warehouseId) {
      setDockSlots([]);
      return;
    }
    setLoadingDocks(true);
    try {
      const docks = await listDockSlots(warehouseId);
      setDockSlots(docks);
    } catch {
      setDockSlots([]);
    } finally {
      setLoadingDocks(false);
    }
  }, [warehouseId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (activeTab === 'docks' || isAssignDockOpen) {
      loadDocks();
    }
  }, [activeTab, isAssignDockOpen, loadDocks]);

  const handleViewDetail = async (pass: GatePass) => {
    setDetailLoading(true);
    setSelectedPass(pass);
    try {
      const detail = await getGatePass(pass.id);
      setSelectedPass(detail);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Error loading details',
        description: err instanceof ApiClientError ? err.message : 'Could not fetch pass detail.',
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const handleOpenCheckIn = (pass: GatePass) => {
    setActionPass(pass);
    setCheckInForm({
      securitySealIn: pass.securitySealIn || '',
      odometerIn: pass.odometerIn ? String(pass.odometerIn) : '',
      yardSlot: pass.yardSlot || '',
      notes: '',
    });
    setIsCheckInOpen(true);
  };

  const handleOpenAssignDock = async (pass: GatePass) => {
    setActionPass(pass);
    setAssignDockForm({
      dockLocationId: pass.dockLocationId || '',
      yardSlot: pass.yardSlot || '',
      notes: '',
    });
    if (pass.warehouseId) {
      try {
        const docks = await listDockSlots(pass.warehouseId);
        setDockSlots(docks);
      } catch {
        // ignore
      }
    }
    setIsAssignDockOpen(true);
  };

  const handleOpenCheckOut = (pass: GatePass) => {
    setActionPass(pass);
    setCheckOutForm({
      securitySealOut: pass.securitySealOut || '',
      odometerOut: pass.odometerOut ? String(pass.odometerOut) : '',
      notes: '',
    });
    setIsCheckOutOpen(true);
  };

  const handleOpenCancel = (pass: GatePass) => {
    setActionPass(pass);
    setCancelForm({ cancelReason: '' });
    setIsCancelOpen(true);
  };

  const handleDockArrived = async (pass: GatePass) => {
    try {
      await markDockArrived(pass.id, { notes: 'Marked arrived at dock' });
      pushToast({ tone: 'success', title: 'Vehicle At Dock', description: `${pass.vehicleNumber} marked at dock.` });
      loadData();
      if (selectedPass?.id === pass.id) handleViewDetail(pass);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Action Failed',
        description: err instanceof ApiClientError ? err.message : 'Failed to mark dock arrived.',
      });
    }
  };

  const handleCompleteWork = async (pass: GatePass) => {
    try {
      await completeWork(pass.id, { notes: 'Loading/unloading completed' });
      pushToast({ tone: 'success', title: 'Work Completed', description: `${pass.vehicleNumber} work marked completed.` });
      loadData();
      if (selectedPass?.id === pass.id) handleViewDetail(pass);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Action Failed',
        description: err instanceof ApiClientError ? err.message : 'Failed to complete work.',
      });
    }
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!registerForm.warehouseId) {
      pushToast({ tone: 'danger', title: 'Validation Error', description: 'Warehouse is required.' });
      return;
    }
    if (!registerForm.vehicleNumber.trim()) {
      pushToast({ tone: 'danger', title: 'Validation Error', description: 'Vehicle number is required.' });
      return;
    }
    if (!registerForm.driverName.trim()) {
      pushToast({ tone: 'danger', title: 'Validation Error', description: 'Driver name is required.' });
      return;
    }

    setSubmittingAction(true);
    try {
      const input: CreateGatePassInput = {
        warehouseId: registerForm.warehouseId,
        direction: registerForm.direction,
        vehicleNumber: registerForm.vehicleNumber.trim(),
        trailerNumber: registerForm.trailerNumber.trim() || undefined,
        vehicleType: registerForm.vehicleType,
        carrierName: registerForm.carrierName.trim() || undefined,
        driverName: registerForm.driverName.trim(),
        driverPhone: registerForm.driverPhone.trim() || undefined,
        driverLicenseNumber: registerForm.driverLicenseNumber.trim() || undefined,
        purposeDescription: registerForm.purposeDescription.trim() || undefined,
        yardSlot: registerForm.yardSlot.trim() || undefined,
        autoCheckIn: registerForm.autoCheckIn,
        securitySealIn: registerForm.securitySealIn.trim() || undefined,
        odometerIn: registerForm.odometerIn ? Number(registerForm.odometerIn) : undefined,
      };

      const created = await createGatePass(input);
      pushToast({
        tone: 'success',
        title: registerForm.autoCheckIn ? 'Vehicle Checked In' : 'Vehicle Pre-registered',
        description: `Pass ${created.passNumber} created for ${created.vehicleNumber}.`,
      });
      setIsRegisterOpen(false);
      setRegisterForm({
        warehouseId: registerForm.warehouseId,
        direction: 'inbound',
        vehicleNumber: '',
        trailerNumber: '',
        vehicleType: 'truck',
        carrierName: '',
        driverName: '',
        driverPhone: '',
        driverLicenseNumber: '',
        purposeDescription: '',
        yardSlot: '',
        autoCheckIn: true,
        securitySealIn: '',
        odometerIn: '',
      });
      loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Registration Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not create gate pass.',
      });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCheckInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!actionPass) return;
    setSubmittingAction(true);
    try {
      const input: CheckInGatePassInput = {
        securitySealIn: checkInForm.securitySealIn.trim() || undefined,
        odometerIn: checkInForm.odometerIn ? Number(checkInForm.odometerIn) : undefined,
        yardSlot: checkInForm.yardSlot.trim() || undefined,
        notes: checkInForm.notes.trim() || undefined,
      };
      await checkInGatePass(actionPass.id, input);
      pushToast({ tone: 'success', title: 'Vehicle Checked In', description: `${actionPass.vehicleNumber} checked in.` });
      setIsCheckInOpen(false);
      loadData();
      if (selectedPass?.id === actionPass.id) handleViewDetail(actionPass);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Check-in Failed',
        description: err instanceof ApiClientError ? err.message : 'Check-in failed.',
      });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleAssignDockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!actionPass) return;
    if (!assignDockForm.dockLocationId && !assignDockForm.yardSlot.trim()) {
      pushToast({ tone: 'danger', title: 'Validation Error', description: 'Specify either a dock or yard slot.' });
      return;
    }
    setSubmittingAction(true);
    try {
      const input: AssignDockInput = {
        dockLocationId: assignDockForm.dockLocationId || undefined,
        yardSlot: assignDockForm.yardSlot.trim() || undefined,
        notes: assignDockForm.notes.trim() || undefined,
      };
      await assignDock(actionPass.id, input);
      pushToast({ tone: 'success', title: 'Dock/Slot Assigned', description: `Assignment updated for ${actionPass.vehicleNumber}.` });
      setIsAssignDockOpen(false);
      loadData();
      if (selectedPass?.id === actionPass.id) handleViewDetail(actionPass);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Assignment Failed',
        description: err instanceof ApiClientError ? err.message : 'Assignment failed.',
      });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCheckOutSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!actionPass) return;
    setSubmittingAction(true);
    try {
      const input: CheckOutGatePassInput = {
        securitySealOut: checkOutForm.securitySealOut.trim() || undefined,
        odometerOut: checkOutForm.odometerOut ? Number(checkOutForm.odometerOut) : undefined,
        notes: checkOutForm.notes.trim() || undefined,
      };
      await checkOutGatePass(actionPass.id, input);
      pushToast({ tone: 'success', title: 'Vehicle Checked Out', description: `${actionPass.vehicleNumber} checked out.` });
      setIsCheckOutOpen(false);
      loadData();
      if (selectedPass?.id === actionPass.id) handleViewDetail(actionPass);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Check-out Failed',
        description: err instanceof ApiClientError ? err.message : 'Check-out failed.',
      });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!actionPass) return;
    if (!cancelForm.cancelReason.trim()) {
      pushToast({ tone: 'danger', title: 'Validation Error', description: 'Cancellation reason is required.' });
      return;
    }
    setSubmittingAction(true);
    try {
      const input: CancelGatePassInput = {
        cancelReason: cancelForm.cancelReason.trim(),
      };
      await cancelGatePass(actionPass.id, input);
      pushToast({ tone: 'warning', title: 'Pass Cancelled', description: `${actionPass.vehicleNumber} pass cancelled.` });
      setIsCancelOpen(false);
      loadData();
      if (selectedPass?.id === actionPass.id) handleViewDetail(actionPass);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Cancellation Failed',
        description: err instanceof ApiClientError ? err.message : 'Cancellation failed.',
      });
    } finally {
      setSubmittingAction(false);
    }
  };

  const totalPages = Math.ceil(totalPasses / pageSize) || 1;

  // Table Columns
  const columns: ColumnDef<GatePass>[] = [
    {
      key: 'passNumber',
      header: 'Pass #',
      render: (row) => (
        <button
          type="button"
          onClick={() => handleViewDetail(row)}
          className="ops-btn ops-btn--ghost ops-btn--sm"
          style={{ padding: 0, height: 'auto', fontWeight: 600, color: 'var(--color-primary-600)' }}
        >
          {row.passNumber}
        </button>
      ),
    },
    {
      key: 'vehicleNumber',
      header: 'Vehicle / Type',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Truck size={14} style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
            <span>{row.vehicleNumber}</span>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>
            {row.vehicleType.toUpperCase()}
            {row.trailerNumber ? ` · Trailer: ${row.trailerNumber}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'direction',
      header: 'Direction',
      render: (row) => {
        let Icon = ArrowDownToLine;
        if (row.direction === 'outbound') Icon = ArrowUpFromLine;
        else if (row.direction === 'both' || row.direction === 'internal_transfer') Icon = ArrowLeftRight;

        return (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
            <Icon size={13} style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
            {DIRECTION_LABELS[row.direction]}
          </span>
        );
      },
    },
    {
      key: 'driverName',
      header: 'Driver & Carrier',
      render: (row) => (
        <div>
          <div style={{ fontSize: '13px', fontWeight: 500 }}>{row.driverName}</div>
          <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>
            {row.carrierName || 'Self / Own Fleet'}
            {row.driverPhone ? ` · ${row.driverPhone}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={STATUS_TONE[row.status]}>
          {STATUS_LABELS[row.status]}
        </StatusBadge>
      ),
    },
    {
      key: 'location',
      header: 'Dock / Yard Slot',
      render: (row) => (
        <div style={{ fontSize: '13px' }}>
          {row.dockLocationCode ? (
            <span style={{ fontWeight: 500, display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-primary-600)' }}>
              <MapPin size={13} /> {row.dockLocationCode}
            </span>
          ) : row.yardSlot ? (
            <span style={{ color: 'var(--color-text-secondary)', fontFamily: 'monospace', fontSize: '12px' }}>
              Yard: {row.yardSlot}
            </span>
          ) : (
            <span style={{ color: 'var(--color-text-secondary)' }}>—</span>
          )}
        </div>
      ),
    },
    {
      key: 'dwellTime',
      header: 'Dwell Time',
      render: (row) => (
        <div style={{ fontSize: '13px' }}>
          {row.checkedInAt ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontFamily: 'monospace', fontSize: '12px' }}>
              <Clock size={12} style={{ color: 'var(--color-text-secondary)' }} />
              <span>{formatDwellTime(row.dwellTimeMinutes)}</span>
            </div>
          ) : (
            <span style={{ color: 'var(--color-text-secondary)', fontSize: '12px' }}>Not in yard</span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => {
        if (!canExecute && !canManage) {
          return (
            <Button size="sm" variant="ghost" onClick={() => handleViewDetail(row)}>
              View
            </Button>
          );
        }

        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {row.status === 'registered' && (
              <>
                <Button size="sm" variant="primary" onClick={() => handleOpenCheckIn(row)}>
                  Check In
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleOpenCancel(row)}>
                  Cancel
                </Button>
              </>
            )}

            {row.status === 'checked_in' && (
              <>
                <Button size="sm" variant="primary" onClick={() => handleOpenAssignDock(row)}>
                  Assign Dock
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleOpenCheckOut(row)}>
                  Check Out
                </Button>
              </>
            )}

            {row.status === 'dock_assigned' && (
              <>
                <Button size="sm" variant="primary" onClick={() => handleDockArrived(row)}>
                  Mark Arrived
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleOpenAssignDock(row)}>
                  Re-assign
                </Button>
                <Button size="sm" variant="ghost" onClick={() => handleOpenCheckOut(row)}>
                  Check Out
                </Button>
              </>
            )}

            {row.status === 'at_dock' && (
              <>
                <Button size="sm" variant="primary" onClick={() => handleCompleteWork(row)}>
                  Complete Work
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleOpenAssignDock(row)}>
                  Move Bay
                </Button>
              </>
            )}

            {row.status === 'work_completed' && (
              <Button size="sm" variant="primary" onClick={() => handleOpenCheckOut(row)}>
                Check Out
              </Button>
            )}

            <Button size="sm" variant="ghost" onClick={() => handleViewDetail(row)}>
              Details
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <AppShell
      title="Gate & Yard Management"
      subtitle="Vehicle check-in, dock scheduling, live yard occupancy, and dwell-time monitoring."
      workspaceContext="Inbound & Inventory"
      breadcrumbs={[{ label: 'Gate & Yard Management' }]}
      headerActions={
        (canManage || canExecute) ? (
          <Button
            variant="primary"
            onClick={() => {
              setRegisterForm((prev) => ({ ...prev, warehouseId: warehouseId || prev.warehouseId }));
              setIsRegisterOpen(true);
            }}
            leftIcon={<Plus size={16} />}
          >
            Register Vehicle
          </Button>
        ) : undefined
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        {/* KPI Summary Cards */}
        {summary && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px' }}>
            <Card>
              <CardBody className="p-4">
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>ACTIVE IN YARD</span>
                  <Truck size={16} style={{ color: 'var(--color-primary-600)' }} />
                </div>
                <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '4px' }}>{summary.totalActiveInYard}</div>
                <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Vehicles inside facility</div>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="p-4">
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>WAITING CHECK-IN</span>
                  <Clock size={16} style={{ color: 'var(--color-warning-text)' }} />
                </div>
                <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '4px' }}>{summary.waitingCheckIn}</div>
                <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Pre-registered at gate</div>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="p-4">
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>AT DOCK</span>
                  <MapPin size={16} style={{ color: 'var(--color-success-text)' }} />
                </div>
                <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '4px' }}>{summary.atDock}</div>
                <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Currently loading/unloading</div>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="p-4">
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>DEPARTED TODAY</span>
                  <CheckCircle2 size={16} style={{ color: 'var(--color-text-secondary)' }} />
                </div>
                <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '4px' }}>{summary.checkedOutToday}</div>
                <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Completed gate passes</div>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="p-4">
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>AVG DWELL TIME</span>
                  <Clock size={16} style={{ color: 'var(--color-info-text)' }} />
                </div>
                <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '4px' }}>
                  {formatDwellTime(summary.avgDwellTimeMinutes)}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Gate entry to exit</div>
              </CardBody>
            </Card>
          </div>
        )}

        {/* Filter Bar */}
        <Card>
          <CardBody className="p-4">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px' }}>
              <div style={{ flex: '1 1 240px' }}>
                <WarehouseLookup
                  id="gate-wh-lookup"
                  ariaLabel="Filter by warehouse"
                  value={warehouseId}
                  onChange={(val) => {
                    setWarehouseId(val);
                    setPage(1);
                  }}
                  emptyOptionLabel="All Accessible Warehouses"
                />
              </div>

              <div style={{ flex: '1 1 220px' }}>
                <Input
                  placeholder="Search vehicle, driver, carrier, pass #..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  leftIcon={<Search size={16} style={{ color: 'var(--color-text-secondary)' }} />}
                />
              </div>

              <div style={{ width: '160px' }}>
                <Select
                  value={directionFilter}
                  onChange={(e) => {
                    setDirectionFilter(e.target.value);
                    setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All Directions' },
                    { value: 'inbound', label: 'Inbound' },
                    { value: 'outbound', label: 'Outbound' },
                    { value: 'both', label: 'Both' },
                    { value: 'internal_transfer', label: 'Transfer' },
                  ]}
                />
              </div>

              <div style={{ width: '160px' }}>
                <Select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All Statuses' },
                    { value: 'registered', label: 'Pre-registered' },
                    { value: 'checked_in', label: 'Checked In' },
                    { value: 'dock_assigned', label: 'Dock Assigned' },
                    { value: 'at_dock', label: 'At Dock' },
                    { value: 'work_completed', label: 'Work Completed' },
                    { value: 'checked_out', label: 'Checked Out' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                />
              </div>

              <Button variant="secondary" onClick={() => loadData()} leftIcon={<RefreshCw size={15} />}>
                Refresh
              </Button>
            </div>

            {/* Navigation Tabs */}
            <Tabs
              activeId={activeTab}
              onChange={(tab) => {
                setActiveTab(tab as TabKey);
                setPage(1);
              }}
              items={[
                { id: 'all', label: 'All Passes' },
                { id: 'in_yard', label: 'Active in Yard' },
                { id: 'at_dock', label: 'At Dock' },
                { id: 'departed', label: 'Departed' },
                { id: 'docks', label: 'Docks & Yard Map' },
              ]}
            />
            </div>
          </CardBody>
        </Card>

        {/* Error notification */}
        {error && (
          <Alert tone="danger" title="Error loading gate data">
            {error}
          </Alert>
        )}

        {/* Main Content Area */}
        {activeTab === 'docks' ? (
          <div>
            {!warehouseId ? (
              <EmptyState
                title="Select a Warehouse"
                description="Choose a specific warehouse from the filter above to view live dock bay occupancy."
              />
            ) : loadingDocks ? (
              <LoadingState message="Loading dock bay statuses..." />
            ) : dockSlots.length === 0 ? (
              <EmptyState
                title="No Docks Configured"
                description="This warehouse has no storable dock locations configured in Master Data (WH-01)."
              />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
                {dockSlots.map((dock) => {
                  let tone: StatusTone = 'success';
                  if (dock.occupancyStatus === 'occupied') tone = 'danger';
                  else if (dock.occupancyStatus === 'reserved') tone = 'warning';
                  else if (dock.occupancyStatus === 'blocked') tone = 'neutral';

                  return (
                    <Card key={dock.id}>
                      <div style={{ padding: '16px', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <MapPin size={18} style={{ color: 'var(--color-primary-600)' }} />
                            <span style={{ fontWeight: 700, fontSize: '16px' }}>{dock.locationCode}</span>
                          </div>
                          {dock.zoneCode && (
                            <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>Zone: {dock.zoneCode}</div>
                          )}
                        </div>
                        <StatusBadge tone={tone}>
                          {dock.occupancyStatus.toUpperCase()}
                        </StatusBadge>
                      </div>

                      <CardBody className="p-4">
                        {dock.currentPass ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
                            <div style={{ fontWeight: 600, fontSize: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span>{dock.currentPass.vehicleNumber}</span>
                              <span style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--color-text-secondary)' }}>
                                {dock.currentPass.passNumber}
                              </span>
                            </div>
                            <div style={{ color: 'var(--color-text-secondary)' }}>
                              Driver: <span style={{ color: 'var(--color-text-primary)' }}>{dock.currentPass.driverName}</span>
                            </div>
                            {dock.currentPass.carrierName && (
                              <div style={{ color: 'var(--color-text-secondary)' }}>
                                Carrier: <span style={{ color: 'var(--color-text-primary)' }}>{dock.currentPass.carrierName}</span>
                              </div>
                            )}
                            <div style={{ color: 'var(--color-text-secondary)' }}>
                              Status: <span style={{ fontWeight: 500, color: 'var(--color-text-primary)' }}>{STATUS_LABELS[dock.currentPass.status]}</span>
                            </div>
                            <div style={{ color: 'var(--color-text-secondary)' }}>
                              Dwell: <span style={{ fontFamily: 'monospace', color: 'var(--color-text-primary)' }}>{formatDwellTime(dock.currentPass.dwellTimeMinutes)}</span>
                            </div>

                            <div style={{ paddingTop: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <Button
                                size="sm"
                                variant="secondary"
                                style={{ width: '100%', fontSize: '12px' }}
                                onClick={() => handleViewDetail(dock.currentPass!)}
                              >
                                View Pass
                              </Button>
                              {(canManage || canExecute) && dock.currentPass.status === 'at_dock' && (
                                <Button
                                  size="sm"
                                  variant="primary"
                                  style={{ width: '100%', fontSize: '12px' }}
                                  onClick={() => handleCompleteWork(dock.currentPass!)}
                                >
                                  Complete
                                </Button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div style={{ textAlign: 'center', padding: '16px 0' }}>
                            <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginBottom: '12px' }}>Dock bay is clear and ready.</p>
                            {(canManage || canExecute) && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setRegisterForm((p) => ({
                                    ...p,
                                    warehouseId: dock.warehouseId,
                                    autoCheckIn: true,
                                  }));
                                  setIsRegisterOpen(true);
                                }}
                                leftIcon={<Plus size={14} />}
                              >
                                Assign Vehicle
                              </Button>
                            )}
                          </div>
                        )}
                      </CardBody>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <Card>
            <CardBody className="p-0">
              {loading ? (
                <div style={{ padding: '32px' }}>
                  <LoadingState message="Loading gate passes..." />
                </div>
              ) : passes.length === 0 ? (
                <div style={{ padding: '32px' }}>
                  <EmptyState
                    title="No Gate Passes Found"
                    description="No vehicle movements match your filter criteria. Register a vehicle or adjust your filters."
                    {...((canManage || canExecute)
                      ? {
                          actionLabel: 'Register Vehicle',
                          onAction: () => {
                            setRegisterForm((prev) => ({ ...prev, warehouseId: warehouseId || prev.warehouseId }));
                            setIsRegisterOpen(true);
                          },
                        }
                      : {})}
                  />
                </div>
              ) : (
                <>
                  <DataTable
                    columns={columns}
                    rows={passes}
                    getRowKey={(row) => row.id}
                  />
                  <div style={{ padding: '16px', borderTop: '1px solid var(--color-border)', display: 'flex', justifyContent: 'flex-end' }}>
                    <Pagination
                      page={page}
                      totalPages={totalPages}
                      totalItems={totalPasses}
                      onPageChange={(newPage) => setPage(newPage)}
                    />
                  </div>
                </>
              )}
            </CardBody>
          </Card>
        )}
      </div>

      {/* 1. Register Vehicle Drawer */}
      <Drawer
        open={isRegisterOpen}
        onClose={() => setIsRegisterOpen(false)}
        title="Register Vehicle Entry"
      >
        <form onSubmit={handleRegisterSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <FormField id="reg-wh" label="Warehouse" required>
            <WarehouseLookup
              id="reg-wh"
              value={registerForm.warehouseId}
              onChange={(val) => setRegisterForm((p) => ({ ...p, warehouseId: val }))}
              emptyOptionLabel="Select Warehouse..."
              required
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <FormField id="reg-dir" label="Direction" required>
              <Select
                id="reg-dir"
                value={registerForm.direction}
                onChange={(e) => setRegisterForm((p) => ({ ...p, direction: e.target.value as GatePassDirection }))}
                options={[
                  { value: 'inbound', label: 'Inbound Delivery' },
                  { value: 'outbound', label: 'Outbound Dispatch' },
                  { value: 'both', label: 'Inbound & Outbound' },
                  { value: 'internal_transfer', label: 'Internal Transfer' },
                ]}
              />
            </FormField>

            <FormField id="reg-type" label="Vehicle Type" required>
              <Select
                id="reg-type"
                value={registerForm.vehicleType}
                onChange={(e) => setRegisterForm((p) => ({ ...p, vehicleType: e.target.value as GateVehicleType }))}
                options={[
                  { value: 'truck', label: 'Truck' },
                  { value: 'container', label: 'Container' },
                  { value: 'van', label: 'Delivery Van' },
                  { value: 'trailer', label: 'Trailer' },
                  { value: 'other', label: 'Other' },
                ]}
              />
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <FormField id="reg-veh" label="Vehicle Number" required>
              <Input
                id="reg-veh"
                placeholder="e.g. MH12AB1234"
                value={registerForm.vehicleNumber}
                onChange={(e) => setRegisterForm((p) => ({ ...p, vehicleNumber: e.target.value.toUpperCase() }))}
                required
              />
            </FormField>

            <FormField id="reg-trail" label="Trailer Number (Optional)">
              <Input
                id="reg-trail"
                placeholder="e.g. T-9082"
                value={registerForm.trailerNumber}
                onChange={(e) => setRegisterForm((p) => ({ ...p, trailerNumber: e.target.value.toUpperCase() }))}
              />
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <FormField id="reg-driver" label="Driver Name" required>
              <Input
                id="reg-driver"
                placeholder="Full driver name"
                value={registerForm.driverName}
                onChange={(e) => setRegisterForm((p) => ({ ...p, driverName: e.target.value }))}
                required
              />
            </FormField>

            <FormField id="reg-phone" label="Driver Phone">
              <Input
                id="reg-phone"
                placeholder="+1 555-0199"
                value={registerForm.driverPhone}
                onChange={(e) => setRegisterForm((p) => ({ ...p, driverPhone: e.target.value }))}
              />
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <FormField id="reg-lic" label="Driver License #">
              <Input
                id="reg-lic"
                placeholder="License number"
                value={registerForm.driverLicenseNumber}
                onChange={(e) => setRegisterForm((p) => ({ ...p, driverLicenseNumber: e.target.value }))}
              />
            </FormField>

            <FormField id="reg-carrier" label="Carrier / Transport Company">
              <Input
                id="reg-carrier"
                placeholder="e.g. FastFreight Logistics"
                value={registerForm.carrierName}
                onChange={(e) => setRegisterForm((p) => ({ ...p, carrierName: e.target.value }))}
              />
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <FormField id="reg-slot" label="Initial Yard Slot (Optional)">
              <Input
                id="reg-slot"
                placeholder="e.g. SLOT-A1"
                value={registerForm.yardSlot}
                onChange={(e) => setRegisterForm((p) => ({ ...p, yardSlot: e.target.value.toUpperCase() }))}
              />
            </FormField>

            <FormField id="reg-purpose" label="Purpose Description">
              <Input
                id="reg-purpose"
                placeholder="PO delivery, order pickup, etc."
                value={registerForm.purposeDescription}
                onChange={(e) => setRegisterForm((p) => ({ ...p, purposeDescription: e.target.value }))}
              />
            </FormField>
          </div>

          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '16px' }}>
            <Checkbox
              id="auto-check-in-toggle"
              checked={registerForm.autoCheckIn}
              onChange={(e) => setRegisterForm((p) => ({ ...p, autoCheckIn: e.target.checked }))}
              label="Immediate Gate Entry (Check In Now)"
            />
            <p style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginLeft: '24px', marginTop: '4px' }}>
              If checked, marks vehicle as inside the yard immediately and starts dwell time tracking.
            </p>
          </div>

          {registerForm.autoCheckIn && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', background: 'var(--color-bg-secondary)', padding: '12px', borderRadius: '6px' }}>
              <FormField id="reg-seal-in" label="Security Seal # (Inbound)">
                <Input
                  id="reg-seal-in"
                  placeholder="e.g. SEAL-88219"
                  value={registerForm.securitySealIn}
                  onChange={(e) => setRegisterForm((p) => ({ ...p, securitySealIn: e.target.value }))}
                />
              </FormField>

              <FormField id="reg-odo-in" label="Odometer Reading (In)">
                <Input
                  id="reg-odo-in"
                  type="number"
                  placeholder="e.g. 45020"
                  value={registerForm.odometerIn}
                  onChange={(e) => setRegisterForm((p) => ({ ...p, odometerIn: e.target.value }))}
                />
              </FormField>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', paddingTop: '16px', borderTop: '1px solid var(--color-border)' }}>
            <Button variant="secondary" type="button" onClick={() => setIsRegisterOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={submittingAction}>
              {submittingAction ? 'Registering...' : registerForm.autoCheckIn ? 'Check In Vehicle' : 'Pre-register Vehicle'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* 2. Check-In Drawer */}
      <Drawer
        open={isCheckInOpen}
        onClose={() => setIsCheckInOpen(false)}
        title="Check-In Vehicle at Gate"
      >
        {actionPass && (
          <form onSubmit={handleCheckInSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ background: 'var(--color-bg-secondary)', padding: '12px', borderRadius: '6px', fontSize: '13px' }}>
              <div style={{ fontWeight: 700 }}>{actionPass.vehicleNumber} ({actionPass.vehicleType.toUpperCase()})</div>
              <div style={{ color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                Driver: {actionPass.driverName} {actionPass.driverPhone ? `(${actionPass.driverPhone})` : ''}
              </div>
              <div style={{ color: 'var(--color-text-secondary)' }}>Carrier: {actionPass.carrierName || 'Self'}</div>
            </div>

            <FormField id="ci-seal" label="Security Seal # (Inbound)">
              <Input
                id="ci-seal"
                placeholder="e.g. SEAL-9901"
                value={checkInForm.securitySealIn}
                onChange={(e) => setCheckInForm((p) => ({ ...p, securitySealIn: e.target.value }))}
              />
            </FormField>

            <FormField id="ci-odo" label="Odometer Reading (In)">
              <Input
                id="ci-odo"
                type="number"
                placeholder="e.g. 52140"
                value={checkInForm.odometerIn}
                onChange={(e) => setCheckInForm((p) => ({ ...p, odometerIn: e.target.value }))}
              />
            </FormField>

            <FormField id="ci-slot" label="Assigned Yard Staging Slot">
              <Input
                id="ci-slot"
                placeholder="e.g. SLOT-B4"
                value={checkInForm.yardSlot}
                onChange={(e) => setCheckInForm((p) => ({ ...p, yardSlot: e.target.value.toUpperCase() }))}
              />
            </FormField>

            <FormField id="ci-notes" label="Notes / Inspection Remarks">
              <Textarea
                id="ci-notes"
                placeholder="Gate guard observations, physical damage notes, etc."
                value={checkInForm.notes}
                onChange={(e) => setCheckInForm((p) => ({ ...p, notes: e.target.value }))}
                rows={3}
              />
            </FormField>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', paddingTop: '16px', borderTop: '1px solid var(--color-border)' }}>
              <Button variant="secondary" type="button" onClick={() => setIsCheckInOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={submittingAction}>
                {submittingAction ? 'Checking In...' : 'Confirm Check-In'}
              </Button>
            </div>
          </form>
        )}
      </Drawer>

      {/* 3. Assign Dock Drawer */}
      <Drawer
        open={isAssignDockOpen}
        onClose={() => setIsAssignDockOpen(false)}
        title="Assign Dock or Yard Slot"
      >
        {actionPass && (
          <form onSubmit={handleAssignDockSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ background: 'var(--color-bg-secondary)', padding: '12px', borderRadius: '6px', fontSize: '13px' }}>
              <div style={{ fontWeight: 700 }}>{actionPass.vehicleNumber} · Pass {actionPass.passNumber}</div>
              <div style={{ color: 'var(--color-text-secondary)', marginTop: '2px' }}>Current Status: {STATUS_LABELS[actionPass.status]}</div>
              <div style={{ color: 'var(--color-text-secondary)' }}>
                Current Location: {actionPass.dockLocationCode || actionPass.yardSlot || 'Unassigned'}
              </div>
            </div>

            <FormField id="asgn-dock" label="Select Dock Bay">
              <Select
                id="asgn-dock"
                value={assignDockForm.dockLocationId}
                onChange={(e) => setAssignDockForm((p) => ({ ...p, dockLocationId: e.target.value }))}
                options={[
                  { value: '', label: 'No Dock (Keep in Yard Staging Slot)' },
                  ...dockSlots
                    .filter(
                      (d) =>
                        d.occupancyStatus === 'available' ||
                        d.id === actionPass.dockLocationId,
                    )
                    .map((d) => ({
                      value: d.id,
                      label: `${d.locationCode} (${d.occupancyStatus.toUpperCase()})`,
                    })),
                ]}
              />
              <p style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                Only available dock locations configured for this warehouse are shown.
              </p>
            </FormField>

            <FormField id="asgn-slot" label="Yard Staging Slot">
              <Input
                id="asgn-slot"
                placeholder="e.g. YARD-BAY-03"
                value={assignDockForm.yardSlot}
                onChange={(e) => setAssignDockForm((p) => ({ ...p, yardSlot: e.target.value.toUpperCase() }))}
              />
            </FormField>

            <FormField id="asgn-notes" label="Movement / Marshalling Notes">
              <Textarea
                id="asgn-notes"
                placeholder="Instructions for yard jockey or driver..."
                value={assignDockForm.notes}
                onChange={(e) => setAssignDockForm((p) => ({ ...p, notes: e.target.value }))}
                rows={3}
              />
            </FormField>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', paddingTop: '16px', borderTop: '1px solid var(--color-border)' }}>
              <Button variant="secondary" type="button" onClick={() => setIsAssignDockOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={submittingAction}>
                {submittingAction ? 'Updating...' : 'Save Assignment'}
              </Button>
            </div>
          </form>
        )}
      </Drawer>

      {/* 4. Check-Out Drawer */}
      <Drawer
        open={isCheckOutOpen}
        onClose={() => setIsCheckOutOpen(false)}
        title="Check-Out Vehicle & Release Gate"
      >
        {actionPass && (
          <form onSubmit={handleCheckOutSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ background: 'var(--color-bg-secondary)', padding: '12px', borderRadius: '6px', fontSize: '13px' }}>
              <div style={{ fontWeight: 700 }}>{actionPass.vehicleNumber} ({actionPass.vehicleType.toUpperCase()})</div>
              <div style={{ color: 'var(--color-text-secondary)', marginTop: '2px' }}>Driver: {actionPass.driverName}</div>
              <div style={{ color: 'var(--color-text-secondary)' }}>
                Checked In: {formatDateTime(actionPass.checkedInAt)}
              </div>
              <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                <Clock size={14} style={{ color: 'var(--color-primary-600)' }} />
                <span>Total Dwell Time: {formatDwellTime(actionPass.dwellTimeMinutes)}</span>
              </div>
            </div>

            <FormField id="co-seal" label="Outbound Security Seal #">
              <Input
                id="co-seal"
                placeholder="e.g. SEAL-OUT-4412"
                value={checkOutForm.securitySealOut}
                onChange={(e) => setCheckOutForm((p) => ({ ...p, securitySealOut: e.target.value }))}
              />
            </FormField>

            <FormField id="co-odo" label="Odometer Reading (Out)">
              <Input
                id="co-odo"
                type="number"
                placeholder="e.g. 52195"
                value={checkOutForm.odometerOut}
                onChange={(e) => setCheckOutForm((p) => ({ ...p, odometerOut: e.target.value }))}
              />
            </FormField>

            <FormField id="co-notes" label="Departure Notes">
              <Textarea
                id="co-notes"
                placeholder="Exit inspection, signed gate pass ref, etc."
                value={checkOutForm.notes}
                onChange={(e) => setCheckOutForm((p) => ({ ...p, notes: e.target.value }))}
                rows={3}
              />
            </FormField>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', paddingTop: '16px', borderTop: '1px solid var(--color-border)' }}>
              <Button variant="secondary" type="button" onClick={() => setIsCheckOutOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={submittingAction}>
                {submittingAction ? 'Processing...' : 'Confirm Exit & Check Out'}
              </Button>
            </div>
          </form>
        )}
      </Drawer>

      {/* 5. Cancel Pass Drawer */}
      <Drawer
        open={isCancelOpen}
        onClose={() => setIsCancelOpen(false)}
        title="Cancel Gate Pass"
      >
        {actionPass && (
          <form onSubmit={handleCancelSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <Alert tone="warning" title="Warning">
              Cancelling a gate pass will invalidate entry and vacate any assigned dock locations.
            </Alert>

            <div style={{ background: 'var(--color-bg-secondary)', padding: '12px', borderRadius: '6px', fontSize: '13px' }}>
              <div style={{ fontWeight: 700 }}>{actionPass.vehicleNumber} · Pass {actionPass.passNumber}</div>
              <div style={{ color: 'var(--color-text-secondary)', marginTop: '2px' }}>Driver: {actionPass.driverName}</div>
            </div>

            <FormField id="can-reason" label="Cancellation Reason" required>
              <Textarea
                id="can-reason"
                placeholder="Why is this vehicle pass being cancelled? (e.g. appointment cancelled, wrong warehouse, refused entry)"
                value={cancelForm.cancelReason}
                onChange={(e) => setCancelForm({ cancelReason: e.target.value })}
                rows={3}
                required
              />
            </FormField>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', paddingTop: '16px', borderTop: '1px solid var(--color-border)' }}>
              <Button variant="secondary" type="button" onClick={() => setIsCancelOpen(false)}>
                Keep Pass
              </Button>
              <Button variant="danger" type="submit" disabled={submittingAction}>
                {submittingAction ? 'Cancelling...' : 'Confirm Cancel'}
              </Button>
            </div>
          </form>
        )}
      </Drawer>

      {/* 6. Gate Pass Detail & Movement Timeline Drawer */}
      <Drawer
        open={!!selectedPass}
        onClose={() => setSelectedPass(null)}
        title={`Gate Pass ${selectedPass?.passNumber || ''}`}
      >
        {selectedPass && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            {detailLoading && <LoadingState message="Updating details..." />}

            {/* Status & Key Metrics Banner */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '12px', padding: '16px', background: 'var(--color-bg-secondary)', borderRadius: '8px' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>STATUS</div>
                <div style={{ marginTop: '4px' }}>
                  <StatusBadge tone={STATUS_TONE[selectedPass.status]}>
                    {STATUS_LABELS[selectedPass.status]}
                  </StatusBadge>
                </div>
              </div>

              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>DIRECTION</div>
                <div style={{ fontSize: '13px', fontWeight: 600, marginTop: '4px' }}>
                  {DIRECTION_LABELS[selectedPass.direction]}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>DWELL TIME</div>
                <div style={{ fontSize: '13px', fontWeight: 600, marginTop: '4px', fontFamily: 'monospace', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Clock size={14} style={{ color: 'var(--color-primary-600)' }} />
                  {formatDwellTime(selectedPass.dwellTimeMinutes)}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>LOCATION</div>
                <div style={{ fontSize: '13px', fontWeight: 600, marginTop: '4px' }}>
                  {selectedPass.dockLocationCode ? (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--color-primary-600)' }}>
                      <MapPin size={14} /> {selectedPass.dockLocationCode}
                    </span>
                  ) : selectedPass.yardSlot ? (
                    `Slot: ${selectedPass.yardSlot}`
                  ) : (
                    '—'
                  )}
                </div>
              </div>
            </div>

            {/* Vehicle & Driver Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', fontSize: '13px' }}>
              <Card>
                <div style={{ padding: '12px', borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: '11px', color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                  Vehicle & Carrier Details
                </div>
                <CardBody className="p-3">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Vehicle Number:</span>
                    <span style={{ fontWeight: 600 }}>{selectedPass.vehicleNumber}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Vehicle Type:</span>
                    <span style={{ textTransform: 'uppercase' }}>{selectedPass.vehicleType}</span>
                  </div>
                  {selectedPass.trailerNumber && (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Trailer Number:</span>
                      <span>{selectedPass.trailerNumber}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Carrier:</span>
                    <span>{selectedPass.carrierName || 'Self / Own Fleet'}</span>
                  </div>
                  {selectedPass.purposeDescription && (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Purpose:</span>
                      <span style={{ textAlign: 'right' }}>{selectedPass.purposeDescription}</span>
                    </div>
                  )}
                  </div>
                </CardBody>
              </Card>

              <Card>
                <div style={{ padding: '12px', borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: '11px', color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                  Driver & Security Info
                </div>
                <CardBody className="p-3">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Driver Name:</span>
                    <span style={{ fontWeight: 600 }}>{selectedPass.driverName}</span>
                  </div>
                  {selectedPass.driverPhone && (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Driver Phone:</span>
                      <span>{selectedPass.driverPhone}</span>
                    </div>
                  )}
                  {selectedPass.driverLicenseNumber && (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Driver License:</span>
                      <span>{selectedPass.driverLicenseNumber}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Seal In / Out:</span>
                    <span style={{ fontFamily: 'monospace', fontSize: '12px' }}>
                      {selectedPass.securitySealIn || '—'} / {selectedPass.securitySealOut || '—'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Odometer In / Out:</span>
                    <span style={{ fontFamily: 'monospace', fontSize: '12px' }}>
                      {selectedPass.odometerIn ?? '—'} / {selectedPass.odometerOut ?? '—'}
                    </span>
                  </div>
                  </div>
                </CardBody>
              </Card>
            </div>

            {/* Timestamps */}
            <Card>
              <div style={{ padding: '12px', borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: '11px', color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                Gate Milestone Timestamps
              </div>
              <CardBody className="p-3">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px', fontSize: '12px' }}>
                <div>
                  <div style={{ color: 'var(--color-text-secondary)' }}>Pre-registered:</div>
                  <div style={{ fontWeight: 500 }}>{formatDateTime(selectedPass.registeredAt)}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--color-text-secondary)' }}>Checked In:</div>
                  <div style={{ fontWeight: 500 }}>{formatDateTime(selectedPass.checkedInAt)}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--color-text-secondary)' }}>Dock Assigned:</div>
                  <div style={{ fontWeight: 500 }}>{formatDateTime(selectedPass.dockAssignedAt)}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--color-text-secondary)' }}>Dock Arrived:</div>
                  <div style={{ fontWeight: 500 }}>{formatDateTime(selectedPass.dockArrivedAt)}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--color-text-secondary)' }}>Work Completed:</div>
                  <div style={{ fontWeight: 500 }}>{formatDateTime(selectedPass.workCompletedAt)}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--color-text-secondary)' }}>Checked Out:</div>
                  <div style={{ fontWeight: 500 }}>{formatDateTime(selectedPass.checkedOutAt)}</div>
                </div>
                </div>
              </CardBody>
            </Card>

            {/* Chronological Gate Movement Audit Timeline */}
            <div>
              <h3 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Shield size={16} style={{ color: 'var(--color-primary-600)' }} />
                Gate Movement History & Audit Trail
              </h3>

              {!selectedPass.movements || selectedPass.movements.length === 0 ? (
                <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>No recorded movement events.</p>
              ) : (
                <div style={{ borderLeft: '2px solid var(--color-primary-200)', paddingLeft: '16px', display: 'flex', flexDirection: 'column', gap: '16px', marginLeft: '8px' }}>
                  {selectedPass.movements.map((m) => (
                    <div key={m.id} style={{ position: 'relative' }}>
                      <div style={{ position: 'absolute', left: '-21px', top: '4px', width: '10px', height: '10px', borderRadius: '50%', background: 'var(--color-primary-600)' }} />
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
                        <span style={{ fontWeight: 700, textTransform: 'uppercase' }}>{m.eventType.replace('_', ' ')}</span>
                        <span style={{ color: 'var(--color-text-secondary)', fontFamily: 'monospace' }}>{formatDateTime(m.createdAt)}</span>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                        Transition: <span style={{ fontWeight: 500, color: 'var(--color-text-primary)' }}>{m.fromStatus} → {m.toStatus}</span>
                        {m.toYardSlot && ` · Yard: ${m.toYardSlot}`}
                      </div>
                      {m.notes && (
                        <div style={{ fontSize: '12px', color: 'var(--color-text-primary)', background: 'var(--color-bg-secondary)', padding: '6px 8px', borderRadius: '4px', marginTop: '4px' }}>
                          {m.notes}
                        </div>
                      )}
                      <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                        Actor: {m.actorRole || 'system'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Drawer Actions */}
            {(canExecute || canManage) && (
              <div style={{ paddingTop: '16px', borderTop: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                {selectedPass.status === 'registered' && (
                  <Button variant="primary" onClick={() => handleOpenCheckIn(selectedPass)}>
                    Check In Vehicle
                  </Button>
                )}
                {selectedPass.status === 'checked_in' && (
                  <Button variant="primary" onClick={() => handleOpenAssignDock(selectedPass)}>
                    Assign Dock
                  </Button>
                )}
                {selectedPass.status === 'dock_assigned' && (
                  <>
                    <Button variant="primary" onClick={() => handleDockArrived(selectedPass)}>
                      Mark Arrived at Dock
                    </Button>
                    <Button variant="secondary" onClick={() => handleOpenAssignDock(selectedPass)}>
                      Re-assign Dock
                    </Button>
                  </>
                )}
                {selectedPass.status === 'at_dock' && (
                  <>
                    <Button variant="primary" onClick={() => handleCompleteWork(selectedPass)}>
                      Complete Work
                    </Button>
                    <Button variant="secondary" onClick={() => handleOpenAssignDock(selectedPass)}>
                      Change Dock
                    </Button>
                  </>
                )}
                {['checked_in', 'dock_assigned', 'work_completed'].includes(selectedPass.status) && (
                  <Button variant="secondary" onClick={() => handleOpenCheckOut(selectedPass)}>
                    Check Out Vehicle
                  </Button>
                )}
                {!['checked_out', 'cancelled'].includes(selectedPass.status) && (
                  <Button variant="danger" onClick={() => handleOpenCancel(selectedPass)}>
                    Cancel Pass
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Drawer>
    </AppShell>
  );
}
