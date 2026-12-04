import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema } from '../common/pagination.js';
import { OutboundOrderPrioritySchema } from '../wh08/order.contract.js';
import { ProductUomCodeSchema } from '../wh03/product.contract.js';

export const ClientPortalRoleSchema = z.enum(['admin', 'member', 'viewer']);
export type ClientPortalRole = z.infer<typeof ClientPortalRoleSchema>;

export const PortalNotificationCategorySchema = z.enum([
  'order',
  'receiving',
  'shipment',
  'return',
  'damage',
  'billing',
  'account',
  'system',
]);
export type PortalNotificationCategory = z.infer<typeof PortalNotificationCategorySchema>;

export const PortalNotificationSeveritySchema = z.enum([
  'info',
  'success',
  'warning',
  'critical',
]);
export type PortalNotificationSeverity = z.infer<typeof PortalNotificationSeveritySchema>;

export const PortalClientOrgSchema = z.object({
  id: UuidSchema,
  code: z.string(),
  legalName: z.string(),
  displayName: z.string(),
  status: z.string(),
  billingEmail: z.string(),
  billingAddress: z.string(),
  currency: z.string(),
  clientRole: ClientPortalRoleSchema.optional(),
});
export type PortalClientOrg = z.infer<typeof PortalClientOrgSchema>;

export const PortalWarehouseAllocationSchema = z.object({
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  warehouseName: z.string(),
  city: z.string().nullable().optional(),
  country: z.string().nullable().optional(),
  ownershipRule: z.string(),
  isActive: z.boolean(),
});
export type PortalWarehouseAllocation = z.infer<typeof PortalWarehouseAllocationSchema>;

export const PortalAccountSchema = z.object({
  user: z.object({
    id: UuidSchema,
    email: z.string(),
    fullName: z.string(),
    roles: z.array(z.string()),
  }),
  clients: z.array(PortalClientOrgSchema),
  allocatedWarehouses: z.array(PortalWarehouseAllocationSchema),
  unreadNotificationsCount: z.number().int().nonnegative(),
});
export type PortalAccount = z.infer<typeof PortalAccountSchema>;

export const PortalDashboardSummarySchema = z.object({
  clientId: UuidSchema.nullable(),
  allocatedWarehousesCount: z.number().int().nonnegative(),
  activeSkusCount: z.number().int().nonnegative(),
  availableUnitsTotal: z.number().nonnegative(),
  quarantinedUnitsTotal: z.number().nonnegative(),
  openOrdersCount: z.number().int().nonnegative(),
  inProgressReceivingCount: z.number().int().nonnegative(),
  dispatchedShipmentsCount: z.number().int().nonnegative(),
  openReturnsCount: z.number().int().nonnegative(),
  openDamageIncidentsCount: z.number().int().nonnegative(),
  finalizedStatementsCount: z.number().int().nonnegative(),
  unreadNotificationsCount: z.number().int().nonnegative(),
});
export type PortalDashboardSummary = z.infer<typeof PortalDashboardSummarySchema>;

export const PortalScopedQuerySchema = PaginationQuerySchema.extend({
  clientId: UuidSchema.optional(),
  warehouseId: UuidSchema.optional(),
  search: z.string().trim().max(120).optional(),
});

export const PortalInventoryQuerySchema = PortalScopedQuerySchema.extend({
  stockState: z.enum(['available', 'quarantined', 'blocked', 'damaged']).optional(),
});
export type PortalInventoryQuery = z.infer<typeof PortalInventoryQuerySchema>;

export const PortalInventoryItemSchema = z.object({
  balanceId: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  warehouseName: z.string(),
  clientId: UuidSchema,
  clientCode: z.string(),
  productId: UuidSchema,
  skuCode: z.string(),
  productName: z.string(),
  baseUom: z.string(),
  locationCode: z.string(),
  stockState: z.string(),
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  onHandBaseQty: z.number(),
  reservedBaseQty: z.number(),
  availableBaseQty: z.number(),
});
export type PortalInventoryItem = z.infer<typeof PortalInventoryItemSchema>;

export const PortalProductItemSchema = z.object({
  id: UuidSchema,
  clientId: UuidSchema,
  skuCode: z.string(),
  name: z.string(),
  status: z.string(),
  baseUom: z.string(),
  category: z.string().nullable().optional(),
  primaryImageUrl: z.string().nullable().optional(),
  trackBatch: z.boolean(),
  trackSerial: z.boolean(),
  trackExpiry: z.boolean(),
});
export type PortalProductItem = z.infer<typeof PortalProductItemSchema>;

