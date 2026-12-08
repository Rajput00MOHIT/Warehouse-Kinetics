import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import type { Role } from '../common/roles.js';

export const WH15_MANAGE_ROLES: readonly Role[] = ['warehouse_admin'];
export const WH15_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
];

export const IntegrationConnectorTypeSchema = z.enum([
  'inbound_webhook',
  'outbound_webhook',
  'bidirectional',
]);
export type IntegrationConnectorType = z.infer<typeof IntegrationConnectorTypeSchema>;

export const IntegrationAuthModeSchema = z.enum(['hmac_sha256', 'api_key', 'hmac_and_api_key']);
export type IntegrationAuthMode = z.infer<typeof IntegrationAuthModeSchema>;

export const IntegrationConnectorStatusSchema = z.enum([
  'draft',
  'active',
  'paused',
  'disabled',
  'retired',
]);
export type IntegrationConnectorStatus = z.infer<typeof IntegrationConnectorStatusSchema>;

export const IntegrationCredentialKindSchema = z.enum(['signing_secret', 'api_key']);
export type IntegrationCredentialKind = z.infer<typeof IntegrationCredentialKindSchema>;

export const IntegrationOutboxStatusSchema = z.enum([
  'pending',
  'processing',
  'delivered',
  'failed_retryable',
  'dead_letter',
]);
export type IntegrationOutboxStatus = z.infer<typeof IntegrationOutboxStatusSchema>;

export const IntegrationInboundStatusSchema = z.enum([
  'received',
  'accepted',
  'processed',
  'failed_retryable',
  'dead_letter',
  'duplicate_ignored',
]);
export type IntegrationInboundStatus = z.infer<typeof IntegrationInboundStatusSchema>;

export const CreateConnectorSchema = z
  .object({
    warehouseId: UuidSchema,
    clientId: UuidSchema.optional(),
    connectorCode: z.string().trim().min(2).max(48),
    name: z.string().trim().min(2).max(120),
    connectorType: IntegrationConnectorTypeSchema,
    authMode: IntegrationAuthModeSchema,
    endpointUrl: z.string().url().optional(),
    subscribedEvents: z.array(z.string().trim().min(1).max(64)).default([]),
    configMetadata: z.record(z.string(), z.unknown()).default({}),
    signingSecret: z.string().min(16).max(256).optional(),
    apiKey: z.string().min(16).max(256).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.connectorType !== 'inbound_webhook' && !val.endpointUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'endpointUrl is required for outbound or bidirectional connectors.',
        path: ['endpointUrl'],
      });
    }
    if (
      (val.authMode === 'hmac_sha256' || val.authMode === 'hmac_and_api_key') &&
      !val.signingSecret
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'signingSecret is required for HMAC authentication.',
        path: ['signingSecret'],
      });
    }
    if ((val.authMode === 'api_key' || val.authMode === 'hmac_and_api_key') && !val.apiKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'apiKey is required for API-key authentication.',
        path: ['apiKey'],
      });
    }
  });
export type CreateConnectorInput = z.infer<typeof CreateConnectorSchema>;

export const UpdateConnectorSchema = z.object({
  version: z.number().int().positive(),
  name: z.string().trim().min(2).max(120).optional(),
  endpointUrl: z.string().url().optional(),
  subscribedEvents: z.array(z.string().trim().min(1).max(64)).optional(),
  status: IntegrationConnectorStatusSchema.optional(),
  configMetadata: z.record(z.string(), z.unknown()).optional(),
});
export type UpdateConnectorInput = z.infer<typeof UpdateConnectorSchema>;

export const RotateCredentialSchema = z.object({
  credentialKind: IntegrationCredentialKindSchema,
  newSecret: z.string().min(16).max(256),
  keepGraceWindow: z.boolean().default(false),
});
export type RotateCredentialInput = z.infer<typeof RotateCredentialSchema>;

export const ListConnectorsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  status: IntegrationConnectorStatusSchema.optional(),
});
export type ListConnectorsQuery = z.infer<typeof ListConnectorsQuerySchema>;

