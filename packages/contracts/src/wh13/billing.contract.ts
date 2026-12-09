import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { ChargeCategorySchema } from '../wh02/contract.contract.js';

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date');

export const BillingSourceModuleSchema = z.enum([
  'wh04',
  'wh05',
  'wh06',
  'wh09',
  'wh10',
  'wh11',
  'wh12',
  'wh13',
]);
export type BillingSourceModule = z.infer<typeof BillingSourceModuleSchema>;

export const BillingActivityTypeSchema = z.enum([
  'inbound_receiving',
  'putaway',
  'storage_daily_bin',
  'storage_daily_unit',
  'picking',
  'packing_carton',
  'dispatch_order',
  'return_intake',
  'return_disposition',
  'vas_manual',
]);
export type BillingActivityType = z.infer<typeof BillingActivityTypeSchema>;

export const BillingUnitSchema = z.enum(['bin_day', 'unit', 'carton', 'order', 'hour']);
export type BillingUnit = z.infer<typeof BillingUnitSchema>;

export const BillableEventStatusSchema = z.enum([
  'detected',
  'validated',
  'held_missing_rate',
  'held_exception',
  'rated',
  'included_in_run',
  'finalized',
  'excluded',
]);
export type BillableEventStatus = z.infer<typeof BillableEventStatusSchema>;

export const BillingRunStatusSchema = z.enum([
  'draft',
  'calculating',
  'pending_review',
  'approved',
  'finalized',
  'failed',
  'cancelled',
]);
export type BillingRunStatus = z.infer<typeof BillingRunStatusSchema>;

export const BillingStatementStatusSchema = z.enum(['draft', 'approved', 'finalized']);
export type BillingStatementStatus = z.infer<typeof BillingStatementStatusSchema>;

export const BillingStatementLineTypeSchema = z.enum([
  'event_charge',
  'storage_accrual',
  'minimum_topup',
]);
export type BillingStatementLineType = z.infer<typeof BillingStatementLineTypeSchema>;

export const BillingAdjustmentTypeSchema = z.enum(['credit', 'debit']);
export type BillingAdjustmentType = z.infer<typeof BillingAdjustmentTypeSchema>;

export const BillingAdjustmentStatusSchema = z.enum([
  'pending_approval',
  'approved',
  'rejected',
  'cancelled',
]);
export type BillingAdjustmentStatus = z.infer<typeof BillingAdjustmentStatusSchema>;

export const BillingActivityCatalogItemSchema = z.object({
  activityType: BillingActivityTypeSchema,
  sourceModule: BillingSourceModuleSchema,
  chargeCategory: ChargeCategorySchema,
  defaultBillingUnit: BillingUnitSchema,
  description: z.string(),
  isActive: z.boolean(),
  createdAt: IsoTimestampSchema,
});
export type BillingActivityCatalogItem = z.infer<typeof BillingActivityCatalogItemSchema>;

export const BillingStorageSnapshotSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  snapshotDateUtc: IsoDateSchema,
  locationId: UuidSchema,
  productId: UuidSchema,
  stockState: z.enum(['available', 'blocked', 'damaged', 'quarantined']),
  onHandQtyBase: z.number().positive(),
  firstReceivedAt: IsoTimestampSchema,
  isBillableState: z.boolean(),
  freeStorageDaysApplied: z.number().int().nonnegative(),
  billableUnits: z.number().nonnegative(),
  billableBinDays: z.number().nonnegative(),
  createdAt: IsoTimestampSchema,
});
export type BillingStorageSnapshot = z.infer<typeof BillingStorageSnapshotSchema>;

