import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const ReplenishmentPolicyTypeSchema = z.enum([
  'min_max',
  'fixed_qty',
  'demand_triggered',
  'wave_triggered',
  'priority',
  'emergency',
]);
export type ReplenishmentPolicyType = z.infer<typeof ReplenishmentPolicyTypeSchema>;

export const ReplenishmentPrioritySchema = z.enum([
  'low',
  'normal',
  'high',
  'urgent',
  'emergency',
]);
export type ReplenishmentPriority = z.infer<typeof ReplenishmentPrioritySchema>;

export const ReplenishmentStatusSchema = z.enum([
  'suggested',
  'planned',
  'assigned',
  'in_progress',
  'completed',
  'partially_completed',
  'cancelled',
  'failed',
]);
export type ReplenishmentStatus = z.infer<typeof ReplenishmentStatusSchema>;

export const ReplenishmentPolicySchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientName: z.string().optional(),
  productId: UuidSchema,
  sku: z.string().optional(),
  productName: z.string().optional(),
  pickLocationId: UuidSchema,
  pickLocationCode: z.string().optional(),
  policyType: ReplenishmentPolicyTypeSchema,
  minQtyBase: z.number().nonnegative(),
  maxQtyBase: z.number().nonnegative(),
  fixedQtyBase: z.number().positive().nullable(),
  leadTimeHours: z.number().int().nonnegative(),
  isActive: z.boolean(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ReplenishmentPolicy = z.infer<typeof ReplenishmentPolicySchema>;

export const CreateReplenishmentPolicyRequestSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  pickLocationId: UuidSchema,
  policyType: ReplenishmentPolicyTypeSchema.default('min_max'),
  minQtyBase: z.number().nonnegative().default(0),
  maxQtyBase: z.number().nonnegative().default(0),
  fixedQtyBase: z.number().positive().nullable().optional(),
  leadTimeHours: z.number().int().nonnegative().default(4),
  isActive: z.boolean().default(true),
});
export type CreateReplenishmentPolicyRequest = z.infer<typeof CreateReplenishmentPolicyRequestSchema>;

export const UpdateReplenishmentPolicyRequestSchema = z.object({
  minQtyBase: z.number().nonnegative().optional(),
  maxQtyBase: z.number().nonnegative().optional(),
  fixedQtyBase: z.number().positive().nullable().optional(),
  leadTimeHours: z.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
  version: z.number().int().positive().optional(),
});
export type UpdateReplenishmentPolicyRequest = z.infer<typeof UpdateReplenishmentPolicyRequestSchema>;

export const ReplenishmentRecommendationSchema = z.object({
  id: UuidSchema,
  recommendationNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  clientName: z.string().optional(),
  productId: UuidSchema,
  sku: z.string().optional(),
  productName: z.string().optional(),
  policyId: UuidSchema.nullable(),
  policyType: ReplenishmentPolicyTypeSchema.nullable().optional(),
  waveId: UuidSchema.nullable(),
  waveNumber: z.string().nullable().optional(),
  destinationLocationId: UuidSchema,
  destinationLocationCode: z.string().optional(),
  suggestedSourceLocationId: UuidSchema.nullable(),
  suggestedSourceLocationCode: z.string().nullable().optional(),
  actualSourceLocationId: UuidSchema.nullable(),
  actualSourceLocationCode: z.string().nullable().optional(),
  stockState: z.string(),
  batchNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  currentPickQtyBase: z.number().nonnegative(),
  reservedPickQtyBase: z.number().nonnegative(),
  outstandingDemandQtyBase: z.number().nonnegative(),
  pickCount30d: z.number().int().nonnegative(),
  abcClass: z.string(),
  recommendedQtyBase: z.number().positive(),
  movedQtyBase: z.number().nonnegative(),
  remainingQtyBase: z.number().nonnegative(),
  priority: ReplenishmentPrioritySchema,
  status: ReplenishmentStatusSchema,
  assignedTo: UuidSchema.nullable(),
  sourceDistanceM: z.number().nullable(),
  calculationSummary: z.record(z.unknown()),
  explanation: z.string(),
  failureReason: z.string().nullable(),
  cancelReason: z.string().nullable(),
  movementExecutionId: UuidSchema.nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ReplenishmentRecommendation = z.infer<typeof ReplenishmentRecommendationSchema>;

export const EvaluateReplenishmentRequestSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema.optional(),
  waveId: UuidSchema.optional(),
  includeDemandTriggered: z.boolean().default(true),
  autoPlan: z.boolean().default(false),
});
export type EvaluateReplenishmentRequest = z.infer<typeof EvaluateReplenishmentRequestSchema>;

export const EvaluateReplenishmentResponseSchema = z.object({
  evaluatedPolicies: z.number().int().nonnegative(),
  evaluatedWaveLines: z.number().int().nonnegative(),
  createdCount: z.number().int().nonnegative(),
  skippedExistingCount: z.number().int().nonnegative(),
  recommendations: z.array(ReplenishmentRecommendationSchema),
});
export type EvaluateReplenishmentResponse = z.infer<typeof EvaluateReplenishmentResponseSchema>;

export const AssignReplenishmentRequestSchema = z.object({
  assignedTo: UuidSchema.optional(),
});
export type AssignReplenishmentRequest = z.infer<typeof AssignReplenishmentRequestSchema>;

export const ExecuteReplenishmentRequestSchema = z.object({
  sourceLocationId: UuidSchema.optional(),
  destinationLocationId: UuidSchema.optional(),
  qtyBase: z.number().positive().optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
  notes: z.string().max(500).optional(),
});
export type ExecuteReplenishmentRequest = z.infer<typeof ExecuteReplenishmentRequestSchema>;

export const CancelReplenishmentRequestSchema = z.object({
  reason: z.string().min(1).max(500),
});
export type CancelReplenishmentRequest = z.infer<typeof CancelReplenishmentRequestSchema>;

export const ReplenishmentSummarySchema = z.object({
  warehouseId: UuidSchema,
  suggestedCount: z.number().int().nonnegative(),
  plannedCount: z.number().int().nonnegative(),
  activeCount: z.number().int().nonnegative(),
  completedCount: z.number().int().nonnegative(),
  partiallyCompletedCount: z.number().int().nonnegative(),
  urgentOrEmergencyCount: z.number().int().nonnegative(),
  totalRecommendedQtyBase: z.number().nonnegative(),
  totalMovedQtyBase: z.number().nonnegative(),
  activePolicyCount: z.number().int().nonnegative(),
});
export type ReplenishmentSummary = z.infer<typeof ReplenishmentSummarySchema>;

export const WaveReplenishmentShortfallSchema = z.object({
  productId: UuidSchema,
  sku: z.string(),
  productName: z.string(),
  locationId: UuidSchema,
  locationCode: z.string(),
  requiredQtyBase: z.number().positive(),
  availablePickQtyBase: z.number().nonnegative(),
  shortfallQtyBase: z.number().positive(),
});
export type WaveReplenishmentShortfall = z.infer<typeof WaveReplenishmentShortfallSchema>;

export const WaveReplenishmentCheckSchema = z.object({
  waveId: UuidSchema,
  waveNumber: z.string(),
  warehouseId: UuidSchema,
  readyForRelease: z.boolean(),
  shortfalls: z.array(WaveReplenishmentShortfallSchema),
});
export type WaveReplenishmentCheck = z.infer<typeof WaveReplenishmentCheckSchema>;
