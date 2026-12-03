import { z } from 'zod';
import { CarrierEventSourceSchema, CarrierProviderCodeSchema } from '../carrier/carrier.contract.js';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema } from '../common/pagination.js';

export const ReverseBookingStatusSchema = z.enum([
  'draft',
  'booked',
  'label_ready',
  'cancelled',
  'failed',
]);
export type ReverseBookingStatus = z.infer<typeof ReverseBookingStatusSchema>;

export const ReversePickupStatusSchema = z.enum([
  'pending',
  'pickup_requested',
  'pickup_scheduled',
  'pickup_assigned',
  'picked_up',
  'in_transit',
  'arrived_at_facility',
  'out_for_delivery',
  'delivered_to_warehouse',
  'pickup_failed',
  'delivery_failed',
  'returned_to_origin',
  'cancelled',
]);
export type ReversePickupStatus = z.infer<typeof ReversePickupStatusSchema>;

export const ReverseArrivalStatusSchema = z.enum([
  'not_arrived',
  'carrier_delivered',
  'gate_checked_in',
  'receiving_started',
  'received',
]);
export type ReverseArrivalStatus = z.infer<typeof ReverseArrivalStatusSchema>;

export const ReverseTrackingEventSchema = z.object({
  id: UuidSchema,
  reverseShipmentId: UuidSchema,
  rmaId: UuidSchema,
  warehouseId: UuidSchema,
  providerCode: CarrierProviderCodeSchema,
  providerEventId: z.string(),
  canonicalStatus: ReversePickupStatusSchema,
  rawStatus: z.string(),
  locationText: z.string().nullable(),
  description: z.string().nullable(),
  eventTimestamp: IsoTimestampSchema,
  source: CarrierEventSourceSchema,
  createdAt: IsoTimestampSchema,
});
export type ReverseTrackingEvent = z.infer<typeof ReverseTrackingEventSchema>;

export const ReverseShipmentSchema = z.object({
  id: UuidSchema,
  reverseShipmentNumber: z.string(),
  rmaId: UuidSchema,
  rmaNumber: z.string().optional(),
  rmaStatus: z.string().optional(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  orderId: UuidSchema.nullable(),
  carrierAccountId: UuidSchema.nullable(),
  providerCode: CarrierProviderCodeSchema,
  serviceCode: z.string(),
  executionMode: z.enum(['sandbox_fixture', 'live_api']),
  carrierOrderRef: z.string().nullable(),
  carrierShipmentRef: z.string().nullable(),
  awbTrackingNumber: z.string().nullable(),
  bookingStatus: ReverseBookingStatusSchema,
  pickupStatus: ReversePickupStatusSchema,
  warehouseArrivalStatus: ReverseArrivalStatusSchema,
  gatePassId: UuidSchema.nullable(),
  pickupContactName: z.string(),
  pickupContactPhone: z.string().nullable(),
  pickupAddressLine1: z.string(),
  pickupCity: z.string(),
  pickupState: z.string(),
  pickupPostalCode: z.string(),
  pickupCountry: z.string(),
  packageCount: z.number().int().positive(),
  weightKg: z.number().positive(),
  lengthCm: z.number().positive().nullable(),
  widthCm: z.number().positive().nullable(),
  heightCm: z.number().positive().nullable(),
  scheduledPickupDate: z.string().nullable(),
  labelFormat: z.string().nullable(),
  labelUrl: z.string().nullable(),
  labelReprintCount: z.number().int().nonnegative(),
  quotedRate: z.number().nullable(),
  currency: z.string(),
  errorMessage: z.string().nullable(),
  bookedAt: IsoTimestampSchema,
  cancelledAt: IsoTimestampSchema.nullable(),
  cancelReason: z.string().nullable(),
  lastSyncedAt: IsoTimestampSchema.nullable(),
  events: z.array(ReverseTrackingEventSchema).optional(),
});
export type ReverseShipment = z.infer<typeof ReverseShipmentSchema>;

export const BookReversePickupSchema = z.object({
  carrierAccountId: UuidSchema,
  serviceCode: z.string().trim().min(1).max(64),
  pickupContactName: z.string().trim().min(2).max(120),
  pickupContactPhone: z.string().trim().min(6).max(32).optional(),
  pickupAddressLine1: z.string().trim().min(4).max(250),
  pickupCity: z.string().trim().min(2).max(80),
  pickupState: z.string().trim().min(2).max(80),
  pickupPostalCode: z.string().trim().min(3).max(24),
  pickupCountry: z.string().trim().min(2).max(8).default('IN'),
  packageCount: z.number().int().positive().max(100).default(1),
  weightKg: z.number().positive().max(2000).default(1.0),
  lengthCm: z.number().positive().max(500).optional(),
  widthCm: z.number().positive().max(500).optional(),
  heightCm: z.number().positive().max(500).optional(),
  scheduledPickupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  idempotencyKey: z.string().trim().min(1).max(128),
});
export type BookReversePickupInput = z.infer<typeof BookReversePickupSchema>;

export const RescheduleReversePickupSchema = z.object({
  scheduledPickupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(300).optional(),
});
export type RescheduleReversePickupInput = z.infer<typeof RescheduleReversePickupSchema>;

export const CancelReverseShipmentSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});
export type CancelReverseShipmentInput = z.infer<typeof CancelReverseShipmentSchema>;

export const LinkReverseGatePassSchema = z.object({
  gatePassId: UuidSchema,
});
export type LinkReverseGatePassInput = z.infer<typeof LinkReverseGatePassSchema>;

export const ListReverseShipmentsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  pickupStatus: ReversePickupStatusSchema.optional(),
  arrivalStatus: ReverseArrivalStatusSchema.optional(),
  search: z.string().trim().max(120).optional(),
});
export type ListReverseShipmentsQuery = z.infer<typeof ListReverseShipmentsQuerySchema>;

export const PortalReverseShipmentSchema = z.object({
  id: UuidSchema,
  reverseShipmentNumber: z.string(),
  rmaId: UuidSchema,
  rmaNumber: z.string().optional(),
  providerCode: CarrierProviderCodeSchema,
  serviceCode: z.string(),
  awbTrackingNumber: z.string().nullable(),
  bookingStatus: ReverseBookingStatusSchema,
  pickupStatus: ReversePickupStatusSchema,
  warehouseArrivalStatus: ReverseArrivalStatusSchema,
  scheduledPickupDate: z.string().nullable(),
  labelFormat: z.string().nullable(),
  labelUrl: z.string().nullable(),
  bookedAt: IsoTimestampSchema,
  lastSyncedAt: IsoTimestampSchema.nullable(),
  events: z.array(ReverseTrackingEventSchema),
});
export type PortalReverseShipment = z.infer<typeof PortalReverseShipmentSchema>;