export const BillableEventSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientName: z.string().optional(),
  sourceModule: BillingSourceModuleSchema,
  sourceEntityType: z.string(),
  sourceEntityId: UuidSchema,
  activityType: BillingActivityTypeSchema,
  chargeCategory: ChargeCategorySchema,
  billingUnit: BillingUnitSchema,
  quantity: z.number().positive(),
  eventTimestamp: IsoTimestampSchema,
  contractId: UuidSchema.nullable(),
  contractVersion: z.number().int().positive().nullable(),
  rateCardRuleId: UuidSchema.nullable(),
  rateAmount: z.number().nonnegative().nullable(),
  calculatedAmount: z.number().nonnegative().nullable(),
  currency: z.string().length(3),
  status: BillableEventStatusSchema,
  holdReason: z.string().nullable(),
  billingRunId: UuidSchema.nullable(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type BillableEvent = z.infer<typeof BillableEventSchema>;

export const BillingStatementLineSchema = z.object({
  id: UuidSchema,
  statementId: UuidSchema,
  lineType: BillingStatementLineTypeSchema,
  billableEventId: UuidSchema.nullable(),
  activityType: z.string().nullable(),
  chargeCategory: ChargeCategorySchema,
  billingUnit: BillingUnitSchema,
  quantity: z.number().nonnegative(),
  rateAmount: z.number().nonnegative(),
  rawAmount: z.number().nonnegative(),
  roundedAmount: z.number().nonnegative(),
  createdAt: IsoTimestampSchema,
});
export type BillingStatementLine = z.infer<typeof BillingStatementLineSchema>;

export const BillingAdjustmentSchema = z.object({
  id: UuidSchema,
  adjustmentNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  statementId: UuidSchema,
  billableEventId: UuidSchema.nullable(),
  adjustmentType: BillingAdjustmentTypeSchema,
  amount: z.number().positive(),
  reason: z.string(),
  status: BillingAdjustmentStatusSchema,
  createdBy: UuidSchema,
  createdByName: z.string().optional(),
  approvedBy: UuidSchema.nullable(),
  approvedByName: z.string().nullable().optional(),
  approvedAt: IsoTimestampSchema.nullable(),
  rejectionReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type BillingAdjustment = z.infer<typeof BillingAdjustmentSchema>;

export const BillingStatementSchema = z.object({
  id: UuidSchema,
  statementNumber: z.string(),
  billingRunId: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientName: z.string().optional(),
  contractId: UuidSchema,
  contractVersion: z.number().int().positive(),
  currency: z.string().length(3),
  periodStartUtc: IsoTimestampSchema,
  periodEndUtc: IsoTimestampSchema,
  chargesSubtotal: z.number().nonnegative(),
  minimumBillingTopup: z.number().nonnegative(),
  preTaxTotal: z.number().nonnegative(),
  taxRatePercent: z.number().min(0).max(100).nullable(),
  taxAmount: z.number().nonnegative(),
  statementTotal: z.number().nonnegative(),
  status: BillingStatementStatusSchema,
  finalizedAt: IsoTimestampSchema.nullable(),
  paymentStatus: z.enum(['unpaid', 'partially_paid', 'paid']).optional(),
  dueDateUtc: IsoTimestampSchema.nullable().optional(),
  paidAt: IsoTimestampSchema.nullable().optional(),
  lastReminderSentAt: IsoTimestampSchema.nullable().optional(),
  reminderCount: z.number().int().nonnegative().optional(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  lines: z.array(BillingStatementLineSchema).optional(),
  adjustments: z.array(BillingAdjustmentSchema).optional(),
});
export type BillingStatement = z.infer<typeof BillingStatementSchema>;

export const BillingRunSchema = z.object({
  id: UuidSchema,
  runNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientName: z.string().optional(),
  periodStartUtc: IsoTimestampSchema,
  periodEndUtc: IsoTimestampSchema,
  status: BillingRunStatusSchema,
  preparedBy: UuidSchema,
  preparedByName: z.string().optional(),
  approvedBy: UuidSchema.nullable(),
  approvedByName: z.string().nullable().optional(),
  approvedAt: IsoTimestampSchema.nullable(),
  finalizedAt: IsoTimestampSchema.nullable(),
  failureReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  statement: BillingStatementSchema.nullable().optional(),
});
export type BillingRun = z.infer<typeof BillingRunSchema>;

export const IngestBillableEventSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  sourceModule: BillingSourceModuleSchema,
  sourceEntityType: z.string().trim().min(2).max(48),
  sourceEntityId: UuidSchema,
  activityType: BillingActivityTypeSchema,
  billingUnit: BillingUnitSchema.optional(),
  quantity: z.number().positive(),
  eventTimestamp: IsoTimestampSchema,
  environmentFilter: z.string().trim().min(1).max(32).nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(128),
});
export type IngestBillableEventInput = z.infer<typeof IngestBillableEventSchema>;

export const CaptureStorageSnapshotsSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  snapshotDateUtc: IsoDateSchema,
});
export type CaptureStorageSnapshotsInput = z.infer<typeof CaptureStorageSnapshotsSchema>;

