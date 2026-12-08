import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Coffee,
  LogOut,
  LogIn,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  LABOUR_EXECUTE_ROLES,
  LABOUR_MANAGE_ROLES,
  type AssignShiftWorkerInput,
  type ClockActionInput,
  type CreateShiftScheduleInput,
  type EmploymentType,
  type LabourActivity,
  type LabourActivityType,
  type LabourSummary,
  type LogLabourActivityInput,
  type ShiftAssignment,
  type ShiftAttendanceStatus,
  type ShiftSchedule,
  type ShiftScheduleStatus,
  type UpdateAttendanceInput,
  type UpsertWorkforceProfileInput,
  type WorkforceProfile,
  type WorkforceStatus,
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
  assignWorkerToShift,
  cancelShiftSchedule,
  completeShiftSchedule,
  createShiftSchedule,
  getLabourSummary,
  getShiftSchedule,
  listLabourActivities,
  listShiftSchedules,
  listWorkforce,
  logLabourActivity,
  recordClockAction,
  removeWorkerFromShift,
  startShiftSchedule,
  updateAttendance,
  upsertWorkforceProfile,
} from '../../services/labourClient.js';

type TabKey = 'schedules' | 'roster' | 'workforce' | 'activities';

function getScheduleStatusTone(status: ShiftScheduleStatus): StatusTone {
  switch (status) {
    case 'scheduled':
      return 'info';
    case 'in_progress':
      return 'warning';
    case 'completed':
      return 'success';
    case 'cancelled':
    default:
      return 'neutral';
  }
}

function getAttendanceStatusTone(status: ShiftAttendanceStatus): StatusTone {
  switch (status) {
    case 'checked_in':
      return 'success';
    case 'on_break':
      return 'warning';
    case 'checked_out':
      return 'neutral';
    case 'absent':
      return 'danger';
    case 'excused':
      return 'info';
    case 'scheduled':
    default:
      return 'neutral';
  }
}

function formatMinutes(mins?: number | null): string {
  if (mins === undefined || mins === null || mins <= 0) return '0h 0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

function formatIsoTime24h(iso?: string | null, timeZone?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }
}

function computePreviewShiftMeta(startTime: string, endTime: string): {
  valid: boolean;
  isOvernight: boolean;
  durationLabel: string;
} {
  const re = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!re.test(startTime) || !re.test(endTime) || startTime === endTime) {
    return { valid: false, isOvernight: false, durationLabel: '' };
  }
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  let diff = (eh! * 60 + em!) - (sh! * 60 + sm!);
  const isOvernight = diff < 0;
  if (isOvernight) diff += 1440;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return { valid: true, isOvernight, durationLabel: `${h}h ${m}m` };
}

