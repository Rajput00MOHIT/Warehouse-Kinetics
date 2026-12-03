import type {
  AssignShiftWorkerInput,
  ClockActionInput,
  CreateShiftScheduleInput,
  LabourActivity,
  LabourSummary,
  ListSchedulesQuery,
  ListWorkforceQuery,
  LogLabourActivityInput,
  PaginationMeta,
  ShiftAssignment,
  ShiftSchedule,
  UpdateAttendanceInput,
  UpsertWorkforceProfileInput,
  WorkforceProfile,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

// 1. Workforce Directory & Profiles
export async function listWorkforce(
  query: Partial<ListWorkforceQuery> = {},
): Promise<{ items: WorkforceProfile[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.search) qs.set('search', query.search);
  if (query.status) qs.set('status', query.status);
  if (query.role) qs.set('role', query.role);

  return apiFetch<{ items: WorkforceProfile[]; pagination: PaginationMeta }>(
    `/api/v1/labour/workforce?${qs.toString()}`,
  );
}

export async function getWorkforceProfile(userId: string): Promise<WorkforceProfile> {
  return apiFetch<WorkforceProfile>(
    `/api/v1/labour/workforce/${encodeURIComponent(userId)}`,
  );
}

export async function upsertWorkforceProfile(
  userId: string,
  input: UpsertWorkforceProfileInput,
): Promise<WorkforceProfile> {
  return apiFetch<WorkforceProfile>(
    `/api/v1/labour/workforce/${encodeURIComponent(userId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}

// 2. Shift Schedules
export async function listShiftSchedules(
  query: Partial<ListSchedulesQuery> = {},
): Promise<{ items: ShiftSchedule[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  if (query.date) qs.set('date', query.date);

  return apiFetch<{ items: ShiftSchedule[]; pagination: PaginationMeta }>(
    `/api/v1/labour/schedules?${qs.toString()}`,
  );
}

export async function getShiftSchedule(id: string): Promise<ShiftSchedule> {
  return apiFetch<ShiftSchedule>(
    `/api/v1/labour/schedules/${encodeURIComponent(id)}`,
  );
}

export async function createShiftSchedule(
  input: CreateShiftScheduleInput,
): Promise<ShiftSchedule> {
  return apiFetch<ShiftSchedule>('/api/v1/labour/schedules', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function startShiftSchedule(id: string): Promise<ShiftSchedule> {
  return apiFetch<ShiftSchedule>(
    `/api/v1/labour/schedules/${encodeURIComponent(id)}/start`,
    { method: 'POST' },
  );
}

export async function completeShiftSchedule(id: string): Promise<ShiftSchedule> {
  return apiFetch<ShiftSchedule>(
    `/api/v1/labour/schedules/${encodeURIComponent(id)}/complete`,
    { method: 'POST' },
  );
}

export async function cancelShiftSchedule(id: string): Promise<ShiftSchedule> {
  return apiFetch<ShiftSchedule>(
    `/api/v1/labour/schedules/${encodeURIComponent(id)}/cancel`,
    { method: 'POST' },
  );
}

// 3. Worker Shift Assignments & Attendance
export async function assignWorkerToShift(
  scheduleId: string,
  input: AssignShiftWorkerInput,
): Promise<ShiftAssignment> {
  return apiFetch<ShiftAssignment>(
    `/api/v1/labour/schedules/${encodeURIComponent(scheduleId)}/assign`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function removeWorkerFromShift(
  scheduleId: string,
  userId: string,
): Promise<{ removed: boolean }> {
  return apiFetch<{ removed: boolean }>(
    `/api/v1/labour/schedules/${encodeURIComponent(scheduleId)}/assign/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
}

export async function recordClockAction(
  assignmentId: string,
  input: ClockActionInput,
): Promise<ShiftAssignment> {
  return apiFetch<ShiftAssignment>(
    `/api/v1/labour/assignments/${encodeURIComponent(assignmentId)}/clock`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function updateAttendance(
  assignmentId: string,
  input: UpdateAttendanceInput,
): Promise<ShiftAssignment> {
  return apiFetch<ShiftAssignment>(
    `/api/v1/labour/assignments/${encodeURIComponent(assignmentId)}/attendance`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

// 4. Labour Activities
export async function logLabourActivity(
  input: LogLabourActivityInput,
): Promise<LabourActivity> {
  return apiFetch<LabourActivity>('/api/v1/labour/activities', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listLabourActivities(
  warehouseId: string,
  userId?: string,
): Promise<{ items: LabourActivity[] }> {
  const qs = new URLSearchParams();
  qs.set('warehouseId', warehouseId);
  if (userId) qs.set('userId', userId);

  return apiFetch<{ items: LabourActivity[] }>(
    `/api/v1/labour/activities?${qs.toString()}`,
  );
}

// 5. Summary / KPIs
export async function getLabourSummary(warehouseId?: string): Promise<LabourSummary> {
  const qs = new URLSearchParams();
  if (warehouseId) qs.set('warehouseId', warehouseId);
  return apiFetch<LabourSummary>(
    `/api/v1/labour/summary${warehouseId ? `?${qs.toString()}` : ''}`,
  );
}