export const PortalOrderQuerySchema = PortalScopedQuerySchema.extend({
  status: z.string().trim().max(48).optional(),
});
export type PortalOrderQuery = z.infer<typeof PortalOrderQuerySchema>;

export const PortalCreateOrderLineSchema = z.object({
  productId: UuidSchema,
  orderedUomCode: ProductUomCodeSchema.optional(),
  orderedQty: z.number().positive(),
  requestedBatchNumber: z.string().trim().max(100).nullable().optional(),
  requestedSerialNumber: z.string().trim().max(128).nullable().optional(),
});

export const PortalCreateOrderSchema = z.object({
  clientId: UuidSchema.optional(),
  warehouseId: UuidSchema,
  orderReference: z.string().trim().min(1).max(64),
  priority: OutboundOrderPrioritySchema.optional(),
  allowPartialAllocation: z.boolean().optional(),
  shippingNotes: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(PortalCreateOrderLineSchema).min(1),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});
export type PortalCreateOrderInput = z.infer<typeof PortalCreateOrderSchema>;

export const PortalOrderSummarySchema = z.object({
  id: UuidSchema,
  orderNumber: z.string(),
  orderReference: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  clientId: UuidSchema,
  clientCode: z.string(),
  status: z.string(),
  priority: z.string(),
  lineCount: z.number().int().nonnegative(),
  totalOrderedBaseQty: z.number(),
  totalAllocatedBaseQty: z.number(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type PortalOrderSummary = z.infer<typeof PortalOrderSummarySchema>;

export const PortalCreateAsnLineSchema = z.object({
  productId: UuidSchema,
  expectedUomCode: ProductUomCodeSchema.optional(),
  expectedQty: z.number().positive(),
});

export const PortalCreateAsnSchema = z.object({
  clientId: UuidSchema.optional(),
  warehouseId: UuidSchema,
  referenceType: z.enum(['ASN', 'PO', 'transfer']).default('ASN'),
  referenceNumber: z.string().trim().min(1).max(80),
  supplierName: z.string().trim().max(160).nullable().optional(),
  expectedArrivalAt: IsoTimestampSchema.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  submitAsExpected: z.boolean().default(true),
  lines: z.array(PortalCreateAsnLineSchema).min(1),
});
export type PortalCreateAsnInput = z.infer<typeof PortalCreateAsnSchema>;

export const PortalReceivingItemSchema = z.object({
  id: UuidSchema,
  asnNumber: z.string(),
  referenceNumber: z.string().nullable(),
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  clientId: UuidSchema,
  status: z.string(),
  expectedArrivalDate: z.string().nullable(),
  lineCount: z.number().int().nonnegative(),
  totalExpectedQty: z.number(),
  totalReceivedQty: z.number(),
  createdAt: IsoTimestampSchema,
});
export type PortalReceivingItem = z.infer<typeof PortalReceivingItemSchema>;

export const PortalShipmentItemSchema = z.object({
  id: UuidSchema,
  shipmentNumber: z.string(),
  orderId: UuidSchema.nullable(),
  orderNumber: z.string().nullable(),
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  clientId: UuidSchema,
  carrierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  status: z.string(),
  packageCount: z.number().int().nonnegative(),
  dispatchedAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
});
export type PortalShipmentItem = z.infer<typeof PortalShipmentItemSchema>;

export const PortalMovementItemSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  clientId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string(),
  productName: z.string(),
  locationCode: z.string(),
  entryType: z.string(),
  stockState: z.string(),
  qtyDeltaBase: z.number(),
  reasonCode: z.string().nullable(),
  sourceModule: z.string(),
  createdAt: IsoTimestampSchema,
});
export type PortalMovementItem = z.infer<typeof PortalMovementItemSchema>;

export const PortalReturnReasonSchema = z.enum([
  'damaged_in_transit',
  'wrong_item_sent',
  'defective_product',
  'customer_changed_mind',
  'expired_near_expiry',
  'quality_issue',
  'other',
]);
export type PortalReturnReason = z.infer<typeof PortalReturnReasonSchema>;

export const PortalCreateReturnLineSchema = z.object({
  productId: UuidSchema,
  expectedBaseQty: z.number().positive(),
  batchNumber: z.string().trim().min(1).max(100).nullable().optional(),
  serialNumber: z.string().trim().min(1).max(128).nullable().optional(),
});

export const PortalCreateReturnSchema = z.object({
  clientId: UuidSchema.optional(),
  warehouseId: UuidSchema,
  orderId: UuidSchema.nullable().optional(),
  shipmentId: UuidSchema.nullable().optional(),
  returnType: z.enum(['customer_return', 'carrier_rto']).default('customer_return'),
  reasonCode: PortalReturnReasonSchema,
  notes: z.string().trim().max(2000).nullable().optional(),
  carrierName: z.string().trim().max(120).nullable().optional(),
  trackingNumber: z.string().trim().max(128).nullable().optional(),
  lines: z.array(PortalCreateReturnLineSchema).min(1).max(100),
});
export type PortalCreateReturnInput = z.infer<typeof PortalCreateReturnSchema>;

export const PortalReturnItemSchema = z.object({
  id: UuidSchema,
  rmaNumber: z.string(),
  returnType: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  clientId: UuidSchema,
  orderId: UuidSchema.nullable().optional(),
  orderNumber: z.string().nullable().optional(),
  reasonCode: z.string().nullable().optional(),
  totalExpectedQty: z.number().optional(),
  totalReceivedQty: z.number().optional(),
  totalDispositionedQty: z.number().optional(),
  status: z.string(),
  carrierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  createdAt: IsoTimestampSchema,
});
export type PortalReturnItem = z.infer<typeof PortalReturnItemSchema>;

export const PortalDamageItemSchema = z.object({
  id: UuidSchema,
  incidentNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  clientId: UuidSchema,
  skuCode: z.string(),
  productName: z.string(),
  reportedQuantity: z.number(),
  confirmedQuantity: z.number().nullable(),
  uom: z.string(),
  category: z.string(),
  severity: z.string(),
  status: z.string(),
  conditionGrade: z.string().nullable(),
  dispositionType: z.string().nullable(),
  reportedAt: IsoTimestampSchema,
});
export type PortalDamageItem = z.infer<typeof PortalDamageItemSchema>;

export const PortalBillingStatementSchema = z.object({
  id: UuidSchema,
  statementNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  clientId: UuidSchema,
  periodStart: IsoTimestampSchema,
  periodEnd: IsoTimestampSchema,
  currency: z.string(),
  chargesSubtotal: z.number().optional(),
  minimumBillingTopup: z.number().optional(),
  taxAmount: z.number().optional(),
  totalAmount: z.number(),
  status: z.string(),
  finalizedAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
});
export type PortalBillingStatement = z.infer<typeof PortalBillingStatementSchema>;

export const PortalContractSummarySchema = z.object({
  id: UuidSchema,
  contractNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string(),
  clientId: UuidSchema,
  status: z.string(),
  effectiveDate: z.string(),
  expiryDate: z.string().nullable(),
  billingFrequency: z.string(),
  freeStorageDays: z.number().int(),
  minimumBillingAmount: z.number(),
});
export type PortalContractSummary = z.infer<typeof PortalContractSummarySchema>;

export const PortalReportQuerySchema = z.object({
  clientId: UuidSchema.optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type PortalReportQuery = z.infer<typeof PortalReportQuerySchema>;

export const PortalReportSummarySchema = z.object({
  clientId: UuidSchema.nullable(),
  fromDate: z.string(),
  toDate: z.string(),
  inboundOrdersCount: z.number().int().nonnegative(),
  receivedUnitsTotal: z.number().nonnegative(),
  outboundOrdersCount: z.number().int().nonnegative(),
  shippedOrdersCount: z.number().int().nonnegative(),
  returnsCount: z.number().int().nonnegative(),
  damageIncidentsCount: z.number().int().nonnegative(),
  billedTotalAmount: z.number().nonnegative(),
});
export type PortalReportSummary = z.infer<typeof PortalReportSummarySchema>;

export const PortalDocumentItemSchema = z.object({
  id: UuidSchema,
  source: z.enum(['product_media', 'damage_evidence', 'rma_evidence']),
  title: z.string(),
  fileName: z.string(),
  fileUrl: z.string(),
  mimeType: z.string().nullable(),
  fileSize: z.number().nullable(),
  referenceCode: z.string(),
  createdAt: IsoTimestampSchema,
});
export type PortalDocumentItem = z.infer<typeof PortalDocumentItemSchema>;

export const PortalRmaEvidenceTypeSchema = z.enum([
  'photo',
  'document',
  'packaging_label',
  'other',
]);
export type PortalRmaEvidenceType = z.infer<typeof PortalRmaEvidenceTypeSchema>;

export const PortalRmaEvidenceSchema = z.object({
  id: UuidSchema,
  rmaId: UuidSchema,
  clientId: UuidSchema,
  evidenceType: PortalRmaEvidenceTypeSchema,
  fileName: z.string(),
  fileUrl: z.string(),
  mimeType: z.string(),
  fileSizeBytes: z.number().int().positive(),
  caption: z.string().nullable(),
  uploadedBy: UuidSchema,
  createdAt: IsoTimestampSchema,
});
export type PortalRmaEvidence = z.infer<typeof PortalRmaEvidenceSchema>;

export const PortalAddRmaEvidenceSchema = z.object({
  clientId: UuidSchema.optional(),
  evidenceType: PortalRmaEvidenceTypeSchema.default('photo'),
  fileName: z.string().trim().min(1).max(255),
  fileUrl: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine(
      (v) => /^https?:\/\//i.test(v) || v.startsWith('/api/'),
      'fileUrl must use http(s):// or a relative /api/ path.',
    ),
  mimeType: z.enum([
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
  ]),
  fileSizeBytes: z.number().int().positive().max(10_485_760),
  caption: z.string().trim().max(255).nullable().optional(),
});
export type PortalAddRmaEvidenceInput = z.infer<typeof PortalAddRmaEvidenceSchema>;

export const PortalCreateIntegrationSchema = z.object({
  clientId: UuidSchema.optional(),
  warehouseId: UuidSchema,
  name: z.string().trim().min(2).max(120),
  connectorType: z.enum(['inbound_webhook', 'outbound_webhook', 'bidirectional']).default('outbound_webhook'),
  authMode: z.enum(['hmac_sha256', 'api_key', 'hmac_and_api_key']).default('hmac_and_api_key'),
  endpointUrl: z.string().trim().url().nullable().optional(),
  subscribedEvents: z.array(z.string().trim().min(1)).default(['order.dispatched', 'asn.received', 'rma.updated']),
});
export type PortalCreateIntegrationInput = z.infer<typeof PortalCreateIntegrationSchema>;

export const PortalUpdateIntegrationSchema = z.object({
  status: z.enum(['active', 'paused', 'disabled']).optional(),
  endpointUrl: z.string().trim().url().nullable().optional(),
  subscribedEvents: z.array(z.string().trim().min(1)).optional(),
  version: z.number().int().positive(),
});
export type PortalUpdateIntegrationInput = z.infer<typeof PortalUpdateIntegrationSchema>;

export const PortalRotateIntegrationSchema = z.object({
  credentialKind: z.enum(['api_key', 'signing_secret']),
  graceWindowMinutes: z.number().int().min(0).max(1440).default(60),
});
export type PortalRotateIntegrationInput = z.infer<typeof PortalRotateIntegrationSchema>;

export const PortalNotificationSchema = z.object({
  id: UuidSchema,
  clientId: UuidSchema,
  userId: UuidSchema.nullable(),
  category: PortalNotificationCategorySchema,
  severity: PortalNotificationSeveritySchema,
  title: z.string(),
  message: z.string(),
  entityType: z.string().nullable(),
  entityId: UuidSchema.nullable(),
  isRead: z.boolean(),
  readAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
});
export type PortalNotification = z.infer<typeof PortalNotificationSchema>;

export const ListPortalNotificationsQuerySchema = PaginationQuerySchema.extend({
  clientId: UuidSchema.optional(),
  category: PortalNotificationCategorySchema.optional(),
  unreadOnly: z.coerce.boolean().optional(),
});

export const PortalMembershipSchema = z.object({
  id: UuidSchema,
  userId: UuidSchema,
  userEmail: z.string(),
  userFullName: z.string(),
  clientId: UuidSchema,
  clientCode: z.string(),
  clientName: z.string(),
  clientRole: ClientPortalRoleSchema,
  isActive: z.boolean(),
  assignedBy: UuidSchema.nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type PortalMembership = z.infer<typeof PortalMembershipSchema>;

export const CreatePortalMembershipSchema = z.object({
  userId: UuidSchema.optional(),
  email: z.string().trim().email().optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  password: z.string().min(8).max(128).optional(),
  clientId: UuidSchema,
  clientRole: ClientPortalRoleSchema.default('member'),
});
export type CreatePortalMembershipInput = z.infer<typeof CreatePortalMembershipSchema>;

export const UpdatePortalMembershipSchema = z.object({
  clientRole: ClientPortalRoleSchema.optional(),
  isActive: z.boolean().optional(),
});
export type UpdatePortalMembershipInput = z.infer<typeof UpdatePortalMembershipSchema>;