export const CreateBillingRunSchema = z
  .object({
    warehouseId: UuidSchema,
    clientId: UuidSchema,
    periodStartUtc: IsoTimestampSchema,
    periodEndUtc: IsoTimestampSchema,
    taxRatePercent: z.number().min(0).max(100).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(128),
  })
  .refine((v) => Date.parse(v.periodEndUtc) > Date.parse(v.periodStartUtc), {
    message: 'periodEndUtc must be after periodStartUtc',
  });
export type CreateBillingRunInput = z.infer<typeof CreateBillingRunSchema>;

export const BillingRunVersionSchema = z.object({
  version: z.number().int().positive(),
  taxRatePercent: z.number().min(0).max(100).nullable().optional(),
  reason: z.string().trim().min(1).max(500).optional(),
});
export type BillingRunVersionInput = z.infer<typeof BillingRunVersionSchema>;

export const CreateBillingAdjustmentSchema = z.object({
  statementId: UuidSchema,
  billableEventId: UuidSchema.nullable().optional(),
  adjustmentType: BillingAdjustmentTypeSchema,
  amount: z.number().positive(),
  reason: z.string().trim().min(1).max(1000),
  idempotencyKey: z.string().trim().min(1).max(128),
});
export type CreateBillingAdjustmentInput = z.infer<typeof CreateBillingAdjustmentSchema>;

export const ApproveBillingAdjustmentSchema = z.object({
  version: z.number().int().positive(),
});
export type ApproveBillingAdjustmentInput = z.infer<typeof ApproveBillingAdjustmentSchema>;

export const RejectBillingAdjustmentSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
  version: z.number().int().positive(),
});
export type RejectBillingAdjustmentInput = z.infer<typeof RejectBillingAdjustmentSchema>;

export const ListBillableEventsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  status: BillableEventStatusSchema.optional(),
  activityType: BillingActivityTypeSchema.optional(),
});
export type ListBillableEventsQuery = z.infer<typeof ListBillableEventsQuerySchema>;

export const ListBillingRunsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  status: BillingRunStatusSchema.optional(),
});
export type ListBillingRunsQuery = z.infer<typeof ListBillingRunsQuerySchema>;

export const ListBillingStatementsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  status: BillingStatementStatusSchema.optional(),
});
export type ListBillingStatementsQuery = z.infer<typeof ListBillingStatementsQuerySchema>;

export const ListBillingAdjustmentsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  statementId: UuidSchema.optional(),
  status: BillingAdjustmentStatusSchema.optional(),
});
export type ListBillingAdjustmentsQuery = z.infer<typeof ListBillingAdjustmentsQuerySchema>;

export const BillingActivityCatalogResponseSchema = createApiSuccessSchema(
  z.array(BillingActivityCatalogItemSchema),
);
export const BillableEventListResponseSchema = createPaginatedResponseSchema(BillableEventSchema);
export const BillingRunListResponseSchema = createPaginatedResponseSchema(BillingRunSchema);
export const BillingStatementListResponseSchema =
  createPaginatedResponseSchema(BillingStatementSchema);
export const BillingAdjustmentListResponseSchema =
  createPaginatedResponseSchema(BillingAdjustmentSchema);