export const ListOutboxQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  connectorId: UuidSchema.optional(),
  status: IntegrationOutboxStatusSchema.optional(),
});
export type ListOutboxQuery = z.infer<typeof ListOutboxQuerySchema>;

export const ListInboundEventsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  connectorId: UuidSchema.optional(),
  processingStatus: IntegrationInboundStatusSchema.optional(),
});
export type ListInboundEventsQuery = z.infer<typeof ListInboundEventsQuerySchema>;

export const EnqueueOutboxEventSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema.optional(),
  connectorId: UuidSchema,
  eventType: z.string().trim().min(2).max(64),
  aggregateType: z.string().trim().min(2).max(48),
  aggregateId: UuidSchema,
  idempotencyKey: z.string().trim().min(4).max(128),
  payload: z.record(z.string(), z.unknown()),
});
export type EnqueueOutboxEventInput = z.infer<typeof EnqueueOutboxEventSchema>;

export const InboundWebhookBodySchema = z.object({
  externalEventId: z.string().trim().min(2).max(128),
  eventType: z.enum(['outbound_order', 'inbound_order', 'tracking_update']),
  clientId: UuidSchema,
  payload: z.record(z.string(), z.unknown()),
});
export type InboundWebhookBody = z.infer<typeof InboundWebhookBodySchema>;

export const IntegrationConnectorSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable(),
  connectorCode: z.string(),
  name: z.string(),
  connectorType: IntegrationConnectorTypeSchema,
  authMode: IntegrationAuthModeSchema,
  endpointUrl: z.string().nullable(),
  subscribedEvents: z.array(z.string()),
  status: IntegrationConnectorStatusSchema,
  configMetadata: z.record(z.string(), z.unknown()),
  version: z.number().int(),
  credentialHints: z.array(
    z.object({
      credentialKind: IntegrationCredentialKindSchema,
      keyVersion: z.number().int(),
      maskedHint: z.string(),
      status: z.enum(['active', 'rotating_grace', 'revoked']),
    }),
  ),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type IntegrationConnector = z.infer<typeof IntegrationConnectorSchema>;

export const IntegrationInboundEventSchema = z.object({
  id: UuidSchema,
  connectorId: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable(),
  externalEventId: z.string(),
  eventType: z.string(),
  signatureStatus: z.enum(['verified', 'failed_auth', 'failed_replay']),
  processingStatus: IntegrationInboundStatusSchema,
  targetModule: z.string().nullable(),
  targetEntityId: UuidSchema.nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  correlationId: z.string(),
  receivedAt: IsoTimestampSchema,
  processedAt: IsoTimestampSchema.nullable(),
  payloadPurgedAt: IsoTimestampSchema.nullable(),
});
export type IntegrationInboundEvent = z.infer<typeof IntegrationInboundEventSchema>;

export const IntegrationOutboxItemSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema.nullable(),
  connectorId: UuidSchema,
  eventType: z.string(),
  eventVersion: z.number().int(),
  aggregateType: z.string(),
  aggregateId: UuidSchema,
  idempotencyKey: z.string(),
  status: IntegrationOutboxStatusSchema,
  attemptCount: z.number().int(),
  maxAttempts: z.number().int(),
  nextAttemptAt: IsoTimestampSchema,
  lastHttpStatus: z.number().int().nullable(),
  lastError: z.string().nullable(),
  correlationId: z.string(),
  deliveredAt: IsoTimestampSchema.nullable(),
  payloadPurgedAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
});
export type IntegrationOutboxItem = z.infer<typeof IntegrationOutboxItemSchema>;

export const ConnectorResponseSchema = createApiSuccessSchema(IntegrationConnectorSchema);
export const ConnectorsListResponseSchema = createPaginatedResponseSchema(IntegrationConnectorSchema);
export const InboundEventsListResponseSchema = createPaginatedResponseSchema(IntegrationInboundEventSchema);
export const OutboxListResponseSchema = createPaginatedResponseSchema(IntegrationOutboxItemSchema);

