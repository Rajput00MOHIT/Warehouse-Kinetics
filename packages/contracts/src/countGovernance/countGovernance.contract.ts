import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const CountPolicyTypeSchema = z.enum(['abc_periodic', 'event_triggered', 'wall_to_wall']);
export type CountPolicyType = z.infer<typeof CountPolicyTypeSchema>;

export const CountTriggerTypeSchema = z.enum([
  'zero_pick_confirmation',
  'pick_discrepancy',
  'location_variance',
  'damage_reported',
  'manual',
]);
export type CountTriggerType = z.infer<typeof CountTriggerTypeSchema>;

export const CountPolicySchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable(),
  policyName: z.string(),
  policyType: CountPolicyTypeSchema,
  abcClass: z.enum(['A', 'B', 'C', 'ALL']),
  triggerEvent: CountTriggerTypeSchema.nullable(),
  frequencyDays: z.number().int().positive().nullable(),
  isBlind: z.boolean(),
  dualCountRequired: z.boolean(),
  varianceThresholdPct: z.number().nonnegative(),
  varianceThresholdQty: z.number().nonnegative(),
  isActive: z.boolean(),
  lastRunAt: IsoTimestampSchema.nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type CountPolicy = z.infer<typeof CountPolicySchema>;

export const CreateCountPolicySchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema.optional(),
  policyName: z.string().trim().min(2).max(120),
  policyType: CountPolicyTypeSchema,
  abcClass: z.enum(['A', 'B', 'C', 'ALL']).default('ALL'),
  triggerEvent: CountTriggerTypeSchema.optional(),
  frequencyDays: z.coerce.number().int().positive().optional(),
  isBlind: z.boolean().default(true),
  dualCountRequired: z.boolean().default(false),
  varianceThresholdPct: z.coerce.number().nonnegative().default(5),
  varianceThresholdQty: z.coerce.number().nonnegative().default(10),
});
export type CreateCountPolicyInput = z.infer<typeof CreateCountPolicySchema>;

export const CountFreezeSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  zoneId: UuidSchema.nullable(),
  zoneCode: z.string().nullable().optional(),
  freezeScope: z.enum(['warehouse', 'zone']),
  reason: z.string(),
  status: z.enum(['active', 'released']),
  frozenAt: IsoTimestampSchema,
  releasedAt: IsoTimestampSchema.nullable(),
  version: z.number().int().positive(),
});
export type CountFreeze = z.infer<typeof CountFreezeSchema>;

export const CreateCountFreezeSchema = z.object({
  warehouseId: UuidSchema,
  zoneId: UuidSchema.optional(),
  freezeScope: z.enum(['warehouse', 'zone']),
  reason: z.string().trim().min(3).max(500),
});
export type CreateCountFreezeInput = z.infer<typeof CreateCountFreezeSchema>;

export const FireCountTriggerSchema = z.object({
  warehouseId: UuidSchema,
  triggerType: CountTriggerTypeSchema,
  productId: UuidSchema,
  locationId: UuidSchema,
  referenceType: z.string().max(40).optional(),
  referenceId: UuidSchema.optional(),
  notes: z.string().max(500).optional(),
});
export type FireCountTriggerInput = z.infer<typeof FireCountTriggerSchema>;

export const CountTriggerEventSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  policyId: UuidSchema.nullable(),
  triggerType: z.string(),
  productId: UuidSchema,
  skuCode: z.string().optional(),
  locationId: UuidSchema,
  locationCode: z.string().optional(),
  cycleCountSessionId: UuidSchema.nullable(),
  status: z.enum(['triggered', 'session_created', 'skipped', 'failed']),
  notes: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type CountTriggerEvent = z.infer<typeof CountTriggerEventSchema>;

export const DualVerificationSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  sessionId: UuidSchema,
  cycleCountLineId: UuidSchema,
  counterOneId: UuidSchema,
  counterOneQtyBase: z.number().nonnegative().nullable(),
  counterTwoId: UuidSchema.nullable(),
  counterTwoQtyBase: z.number().nonnegative().nullable(),
  discrepancyDetected: z.boolean(),
  reconciledQtyBase: z.number().nullable(),
  status: z.enum(['awaiting_second_count', 'matched', 'discrepancy_escalated', 'reconciled']),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
});
export type DualVerification = z.infer<typeof DualVerificationSchema>;

export const SubmitDualCountSchema = z.object({
  warehouseId: UuidSchema,
  sessionId: UuidSchema,
  cycleCountLineId: UuidSchema,
  countedQtyBase: z.coerce.number().nonnegative(),
});
export type SubmitDualCountInput = z.infer<typeof SubmitDualCountSchema>;

export const CountGovernanceOverviewSchema = z.object({
  warehouseId: UuidSchema,
  activePoliciesCount: z.number().int().nonnegative(),
  activeFreezesCount: z.number().int().nonnegative(),
  triggeredEventsCount: z.number().int().nonnegative(),
  awaitingSecondCount: z.number().int().nonnegative(),
  escalatedDiscrepancies: z.number().int().nonnegative(),
});
export type CountGovernanceOverview = z.infer<typeof CountGovernanceOverviewSchema>;
