import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema } from '../common/pagination.js';

export const SlottingReasonCodeSchema = z.enum([
  'zone_mismatch',
  'over_capacity',
  'velocity_mismatch',
  'consolidation',
]);
export type SlottingReasonCode = z.infer<typeof SlottingReasonCodeSchema>;

export const SlottingRecommendationStatusSchema = z.enum([
  'draft',
  'approved',
  'rejected',
  'executed',
  'failed',
  'stale',
]);
export type SlottingRecommendationStatus = z.infer<typeof SlottingRecommendationStatusSchema>;

export const SlottingAbcClassSchema = z.enum(['A', 'B', 'C']);
export type SlottingAbcClass = z.infer<typeof SlottingAbcClassSchema>;

export const SlottingAnalysisRunSchema = z.object({
  id: UuidSchema,
  runNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  status: z.enum(['completed', 'failed']),
  skusAnalyzed: z.number().int().nonnegative(),
  locationsAnalyzed: z.number().int().nonnegative(),
  recommendationsGenerated: z.number().int().nonnegative(),
  overCapacityCount: z.number().int().nonnegative(),
  incompatibleCount: z.number().int().nonnegative(),
  velocityMismatchCount: z.number().int().nonnegative(),
  consolidationCount: z.number().int().nonnegative(),
  createdAt: IsoTimestampSchema,
});
export type SlottingAnalysisRun = z.infer<typeof SlottingAnalysisRunSchema>;

export const SlottingRecommendationSchema = z.object({
  id: UuidSchema,
  recommendationNumber: z.string(),
  runId: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  productId: UuidSchema,
  skuCode: z.string(),
  productName: z.string(),
  fromLocationId: UuidSchema,
  fromLocationCode: z.string(),
  fromLocationType: z.string().optional(),
  toLocationId: UuidSchema,
  toLocationCode: z.string(),
  toLocationType: z.string().optional(),
  stockState: z.string(),
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  recommendedQtyBase: z.number().positive(),
  reasonCode: SlottingReasonCodeSchema,
  abcClass: SlottingAbcClassSchema,
  pickCount30d: z.number().int().nonnegative(),
  priority: z.enum(['high', 'medium', 'low']),
  explanation: z.string(),
  expectedBenefit: z.string(),
  status: SlottingRecommendationStatusSchema,
  reviewedAt: IsoTimestampSchema.nullable(),
  reviewNotes: z.string().nullable(),
  executedAt: IsoTimestampSchema.nullable(),
  movementExecutionId: UuidSchema.nullable(),
  failureReason: z.string().nullable(),
  currentDistanceM: z.number().nonnegative().nullable().optional(),
  proposedDistanceM: z.number().nonnegative().nullable().optional(),
  distanceReductionM: z.number().nullable().optional(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
});
export type SlottingRecommendation = z.infer<typeof SlottingRecommendationSchema>;

export const RunSlottingAnalysisSchema = z.object({
  warehouseId: UuidSchema,
});
export type RunSlottingAnalysisInput = z.infer<typeof RunSlottingAnalysisSchema>;

export const ReviewSlottingRecommendationSchema = z.object({
  notes: z.string().trim().max(500).optional(),
  version: z.number().int().positive(),
});
export type ReviewSlottingRecommendationInput = z.infer<typeof ReviewSlottingRecommendationSchema>;

export const ExecuteSlottingRecommendationSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(128),
  version: z.number().int().positive(),
});
export type ExecuteSlottingRecommendationInput = z.infer<typeof ExecuteSlottingRecommendationSchema>;

export const ListSlottingRecommendationsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  status: SlottingRecommendationStatusSchema.optional(),
  reasonCode: SlottingReasonCodeSchema.optional(),
  abcClass: SlottingAbcClassSchema.optional(),
  search: z.string().trim().max(120).optional(),
});
export type ListSlottingRecommendationsQuery = z.infer<typeof ListSlottingRecommendationsQuerySchema>;

export const SlottingSummarySchema = z.object({
  totalActiveRecommendations: z.number().int().nonnegative(),
  draftCount: z.number().int().nonnegative(),
  approvedCount: z.number().int().nonnegative(),
  executedCount: z.number().int().nonnegative(),
  staleOrFailedCount: z.number().int().nonnegative(),
  lastRunAt: IsoTimestampSchema.nullable(),
});
export type SlottingSummary = z.infer<typeof SlottingSummarySchema>;
