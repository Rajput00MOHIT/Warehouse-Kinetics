import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';

export const CodePattern = /^[A-Z0-9][A-Z0-9_-]{1,47}$/;

export const WarehouseTypeSchema = z.enum([
  'fulfilment_centre',
  '3pl_multi_client',
  'distribution_centre',
  'cold_storage',
  'manufacturing',
  'cross_dock',
  'general_storage',
]);
export type WarehouseType = z.infer<typeof WarehouseTypeSchema>;

export const WarehouseStatusSchema = z.enum(['draft', 'active', 'maintenance', 'inactive']);
export type WarehouseStatus = z.infer<typeof WarehouseStatusSchema>;

export const WorkingDaySchema = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
export type WorkingDay = z.infer<typeof WorkingDaySchema>;

export const ShiftSchema = z.object({
  name: z.string().trim().min(1).max(40),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM (24h)'),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM (24h)'),
});
export type Shift = z.infer<typeof ShiftSchema>;

export const WarehouseSchema = z.object({
  id: UuidSchema,
  code: z.string().regex(CodePattern),
  name: z.string().min(2).max(120),
  warehouseType: WarehouseTypeSchema,
  status: WarehouseStatusSchema,
  timezone: z.string().min(1).max(64),
  workingDays: z.array(WorkingDaySchema).min(1),
  shifts: z.array(ShiftSchema),
  addressLine1: z.string().min(2).max(200),
  addressLine2: z.string().max(200).nullable(),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  postalCode: z.string().min(3).max(20),
  country: z.string().min(2).max(2),
  dockCount: z.number().int().min(0),
  zoneCount: z.number().int().min(0).optional(),
  locationCount: z.number().int().min(0).optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type Warehouse = z.infer<typeof WarehouseSchema>;

export const CreateWarehouseSchema = z.object({
  code: z.string().trim().toUpperCase().regex(CodePattern, 'Uppercase alphanumeric, 2-48 chars'),
  name: z.string().trim().min(2).max(120),
  warehouseType: WarehouseTypeSchema.default('3pl_multi_client'),
  timezone: z.string().trim().min(1).max(64).default('Asia/Kolkata'),
  workingDays: z
    .array(WorkingDaySchema)
    .min(1)
    .default(['mon', 'tue', 'wed', 'thu', 'fri', 'sat']),
  shifts: z
    .array(ShiftSchema)
    .default([{ name: 'Day Shift', startTime: '09:00', endTime: '18:00' }]),
  addressLine1: z.string().trim().min(2).max(200),
  addressLine2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  postalCode: z.string().trim().min(3).max(20),
  country: z.string().trim().toUpperCase().length(2).default('IN'),
  dockCount: z.coerce.number().int().min(0).default(0),
  activateImmediately: z.boolean().default(true),
});
export type CreateWarehouseInput = z.infer<typeof CreateWarehouseSchema>;

export const UpdateWarehouseSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  warehouseType: WarehouseTypeSchema.optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  workingDays: z.array(WorkingDaySchema).min(1).optional(),
  shifts: z.array(ShiftSchema).optional(),
  addressLine1: z.string().trim().min(2).max(200).optional(),
  addressLine2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().min(2).max(80).optional(),
  postalCode: z.string().trim().min(3).max(20).optional(),
  country: z.string().trim().toUpperCase().length(2).optional(),
  dockCount: z.coerce.number().int().min(0).optional(),
});
export type UpdateWarehouseInput = z.infer<typeof UpdateWarehouseSchema>;

export const WarehouseStatusChangeSchema = z.object({
  status: WarehouseStatusSchema,
  reason: z.string().trim().min(5).max(300),
});
export type WarehouseStatusChangeInput = z.infer<typeof WarehouseStatusChangeSchema>;

export const WarehouseListQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  status: WarehouseStatusSchema.optional(),
  warehouseType: WarehouseTypeSchema.optional(),
});
export type WarehouseListQuery = z.infer<typeof WarehouseListQuerySchema>;

export const WarehouseResponseSchema = createApiSuccessSchema(WarehouseSchema);
export const WarehouseListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(WarehouseSchema),
);
