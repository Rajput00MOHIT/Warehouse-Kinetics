import { z } from 'zod';

export const EmploymentTypeSchema = z.enum([
  'full_time',
  'part_time',
  'contractor',
  'temporary',
]);
export type EmploymentType = z.infer<typeof EmploymentTypeSchema>;

export const WorkforceStatusSchema = z.enum([
  'active',
  'on_leave',
  'suspended',
  'inactive',
]);
export type WorkforceStatus = z.infer<typeof WorkforceStatusSchema>;

export const WorkforceProfileSchema = z.object({
  userId: z.string().uuid(),
  fullName: z.string(),
  email: z.string(),
  roles: z.array(z.string()),
  warehouseIds: z.array(z.string().uuid()),
  hasGlobalAccess: z.boolean(),
  badgeNumber: z.string().nullable().optional(),
  phoneNumber: z.string().nullable().optional(),
  primaryRole: z.string(),
  skills: z.array(z.string()),
  employmentType: EmploymentTypeSchema,
  status: WorkforceStatusSchema,
  hourlyRate: z.number().nullable().optional(),
  emergencyContactName: z.string().nullable().optional(),
  emergencyContactPhone: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkforceProfile = z.infer<typeof WorkforceProfileSchema>;

export const UpsertWorkforceProfileSchema = z.object({
  badgeNumber: z.string().max(48).optional(),
  phoneNumber: z.string().max(32).optional(),
  primaryRole: z.string().min(1).max(48),
  skills: z.array(z.string()).default([]),
  employmentType: EmploymentTypeSchema.default('full_time'),
  status: WorkforceStatusSchema.default('active'),
  hourlyRate: z.number().nonnegative().optional(),
  emergencyContactName: z.string().max(120).optional(),
  emergencyContactPhone: z.string().max(32).optional(),
  notes: z.string().max(1000).optional(),
});
export type UpsertWorkforceProfileInput = z.infer<typeof UpsertWorkforceProfileSchema>;

export const ShiftScheduleStatusSchema = z.enum([
  'scheduled',
  'in_progress',
  'completed',
  'cancelled',
]);
export type ShiftScheduleStatus = z.infer<typeof ShiftScheduleStatusSchema>;

export const ShiftAttendanceStatusSchema = z.enum([
  'scheduled',
  'checked_in',
  'on_break',
  'checked_out',
  'absent',
  'excused',
]);
export type ShiftAttendanceStatus = z.infer<typeof ShiftAttendanceStatusSchema>;

export const ShiftAssignmentSchema = z.object({
  id: z.string().uuid(),
  shiftScheduleId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  userId: z.string().uuid(),
  workerName: z.string().optional(),
  workerEmail: z.string().optional(),
  assignedRole: z.string(),
  assignedZoneId: z.string().uuid().nullable().optional(),
  assignedZoneCode: z.string().nullable().optional(),
  attendanceStatus: ShiftAttendanceStatusSchema,
  clockInAt: z.string().nullable().optional(),
  clockOutAt: z.string().nullable().optional(),
  breakMinutes: z.number(),
  workedMinutes: z.number().nullable().optional(),
  handoverNotes: z.string().nullable().optional(),
  version: z.number(),
  assignedBy: z.string().uuid().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ShiftAssignment = z.infer<typeof ShiftAssignmentSchema>;

export const ShiftScheduleSchema = z.object({
  id: z.string().uuid(),
  warehouseId: z.string().uuid(),
  warehouseCode: z.string().optional(),
  shiftName: z.string(),
  scheduleDate: z.string(),
  scheduleDay: z.string().optional(),
  timezone: z.string().optional(),
  startTime: z.string(),
  endTime: z.string(),
  isOvernight: z.boolean().optional(),
  durationMinutes: z.number().optional(),
  plannedStartAt: z.string().nullable().optional(),
  plannedEndAt: z.string().nullable().optional(),
  supervisorId: z.string().uuid().nullable().optional(),
  supervisorName: z.string().nullable().optional(),
  status: ShiftScheduleStatusSchema,
  targetHeadcount: z.number(),
  actualHeadcount: z.number(),
  startedAt: z.string().nullable().optional(),
  completedAt: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  version: z.number(),
  createdBy: z.string().uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
  assignments: z.array(ShiftAssignmentSchema).optional(),
});
export type ShiftSchedule = z.infer<typeof ShiftScheduleSchema>;

export const AttendanceRecordStatusSchema = z.enum([
  'clocked_in',
  'on_break',
  'clocked_out',
  'absent',
  'excused',
]);
export type AttendanceRecordStatus = z.infer<typeof AttendanceRecordStatusSchema>;

export const AttendanceRecordSchema = z.object({
  id: z.string().uuid(),
  warehouseId: z.string().uuid(),
  userId: z.string().uuid(),
  employeeId: z.string().nullable().optional(),
  shiftScheduleId: z.string().uuid().nullable().optional(),
  shiftAssignmentId: z.string().uuid().nullable().optional(),
  clockInAt: z.string(),
  clockOutAt: z.string().nullable().optional(),
  attendanceDate: z.string(),
  attendanceDay: z.string(),
  timezone: z.string(),
  lateArrivalMinutes: z.number().int().nonnegative(),
  earlyDepartureMinutes: z.number().int().nonnegative().nullable().optional(),
  workedMinutes: z.number().int().nonnegative().nullable().optional(),
  status: AttendanceRecordStatusSchema,
  notes: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AttendanceRecord = z.infer<typeof AttendanceRecordSchema>;

export const CreateShiftScheduleSchema = z
  .object({
    warehouseId: z.string().uuid(),
    shiftName: z.string().trim().min(1, 'Shift name is required').max(64),
    scheduleDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM (24h)'),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM (24h)'),
    supervisorId: z.string().uuid().optional(),
    targetHeadcount: z.number().int().min(1).default(1),
    notes: z.string().max(1000).optional(),
  })
  .refine((d) => d.startTime !== d.endTime, {
    message: 'Start time and end time cannot be identical',
  });
export type CreateShiftScheduleInput = z.infer<typeof CreateShiftScheduleSchema>;

export const AssignShiftWorkerSchema = z.object({
  userId: z.string().uuid(),
  assignedRole: z.string().min(1).max(48),
  assignedZoneId: z.string().uuid().optional(),
});
export type AssignShiftWorkerInput = z.infer<typeof AssignShiftWorkerSchema>;

export const ClockActionSchema = z.object({
  action: z.enum(['clock_in', 'clock_out', 'start_break', 'end_break']),
  notes: z.string().max(500).optional(),
  handoverNotes: z.string().max(1000).optional(),
});
export type ClockActionInput = z.infer<typeof ClockActionSchema>;

export const UpdateAttendanceSchema = z.object({
  status: ShiftAttendanceStatusSchema.optional(),
  attendanceStatus: ShiftAttendanceStatusSchema.optional(),
  breakMinutes: z.number().int().nonnegative().optional(),
  handoverNotes: z.string().max(1000).optional(),
  notes: z.string().max(1000).optional(),
}).refine((d) => Boolean(d.status || d.attendanceStatus), {
  message: 'status or attendanceStatus is required',
});
export type UpdateAttendanceInput = z.infer<typeof UpdateAttendanceSchema>;

export const LabourActivityTypeSchema = z.enum([
  'receiving',
  'putaway',
  'cycle_count',
  'movement',
  'picking',
  'packing',
  'dispatch',
  'break',
  'indirect',
]);
export type LabourActivityType = z.infer<typeof LabourActivityTypeSchema>;

export const LabourActivitySchema = z.object({
  id: z.string().uuid(),
  shiftAssignmentId: z.string().uuid().nullable().optional(),
  warehouseId: z.string().uuid(),
  userId: z.string().uuid(),
  workerName: z.string().optional(),
  activityType: LabourActivityTypeSchema,
  referenceEntityType: z.string().nullable().optional(),
  referenceEntityId: z.string().nullable().optional(),
  unitsProcessed: z.number(),
  startedAt: z.string(),
  completedAt: z.string().nullable().optional(),
  durationMinutes: z.number().nullable().optional(),
  notes: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type LabourActivity = z.infer<typeof LabourActivitySchema>;

export const LogLabourActivitySchema = z.object({
  warehouseId: z.string().uuid(),
  shiftAssignmentId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
  activityType: LabourActivityTypeSchema,
  referenceEntityType: z.string().max(32).optional(),
  referenceEntityId: z.string().max(64).optional(),
  unitsProcessed: z.number().int().nonnegative().default(0),
  durationMinutes: z.number().int().nonnegative().optional(),
  notes: z.string().max(500).optional(),
});
export type LogLabourActivityInput = z.infer<typeof LogLabourActivitySchema>;

export const LabourSummarySchema = z.object({
  totalScheduledWorkers: z.number(),
  activeClockedIn: z.number(),
  onBreak: z.number(),
  completedShiftsToday: z.number(),
  totalHoursLoggedToday: z.number(),
});
export type LabourSummary = z.infer<typeof LabourSummarySchema>;

export const ListSchedulesQuerySchema = z.object({
  warehouseId: z.string().uuid().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: ShiftScheduleStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListSchedulesQuery = z.infer<typeof ListSchedulesQuerySchema>;

export const ListWorkforceQuerySchema = z.object({
  warehouseId: z.string().uuid().optional(),
  search: z.string().optional(),
  status: WorkforceStatusSchema.optional(),
  role: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListWorkforceQuery = z.infer<typeof ListWorkforceQuerySchema>;
