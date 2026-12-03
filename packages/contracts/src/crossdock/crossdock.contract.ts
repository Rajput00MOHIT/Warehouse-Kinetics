import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const CrossDockModeSchema = z.enum(['planned', 'opportunistic']);
export type CrossDockMode = z.infer<typeof CrossDockModeSchema>;

export const CrossDockStatusSchema = z.enum([
  'proposed_match',
  'confirmed',
  'staged',
  'partially_fulfilled',
  'ready_for_dispatch',
  'completed',
  'cancelled',
  'exception_hold',
]);
export type CrossDockStatus = z.infer<typeof CrossDockStatusSchema>;

export const CrossDockPlanSchema = z.object({
  id: UuidSchema,
  planNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  clientName: z.string().optional(),
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  mode: CrossDockModeSchema,
  inboundOrderId: UuidSchema,
  inboundNumber: z.string().optional(),
  inboundLineId: UuidSchema,
  receiptId: UuidSchema.nullable(),
  receiptLineId: UuidSchema.nullable(),
  outboundOrderId: UuidSchema,
  outboundOrderNumber: z.string().optional(),
  outboundLineId: UuidSchema,
  sourceLocationId: UuidSchema.nullable(),
  sourceLocationCode: z.string().nullable().optional(),
  stagingLocationId: UuidSchema.nullable(),
  stagingLocationCode: z.string().nullable().optional(),
  plannedQtyBase: z.number().positive(),
  receivedQtyBase: z.number().nonnegative(),
  stagedQtyBase: z.number().nonnegative(),
  dispatchedQtyBase: z.number().nonnegative(),
  status: CrossDockStatusSchema,
  eligibilityStatus: z.enum(['eligible', 'partially_eligible', 'ineligible']),
  explanation: z.string(),
  exceptionReason: z.string().nullable(),
  cancelReason: z.string().nullable(),
  movementExecutionId: UuidSchema.nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type CrossDockPlan = z.infer<typeof CrossDockPlanSchema>;

export const CrossDockSummarySchema = z.object({
  warehouseId: UuidSchema,
  proposedCount: z.number().int().nonnegative(),
  confirmedCount: z.number().int().nonnegative(),
  stagedCount: z.number().int().nonnegative(),
  readyForDispatchCount: z.number().int().nonnegative(),
  completedCount: z.number().int().nonnegative(),
  exceptionCount: z.number().int().nonnegative(),
  totalPlannedQtyBase: z.number().nonnegative(),
  totalStagedQtyBase: z.number().nonnegative(),
});
export type CrossDockSummary = z.infer<typeof CrossDockSummarySchema>;

export const MatchCrossDockRequestSchema = z.object({
  warehouseId: UuidSchema,
  mode: CrossDockModeSchema,
  inboundOrderId: UuidSchema.optional(),
  receiptId: UuidSchema.optional(),
  stagingLocationId: UuidSchema.optional(),
});
export type MatchCrossDockRequest = z.infer<typeof MatchCrossDockRequestSchema>;

export const MatchCrossDockResponseSchema = z.object({
  createdCount: z.number().int().nonnegative(),
  plans: z.array(CrossDockPlanSchema),
  ineligibleReasons: z.array(z.string()),
});
export type MatchCrossDockResponse = z.infer<typeof MatchCrossDockResponseSchema>;

export const ExecuteCrossDockStageRequestSchema = z.object({
  stagingLocationId: UuidSchema.optional(),
  qtyBase: z.number().positive().optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export type ExecuteCrossDockStageRequest = z.infer<typeof ExecuteCrossDockStageRequestSchema>;

export const CancelCrossDockRequestSchema = z.object({
  reason: z.string().min(1).max(500),
});
export type CancelCrossDockRequest = z.infer<typeof CancelCrossDockRequestSchema>;
