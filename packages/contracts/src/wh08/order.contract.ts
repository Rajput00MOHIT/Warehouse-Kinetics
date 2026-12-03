import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema, createPaginatedResponseSchema } from '../common/pagination.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { ProductBaseUomSchema, ProductUomCodeSchema } from '../wh03/product.contract.js';
import { StockStateSchema } from '../wh06/inventory.contract.js';

export const OutboundOrderStatusSchema = z.enum([
  'draft',
  'confirmed',
  'allocated',
  'partially_allocated',
  'backordered',
  'released_to_picking',
  'cancelled',
]);
export type OutboundOrderStatus = z.infer<typeof OutboundOrderStatusSchema>;

export const OutboundOrderLineStatusSchema = z.enum([
  'open',
  'allocated',
  'partially_allocated',
  'backordered',
  'released',
  'cancelled',
]);
export type OutboundOrderLineStatus = z.infer<typeof OutboundOrderLineStatusSchema>;

export const OutboundOrderPrioritySchema = z.enum(['normal', 'high', 'urgent']);
export type OutboundOrderPriority = z.infer<typeof OutboundOrderPrioritySchema>;

export const OrderAllocationStatusSchema = z.enum([
  'reserved',
  'unreserved',
  'released_to_picking',
  'partially_picked',
  'picked',
  'short_closed',
]);
export type OrderAllocationStatus = z.infer<typeof OrderAllocationStatusSchema>;

export const ReservationEventTypeSchema = z.enum(['allocate', 'release']);
export type ReservationEventType = z.infer<typeof ReservationEventTypeSchema>;

export const CreateOutboundOrderLineInputSchema = z.object({
  productId: UuidSchema,
  orderedUomCode: ProductUomCodeSchema.optional(),
  orderedQty: z.number().positive(),
  requestedBatchNumber: z.string().trim().max(100).nullable().optional(),
  requestedSerialNumber: z.string().trim().max(128).nullable().optional(),
});
export type CreateOutboundOrderLineInput = z.infer<typeof CreateOutboundOrderLineInputSchema>;

export const CreateOutboundOrderSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  orderReference: z.string().trim().min(1).max(64),
  priority: OutboundOrderPrioritySchema.optional(),
  allowPartialAllocation: z.boolean().optional(),
  shippingNotes: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(CreateOutboundOrderLineInputSchema).min(1),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});
export type CreateOutboundOrderInput = z.infer<typeof CreateOutboundOrderSchema>;

export const UpdateOutboundOrderSchema = z.object({
  priority: OutboundOrderPrioritySchema.optional(),
  allowPartialAllocation: z.boolean().optional(),
  shippingNotes: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(CreateOutboundOrderLineInputSchema).min(1).optional(),
  version: z.number().int().positive(),
});
export type UpdateOutboundOrderInput = z.infer<typeof UpdateOutboundOrderSchema>;

export const OrderVersionInputSchema = z.object({
  version: z.number().int().positive(),
});
export type OrderVersionInput = z.infer<typeof OrderVersionInputSchema>;

export const CancelOutboundOrderSchema = z.object({
  cancelReason: z.string().trim().min(3).max(500),
  version: z.number().int().positive(),
});
export type CancelOutboundOrderInput = z.infer<typeof CancelOutboundOrderSchema>;

export const RequestShelfLifeOverrideSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
export type RequestShelfLifeOverrideInput = z.infer<typeof RequestShelfLifeOverrideSchema>;

export const ApproveShelfLifeOverrideSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
export type ApproveShelfLifeOverrideInput = z.infer<typeof ApproveShelfLifeOverrideSchema>;

