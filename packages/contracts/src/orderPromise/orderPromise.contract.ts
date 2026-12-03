import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const OrderPromiseStatusSchema = z.enum([
  'not_evaluated',
  'eligible',
  'partial_eligible',
  'blocked_inventory',
  'blocked_shelf_life',
  'blocked_hold',
  'deferred_capacity',
]);
export type OrderPromiseStatus = z.infer<typeof OrderPromiseStatusSchema>;

export const OrderPriorityTierSchema = z.enum([
  'urgent',
  'due_today',
  'approaching_cutoff',
  'standard',
  'blocked',
]);
export type OrderPriorityTier = z.infer<typeof OrderPriorityTierSchema>;

export const CutoffStatusSchema = z.enum([
  'missed',
  'approaching',
  'on_track',
  'not_configured',
]);
export type CutoffStatus = z.infer<typeof CutoffStatusSchema>;

export const ReleaseDecisionTypeSchema = z.enum([
  'released',
  'deferred_capacity',
  'blocked_inventory',
  'blocked_shelf_life',
  'blocked_cutoff',
  'blocked_hold',
  're_evaluated_ready',
]);
export type ReleaseDecisionType = z.infer<typeof ReleaseDecisionTypeSchema>;

export const ClientShelfLifeRuleSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema.nullable(),
  minRemainingShelfLifeDays: z.number().int().nonnegative().nullable(),
  minRemainingShelfLifePct: z.number().min(0).max(100).nullable(),
  allowMissingExpiry: z.boolean(),
  allowOverride: z.boolean(),
  isActive: z.boolean(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ClientShelfLifeRule = z.infer<typeof ClientShelfLifeRuleSchema>;

export const UpsertClientShelfLifeRuleSchema = z
  .object({
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    productId: UuidSchema.optional(),
    minRemainingShelfLifeDays: z.coerce.number().int().nonnegative().optional(),
    minRemainingShelfLifePct: z.coerce.number().min(0).max(100).optional(),
    allowMissingExpiry: z.boolean().default(false),
    allowOverride: z.boolean().default(true),
  })
  .refine(
    (v) => v.minRemainingShelfLifeDays !== undefined || v.minRemainingShelfLifePct !== undefined,
    { message: 'Provide minRemainingShelfLifeDays or minRemainingShelfLifePct.' },
  );
export type UpsertClientShelfLifeRuleInput = z.infer<typeof UpsertClientShelfLifeRuleSchema>;

export const OrderReleasePolicySchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable(),
  policyName: z.string(),
  cutoffTimeLocal: z.string().nullable(),
  approachWindowMinutes: z.number().int().positive(),
  maxActivePickTasks: z.number().int().nonnegative().nullable(),
  maxActivePackTasks: z.number().int().nonnegative().nullable(),
  maxPendingReleaseOrders: z.number().int().nonnegative().nullable(),
  allowUrgentBypassCapacity: z.boolean(),
  isActive: z.boolean(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type OrderReleasePolicy = z.infer<typeof OrderReleasePolicySchema>;

export const UpsertOrderReleasePolicySchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema.optional(),
  policyName: z.string().trim().min(2).max(120),
  cutoffTimeLocal: z
    .string()
    .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Use HH:MM 24-hour format.')
    .optional(),
  approachWindowMinutes: z.coerce.number().int().positive().default(120),
  maxActivePickTasks: z.coerce.number().int().nonnegative().optional(),
  maxActivePackTasks: z.coerce.number().int().nonnegative().optional(),
  maxPendingReleaseOrders: z.coerce.number().int().nonnegative().optional(),
  allowUrgentBypassCapacity: z.boolean().default(false),
});
export type UpsertOrderReleasePolicyInput = z.infer<typeof UpsertOrderReleasePolicySchema>;

export const UpdateOrderCommitmentsSchema = z.object({
  requestedDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  promisedDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  cutoffAt: z.string().nullable().optional(),
});
export type UpdateOrderCommitmentsInput = z.infer<typeof UpdateOrderCommitmentsSchema>;

