import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { RoleSchema } from '../common/roles.js';

export const GuidanceCategorySchema = z.enum([
  'SETUP_REQUIRED',
  'ACTION_REQUIRED',
  'APPROVAL_REQUIRED',
  'WAITING_FOR_ANOTHER_ROLE',
  'BLOCKED',
  'OVERDUE',
  'HANDOFF_REQUIRED',
  'INFORMATIONAL',
  'COMPLETED',
]);
export type GuidanceCategory = z.infer<typeof GuidanceCategorySchema>;

export const GuidancePrioritySchema = z.enum(['critical', 'high', 'medium', 'low']);
export type GuidancePriority = z.infer<typeof GuidancePrioritySchema>;

export const OperationalGuidanceItemSchema = z.object({
  id: z.string(),
  sourceModule: z.string(),
  sourceEntityType: z.string(),
  sourceEntityId: z.string(),
  workstreamKey: z.string().optional(),
  category: GuidanceCategorySchema,
  priority: GuidancePrioritySchema,
  actionTitle: z.string(),
  actionDescription: z.string(),
  businessReason: z.string(),
  currentWorkflowState: z.string(),
  requiredNextAction: z.string(),
  stepByStepInstructions: z.array(z.string()).optional(),
  responsibleRole: RoleSchema.or(z.string()),
  responsibleEmployeeId: UuidSchema.nullable(),
  responsibleEmployeeName: z.string().nullable(),
  initiatingRole: RoleSchema.or(z.string()).nullable(),
  warehouseId: UuidSchema.nullable(),
  warehouseCode: z.string().nullable(),
  clientId: UuidSchema.nullable(),
  clientName: z.string().nullable(),
  requiredPermissions: z.array(RoleSchema),
  isExecutableByCurrentUser: z.boolean(),
  canExecuteReason: z.string(),
  prerequisites: z.array(z.string()),
  blockerReason: z.string().nullable(),
  whatHappensNext: z.string(),
  nextExpectedRole: RoleSchema.or(z.string()).nullable(),
  dueAt: IsoTimestampSchema.nullable(),
  intelligenceReason: z.string().nullable().optional(),
  impactScore: z.number().optional(),
  deepLink: z.string(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type OperationalGuidanceItem = z.infer<typeof OperationalGuidanceItemSchema>;

export const GuidanceWorkstreamSchema = z.object({
  key: z.string(),
  label: z.string(),
  pendingCount: z.number().int().nonnegative(),
  blockedCount: z.number().int().nonnegative(),
  executableCount: z.number().int().nonnegative(),
  items: z.array(OperationalGuidanceItemSchema),
});
export type GuidanceWorkstream = z.infer<typeof GuidanceWorkstreamSchema>;

export const GuidanceNextInitiableActionSchema = z.object({
  title: z.string(),
  description: z.string(),
  deepLink: z.string(),
  module: z.string(),
});
export type GuidanceNextInitiableAction = z.infer<typeof GuidanceNextInitiableActionSchema>;

export const GuidanceIntelligenceSummarySchema = z.object({
  healthScore: z.number().int().min(0).max(100),
  healthLabel: z.enum(['optimal', 'attention', 'at_risk', 'critical']),
  topBottleneck: z.string().nullable(),
  slaAtRiskCount: z.number().int().nonnegative(),
  blockedCount: z.number().int().nonnegative(),
  activeSignalsCount: z.number().int().nonnegative(),
});
export type GuidanceIntelligenceSummary = z.infer<typeof GuidanceIntelligenceSummarySchema>;

export const GuidanceHandoffSummarySchema = z.object({
  initiatedByRole: z.string().nullable(),
  currentOwnerRole: z.string(),
  currentOwnerName: z.string().nullable(),
  status: z.string(),
  nextExpectedRole: z.string().nullable(),
  summary: z.string(),
});
export type GuidanceHandoffSummary = z.infer<typeof GuidanceHandoffSummarySchema>;

export const GuidanceQuerySchema = z.object({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
});
export type GuidanceQuery = z.infer<typeof GuidanceQuerySchema>;

export const OperationalGuidanceResponseSchema = z.object({
  context: z.object({
    warehouseId: UuidSchema.nullable(),
    warehouseCode: z.string().nullable(),
    warehouseName: z.string().nullable(),
    clientId: UuidSchema.nullable(),
    clientName: z.string().nullable(),
    activeRoles: z.array(RoleSchema),
    hasWarehouseScope: z.boolean(),
    isFirstLoginOrientationPending: z.boolean(),
  }),
  primaryAction: OperationalGuidanceItemSchema.nullable(),
  handoff: GuidanceHandoffSummarySchema.nullable(),
  workstreams: z.array(GuidanceWorkstreamSchema).optional(),
  setupItems: z.array(OperationalGuidanceItemSchema),
  nextInitiableActions: z.array(GuidanceNextInitiableActionSchema).optional(),
  intelligenceSummary: GuidanceIntelligenceSummarySchema.optional(),
  unresolvedCount: z.number().int().nonnegative(),
  totalEvaluatedCount: z.number().int().nonnegative(),
  emptyStateMessage: z.string().nullable(),
  generatedAt: IsoTimestampSchema,
});
export type OperationalGuidanceResponse = z.infer<typeof OperationalGuidanceResponseSchema>;
