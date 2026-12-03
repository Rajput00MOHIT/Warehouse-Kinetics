import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema } from '../common/pagination.js';

export const PickWaveTypeSchema = z.enum([
  'batch',
  'cluster',
  'priority',
  'carrier_cutoff',
]);
export type PickWaveType = z.infer<typeof PickWaveTypeSchema>;

export const PickWaveStatusSchema = z.enum([
  'draft',
  'released',
  'in_progress',
  'completed',
  'cancelled',
]);
export type PickWaveStatus = z.infer<typeof PickWaveStatusSchema>;

export const PickWaveOrderItemSchema = z.object({
  id: UuidSchema,
  waveId: UuidSchema,
  orderId: UuidSchema,
  orderNumber: z.string(),
  orderStatus: z.string(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  toteCode: z.string().nullable(),
  pickTaskId: UuidSchema.nullable(),
  pickTaskNumber: z.string().nullable(),
  pickTaskStatus: z.string().nullable(),
});
export type PickWaveOrderItem = z.infer<typeof PickWaveOrderItemSchema>;

export const WaveConsolidatedPickLineSchema = z.object({
  key: z.string(),
  locationId: UuidSchema,
  locationCode: z.string(),
  productId: UuidSchema,
  skuCode: z.string(),
  productName: z.string(),
  batchNumber: z.string().nullable(),
  totalRequiredQty: z.number().nonnegative(),
  totalPickedQty: z.number().nonnegative(),
  remainingQty: z.number().nonnegative(),
  allocations: z.array(
    z.object({
      pickTaskId: UuidSchema,
      pickTaskLineId: UuidSchema,
      orderId: UuidSchema,
      orderNumber: z.string(),
      toteCode: z.string().nullable(),
      requiredQty: z.number().nonnegative(),
      pickedQty: z.number().nonnegative(),
      remainingQty: z.number().nonnegative(),
      lineVersion: z.number().int().positive(),
    }),
  ),
});
export type WaveConsolidatedPickLine = z.infer<typeof WaveConsolidatedPickLineSchema>;

export const PickWaveSchema = z.object({
  id: UuidSchema,
  waveNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  waveType: PickWaveTypeSchema,
  status: PickWaveStatusSchema,
  priority: z.enum(['normal', 'high', 'urgent']),
  cutoffAt: IsoTimestampSchema.nullable(),
  assignedTo: UuidSchema.nullable(),
  notes: z.string().nullable(),
  releasedAt: IsoTimestampSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
  cancelledAt: IsoTimestampSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  orderCount: z.number().int().nonnegative().optional(),
  routeMode: z.enum(['spatial_optimized', 'fallback_code_order']).optional(),
  routeDistanceM: z.number().nonnegative().nullable().optional(),
  missingLocationCodes: z.array(z.string()).optional(),
  unreachableLocationCodes: z.array(z.string()).optional(),
  orders: z.array(PickWaveOrderItemSchema).optional(),
  consolidatedLines: z.array(WaveConsolidatedPickLineSchema).optional(),
});
export type PickWave = z.infer<typeof PickWaveSchema>;

export const CreatePickWaveOrderInputSchema = z.object({
  orderId: UuidSchema,
  toteCode: z.string().trim().min(1).max(32).optional(),
});

export const CreatePickWaveSchema = z.object({
  warehouseId: UuidSchema,
  waveType: PickWaveTypeSchema.default('batch'),
  priority: z.enum(['normal', 'high', 'urgent']).default('normal'),
  cutoffAt: IsoTimestampSchema.nullable().optional(),
  notes: z.string().trim().max(500).optional(),
  orders: z.array(CreatePickWaveOrderInputSchema).min(1).max(100),
});
export type CreatePickWaveInput = z.infer<typeof CreatePickWaveSchema>;

export const AssignPickWaveSchema = z.object({
  assignToUserId: UuidSchema,
});
export type AssignPickWaveInput = z.infer<typeof AssignPickWaveSchema>;

export const ConfirmWaveBatchPickSchema = z.object({
  locationId: UuidSchema,
  productId: UuidSchema,
  batchNumber: z.string().nullable().optional(),
  pickedQtyBase: z.number().positive(),
  idempotencyKey: z.string().trim().min(1).max(128),
});
export type ConfirmWaveBatchPickInput = z.infer<typeof ConfirmWaveBatchPickSchema>;

export const CancelPickWaveSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});
export type CancelPickWaveInput = z.infer<typeof CancelPickWaveSchema>;

export const ListPickWavesQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  status: PickWaveStatusSchema.optional(),
  waveType: PickWaveTypeSchema.optional(),
  search: z.string().trim().max(120).optional(),
});
export type ListPickWavesQuery = z.infer<typeof ListPickWavesQuerySchema>;
