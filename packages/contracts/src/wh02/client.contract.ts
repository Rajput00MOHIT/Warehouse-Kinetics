import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { CodePattern } from '../wh01/warehouse.contract.js';

export const IndiaGstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const ClientStatusSchema = z.enum(['onboarding', 'active', 'suspended', 'offboarded']);
export type ClientStatus = z.infer<typeof ClientStatusSchema>;

export const TaxIdTypeSchema = z.enum(['IN_GSTIN', 'IN_PAN', 'VAT', 'EIN', 'OTHER']);
export type TaxIdType = z.infer<typeof TaxIdTypeSchema>;

export const ClientContactRoleSchema = z.enum(['operations', 'billing', 'admin']);
export type ClientContactRole = z.infer<typeof ClientContactRoleSchema>;

export const AllocationOwnershipRuleSchema = z.enum(['dedicated_only', 'shared_allowed']);
export type AllocationOwnershipRule = z.infer<typeof AllocationOwnershipRuleSchema>;

export const ClientSchema = z.object({
  id: UuidSchema,
  code: z.string().regex(CodePattern),
  legalName: z.string().min(2).max(160),
  displayName: z.string().min(2).max(120),
  status: ClientStatusSchema,
  taxCountry: z.string().length(2).nullable(),
  taxIdType: TaxIdTypeSchema.nullable(),
  taxIdentifier: z.string().max(64).nullable(),
  billingEmail: z.string().email(),
  billingAddress: z.string().min(4).max(500),
  currency: z.string().length(3),
  allocationCount: z.number().int().min(0).optional(),
  activeContractCount: z.number().int().min(0).optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type Client = z.infer<typeof ClientSchema>;

function validateTaxFields(
  val: {
    taxIdType?: TaxIdType | null | undefined;
    taxIdentifier?: string | null | undefined;
  },
  ctx: z.RefinementCtx,
) {
  if (val.taxIdType === 'IN_GSTIN' && val.taxIdentifier) {
    if (!IndiaGstinPattern.test(val.taxIdentifier.trim().toUpperCase())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['taxIdentifier'],
        message: 'Invalid 15-character India GSTIN format (e.g. 27AAAPA1234A1Z5).',
      });
    }
  }
}

export const CreateClientSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(CodePattern, 'Uppercase alphanumeric, 2-48 chars'),
    legalName: z.string().trim().min(2).max(160),
    displayName: z.string().trim().min(2).max(120),
    taxCountry: z.string().trim().toUpperCase().length(2).nullable().optional(),
    taxIdType: TaxIdTypeSchema.nullable().optional(),
    taxIdentifier: z.string().trim().toUpperCase().max(64).nullable().optional(),
    billingEmail: z.string().trim().email(),
    billingAddress: z.string().trim().min(4).max(500),
    currency: z.string().trim().toUpperCase().length(3).default('INR'),
  })
  .superRefine(validateTaxFields);
export type CreateClientInput = z.infer<typeof CreateClientSchema>;

export const UpdateClientSchema = z
  .object({
    legalName: z.string().trim().min(2).max(160).optional(),
    displayName: z.string().trim().min(2).max(120).optional(),
    taxCountry: z.string().trim().toUpperCase().length(2).nullable().optional(),
    taxIdType: TaxIdTypeSchema.nullable().optional(),
    taxIdentifier: z.string().trim().toUpperCase().max(64).nullable().optional(),
    billingEmail: z.string().trim().email().optional(),
    billingAddress: z.string().trim().min(4).max(500).optional(),
    currency: z.string().trim().toUpperCase().length(3).optional(),
  })
  .superRefine(validateTaxFields);
export type UpdateClientInput = z.infer<typeof UpdateClientSchema>;

export const ClientStatusChangeSchema = z.object({
  status: ClientStatusSchema,
  reason: z.string().trim().min(5).max(300),
});
export type ClientStatusChangeInput = z.infer<typeof ClientStatusChangeSchema>;

export const ClientListQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  status: ClientStatusSchema.optional(),
  warehouseId: UuidSchema.optional(),
  allocatedToMyWarehouses: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional(),
});
export type ClientListQuery = z.infer<typeof ClientListQuerySchema>;

export const ClientContactSchema = z.object({
  id: UuidSchema,
  clientId: UuidSchema,
  name: z.string().min(2).max(120),
  role: ClientContactRoleSchema,
  email: z.string().email(),
  phone: z.string().max(32).nullable(),
  isPrimary: z.boolean(),
  createdAt: IsoTimestampSchema,
});
export type ClientContact = z.infer<typeof ClientContactSchema>;

export const CreateClientContactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  role: ClientContactRoleSchema,
  email: z.string().trim().email(),
  phone: z.string().trim().max(32).nullable().optional(),
  isPrimary: z.boolean().default(false),
});
export type CreateClientContactInput = z.infer<typeof CreateClientContactSchema>;

export const ClientWarehouseAllocationSchema = z.object({
  id: UuidSchema,
  clientId: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  warehouseName: z.string().optional(),
  ownershipRule: AllocationOwnershipRuleSchema,
  isActive: z.boolean(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ClientWarehouseAllocation = z.infer<typeof ClientWarehouseAllocationSchema>;

export const CreateClientAllocationSchema = z.object({
  warehouseId: UuidSchema,
  ownershipRule: AllocationOwnershipRuleSchema.default('shared_allowed'),
});
export type CreateClientAllocationInput = z.infer<typeof CreateClientAllocationSchema>;

export const ClientResponseSchema = createApiSuccessSchema(ClientSchema);
export const ClientListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(ClientSchema),
);
export const ClientContactResponseSchema = createApiSuccessSchema(ClientContactSchema);
export const ClientAllocationResponseSchema = createApiSuccessSchema(ClientWarehouseAllocationSchema);
