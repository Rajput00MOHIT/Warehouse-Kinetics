import { z } from 'zod';
import { UuidSchema } from '../common/identifiers.js';
import { createApiSuccessSchema } from '../common/responses.js';
import type { Role } from '../common/roles.js';

/** Operational reporting read roles (excludes floor operators & finance_manager). */
export const WH14_OP_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'viewer',
];

/** Financial reporting read roles locked by OQ-WH14-07 (strictly excludes warehouse_manager & viewer). */
export const WH14_FIN_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'finance_manager',
];

export const WH14_MAX_SCREEN_DAYS = 365;
export const WH14_MAX_CSV_DAYS = 90;
export const WH14_MAX_CSV_ROWS = 10_000;

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD UTC date');

function parseUtcDateDays(dateStr: string): number {
  return Math.floor(Date.parse(`${dateStr}T00:00:00.000Z`) / 86_400_000);
}

function validateDateRange(
  dateFrom: string,
  dateTo: string,
  maxDays: number,
  ctx: z.RefinementCtx,
): void {
  const fromMs = Date.parse(`${dateFrom}T00:00:00.000Z`);
  const toMs = Date.parse(`${dateTo}T00:00:00.000Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Invalid UTC date.',
      path: ['dateFrom'],
    });
    return;
  }
  if (fromMs > toMs) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'dateFrom must be on or before dateTo.',
      path: ['dateFrom'],
    });
    return;
  }
  const spanDays = parseUtcDateDays(dateTo) - parseUtcDateDays(dateFrom) + 1;
  if (spanDays > maxDays) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Date range cannot exceed ${maxDays} days.`,
      path: ['dateTo'],
    });
  }
}

export const Wh14DateRangeQuerySchema = z
  .object({
    warehouseId: UuidSchema.optional(),
    clientId: UuidSchema.optional(),
    dateFrom: IsoDateSchema,
    dateTo: IsoDateSchema,
  })
  .superRefine((val, ctx) => {
    validateDateRange(val.dateFrom, val.dateTo, WH14_MAX_SCREEN_DAYS, ctx);
  });
export type Wh14DateRangeQuery = z.infer<typeof Wh14DateRangeQuerySchema>;

export const Wh14InventoryHealthQuerySchema = z.object({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
});
export type Wh14InventoryHealthQuery = z.infer<typeof Wh14InventoryHealthQuerySchema>;

export const Wh14CsvReportTypeSchema = z.enum([
  'operational_daily',
  'inventory_balances',
  'exceptions',
  'financial_statements',
]);
export type Wh14CsvReportType = z.infer<typeof Wh14CsvReportTypeSchema>;

export const Wh14CsvExportQuerySchema = z
  .object({
    reportType: Wh14CsvReportTypeSchema,
    warehouseId: UuidSchema.optional(),
    clientId: UuidSchema.optional(),
    dateFrom: IsoDateSchema,
    dateTo: IsoDateSchema,
  })
  .superRefine((val, ctx) => {
    validateDateRange(val.dateFrom, val.dateTo, WH14_MAX_CSV_DAYS, ctx);
  });
export type Wh14CsvExportQuery = z.infer<typeof Wh14CsvExportQuerySchema>;

export const Wh14CycleTimeByPrioritySchema = z.object({
  priority: z.enum(['normal', 'high', 'urgent']),
  shippedOrders: z.number().int().nonnegative(),
  avgHours: z.number().nullable(),
});

export const Wh14OperationalSummarySchema = z.object({
  dateFrom: IsoDateSchema,
  dateTo: IsoDateSchema,
  timezone: z.literal('UTC'),
  receiving: z.object({
    completedReceipts: z.number().int().nonnegative(),
    acceptedQtyBase: z.number().nonnegative(),
    damagedQtyBase: z.number().nonnegative(),
    damageRatePercent: z.number().nullable(),
  }),
  putaway: z.object({
    placedQtyBase: z.number().nonnegative(),
    completedTasks: z.number().int().nonnegative(),
    avgDockToStockHours: z.number().nullable(),
  }),
  inventoryControl: z.object({
    completedCycleCountSessions: z.number().int().nonnegative(),
    approvedCycleCountLines: z.number().int().nonnegative(),
    exactMatchLines: z.number().int().nonnegative(),
    lineAccuracyPercent: z.number().nullable(),
  }),
  movement: z.object({
    completedTasks: z.number().int().nonnegative(),
    movedQtyBase: z.number().nonnegative(),
  }),
  outbound: z.object({
    totalOrderedBaseQty: z.number().nonnegative(),
    totalAllocatedBaseQty: z.number().nonnegative(),
    allocationFillRatePercent: z.number().nullable(),
    dispatchedShipments: z.number().int().nonnegative(),
    dispatchedPackages: z.number().int().nonnegative(),
    orderToShipByPriority: z.array(Wh14CycleTimeByPrioritySchema),
  }),
  picking: z.object({
    pickedQtyBase: z.number().nonnegative(),
    completedTasks: z.number().int().nonnegative(),
    shortClosedTasks: z.number().int().nonnegative(),
    shortCloseRatePercent: z.number().nullable(),
  }),
  packing: z.object({
    sealedPackages: z.number().int().nonnegative(),
    packedQtyBase: z.number().nonnegative(),
  }),
  returns: z.object({
    returnReceipts: z.number().int().nonnegative(),
    inspectionsByGrade: z.record(z.string(), z.number().int().nonnegative()),
    inspectionsByDisposition: z.record(z.string(), z.number().int().nonnegative()),
  }),
  limitations: z.object({
    trueSlaOnTimeAvailable: z.literal(false),
    inventoryValuationAvailable: z.literal(false),
  }),
});
export type Wh14OperationalSummary = z.infer<typeof Wh14OperationalSummarySchema>;

