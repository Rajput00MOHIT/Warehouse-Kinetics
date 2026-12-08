import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { CodePattern } from './warehouse.contract.js';

export const EnvironmentTypeSchema = z.enum([
  'ambient',
  'chilled',
  'frozen',
  'climate_controlled',
]);
export type EnvironmentType = z.infer<typeof EnvironmentTypeSchema>;

export const HazardClassSchema = z.enum([
  'non_hazardous',
  'flammable',
  'corrosive',
  'fragile',
  'high_value',
]);
export type HazardClass = z.infer<typeof HazardClassSchema>;

export const ClientAllocationModeSchema = z.enum(['shared', 'dedicated']);
export type ClientAllocationMode = z.infer<typeof ClientAllocationModeSchema>;

export const ZoneStatusSchema = z.enum(['active', 'blocked', 'inactive']);
export type ZoneStatus = z.infer<typeof ZoneStatusSchema>;

export const ZoneSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  code: z.string().regex(CodePattern),
  name: z.string().min(2).max(120),
  environmentType: EnvironmentTypeSchema,
  hazardClass: HazardClassSchema,
  clientAllocationMode: ClientAllocationModeSchema,
  defaultClientId: UuidSchema.nullable(),
  defaultClientCode: z.string().nullable().optional(),
  status: ZoneStatusSchema,
  blockReason: z.string().nullable(),
  zoneGroup: z.string().nullable().optional(),
  operationalPurpose: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type Zone = z.infer<typeof ZoneSchema>;

export const CreateZoneSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(CodePattern, 'Uppercase alphanumeric, 2-48 chars'),
    name: z.string().trim().min(2).max(120),
    environmentType: EnvironmentTypeSchema.default('ambient'),
    hazardClass: HazardClassSchema.default('non_hazardous'),
    clientAllocationMode: ClientAllocationModeSchema.default('shared'),
    defaultClientId: UuidSchema.nullable().optional(),
    zoneGroup: z.string().trim().max(48).nullable().optional(),
    operationalPurpose: z.string().trim().max(48).nullable().optional(),
    description: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.clientAllocationMode === 'dedicated' && !val.defaultClientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultClientId'],
        message: 'defaultClientId is required when clientAllocationMode is dedicated.',
      });
    }
    if (val.clientAllocationMode === 'shared' && val.defaultClientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultClientId'],
        message: 'defaultClientId must be empty when clientAllocationMode is shared.',
      });
    }
  });
export type CreateZoneInput = z.infer<typeof CreateZoneSchema>;

export const UpdateZoneSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    environmentType: EnvironmentTypeSchema.optional(),
    hazardClass: HazardClassSchema.optional(),
    clientAllocationMode: ClientAllocationModeSchema.optional(),
    defaultClientId: UuidSchema.nullable().optional(),
    zoneGroup: z.string().trim().max(48).nullable().optional(),
    operationalPurpose: z.string().trim().max(48).nullable().optional(),
    description: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.clientAllocationMode === 'dedicated' && !val.defaultClientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultClientId'],
        message: 'defaultClientId is required when clientAllocationMode is dedicated.',
      });
    }
    if (val.clientAllocationMode === 'shared' && val.defaultClientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultClientId'],
        message: 'defaultClientId must be empty when clientAllocationMode is shared.',
      });
    }
  });
export type UpdateZoneInput = z.infer<typeof UpdateZoneSchema>;

export const ZoneStatusChangeSchema = z.object({
  status: ZoneStatusSchema,
  reason: z.string().trim().min(5).max(300),
});
export type ZoneStatusChangeInput = z.infer<typeof ZoneStatusChangeSchema>;

export const ZoneResponseSchema = createApiSuccessSchema(ZoneSchema);
export const ZoneListResponseSchema = createApiSuccessSchema(createPaginatedResponseSchema(ZoneSchema));