export const LineShelfLifeEvaluationSchema = z.object({
  orderLineId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string(),
  orderedBaseQty: z.number().nonnegative(),
  eligibleQty: z.number().nonnegative(),
  belowShelfLifeQty: z.number().nonnegative(),
  expiredQty: z.number().nonnegative(),
  missingExpiryQty: z.number().nonnegative(),
  quarantinedOrBlockedQty: z.number().nonnegative(),
  reservedOtherQty: z.number().nonnegative(),
  requiredMinDays: z.number().int().nonnegative().nullable(),
  overrideApproved: z.boolean(),
  eligible: z.boolean(),
  reasons: z.array(z.string()),
});
export type LineShelfLifeEvaluation = z.infer<typeof LineShelfLifeEvaluationSchema>;

export const WorkloadSnapshotSchema = z.object({
  activePickTasks: z.number().int().nonnegative(),
  activePackTasks: z.number().int().nonnegative(),
  activeWaves: z.number().int().nonnegative(),
  pendingReplenishments: z.number().int().nonnegative(),
  activeWorkItems: z.number().int().nonnegative(),
  checkedInWorkers: z.number().int().nonnegative(),
  pendingReleaseOrders: z.number().int().nonnegative(),
});
export type WorkloadSnapshot = z.infer<typeof WorkloadSnapshotSchema>;

export const OrderPromiseEvaluationSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  orderId: UuidSchema,
  orderNumber: z.string().optional(),
  orderVersion: z.number().int().positive(),
  promiseStatus: OrderPromiseStatusSchema,
  priorityTier: OrderPriorityTierSchema,
  priorityReason: z.string(),
  cutoffStatus: CutoffStatusSchema,
  cutoffAt: IsoTimestampSchema.nullable(),
  totalOrderedQty: z.number().nonnegative(),
  totalEligibleQty: z.number().nonnegative(),
  totalShortfallQty: z.number().nonnegative(),
  shelfLifePassed: z.boolean(),
  capacityPassed: z.boolean(),
  blockingReasons: z.array(z.string()),
  lineEvaluations: z.array(LineShelfLifeEvaluationSchema),
  evaluatedBy: UuidSchema,
  evaluatedAt: IsoTimestampSchema,
});
export type OrderPromiseEvaluation = z.infer<typeof OrderPromiseEvaluationSchema>;

export const OrderReleaseDecisionSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  orderId: UuidSchema,
  orderNumber: z.string().optional(),
  evaluationId: UuidSchema.nullable(),
  decision: ReleaseDecisionTypeSchema,
  priorityTier: OrderPriorityTierSchema,
  priorityReason: z.string(),
  shelfLifeResult: z.string(),
  capacityResult: z.string(),
  cutoffStatus: CutoffStatusSchema,
  blockingCondition: z.string().nullable(),
  workloadSnapshot: WorkloadSnapshotSchema,
  actorId: UuidSchema,
  actorRole: z.string(),
  createdAt: IsoTimestampSchema,
});
export type OrderReleaseDecision = z.infer<typeof OrderReleaseDecisionSchema>;

export const OrderPromiseOverviewSchema = z.object({
  warehouseId: UuidSchema,
  warehouseTimezone: z.string(),
  workload: WorkloadSnapshotSchema,
  shelfLifeRules: z.array(ClientShelfLifeRuleSchema),
  releasePolicies: z.array(OrderReleasePolicySchema),
  evaluations: z.array(OrderPromiseEvaluationSchema),
  decisions: z.array(OrderReleaseDecisionSchema),
  orders: z.array(
    z.object({
      id: UuidSchema,
      orderNumber: z.string(),
      clientId: UuidSchema,
      status: z.string(),
      priority: z.string(),
      promiseStatus: OrderPromiseStatusSchema,
      requestedDeliveryDate: z.string().nullable(),
      promisedDeliveryDate: z.string().nullable(),
      cutoffAt: IsoTimestampSchema.nullable(),
      version: z.number().int().positive(),
    }),
  ),
});
export type OrderPromiseOverview = z.infer<typeof OrderPromiseOverviewSchema>;
