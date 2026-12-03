import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const PickStrategyTypeSchema = z.enum([
  'discrete',
  'batch',
  'cluster',
  'zone_parallel',
  'zone_pick_and_pass',
]);
export type PickStrategyType = z.infer<typeof PickStrategyTypeSchema>;

export const ZoneSegmentModeSchema = z.enum(['parallel', 'pick_and_pass']);
export type ZoneSegmentMode = z.infer<typeof ZoneSegmentModeSchema>;

export const ZoneSegmentStatusSchema = z.enum([
  'pending',
  'locked',
  'in_progress',
  'handed_off',
  'completed',
  'cancelled',
]);
export type ZoneSegmentStatus = z.infer<typeof ZoneSegmentStatusSchema>;

export const PickStrategyRuleSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable(),
  ruleName: z.string(),
  strategyType: PickStrategyTypeSchema,
  minLines: z.number().int().positive(),
  maxLines: z.number().int().positive().nullable(),
  requireMultiZone: z.boolean(),
  maxOrdersPerBatch: z.number().int().positive(),
  priorityOrder: z.number().int().positive(),
  isActive: z.boolean(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type PickStrategyRule = z.infer<typeof PickStrategyRuleSchema>;

export const CreatePickStrategyRuleSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema.optional(),
  ruleName: z.string().trim().min(2).max(120),
  strategyType: PickStrategyTypeSchema,
  minLines: z.coerce.number().int().min(1).default(1),
  maxLines: z.coerce.number().int().min(1).optional(),
  requireMultiZone: z.boolean().default(false),
  maxOrdersPerBatch: z.coerce.number().int().min(1).default(10),
  priorityOrder: z.coerce.number().int().min(1).default(100),
});
export type CreatePickStrategyRuleInput = z.infer<typeof CreatePickStrategyRuleSchema>;

export const PickTaskZoneSegmentSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  pickTaskId: UuidSchema,
  zoneId: UuidSchema,
  zoneCode: z.string().optional(),
  zoneName: z.string().optional(),
  sequenceOrder: z.number().int().positive(),
  executionMode: ZoneSegmentModeSchema,
  status: ZoneSegmentStatusSchema,
  toteCode: z.string().nullable(),
  assignedTo: UuidSchema.nullable(),
  startedAt: IsoTimestampSchema.nullable(),
  handedOffAt: IsoTimestampSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
  version: z.number().int().positive(),
});
export type PickTaskZoneSegment = z.infer<typeof PickTaskZoneSegmentSchema>;

export const InitializeZoneSegmentsSchema = z.object({
  executionMode: ZoneSegmentModeSchema.default('pick_and_pass'),
});
export type InitializeZoneSegmentsInput = z.infer<typeof InitializeZoneSegmentsSchema>;

export const ZoneHandoffInputSchema = z.object({
  toteCode: z.string().trim().min(2).max(48),
  version: z.coerce.number().int().positive(),
});
export type ZoneHandoffInput = z.infer<typeof ZoneHandoffInputSchema>;

export const RecommendPickStrategySchema = z.object({
  warehouseId: UuidSchema,
  orderIds: z.array(UuidSchema).min(1).max(50),
});
export type RecommendPickStrategyInput = z.infer<typeof RecommendPickStrategySchema>;

export const AutoBuildWaveSchema = z.object({
  warehouseId: UuidSchema,
  orderIds: z.array(UuidSchema).min(1).max(50),
  waveType: z.enum(['batch', 'cluster', 'priority', 'carrier_cutoff']).optional(),
  priority: z.enum(['normal', 'high', 'urgent']).default('normal'),
});
export type AutoBuildWaveInput = z.infer<typeof AutoBuildWaveSchema>;

export const MobileShortPickExceptionSchema = z.object({
  taskLineId: UuidSchema.optional(),
  exceptionType: z.enum(['short_pick', 'damaged_stock', 'wrong_sku', 'bin_empty', 'other']),
  affectedQtyBase: z.coerce.number().positive(),
  reason: z.string().trim().min(3).max(500),
  version: z.coerce.number().int().positive(),
  fireCountTrigger: z.boolean().default(true),
});
export type MobileShortPickExceptionInput = z.infer<typeof MobileShortPickExceptionSchema>;

export const PickerProductivityRowSchema = z.object({
  operatorId: UuidSchema,
  operatorName: z.string(),
  tasksCompleted: z.number().int().nonnegative(),
  executionsCount: z.number().int().nonnegative(),
  totalUnitsPicked: z.number().nonnegative(),
  exceptionsReported: z.number().int().nonnegative(),
});
export type PickerProductivityRow = z.infer<typeof PickerProductivityRowSchema>;