export function LabourWorkspacePage() {
  const { user, hasAnyRole } = useAuth();
  const { pushToast } = useToast();

  const canManage = hasAnyRole(LABOUR_MANAGE_ROLES);
  const canExecute = hasAnyRole(LABOUR_EXECUTE_ROLES);

  // Filters & Selected Warehouse Scope
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<TabKey>('schedules');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Summary KPIs
  const [summary, setSummary] = useState<LabourSummary | null>(null);

  // Tab 1: Shift Schedules State
  const [schedules, setSchedules] = useState<ShiftSchedule[]>([]);
  const [schedulesPage, setSchedulesPage] = useState(1);
  const [schedulesTotal, setSchedulesTotal] = useState(0);
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState<string>('');
  const [schedulesLoading, setSchedulesLoading] = useState(false);

  // Selected Shift for Roster Tab
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [selectedShift, setSelectedShift] = useState<ShiftSchedule | null>(null);
  const [rosterLoading, setRosterLoading] = useState(false);

  // Tab 3: Workforce Directory State
  const [workforce, setWorkforce] = useState<WorkforceProfile[]>([]);
  const [workforcePage, setWorkforcePage] = useState(1);
  const [workforceTotal, setWorkforceTotal] = useState(0);
  const [workforceSearch, setWorkforceSearch] = useState('');
  const [workforceStatusFilter, setWorkforceStatusFilter] = useState<string>('');
  const [workforceLoading, setWorkforceLoading] = useState(false);

  // Tab 4: Activities State
  const [activities, setActivities] = useState<LabourActivity[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);

  // Drawers & Action State
  const [isCreateShiftOpen, setIsCreateShiftOpen] = useState(false);
  const [isAssignWorkerOpen, setIsAssignWorkerOpen] = useState(false);
  const [isClockActionOpen, setIsClockActionOpen] = useState(false);
  const [selectedAssignmentForClock, setSelectedAssignmentForClock] = useState<ShiftAssignment | null>(null);
  const [clockActionType, setClockActionType] = useState<'clock_in' | 'start_break' | 'end_break' | 'clock_out'>('clock_in');
  const [clockNotes, setClockNotes] = useState('');

  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [profileToEdit, setProfileToEdit] = useState<WorkforceProfile | null>(null);

  const [isLogActivityOpen, setIsLogActivityOpen] = useState(false);

  // Form State: Create Shift Schedule
  const [shiftName, setShiftName] = useState('');
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('06:00');
  const [endTime, setEndTime] = useState('14:30');
  const [targetHeadcount, setTargetHeadcount] = useState(5);
  const [shiftNotes, setShiftNotes] = useState('');

  // Form State: Assign Worker
  const [assignUserId, setAssignUserId] = useState('');
  const [assignRole, setAssignRole] = useState('picking_operator');
  const [assignZoneId, setAssignZoneId] = useState('');

  // Form State: Edit Profile
  const [editBadgeNumber, setEditBadgeNumber] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPrimaryRole, setEditPrimaryRole] = useState('');
  const [editSkillsStr, setEditSkillsStr] = useState('');
  const [editEmploymentType, setEditEmploymentType] = useState<EmploymentType>('full_time');
  const [editStatus, setEditStatus] = useState<WorkforceStatus>('active');
  const [editHourlyRate, setEditHourlyRate] = useState<number | undefined>(undefined);
  const [editEmergencyName, setEditEmergencyName] = useState('');
  const [editEmergencyPhone, setEditEmergencyPhone] = useState('');
  const [editProfileNotes, setEditProfileNotes] = useState('');

  // Form State: Log Activity
  const [actType, setActType] = useState<LabourActivityType>('picking');
  const [actRefType, setActRefType] = useState('pick_list');
  const [actRefId, setActRefId] = useState('');
  const [actUnits, setActUnits] = useState(1);
  const [actDuration, setActDuration] = useState(30);
  const [actNotes, setActNotes] = useState('');

  // Load KPI Summary
  const loadSummary = useCallback(async () => {
    try {
      const res = await getLabourSummary(selectedWarehouseId || undefined);
      setSummary(res);
    } catch {
      // Non-critical KPI load failure
    }
  }, [selectedWarehouseId]);

  // Load Shift Schedules
  const loadSchedules = useCallback(async () => {
    setSchedulesLoading(true);
    setErrorBanner(null);
    try {
      const res = await listShiftSchedules({
        warehouseId: selectedWarehouseId || undefined,
        status: (scheduleStatusFilter as ShiftScheduleStatus) || undefined,
        page: schedulesPage,
        pageSize: 25,
      });
      setSchedules(res.items);
      setSchedulesTotal(res.pagination.totalItems);

      // Auto-select first schedule for roster tab if none selected
      if (!selectedShiftId && res.items.length > 0) {
        setSelectedShiftId(res.items[0]!.id);
      }
    } catch (err) {
      setErrorBanner(err instanceof ApiClientError ? err.message : 'Failed to load shift schedules.');
    } finally {
      setSchedulesLoading(false);
    }
  }, [selectedWarehouseId, scheduleStatusFilter, schedulesPage, selectedShiftId]);

  // Load Selected Shift Roster
  const loadSelectedShiftRoster = useCallback(async (id: string) => {
    if (!id) {
      setSelectedShift(null);
      return;
    }
    setRosterLoading(true);
    try {
      const res = await getShiftSchedule(id);
      setSelectedShift(res);
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof ApiClientError ? err.message : 'Failed to load shift roster.',
        tone: 'danger',
      });
    } finally {
      setRosterLoading(false);
    }
  }, [pushToast]);

  // Load Workforce Directory
  const loadWorkforce = useCallback(async () => {
    setWorkforceLoading(true);
    try {
      const res = await listWorkforce({
        warehouseId: selectedWarehouseId || undefined,
        search: workforceSearch.trim() || undefined,
        status: (workforceStatusFilter as WorkforceStatus) || undefined,
        page: workforcePage,
        pageSize: 25,
      });
      setWorkforce(res.items);
      setWorkforceTotal(res.pagination.totalItems);
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof ApiClientError ? err.message : 'Failed to load workforce directory.',
        tone: 'danger',
      });
    } finally {
      setWorkforceLoading(false);
    }
  }, [selectedWarehouseId, workforceSearch, workforceStatusFilter, workforcePage, pushToast]);

  // Load Labour Activities
  const loadActivities = useCallback(async () => {
    if (!selectedWarehouseId) {
      setActivities([]);
      return;
    }
    setActivitiesLoading(true);
    try {
      const res = await listLabourActivities(selectedWarehouseId);
      setActivities(res.items);
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof ApiClientError ? err.message : 'Failed to load labour activities.',
        tone: 'danger',
      });
    } finally {
      setActivitiesLoading(false);
    }
  }, [selectedWarehouseId, pushToast]);

  // Initial and reactive effects
  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  useEffect(() => {
    if (activeTab === 'roster' && selectedShiftId) {
      void loadSelectedShiftRoster(selectedShiftId);
    } else if (activeTab === 'workforce') {
      void loadWorkforce();
    } else if (activeTab === 'activities') {
      void loadActivities();
    }
  }, [activeTab, selectedShiftId, loadSelectedShiftRoster, loadWorkforce, loadActivities]);

  // Handlers for Shifts
  const handleCreateShift = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedWarehouseId) {
      pushToast({ title: 'Validation', description: 'Please select a warehouse first.', tone: 'warning' });
      return;
    }
    if (!shiftName.trim()) {
      pushToast({ title: 'Validation', description: 'Shift Name is required.', tone: 'warning' });
      return;
    }
    const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!timeRegex.test(startTime) || !timeRegex.test(endTime)) {
      pushToast({ title: 'Validation', description: 'Start and end times must be 24-hour HH:MM.', tone: 'warning' });
      return;
    }
    if (startTime === endTime) {
      pushToast({ title: 'Validation', description: 'Start time and end time cannot be identical.', tone: 'warning' });
      return;
    }
    try {
      const input: CreateShiftScheduleInput = {
        warehouseId: selectedWarehouseId,
        shiftName: shiftName.trim(),
        scheduleDate,
        startTime,
        endTime,
        targetHeadcount: Number(targetHeadcount) || 1,
        notes: shiftNotes.trim() || undefined,
      };
      await createShiftSchedule(input);
      pushToast({ title: 'Success', description: 'Shift schedule created.', tone: 'success' });
      setIsCreateShiftOpen(false);
      setShiftName('');
      void loadSchedules();
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Creation Failed',
        description: err instanceof ApiClientError ? err.message : 'Failed to create shift.',
        tone: 'danger',
      });
    }
  };

  const handleStartShift = async (id: string) => {
    try {
      await startShiftSchedule(id);
      pushToast({ title: 'Shift Started', description: 'Shift is now in progress.', tone: 'success' });
      void loadSchedules();
      void loadSummary();
      if (selectedShiftId === id) void loadSelectedShiftRoster(id);
    } catch (err) {
      pushToast({
        title: 'Action Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not start shift.',
        tone: 'danger',
      });
    }
  };

  const handleCompleteShift = async (id: string) => {
    try {
      await completeShiftSchedule(id);
      pushToast({ title: 'Shift Completed', description: 'Shift has been finalized.', tone: 'success' });
      void loadSchedules();
      void loadSummary();
      if (selectedShiftId === id) void loadSelectedShiftRoster(id);
    } catch (err) {
      pushToast({
        title: 'Action Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not complete shift.',
        tone: 'danger',
      });
    }
  };

  const handleCancelShift = async (id: string) => {
    if (!window.confirm('Are you sure you want to cancel this shift?')) return;
    try {
      await cancelShiftSchedule(id);
      pushToast({ title: 'Shift Cancelled', description: 'Shift has been cancelled.', tone: 'info' });
      void loadSchedules();
      void loadSummary();
      if (selectedShiftId === id) void loadSelectedShiftRoster(id);
    } catch (err) {
      pushToast({
        title: 'Action Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not cancel shift.',
        tone: 'danger',
      });
    }
  };

  // Handlers for Roster
  const handleAssignWorker = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedShiftId || !assignUserId) {
      pushToast({ title: 'Validation', description: 'Select a worker to assign.', tone: 'warning' });
      return;
    }
    try {
      const input: AssignShiftWorkerInput = {
        userId: assignUserId,
        assignedRole: assignRole.trim(),
        assignedZoneId: assignZoneId.trim() || undefined,
      };
      await assignWorkerToShift(selectedShiftId, input);
      pushToast({ title: 'Worker Assigned', description: 'Worker added to shift roster.', tone: 'success' });
      setIsAssignWorkerOpen(false);
      setAssignUserId('');
      void loadSelectedShiftRoster(selectedShiftId);
      void loadSchedules();
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Assignment Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not assign worker.',
        tone: 'danger',
      });
    }
  };

  const handleRemoveWorker = async (userId: string) => {
    if (!selectedShiftId) return;
    if (!window.confirm('Remove this worker from the shift roster?')) return;
    try {
      await removeWorkerFromShift(selectedShiftId, userId);
      pushToast({ title: 'Worker Removed', description: 'Worker removed from roster.', tone: 'info' });
      void loadSelectedShiftRoster(selectedShiftId);
      void loadSchedules();
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Action Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not remove worker.',
        tone: 'danger',
      });
    }
  };

  const openClockModal = (assignment: ShiftAssignment, action: 'clock_in' | 'start_break' | 'end_break' | 'clock_out') => {
    setSelectedAssignmentForClock(assignment);
    setClockActionType(action);
    setClockNotes('');
    setIsClockActionOpen(true);
  };

  const handleExecuteClockAction = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedAssignmentForClock) return;
    try {
      const input: ClockActionInput = {
        action: clockActionType,
        notes: clockNotes.trim() || undefined,
        handoverNotes: clockActionType === 'clock_out' ? clockNotes.trim() || undefined : undefined,
      };
      await recordClockAction(selectedAssignmentForClock.id, input);
      pushToast({ title: 'Attendance Updated', description: 'Clock action recorded successfully.', tone: 'success' });
      setIsClockActionOpen(false);
      if (selectedShiftId) void loadSelectedShiftRoster(selectedShiftId);
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Clock Action Failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to record clock action.',
        tone: 'danger',
      });
    }
  };

  const handleAttendanceOverride = async (assignmentId: string, status: ShiftAttendanceStatus) => {
    const reason = window.prompt(`Enter reason or notes for marking status as ${status}:`);
    if (reason === null) return;
    try {
      const input: UpdateAttendanceInput = {
        status,
        handoverNotes: reason.trim() || undefined,
      };
      await updateAttendance(assignmentId, input);
      pushToast({ title: 'Attendance Overridden', description: `Marked as ${status}.`, tone: 'success' });
      if (selectedShiftId) void loadSelectedShiftRoster(selectedShiftId);
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Override Failed',
        description: err instanceof ApiClientError ? err.message : 'Could not update attendance.',
        tone: 'danger',
      });
    }
  };

  // Handlers for Workforce Profile
  const openEditProfile = (profile: WorkforceProfile) => {
    setProfileToEdit(profile);
    setEditBadgeNumber(profile.badgeNumber || '');
    setEditPhone(profile.phoneNumber || '');
    setEditPrimaryRole(profile.primaryRole || 'operator');
    setEditSkillsStr(profile.skills ? profile.skills.join(', ') : '');
    setEditEmploymentType(profile.employmentType || 'full_time');
    setEditStatus(profile.status || 'active');
    setEditHourlyRate(profile.hourlyRate ?? undefined);
    setEditEmergencyName(profile.emergencyContactName || '');
    setEditEmergencyPhone(profile.emergencyContactPhone || '');
    setEditProfileNotes(profile.notes || '');
    setIsEditProfileOpen(true);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!profileToEdit) return;
    try {
      const skills = editSkillsStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const input: UpsertWorkforceProfileInput = {
        badgeNumber: editBadgeNumber.trim() || undefined,
        phoneNumber: editPhone.trim() || undefined,
        primaryRole: editPrimaryRole.trim() || 'operator',
        skills,
        employmentType: editEmploymentType,
        status: editStatus,
        hourlyRate: editHourlyRate ? Number(editHourlyRate) : undefined,
        emergencyContactName: editEmergencyName.trim() || undefined,
        emergencyContactPhone: editEmergencyPhone.trim() || undefined,
        notes: editProfileNotes.trim() || undefined,
      };

      await upsertWorkforceProfile(profileToEdit.userId, input);
      pushToast({ title: 'Profile Saved', description: 'Workforce profile updated.', tone: 'success' });
      setIsEditProfileOpen(false);
      void loadWorkforce();
    } catch (err) {
      pushToast({
        title: 'Save Failed',
        description: err instanceof ApiClientError ? err.message : 'Failed to update profile.',
        tone: 'danger',
      });
    }
  };

  // Handlers for Logging Activity
  const handleLogActivity = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedWarehouseId) {
      pushToast({ title: 'Validation', description: 'Select warehouse first.', tone: 'warning' });
      return;
    }
    try {
      const input: LogLabourActivityInput = {
        warehouseId: selectedWarehouseId,
        shiftAssignmentId: selectedShift?.assignments?.find((a) => a.userId === user?.id)?.id || undefined,
        activityType: actType,
        referenceEntityType: actRefType.trim() || undefined,
        referenceEntityId: actRefId.trim() || undefined,
        unitsProcessed: Number(actUnits) || 0,
        durationMinutes: Number(actDuration) || undefined,
        notes: actNotes.trim() || undefined,
      };
      await logLabourActivity(input);
      pushToast({ title: 'Activity Logged', description: 'Productivity record saved.', tone: 'success' });
      setIsLogActivityOpen(false);
      setActRefId('');
      setActNotes('');
      void loadActivities();
      void loadSummary();
    } catch (err) {
      pushToast({
        title: 'Logging Failed',
        description: err instanceof ApiClientError ? err.message : 'Failed to record activity.',
        tone: 'danger',
      });
    }
  };

  // Schedules Table Columns
  const scheduleColumns: ColumnDef<ShiftSchedule>[] = [
    {
      key: 'shiftName',
      header: 'Shift Name',
      render: (row) => (
        <div>
          <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{row.shiftName}</span>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            {row.warehouseCode ? `Warehouse ${row.warehouseCode}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'scheduleDate',
      header: 'Date',
      render: (row) => (
        <div>
          <span>{row.scheduleDate}</span>
          {row.scheduleDay && (
            <span style={{ marginLeft: '6px', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
              {row.scheduleDay}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'hours',
      header: 'Time Window (24h)',
      render: (row) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}>
              {row.startTime} – {row.endTime}
            </span>
            {row.isOvernight && <StatusBadge tone="info">Overnight (+1d)</StatusBadge>}
          </div>
          {(row.durationMinutes || row.timezone) && (
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
              {row.durationMinutes ? formatMinutes(row.durationMinutes) : ''}
              {row.durationMinutes && row.timezone ? ' · ' : ''}
              {row.timezone || ''}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'supervisor',
      header: 'Supervisor',
      render: (row) => row.supervisorName || '—',
    },
    {
      key: 'headcount',
      header: 'Headcount',
      render: (row) => (
        <span>
          <strong>{row.actualHeadcount}</strong> / {row.targetHeadcount}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={getScheduleStatusTone(row.status)}>
          {row.status.replace('_', ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setSelectedShiftId(row.id);
              setActiveTab('roster');
            }}
          >
            Roster ({row.actualHeadcount})
          </Button>
          {canManage && row.status === 'scheduled' && (
            <Button size="sm" variant="primary" onClick={() => handleStartShift(row.id)}>
              Start
            </Button>
          )}
          {canManage && row.status === 'in_progress' && (
            <Button size="sm" variant="primary" onClick={() => handleCompleteShift(row.id)}>
              Complete
            </Button>
          )}
          {canManage && (row.status === 'scheduled' || row.status === 'in_progress') && (
            <Button size="sm" variant="ghost" onClick={() => handleCancelShift(row.id)}>
              Cancel
            </Button>
          )}
        </div>
      ),
    },
  ];

  // Roster Table Columns
  const rosterColumns: ColumnDef<ShiftAssignment>[] = [
    {
      key: 'worker',
      header: 'Worker Name',
      render: (row) => (
        <div>
          <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{row.workerName || '—'}</span>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            {row.workerEmail || row.userId.slice(0, 8)}
          </div>
        </div>
      ),
    },
    {
      key: 'assignedRole',
      header: 'Assigned Role',
      render: (row) => <span style={{ textTransform: 'capitalize' }}>{row.assignedRole.replace('_', ' ')}</span>,
    },
    {
      key: 'assignedZone',
      header: 'Zone',
      render: (row) => row.assignedZoneCode || 'Global / Unassigned',
    },
    {
      key: 'attendanceStatus',
      header: 'Attendance',
      render: (row) => (
        <StatusBadge tone={getAttendanceStatusTone(row.attendanceStatus)}>
          {row.attendanceStatus.replace('_', ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'timeStats',
      header: 'Clock In / Out',
      render: (row) => (
        <div style={{ fontSize: 'var(--text-xs)', fontFamily: 'var(--font-mono)' }}>
          <div>In: {formatIsoTime24h(row.clockInAt, selectedShift?.timezone)}</div>
          <div>Out: {formatIsoTime24h(row.clockOutAt, selectedShift?.timezone)}</div>
        </div>
      ),
    },
    {
      key: 'worked',
      header: 'Worked Time',
      render: (row) => formatMinutes(row.workedMinutes),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => {
        const isSelf = user?.id === row.userId;
        const allowClock = canManage || (canExecute && isSelf);

        return (
          <div style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap', alignItems: 'center' }}>
            {allowClock && row.attendanceStatus === 'scheduled' && (
              <Button size="sm" variant="secondary" onClick={() => openClockModal(row, 'clock_in')}>
                <LogIn size={13} style={{ marginRight: 4 }} /> Clock In
              </Button>
            )}
            {allowClock && row.attendanceStatus === 'checked_in' && (
              <>
                <Button size="sm" variant="secondary" onClick={() => openClockModal(row, 'start_break')}>
                  <Coffee size={13} style={{ marginRight: 4 }} /> Break
                </Button>
                <Button size="sm" variant="primary" onClick={() => openClockModal(row, 'clock_out')}>
                  <LogOut size={13} style={{ marginRight: 4 }} /> Clock Out
                </Button>
              </>
            )}
            {allowClock && row.attendanceStatus === 'on_break' && (
              <Button size="sm" variant="secondary" onClick={() => openClockModal(row, 'end_break')}>
                End Break
              </Button>
            )}
            {canManage && (
              <>
                {row.attendanceStatus === 'scheduled' && (
                  <Button size="sm" variant="ghost" onClick={() => handleAttendanceOverride(row.id, 'absent')}>
                    Mark Absent
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  style={{ color: 'var(--color-danger-600, #dc2626)' }}
                  onClick={() => handleRemoveWorker(row.userId)}
                >
                  <UserMinus size={13} />
                </Button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  // Workforce Directory Columns
  const workforceColumns: ColumnDef<WorkforceProfile>[] = [
    {
      key: 'badge',
      header: 'Badge #',
      render: (row) => (
        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
          {row.badgeNumber || '—'}
        </span>
      ),
    },
    {
      key: 'fullName',
      header: 'Worker Name & Email',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{row.fullName}</div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>{row.email}</div>
        </div>
      ),
    },
    {
      key: 'primaryRole',
      header: 'Primary Role',
      render: (row) => <span style={{ textTransform: 'capitalize' }}>{row.primaryRole.replace('_', ' ')}</span>,
    },
    {
      key: 'skills',
      header: 'Skills & Certifications',
      render: (row) => (
        <div style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
          {row.skills && row.skills.length > 0 ? (
            row.skills.map((s) => (
              <StatusBadge key={s} tone="neutral">
                {s.replace('_', ' ')}
              </StatusBadge>
            ))
          ) : (
            <span style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)' }}>None</span>
          )}
        </div>
      ),
    },
    {
      key: 'employment',
      header: 'Employment Type',
      render: (row) => <span style={{ textTransform: 'capitalize' }}>{row.employmentType.replace('_', ' ')}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={row.status === 'active' ? 'success' : 'neutral'}>
          {row.status}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        canManage ? (
          <Button size="sm" variant="secondary" onClick={() => openEditProfile(row)}>
            Edit Profile
          </Button>
        ) : null
      ),
    },
  ];

  // Labour Activities Columns
  const activityColumns: ColumnDef<LabourActivity>[] = [
    {
      key: 'startedAt',
      header: 'Timestamp',
      render: (row) => new Date(row.startedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }),
    },
    {
      key: 'worker',
      header: 'Worker',
      render: (row) => row.workerName || row.userId.slice(0, 8),
    },
    {
      key: 'activityType',
      header: 'Activity',
      render: (row) => (
        <StatusBadge tone="info">
          {row.activityType.toUpperCase()}
        </StatusBadge>
      ),
    },
    {
      key: 'reference',
      header: 'Reference Entity',
      render: (row) => (
        <div>
          <span style={{ fontWeight: 500 }}>{row.referenceEntityType || '—'}</span>
          {row.referenceEntityId && (
            <div style={{ fontSize: 'var(--text-xs)', fontFamily: 'var(--font-mono)', color: 'var(--color-text-secondary)' }}>
              {row.referenceEntityId.slice(0, 13)}...
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'units',
      header: 'Units Processed',
      render: (row) => row.unitsProcessed,
    },
    {
      key: 'duration',
      header: 'Duration',
      render: (row) => (row.durationMinutes ? `${row.durationMinutes} mins` : '—'),
    },
    {
      key: 'notes',
      header: 'Notes',
      render: (row) => row.notes || '—',
    },
  ];

  return (
    <AppShell
      title="Labour & Shift Management"
      subtitle="Shift scheduling, worker rosters, live attendance, and warehouse productivity tracking."
      workspaceContext="Inbound & Inventory"
      breadcrumbs={[{ label: 'Labour & Shift Management' }]}
      headerActions={
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          {canExecute && (
            <Button size="sm" variant="secondary" onClick={() => setIsLogActivityOpen(true)}>
              <Briefcase size={14} style={{ marginRight: 6 }} /> Log Activity
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="primary" onClick={() => setIsCreateShiftOpen(true)}>
              <Plus size={14} style={{ marginRight: 6 }} /> Schedule Shift
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void loadSummary();
              if (activeTab === 'schedules') void loadSchedules();
              else if (activeTab === 'roster' && selectedShiftId) void loadSelectedShiftRoster(selectedShiftId);
              else if (activeTab === 'workforce') void loadWorkforce();
              else if (activeTab === 'activities') void loadActivities();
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

        {/* Warehouse Scope Filter */}
        <Card>
          <CardBody>
            <div style={{ display: 'flex', gap: 'var(--space-4)', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ minWidth: 320, flex: 1 }}>
                <WarehouseLookup
                  id="labour-wh-lookup"
                  ariaLabel="Filter by warehouse"
                  value={selectedWarehouseId}
                  onChange={(val) => {
                    setSelectedWarehouseId(val);
                    setSelectedShiftId('');
                    setSelectedShift(null);
                  }}
                  emptyOptionLabel="All Authorized Warehouses"
                />
              </div>
            </div>
          </CardBody>
        </Card>

        {/* Operational KPI Summary */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: 'var(--space-3)',
          }}
        >
          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Users size={18} style={{ color: 'var(--color-primary-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  SCHEDULED TODAY
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)' }}>
                {summary ? summary.totalScheduledWorkers : 0}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <UserCheck size={18} style={{ color: 'var(--color-success-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  ACTIVE CLOCKED IN
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)', color: 'var(--color-success-600)' }}>
                {summary ? summary.activeClockedIn : 0}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Coffee size={18} style={{ color: 'var(--color-warning-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  ON BREAK
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)', color: 'var(--color-warning-600)' }}>
                {summary ? summary.onBreak : 0}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <CheckCircle2 size={18} style={{ color: 'var(--color-info-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  SHIFTS COMPLETED
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)' }}>
                {summary ? summary.completedShiftsToday : 0}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Clock size={18} style={{ color: 'var(--color-primary-600)' }} />
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  HOURS LOGGED TODAY
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, marginTop: 'var(--space-2)' }}>
                {summary ? `${summary.totalHoursLoggedToday}h` : '0h'}
              </div>
            </CardBody>
          </Card>
        </div>

        {/* Tab Navigation */}
        <Card>
          <CardBody>
            <Tabs
              activeId={activeTab}
              onChange={(id) => setActiveTab(id as TabKey)}
              items={[
                { id: 'schedules', label: 'Shift Schedules' },
                { id: 'roster', label: `Shift Roster ${selectedShift ? `(${selectedShift.actualHeadcount})` : ''}` },
                { id: 'workforce', label: 'Workforce Directory' },
                { id: 'activities', label: 'Activity Logs' },
              ]}
            />
          </CardBody>
        </Card>

        {/* Tab 1: Shift Schedules */}
        {activeTab === 'schedules' && (
          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center' }}>
                  <FormField id="schedule-status-filter" label="Filter Status">
                    <Select
                      id="schedule-status-filter"
                      value={scheduleStatusFilter}
                      onChange={(e) => {
                        setScheduleStatusFilter(e.target.value);
                        setSchedulesPage(1);
                      }}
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
              </div>

              {schedulesLoading ? (
                <LoadingState message="Loading shift schedules..." />
              ) : schedules.length === 0 ? (
                <EmptyState
                  title="No Shift Schedules Found"
                  description="Schedule a shift for this warehouse to assign workers and track attendance."
                  {...(canManage
                    ? {
                        actionLabel: 'Schedule First Shift',
                        onAction: () => setIsCreateShiftOpen(true),
                      }
                    : {})}
                />
              ) : (
                <>
                  <DataTable
                    columns={scheduleColumns}
                    rows={schedules}
                    getRowKey={(row) => row.id}
                  />
                  <div style={{ marginTop: 'var(--space-3)', display: 'flex', justifyContent: 'flex-end' }}>
                    <Pagination
                      page={schedulesPage}
                      totalPages={Math.max(1, Math.ceil(schedulesTotal / 25))}
                      totalItems={schedulesTotal}
                      onPageChange={setSchedulesPage}
                    />
                  </div>
                </>
              )}
            </CardBody>
          </Card>
        )}

        {/* Tab 2: Roster & Live Attendance */}
        {activeTab === 'roster' && (
          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <FormField id="shift-selector" label="Select Shift">
                    <Select
                      id="shift-selector"
                      value={selectedShiftId}
                      onChange={(e) => setSelectedShiftId(e.target.value)}
                      options={schedules.map((s) => ({
                        label: `${s.shiftName} (${s.scheduleDate} ${s.startTime}-${s.endTime}) - ${s.status}`,
                        value: s.id,
                      }))}
                    />
                  </FormField>

                  {selectedShift && (
                    <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', paddingBottom: 'var(--space-1)' }}>
                      <StatusBadge tone={getScheduleStatusTone(selectedShift.status)}>
                        {selectedShift.status.replace('_', ' ')}
                      </StatusBadge>
                      <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                        Assigned: <strong>{selectedShift.actualHeadcount}</strong> / {selectedShift.targetHeadcount}
                      </span>
                    </div>
                  )}
                </div>

                {canManage && selectedShift && selectedShift.status !== 'completed' && selectedShift.status !== 'cancelled' && (
                  <Button size="sm" variant="primary" onClick={() => setIsAssignWorkerOpen(true)}>
                    <UserPlus size={14} style={{ marginRight: 6 }} /> Assign Worker
                  </Button>
                )}
              </div>

              {rosterLoading ? (
                <LoadingState message="Loading shift roster..." />
              ) : !selectedShift ? (
                <EmptyState
                  title="No Shift Selected"
                  description="Choose a shift schedule to view assigned workers and record attendance."
                />
              ) : !selectedShift.assignments || selectedShift.assignments.length === 0 ? (
                <EmptyState
                  title="No Workers Assigned Yet"
                  description="Assign workers to this shift to enable clock-in and task tracking."
                  {...(canManage
                    ? {
                        actionLabel: 'Assign Worker',
                        onAction: () => setIsAssignWorkerOpen(true),
                      }
                    : {})}
                />
              ) : (
                <DataTable
                  columns={rosterColumns}
                  rows={selectedShift.assignments}
                  getRowKey={(row) => row.id}
                />
              )}
            </CardBody>
          </Card>
        )}

        {/* Tab 3: Workforce Directory */}
        {activeTab === 'workforce' && (
          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <FormField id="workforce-search" label="Search Workers">
                    <Input
                      id="workforce-search"
                      placeholder="Search by name, email, badge..."
                      value={workforceSearch}
                      onChange={(e) => setWorkforceSearch(e.target.value)}
                      leftIcon={<Search size={14} />}
                    />
                  </FormField>
                  <FormField id="workforce-status" label="Status">
                    <Select
                      id="workforce-status"
                      value={workforceStatusFilter}
                      onChange={(e) => {
                        setWorkforceStatusFilter(e.target.value);
                        setWorkforcePage(1);
                      }}
                      options={[
                        { label: 'All Statuses', value: '' },
                        { label: 'Active', value: 'active' },
                        { label: 'On Leave', value: 'on_leave' },
                        { label: 'Suspended', value: 'suspended' },
                        { label: 'Terminated', value: 'terminated' },
                      ]}
                    />
                  </FormField>
                  <Button size="sm" variant="secondary" onClick={() => void loadWorkforce()}>
                    Search
                  </Button>
                </div>
              </div>

              {workforceLoading ? (
                <LoadingState message="Loading workforce directory..." />
              ) : workforce.length === 0 ? (
                <EmptyState
                  title="No Workers Found"
                  description="No worker records match your search criteria."
                />
              ) : (
                <>
                  <DataTable
                    columns={workforceColumns}
                    rows={workforce}
                    getRowKey={(row) => row.userId}
                  />
                  <div style={{ marginTop: 'var(--space-3)', display: 'flex', justifyContent: 'flex-end' }}>
                    <Pagination
                      page={workforcePage}
                      totalPages={Math.max(1, Math.ceil(workforceTotal / 25))}
                      totalItems={workforceTotal}
                      onPageChange={setWorkforcePage}
                    />
                  </div>
                </>
              )}
            </CardBody>
          </Card>
        )}

        {/* Tab 4: Labour Activities */}
        {activeTab === 'activities' && (
          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
                <h3 style={{ fontSize: 'var(--text-md)', fontWeight: 600 }}>Recent Productivity Records</h3>
                {canExecute && (
                  <Button size="sm" variant="secondary" onClick={() => setIsLogActivityOpen(true)}>
                    <Briefcase size={14} style={{ marginRight: 6 }} /> Log Activity
                  </Button>
                )}
              </div>

              {activitiesLoading ? (
                <LoadingState message="Loading activity records..." />
              ) : activities.length === 0 ? (
                <EmptyState
                  title="No Productivity Records"
                  description="Activity records logged by operators during shifts will appear here."
                />
              ) : (
                <DataTable
                  columns={activityColumns}
                  rows={activities}
                  getRowKey={(row) => row.id}
                />
              )}
            </CardBody>
          </Card>
        )}
      </div>

      {/* Drawer: Create Shift Schedule */}
      <Drawer
        open={isCreateShiftOpen}
        onClose={() => setIsCreateShiftOpen(false)}
        title="Schedule Warehouse Shift"
      >
        <form onSubmit={handleCreateShift} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField id="shift-name" label="Shift Name" required>
            <Input
              id="shift-name"
              placeholder="e.g. Morning, Evening, Night, General Shift"
              value={shiftName}
              onChange={(e) => setShiftName(e.target.value)}
              required
            />
          </FormField>

          <FormField id="shift-date" label="Schedule Date" required>
            <Input
              id="shift-date"
              type="date"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              required
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField id="shift-start" label="Start Time (24h HH:MM)" required>
              <Input
                id="shift-start"
                type="text"
                placeholder="06:00"
                pattern="^([01]\d|2[0-3]):[0-5]\d$"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
              />
            </FormField>
            <FormField id="shift-end" label="End Time (24h HH:MM)" required>
              <Input
                id="shift-end"
                type="text"
                placeholder="14:30"
                pattern="^([01]\d|2[0-3]):[0-5]\d$"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
              />
            </FormField>
          </div>
          {(() => {
            const preview = computePreviewShiftMeta(startTime, endTime);
            if (!preview.valid) return null;
            return (
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                <span>Duration: <strong>{preview.durationLabel}</strong></span>
                {preview.isOvernight && <StatusBadge tone="info">Overnight (+1 day)</StatusBadge>}
              </div>
            );
          })()}

          <FormField id="shift-headcount" label="Target Headcount" required>
            <Input
              id="shift-headcount"
              type="number"
              min={1}
              value={targetHeadcount}
              onChange={(e) => setTargetHeadcount(parseInt(e.target.value, 10) || 1)}
              required
            />
          </FormField>

          <FormField id="shift-notes" label="Notes / Operational Directives">
            <Textarea
              id="shift-notes"
              placeholder="Special instructions, outbound cutoff priorities, equipment constraints..."
              value={shiftNotes}
              onChange={(e) => setShiftNotes(e.target.value)}
              rows={3}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setIsCreateShiftOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleCreateShift}>
              Create Shift
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Assign Worker to Shift */}
      <Drawer
        open={isAssignWorkerOpen}
        onClose={() => setIsAssignWorkerOpen(false)}
        title="Assign Worker to Shift"
      >
        <form onSubmit={handleAssignWorker} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField id="assign-worker-select" label="Select Worker" required>
            <Select
              id="assign-worker-select"
              value={assignUserId}
              onChange={(e) => setAssignUserId(e.target.value)}
              options={[
                { label: '-- Select Worker --', value: '' },
                ...workforce.map((w) => ({
                  label: `${w.fullName} (${w.badgeNumber || 'No Badge'}) - ${w.primaryRole}`,
                  value: w.userId,
                })),
              ]}
              required
            />
          </FormField>

          <FormField id="assign-role-input" label="Operational Role on Shift" required>
            <Select
              id="assign-role-input"
              value={assignRole}
              onChange={(e) => setAssignRole(e.target.value)}
              options={[
                { label: 'Picking Operator', value: 'picking_operator' },
                { label: 'Receiving Operator', value: 'receiving_operator' },
                { label: 'Putaway Operator', value: 'putaway_operator' },
                { label: 'Packing Operator', value: 'packing_operator' },
                { label: 'Inventory Controller', value: 'inventory_controller' },
                { label: 'Forklift Driver', value: 'forklift_driver' },
                { label: 'Operations Supervisor', value: 'operations_supervisor' },
              ]}
              required
            />
          </FormField>

          <FormField id="assign-zone-input" label="Assigned Zone (Optional)">
            <Input
              id="assign-zone-input"
              placeholder="Zone UUID or leave blank for global warehouse"
              value={assignZoneId}
              onChange={(e) => setAssignZoneId(e.target.value)}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setIsAssignWorkerOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleAssignWorker}>
              Confirm Assignment
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Clock Action */}
      <Drawer
        open={isClockActionOpen}
        onClose={() => setIsClockActionOpen(false)}
        title={`Record Attendance: ${clockActionType.replace('_', ' ').toUpperCase()}`}
      >
        <form onSubmit={handleExecuteClockAction} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            Worker: <strong>{selectedAssignmentForClock?.workerName}</strong>
          </p>
          <FormField id="clock-notes" label={clockActionType === 'clock_out' ? 'Handover Notes / Summary' : 'Action Notes'}>
            <Textarea
              id="clock-notes"
              placeholder={clockActionType === 'clock_out' ? 'Enter shift handover notes, open exceptions, or finished zones...' : 'Optional notes...'}
              value={clockNotes}
              onChange={(e) => setClockNotes(e.target.value)}
              rows={4}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setIsClockActionOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleExecuteClockAction}>
              Confirm Action
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Edit Workforce Profile */}
      <Drawer
        open={isEditProfileOpen}
        onClose={() => setIsEditProfileOpen(false)}
        title="Edit Workforce Profile"
      >
        <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField id="edit-badge" label="Badge Number">
            <Input
              id="edit-badge"
              placeholder="e.g. BADGE-001"
              value={editBadgeNumber}
              onChange={(e) => setEditBadgeNumber(e.target.value)}
            />
          </FormField>

          <FormField id="edit-phone" label="Phone Number">
            <Input
              id="edit-phone"
              placeholder="+1-555-0199"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
            />
          </FormField>

          <FormField id="edit-role" label="Primary Role" required>
            <Input
              id="edit-role"
              placeholder="e.g. picking_operator, forklift_operator"
              value={editPrimaryRole}
              onChange={(e) => setEditPrimaryRole(e.target.value)}
              required
            />
          </FormField>

          <FormField id="edit-skills" label="Skills (comma-separated)">
            <Input
              id="edit-skills"
              placeholder="e.g. forklift_certified, hazmat, rf_scanning"
              value={editSkillsStr}
              onChange={(e) => setEditSkillsStr(e.target.value)}
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField id="edit-emp-type" label="Employment Type">
              <Select
                id="edit-emp-type"
                value={editEmploymentType}
                onChange={(e) => setEditEmploymentType(e.target.value as EmploymentType)}
                options={[
                  { label: 'Full Time', value: 'full_time' },
                  { label: 'Part Time', value: 'part_time' },
                  { label: 'Contractor', value: 'contractor' },
                  { label: 'Agency Temp', value: 'temporary' },
                ]}
              />
            </FormField>

            <FormField id="edit-status" label="Status">
              <Select
                id="edit-status"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as WorkforceStatus)}
                options={[
                  { label: 'Active', value: 'active' },
                  { label: 'On Leave', value: 'on_leave' },
                  { label: 'Suspended', value: 'suspended' },
                  { label: 'Inactive', value: 'inactive' },
                ]}
              />
            </FormField>
          </div>

          <FormField id="edit-rate" label="Hourly Rate ($/hr)">
            <Input
              id="edit-rate"
              type="number"
              step="0.01"
              value={editHourlyRate ?? ''}
              onChange={(e) => setEditHourlyRate(e.target.value ? parseFloat(e.target.value) : undefined)}
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField id="edit-emg-name" label="Emergency Contact Name">
              <Input
                id="edit-emg-name"
                value={editEmergencyName}
                onChange={(e) => setEditEmergencyName(e.target.value)}
              />
            </FormField>
            <FormField id="edit-emg-phone" label="Emergency Contact Phone">
              <Input
                id="edit-emg-phone"
                value={editEmergencyPhone}
                onChange={(e) => setEditEmergencyPhone(e.target.value)}
              />
            </FormField>
          </div>

          <FormField id="edit-notes" label="Notes">
            <Textarea
              id="edit-notes"
              value={editProfileNotes}
              onChange={(e) => setEditProfileNotes(e.target.value)}
              rows={2}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setIsEditProfileOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSaveProfile}>
              Save Profile
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Drawer: Log Labour Activity */}
      <Drawer
        open={isLogActivityOpen}
        onClose={() => setIsLogActivityOpen(false)}
        title="Log Operational Productivity"
      >
        <form onSubmit={handleLogActivity} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField id="act-type" label="Activity Type" required>
            <Select
              id="act-type"
              value={actType}
              onChange={(e) => setActType(e.target.value as LabourActivityType)}
              options={[
                { label: 'Picking', value: 'picking' },
                { label: 'Receiving', value: 'receiving' },
                { label: 'Putaway', value: 'putaway' },
                { label: 'Packing', value: 'packing' },
                { label: 'Cycle Count', value: 'cycle_count' },
                { label: 'Movement / Replenishment', value: 'movement' },
                { label: 'Dispatch', value: 'dispatch' },
                { label: 'Indirect / Housekeeping', value: 'indirect' },
              ]}
              required
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField id="act-ref-type" label="Reference Type">
              <Input
                id="act-ref-type"
                placeholder="e.g. pick_list, order, asn"
                value={actRefType}
                onChange={(e) => setActRefType(e.target.value)}
              />
            </FormField>
            <FormField id="act-ref-id" label="Reference ID (UUID)">
              <Input
                id="act-ref-id"
                placeholder="Entity UUID"
                value={actRefId}
                onChange={(e) => setActRefId(e.target.value)}
              />
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            <FormField id="act-units" label="Units Processed" required>
              <Input
                id="act-units"
                type="number"
                min={0}
                value={actUnits}
                onChange={(e) => setActUnits(parseInt(e.target.value, 10) || 0)}
                required
              />
            </FormField>
            <FormField id="act-duration" label="Duration (Minutes)">
              <Input
                id="act-duration"
                type="number"
                min={1}
                value={actDuration}
                onChange={(e) => setActDuration(parseInt(e.target.value, 10) || 1)}
              />
            </FormField>
          </div>

          <FormField id="act-notes" label="Notes">
            <Textarea
              id="act-notes"
              placeholder="Task details or comments..."
              value={actNotes}
              onChange={(e) => setActNotes(e.target.value)}
              rows={3}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setIsLogActivityOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleLogActivity}>
              Save Activity
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