export const Wh14DailyTrendPointSchema = z.object({
  dateUtc: IsoDateSchema,
  receivedQtyBase: z.number().nonnegative(),
  putawayQtyBase: z.number().nonnegative(),
  pickedQtyBase: z.number().nonnegative(),
  packedPackages: z.number().int().nonnegative(),
  dispatchedShipments: z.number().int().nonnegative(),
  returnReceipts: z.number().int().nonnegative(),
});
export type Wh14DailyTrendPoint = z.infer<typeof Wh14DailyTrendPointSchema>;

export const Wh14InventoryHealthSchema = z.object({
  asOfUtc: z.string(),
  totalOnHandQtyBase: z.number().nonnegative(),
  totalReservedQtyBase: z.number().nonnegative(),
  byStockState: z.array(
    z.object({
      stockState: z.enum(['available', 'blocked', 'damaged', 'quarantined']),
      onHandQtyBase: z.number().nonnegative(),
      reservedQtyBase: z.number().nonnegative(),
    }),
  ),
  ageingBuckets: z.array(
    z.object({
      bucket: z.enum(['0_30_days', '31_60_days', '61_90_days', 'over_90_days']),
      onHandQtyBase: z.number().nonnegative(),
    }),
  ),
  expiryBuckets: z.array(
    z.object({
      bucket: z.enum(['expired', 'within_30_days', 'days_31_90', 'over_90_days']),
      onHandQtyBase: z.number().nonnegative(),
    }),
  ),
  physicalUtilization: z.object({
    occupiedWeightKg: z.number().nonnegative(),
    configuredMaxWeightKg: z.number().nonnegative(),
    weightUtilizationPercent: z.number().nullable(),
    locationsWithMaxWeight: z.number().int().nonnegative(),
    totalActiveLeafLocations: z.number().int().nonnegative(),
  }),
});
export type Wh14InventoryHealth = z.infer<typeof Wh14InventoryHealthSchema>;

export const Wh14OccupancyPointSchema = z.object({
  snapshotDateUtc: IsoDateSchema,
  billableUnits: z.number().nonnegative(),
  billableBinDays: z.number().int().nonnegative(),
});
export type Wh14OccupancyPoint = z.infer<typeof Wh14OccupancyPointSchema>;

export const Wh14OccupancyTrendSchema = z.object({
  dateFrom: IsoDateSchema,
  dateTo: IsoDateSchema,
  sourceNotice: z.literal('WH13_SNAPSHOT_ACTIVATION_FORWARD_ONLY'),
  points: z.array(Wh14OccupancyPointSchema),
});
export type Wh14OccupancyTrend = z.infer<typeof Wh14OccupancyTrendSchema>;

export const Wh14OpenExceptionBucketSchema = z.object({
  moduleStage: z.enum(['wh04_receiving', 'wh05_putaway', 'wh09_picking', 'wh10_packing', 'wh11_dispatch', 'wh12_returns']),
  openCount: z.number().int().nonnegative(),
  under4Hours: z.number().int().nonnegative(),
  hours4To24: z.number().int().nonnegative(),
  days1To3: z.number().int().nonnegative(),
  over3Days: z.number().int().nonnegative(),
});
export type Wh14OpenExceptionBucket = z.infer<typeof Wh14OpenExceptionBucketSchema>;

export const Wh14FinancialSummarySchema = z.object({
  dateFrom: IsoDateSchema,
  dateTo: IsoDateSchema,
  timezone: z.literal('UTC'),
  statements: z.object({
    totalStatements: z.number().int().nonnegative(),
    finalizedCount: z.number().int().nonnegative(),
    draftCount: z.number().int().nonnegative(),
    finalizedTotalAmount: z.number().nonnegative(),
    draftTotalAmount: z.number().nonnegative(),
    taxTotalAmount: z.number().nonnegative(),
    byChargeCategory: z.array(
      z.object({
        chargeCategory: z.string(),
        lineAmount: z.number(),
      }),
    ),
  }),
  billableEvents: z.object({
    pendingCount: z.number().int().nonnegative(),
    heldMissingRateCount: z.number().int().nonnegative(),
    heldExceptionCount: z.number().int().nonnegative(),
    pendingQty: z.number().nonnegative(),
    heldMissingRateQty: z.number().nonnegative(),
  }),
});
export type Wh14FinancialSummary = z.infer<typeof Wh14FinancialSummarySchema>;

export const Wh14OperationalSummaryResponseSchema = createApiSuccessSchema(Wh14OperationalSummarySchema);
export const Wh14DailyTrendResponseSchema = createApiSuccessSchema(z.array(Wh14DailyTrendPointSchema));
export const Wh14InventoryHealthResponseSchema = createApiSuccessSchema(Wh14InventoryHealthSchema);
export const Wh14OccupancyTrendResponseSchema = createApiSuccessSchema(Wh14OccupancyTrendSchema);
export const Wh14OpenExceptionsResponseSchema = createApiSuccessSchema(z.array(Wh14OpenExceptionBucketSchema));
export const Wh14FinancialSummaryResponseSchema = createApiSuccessSchema(Wh14FinancialSummarySchema);
