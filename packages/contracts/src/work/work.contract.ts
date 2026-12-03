import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const WorkCategorySchema = z.enum([
  'receiving',
  'putaway',
  'replenishment',
  'internal_movement',
  'cycle_count',
  'picking',
  'wave_picking',
  'packing',
  'dispatch',
  'returns',
  'damage_inspection',
  'gate_yard',
  'equipment',
]);
export type WorkCategory = z.infer<typeof WorkCategorySchema>;

export const WorkItemStatusSchema = z.enum([
  'available',
  'queued',
  'assigned',
  'accepted',
  'in_progress',
  'blocked',
  'completed',
  'cancelled',
  'failed',
]);
export type WorkItemStatus = z.infer<typeof WorkItemStatusSchema>;

export const WorkPrioritySchema = z.enum([
  'low',
  'normal',
  'high',
  'urgent',
  'emergency',
]);
export type WorkPriority = z.infer<typeof WorkPrioritySchema>;

export const WorkDependencySummarySchema = z.object({
  id: UuidSchema,
  dependsOnWorkItemId: UuidSchema,
  dependsOnWorkNumber: z.string(),
  dependsOnStatus: WorkItemStatusSchema,
  dependsOnCategory: WorkCategorySchema,
  dependencyType: z.string(),
  isSatisfied: z.boolean(),
});
export type WorkDependencySummary = z.infer<typeof WorkDependencySummarySchema>;

export const WorkItemSchema = z.object({
  id: UuidSchema,
  workNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema.nullable(),
  zoneId: UuidSchema.nullable(),
  zoneCode: z.string().nullable().optional(),
  workCategory: WorkCategorySchema,
  sourceModule: z.string(),
  sourceEntityType: z.string(),
  sourceEntityId: UuidSchema,
  sourceReference: z.string(),
  requiredSkill: z.string().nullable(),
  priority: WorkPrioritySchema,
  priorityScore: z.number(),
  priorityExplanation: z.string(),
  priorityOverrideReason: z.string().nullable(),
  status: WorkItemStatusSchema,
  assignedTo: UuidSchema.nullable(),
  assignedToName: z.string().nullable().optional(),
  assignedBy: UuidSchema.nullable(),
  assignedAt: IsoTimestampSchema.nullable(),
  acceptedAt: IsoTimestampSchema.nullable(),
  startedAt: IsoTimestampSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
  dueAt: IsoTimestampSchema.nullable(),
  blockedReason: z.string().nullable(),
  cancelReason: z.string().nullable(),
  estimatedMinutes: z.number().int().positive(),
  sourceStatusSnapshot: z.string().nullable(),
  hasBlockingDependencies: z.boolean().optional(),
  dependencies: z.array(WorkDependencySummarySchema).optional(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type WorkItem = z.infer<typeof WorkItemSchema>;

export const WorkAssignmentHistorySchema = z.object({
  id: UuidSchema,
  workItemId: UuidSchema,
  action: z.string(),
  fromUserId: UuidSchema.nullable(),
  fromUserName: z.string().nullable().optional(),
  toUserId: UuidSchema.nullable(),
  toUserName: z.string().nullable().optional(),
  fromStatus: z.string().nullable(),
  toStatus: z.string().nullable(),
  actorId: UuidSchema.nullable(),
  actorName: z.string().nullable().optional(),
  reason: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type WorkAssignmentHistory = z.infer<typeof WorkAssignmentHistorySchema>;

export const EligibleWorkerSchema = z.object({
  userId: UuidSchema,
  fullName: z.string(),
  email: z.string(),
  primaryRole: z.string(),
  skills: z.array(z.string()),
  workforceStatus: z.string(),
  attendanceStatus: z.string().nullable(),
  shiftName: z.string().nullable(),
  assignedZoneId: UuidSchema.nullable(),
  activeTaskCount: z.number().int().nonnegative(),
  maxConcurrentTasks: z.number().int().positive(),
  eligible: z.boolean(),
  ineligibilityReasons: z.array(z.string()),
});
export type EligibleWorker = z.infer<typeof EligibleWorkerSchema>;

export const WorkloadSuggestionSchema = z.object({
  workItemId: UuidSchema,
  workNumber: z.string(),
  workCategory: WorkCategorySchema,
  priority: WorkPrioritySchema,
  priorityScore: z.number(),
  suggestedUserId: UuidSchema,
  suggestedUserName: z.string(),
  reason: z.string(),
});
export type WorkloadSuggestion = z.infer<typeof WorkloadSuggestionSchema>;

export const WorkSummarySchema = z.object({
  warehouseId: UuidSchema,
  queuedCount: z.number().int().nonnegative(),
  unassignedCount: z.number().int().nonnegative(),
  activeCount: z.number().int().nonnegative(),
  blockedCount: z.number().int().nonnegative(),
  overdueCount: z.number().int().nonnegative(),
  completedCount: z.number().int().nonnegative(),
  urgentOrEmergencyCount: z.number().int().nonnegative(),
});
export type WorkSummary = z.infer<typeof WorkSummarySchema>;

export const SyncWorkRequestSchema = z.object({
  warehouseId: UuidSchema,
});
export type SyncWorkRequest = z.infer<typeof SyncWorkRequestSchema>;

export const SyncWorkResponseSchema = z.object({
  warehouseId: UuidSchema,
  createdCount: z.number().int().nonnegative(),
  updatedCount: z.number().int().nonnegative(),
  dependencyLinksCreated: z.number().int().nonnegative(),
});
export type SyncWorkResponse = z.infer<typeof SyncWorkResponseSchema>;

export const AssignWorkRequestSchema = z.object({
  assignedTo: UuidSchema,
  expectedVersion: z.number().int().positive().optional(),
  overrideCapacity: z.boolean().default(false),
  reason: z.string().max(500).optional(),
});
export type AssignWorkRequest = z.infer<typeof AssignWorkRequestSchema>;

export const BlockWorkRequestSchema = z.object({
  reason: z.string().min(1).max(500),
});
export type BlockWorkRequest = z.infer<typeof BlockWorkRequestSchema>;

export const CancelWorkRequestSchema = z.object({
  reason: z.string().min(1).max(500),
});
export type CancelWorkRequest = z.infer<typeof CancelWorkRequestSchema>;

export const OverrideWorkPriorityRequestSchema = z.object({
  priority: WorkPrioritySchema,
  reason: z.string().min(1).max(500),
});
export type OverrideWorkPriorityRequest = z.infer<typeof OverrideWorkPriorityRequestSchema>;

export const AddWorkDependencyRequestSchema = z.object({
  dependsOnWorkItemId: UuidSchema,
  dependencyType: z.string().min(1).max(48).default('blocking'),
});
export type AddWorkDependencyRequest = z.infer<typeof AddWorkDependencyRequestSchema>;
