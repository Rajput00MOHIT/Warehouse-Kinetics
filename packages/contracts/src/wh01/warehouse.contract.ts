import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';

export const CodePattern = /^[A-Z0-9][A-Z0-9_-]{1,47}$/;

export function isValidGs1Gln(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(value[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const expected = (10 - (sum % 10)) % 10;
  return Number(value[12]) === expected;
}

export const OptionalGlnSchema = z
  .string()
  .trim()
  .regex(/^\d{13}$/, 'GLN must be exactly 13 numeric digits')
  .refine(isValidGs1Gln, { message: 'Invalid GS1 GLN check digit' })
  .nullable()
  .optional();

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

export const ShiftSchema = z
  .object({
    name: z.string().trim().min(1, 'Shift name is required').max(40),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM (24h)'),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM (24h)'),
    isOvernight: z.boolean().optional(),
    durationMinutes: z.number().int().positive().optional(),
  })
  .refine((s) => s.startTime !== s.endTime, {
    message: 'Shift start and end time cannot be identical',
  });
export type Shift = z.infer<typeof ShiftSchema>;

function hasUniqueShiftNames(shifts: Array<{ name: string }>): boolean {
  const seen = new Set<string>();
  for (const s of shifts) {
    const key = s.name.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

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
  description: z.string().nullable().optional(),
  gln: z.string().nullable().optional(),
  contactName: z.string().nullable().optional(),
  contactEmail: z.string().nullable().optional(),
  contactPhone: z.string().nullable().optional(),
  maintenanceUntil: IsoTimestampSchema.nullable().optional(),
  maintenanceReason: z.string().nullable().optional(),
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
    .min(1, 'At least one shift is required')
    .refine(hasUniqueShiftNames, { message: 'Shift names must be unique within a warehouse' })
    .default([{ name: 'General Shift', startTime: '09:00', endTime: '18:00' }]),
  addressLine1: z.string().trim().min(2).max(200),
  addressLine2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  postalCode: z.string().trim().min(3).max(20),
  country: z.string().trim().toUpperCase().length(2).default('IN'),
  dockCount: z.coerce.number().int().min(0).default(0),
  description: z.string().trim().max(500).nullable().optional(),
  gln: OptionalGlnSchema,
  contactName: z.string().trim().max(120).nullable().optional(),
  contactEmail: z.string().trim().email('Invalid contact email').max(160).nullable().optional(),
  contactPhone: z.string().trim().max(40).nullable().optional(),
  activateImmediately: z.boolean().default(true),
});
export type CreateWarehouseInput = z.infer<typeof CreateWarehouseSchema>;

export const UpdateWarehouseSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  warehouseType: WarehouseTypeSchema.optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  workingDays: z.array(WorkingDaySchema).min(1).optional(),
  shifts: z
    .array(ShiftSchema)
    .min(1, 'At least one shift is required')
    .refine(hasUniqueShiftNames, { message: 'Shift names must be unique within a warehouse' })
    .optional(),
  addressLine1: z.string().trim().min(2).max(200).optional(),
  addressLine2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().min(2).max(80).optional(),
  postalCode: z.string().trim().min(3).max(20).optional(),
  country: z.string().trim().toUpperCase().length(2).optional(),
  dockCount: z.coerce.number().int().min(0).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  gln: OptionalGlnSchema,
  contactName: z.string().trim().max(120).nullable().optional(),
  contactEmail: z.string().trim().email('Invalid contact email').max(160).nullable().optional(),
  contactPhone: z.string().trim().max(40).nullable().optional(),
});
export type UpdateWarehouseInput = z.infer<typeof UpdateWarehouseSchema>;

export const WarehouseStatusChangeSchema = z.object({
  status: WarehouseStatusSchema,
  reason: z.string().trim().min(5).max(300),
  maintenanceUntil: IsoTimestampSchema.nullable().optional(),
});
export type WarehouseStatusChangeInput = z.infer<typeof WarehouseStatusChangeSchema>;

export const WarehouseListQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  status: WarehouseStatusSchema.optional(),
  warehouseType: WarehouseTypeSchema.optional(),
  clientId: UuidSchema.optional(),
});
export type WarehouseListQuery = z.infer<typeof WarehouseListQuerySchema>;

export const WarehouseReadinessIssueSchema = z.object({
  code: z.string(),
  category: z.enum([
    'identity',
    'address_config',
    'zones',
    'locations',
    'operational_areas',
    'capacity',
    'identification',
    'client_allocation',
  ]),
  severity: z.enum(['blocking', 'warning', 'informational']),
  message: z.string(),
  whyItMatters: z.string(),
  affectedWorkflow: z.string(),
  recommendedCorrection: z.string(),
});
export type WarehouseReadinessIssue = z.infer<typeof WarehouseReadinessIssueSchema>;

export const WarehouseReadinessReportSchema = z.object({
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  status: WarehouseStatusSchema,
  canActivate: z.boolean(),
  blockingCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  informationalCount: z.number().int().min(0),
  categories: z.object({
    identity: z.boolean(),
    addressConfig: z.boolean(),
    zones: z.boolean(),
    locations: z.boolean(),
    operationalAreas: z.boolean(),
    capacity: z.boolean(),
    identification: z.boolean(),
    clientAllocation: z.boolean(),
  }),
  issues: z.array(WarehouseReadinessIssueSchema),
});
export type WarehouseReadinessReport = z.infer<typeof WarehouseReadinessReportSchema>;

export const WarehouseResponseSchema = createApiSuccessSchema(WarehouseSchema);
export const WarehouseListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(WarehouseSchema),
);