export const OutboundOrderLineSchema = z.object({
  id: UuidSchema,
  orderId: UuidSchema,
  lineNumber: z.number().int().positive(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  baseUom: ProductBaseUomSchema.optional(),
  orderedUomCode: ProductUomCodeSchema,
  uomMultiplierSnapshot: z.number().positive(),
  orderedQty: z.number().positive(),
  orderedBaseQty: z.number().positive(),
  allocatedBaseQty: z.number().min(0),
  requestedBatchNumber: z.string().nullable(),
  requestedSerialNumber: z.string().nullable(),
  lineStatus: OutboundOrderLineStatusSchema,
  shelfLifeOverrideRequestedBy: UuidSchema.nullable(),
  shelfLifeOverrideRequestedAt: IsoTimestampSchema.nullable(),
  shelfLifeOverrideApprovedBy: UuidSchema.nullable(),
  shelfLifeOverrideApprovedAt: IsoTimestampSchema.nullable(),
  shelfLifeOverrideReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type OutboundOrderLine = z.infer<typeof OutboundOrderLineSchema>;

export const OutboundOrderSchema = z.object({
  id: UuidSchema,
  orderNumber: z.string(),
  orderReference: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  status: OutboundOrderStatusSchema,
  priority: OutboundOrderPrioritySchema,
  allowPartialAllocation: z.boolean(),
  shippingNotes: z.string().nullable(),
  cancelReason: z.string().nullable(),
  cancelledBy: UuidSchema.nullable(),
  cancelledAt: IsoTimestampSchema.nullable(),
  releasedBy: UuidSchema.nullable(),
  releasedAt: IsoTimestampSchema.nullable(),
  version: z.number().int().positive(),
  createdBy: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  idempotentReplay: z.boolean().optional(),
});
export type OutboundOrder = z.infer<typeof OutboundOrderSchema>;

export const OrderAllocationSchema = z.object({
  id: UuidSchema,
  orderId: UuidSchema,
  orderLineId: UuidSchema,
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  locationId: UuidSchema,
  locationCode: z.string().optional(),
  balanceId: UuidSchema,
  stockState: StockStateSchema,
  batchNumber: z.string().nullable(),
  serialNumber: z.string().nullable(),
  expiryDate: z.string().nullable(),
  allocatedBaseQty: z.number().positive(),
  pickedBaseQty: z.number().min(0),
  status: OrderAllocationStatusSchema,
  allocatedBy: UuidSchema,
  allocatedAt: IsoTimestampSchema,
  releasedBy: UuidSchema.nullable(),
  releasedAt: IsoTimestampSchema.nullable(),
});
export type OrderAllocation = z.infer<typeof OrderAllocationSchema>;

export const ReservationEventSchema = z.object({
  id: UuidSchema,
  eventNumber: z.string(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  locationId: UuidSchema,
  balanceId: UuidSchema,
  orderId: UuidSchema,
  orderLineId: UuidSchema,
  allocationId: UuidSchema,
  eventType: ReservationEventTypeSchema,
  qtyDeltaBase: z.number(),
  reservedAfterBase: z.number().min(0),
  reasonNotes: z.string().nullable(),
  actorId: UuidSchema,
  actorRole: z.string(),
  createdAt: IsoTimestampSchema,
});
export type ReservationEvent = z.infer<typeof ReservationEventSchema>;

export const AllocateOrderResultSchema = z.object({
  order: OutboundOrderSchema,
  lines: z.array(OutboundOrderLineSchema),
  allocations: z.array(OrderAllocationSchema),
  needsReplenishment: z.array(
    z.object({
      orderLineId: UuidSchema,
      productId: UuidSchema,
      shortQtyBase: z.number().positive(),
    }),
  ),
});
export type AllocateOrderResult = z.infer<typeof AllocateOrderResultSchema>;

export const OutboundOrderListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  status: OutboundOrderStatusSchema.optional(),
  priority: OutboundOrderPrioritySchema.optional(),
  search: z.string().trim().min(1).max(100).optional(),
});
export type OutboundOrderListQuery = z.infer<typeof OutboundOrderListQuerySchema>;

export const ReservationEventListQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  orderId: UuidSchema.optional(),
  balanceId: UuidSchema.optional(),
});
export type ReservationEventListQuery = z.infer<typeof ReservationEventListQuerySchema>;

export const OutboundOrderListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(OutboundOrderSchema),
);
export const ReservationEventListResponseSchema = createApiSuccessSchema(
  createPaginatedResponseSchema(ReservationEventSchema),
);
