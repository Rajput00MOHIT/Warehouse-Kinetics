import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';

export const AuditEntityTypeSchema = z.enum([
  'warehouse',
  'zone',
  'location',
  'client',
  'client_contract',
  'product',
  'inbound_order',
  'receipt',
  'putaway_task',
  'putaway_placement',
  'putaway_exception',
  'inventory_balance',
  'inventory_ledger_entry',
  'wh06_reconciliation',
  'inventory_adjustment',
  'cycle_count_session',
]);
export type AuditEntityType = z.infer<typeof AuditEntityTypeSchema>;

export const AuditLogSchema = z.object({
  id: UuidSchema,
  entityType: AuditEntityTypeSchema,
  entityId: UuidSchema,
  warehouseId: UuidSchema.nullable(),
  action: z.string(),
  actorId: z.string(),
  actorRole: z.string(),
  sourceSystem: z.string(),
  requestId: z.string(),
  previousValue: z.record(z.unknown()).nullable(),
  newValue: z.record(z.unknown()).nullable(),
  reason: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type AuditLog = z.infer<typeof AuditLogSchema>;

export const AuditLogListQuerySchema = PaginationQuerySchema.extend({
  entityType: AuditEntityTypeSchema.optional(),
  entityId: UuidSchema.optional(),
});
export type AuditLogListQuery = z.infer<typeof AuditLogListQuerySchema>;

export const AuditLogListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(AuditLogSchema),
);
