import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { EnvironmentTypeSchema } from '../wh01/zone.contract.js';

export const ContractStatusSchema = z.enum([
  'draft',
  'pending_approval',
  'active',
  'superseded',
  'expired',
  'terminated',
]);
export type ContractStatus = z.infer<typeof ContractStatusSchema>;

export const BillingFrequencySchema = z.enum(['weekly', 'biweekly', 'monthly', 'custom_cycle']);
export type BillingFrequency = z.infer<typeof BillingFrequencySchema>;

export const ChargeCategorySchema = z.enum(['storage', 'handling', 'packaging', 'special']);
export type ChargeCategory = z.infer<typeof ChargeCategorySchema>;

export const RateBillingUnitSchema = z.enum([
  'pallet_day',
  'bin_day',
  'cbm_day',
  'sqft_month',
  'unit',
  'carton',
  'pallet',
  'order',
  'hour',
]);
export type RateBillingUnit = z.infer<typeof RateBillingUnitSchema>;

export const RateCardRuleSchema = z.object({
  id: UuidSchema,
  contractId: UuidSchema,
  chargeCategory: ChargeCategorySchema,
  activityType: z.string().min(2).max(48),
  billingUnit: RateBillingUnitSchema,
  rateAmount: z.number().nonnegative(),
  environmentFilter: EnvironmentTypeSchema.nullable(),
  createdAt: IsoTimestampSchema,
});
export type RateCardRule = z.infer<typeof RateCardRuleSchema>;

export const CreateRateCardRuleSchema = z.object({
  chargeCategory: ChargeCategorySchema,
  activityType: z.string().trim().min(2).max(48),
  billingUnit: RateBillingUnitSchema,
  rateAmount: z.coerce.number().nonnegative(),
  environmentFilter: EnvironmentTypeSchema.nullable().optional(),
});
export type CreateRateCardRuleInput = z.infer<typeof CreateRateCardRuleSchema>;

export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const ClientContractSchema = z.object({
  id: UuidSchema,
  clientId: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  contractNumber: z.string().min(3).max(64),
  version: z.number().int().min(1),
  status: ContractStatusSchema,
  effectiveDate: IsoDateSchema,
  expiryDate: IsoDateSchema.nullable(),
  billingFrequency: BillingFrequencySchema,
  freeStorageDays: z.number().int().min(0),
  minimumBillingAmount: z.number().nonnegative(),
  createdBy: z.string(),
  approvedBy: z.string().nullable(),
  approvedAt: IsoTimestampSchema.nullable(),
  rejectionReason: z.string().nullable(),
  terminationReason: z.string().nullable(),
  rules: z.array(RateCardRuleSchema).optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ClientContract = z.infer<typeof ClientContractSchema>;

export const CreateClientContractSchema = z
  .object({
    warehouseId: UuidSchema,
    contractNumber: z.string().trim().toUpperCase().min(3).max(64),
    effectiveDate: IsoDateSchema,
    expiryDate: IsoDateSchema.nullable().optional(),
    billingFrequency: BillingFrequencySchema.default('monthly'),
    freeStorageDays: z.coerce.number().int().min(0).default(0),
    minimumBillingAmount: z.coerce.number().nonnegative().default(0),
    rules: z.array(CreateRateCardRuleSchema).default([]),
  })
  .superRefine((val, ctx) => {
    if (val.expiryDate && val.expiryDate < val.effectiveDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiryDate'],
        message: 'expiryDate must be greater than or equal to effectiveDate.',
      });
    }
  });
export type CreateClientContractInput = z.infer<typeof CreateClientContractSchema>;

export const ContractReasonSchema = z.object({
  reason: z.string().trim().min(5).max(300),
});
export type ContractReasonInput = z.infer<typeof ContractReasonSchema>;

export const AmendContractSchema = z
  .object({
    effectiveDate: IsoDateSchema,
    expiryDate: IsoDateSchema.nullable().optional(),
    billingFrequency: BillingFrequencySchema.optional(),
    freeStorageDays: z.coerce.number().int().min(0).optional(),
    minimumBillingAmount: z.coerce.number().nonnegative().optional(),
    reason: z.string().trim().min(5).max(300),
  })
  .superRefine((val, ctx) => {
    if (val.expiryDate && val.expiryDate < val.effectiveDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiryDate'],
        message: 'expiryDate must be greater than or equal to effectiveDate.',
      });
    }
  });
export type AmendContractInput = z.infer<typeof AmendContractSchema>;

export const ContractResponseSchema = createApiSuccessSchema(ClientContractSchema);
export const ContractListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(ClientContractSchema),
);
export const RateCardRuleResponseSchema = createApiSuccessSchema(RateCardRuleSchema);