export const DomainEventCatalogEntrySchema = z.object({
  eventType: z.string(),
  eventVersion: z.number().int().positive(),
  aggregateType: z.string(),
  idempotencyKeyTemplate: z.string(),
  description: z.string(),
});
export type DomainEventCatalogEntry = z.infer<typeof DomainEventCatalogEntrySchema>;

export const DomainEventEnvelopeSchema = z.object({
  eventId: UuidSchema,
  eventType: z.string(),
  eventVersion: z.number().int().positive(),
  aggregateType: z.string(),
  aggregateId: UuidSchema,
  idempotencyKey: z.string().min(1).max(128),
  correlationId: z.string().min(1).max(128),
  causationId: z.string().min(1).max(128).nullable(),
  occurredAt: IsoTimestampSchema,
  payload: z.record(z.unknown()),
});
export type DomainEventEnvelope = z.infer<typeof DomainEventEnvelopeSchema>;

export const WMS_EVENT_CATALOG: readonly DomainEventCatalogEntry[] = [
  {
    eventType: 'inbound.receipt.completed',
    eventVersion: 1,
    aggregateType: 'receipt',
    idempotencyKeyTemplate: 'wh04-receipt-complete:{receiptId}:v{version}',
    description: 'Emitted when a GRN receipt is completed and lines move to awaiting_putaway.',
  },
  {
    eventType: 'putaway.placement.posted',
    eventVersion: 1,
    aggregateType: 'putaway_placement',
    idempotencyKeyTemplate: 'wh05-place-{placementId}',
    description: 'Emitted when putaway placement commits to WH-06 inventory ledger.',
  },
  {
    eventType: 'inventory.adjustment.approved',
    eventVersion: 1,
    aggregateType: 'inventory_adjustment',
    idempotencyKeyTemplate: 'wh06-adj-{adjustmentId}',
    description: 'Emitted when a non-self inventory adjustment posts to the ledger.',
  },
  {
    eventType: 'order.allocated',
    eventVersion: 1,
    aggregateType: 'outbound_order',
    idempotencyKeyTemplate: 'wh08-order-alloc:{orderId}:v{version}',
    description: 'Emitted when stock reservations are committed for an outbound order.',
  },
  {
    eventType: 'picking.task.completed',
    eventVersion: 1,
    aggregateType: 'pick_task',
    idempotencyKeyTemplate: 'wh09-pick-complete:{taskId}',
    description: 'Emitted when all pick lines for a task are confirmed.',
  },
  {
    eventType: 'packing.package.sealed',
    eventVersion: 1,
    aggregateType: 'pack_package',
    idempotencyKeyTemplate: 'wh10-pkg-seal:{packageId}',
    description: 'Emitted when an outbound LPN carton is sealed for dispatch.',
  },
  {
    eventType: 'dispatch.manifest.dispatched',
    eventVersion: 1,
    aggregateType: 'dispatch_manifest',
    idempotencyKeyTemplate: 'wh11-dispatch:{manifestId}',
    description: 'Emitted when a dispatch manifest departs the dock.',
  },
  {
    eventType: 'returns.rma.received',
    eventVersion: 1,
    aggregateType: 'rma',
    idempotencyKeyTemplate: 'wh12-rma-receive:{rmaId}',
    description: 'Emitted when returned goods are physically received into quarantine.',
  },
  {
    eventType: 'cycle_count.session.approved',
    eventVersion: 1,
    aggregateType: 'cycle_count_session',
    idempotencyKeyTemplate: 'wh06-cc-approve:{sessionId}',
    description: 'Emitted when cycle count variance postings complete.',
  },
  {
    eventType: 'billing.invoice.issued',
    eventVersion: 1,
    aggregateType: 'billing_invoice',
    idempotencyKeyTemplate: 'wh13-invoice-issue:{invoiceId}',
    description: 'Emitted when a 3PL client invoice is finalized and issued.',
  },
];
