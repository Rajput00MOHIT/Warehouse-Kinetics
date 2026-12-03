import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema } from '../common/pagination.js';

export const CarrierProviderCodeSchema = z.enum([
  'shiprocket',
  'delhivery',
  'bluedart',
  'dhl',
  'fedex',
]);
export type CarrierProviderCode = z.infer<typeof CarrierProviderCodeSchema>;

export const CarrierEnvironmentSchema = z.enum(['sandbox', 'production']);
export type CarrierEnvironment = z.infer<typeof CarrierEnvironmentSchema>;

export const CarrierBookingStatusSchema = z.enum([
  'booked',
  'label_ready',
  'cancelled',
  'failed',
]);
export type CarrierBookingStatus = z.infer<typeof CarrierBookingStatusSchema>;

export const CarrierTrackingStatusSchema = z.enum([
  'shipment_created',
  'picked_up',
  'in_transit',
  'arrived_at_facility',
  'out_for_delivery',
  'delivered',
  'delivery_attempted',
  'delivery_exception',
  'returned_to_origin',
  'cancelled',
]);
export type CarrierTrackingStatus = z.infer<typeof CarrierTrackingStatusSchema>;

export const CarrierEventSourceSchema = z.enum(['booking', 'webhook', 'poll', 'manual']);
export type CarrierEventSource = z.infer<typeof CarrierEventSourceSchema>;

export const CarrierServiceOptionSchema = z.object({
  serviceCode: z.string().trim().min(1).max(64),
  serviceName: z.string().trim().min(1).max(120),
  estimatedDays: z.number().int().positive().optional(),
});
export type CarrierServiceOption = z.infer<typeof CarrierServiceOptionSchema>;

export const CarrierAccountSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  connectorId: UuidSchema.nullable(),
  providerCode: CarrierProviderCodeSchema,
  accountName: z.string(),
  accountCode: z.string(),
  environment: CarrierEnvironmentSchema,
  maskedHint: z.string().nullable(),
  defaultServiceCode: z.string().nullable(),
  supportedServices: z.array(CarrierServiceOptionSchema),
  isActive: z.boolean(),
  version: z.number().int().positive(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type CarrierAccount = z.infer<typeof CarrierAccountSchema>;

export const CreateCarrierAccountSchema = z.object({
  warehouseId: UuidSchema,
  providerCode: CarrierProviderCodeSchema,
  accountName: z.string().trim().min(2).max(120),
  accountCode: z.string().trim().min(2).max(48),
  environment: CarrierEnvironmentSchema.default('sandbox'),
  apiEmail: z.string().trim().email().optional(),
  apiTokenOrKey: z.string().trim().min(4).max(512).optional(),
  webhookSecret: z.string().trim().min(8).max(256).optional(),
  defaultServiceCode: z.string().trim().max(64).nullable().optional(),
  supportedServices: z.array(CarrierServiceOptionSchema).default([]),
});
export type CreateCarrierAccountInput = z.infer<typeof CreateCarrierAccountSchema>;

export const UpdateCarrierAccountSchema = z.object({
  accountName: z.string().trim().min(2).max(120).optional(),
  isActive: z.boolean().optional(),
  defaultServiceCode: z.string().trim().max(64).nullable().optional(),
  supportedServices: z.array(CarrierServiceOptionSchema).optional(),
  version: z.number().int().positive(),
});
export type UpdateCarrierAccountInput = z.infer<typeof UpdateCarrierAccountSchema>;

export const BookCarrierShipmentSchema = z.object({
  carrierAccountId: UuidSchema,
  serviceCode: z.string().trim().min(1).max(64),
  idempotencyKey: z.string().trim().min(1).max(128),
  packageWeightKg: z.number().positive().optional(),
});
export type BookCarrierShipmentInput = z.infer<typeof BookCarrierShipmentSchema>;

export const CarrierRateQuoteSchema = z.object({
  providerCode: CarrierProviderCodeSchema,
  serviceCode: z.string(),
  serviceName: z.string(),
  estimatedDays: z.number().int().positive(),
  quotedRate: z.number().nonnegative(),
  currency: z.string(),
  mode: z.enum(['sandbox_fixture', 'live_api']),
});
export type CarrierRateQuote = z.infer<typeof CarrierRateQuoteSchema>;

export const CarrierTrackingEventSchema = z.object({
  id: UuidSchema,
  bookingId: UuidSchema,
  shipmentId: UuidSchema,
  warehouseId: UuidSchema,
  providerCode: CarrierProviderCodeSchema,
  providerEventId: z.string(),
  canonicalStatus: CarrierTrackingStatusSchema,
  rawStatus: z.string(),
  locationText: z.string().nullable(),
  description: z.string().nullable(),
  eventTimestamp: IsoTimestampSchema,
  source: CarrierEventSourceSchema,
  createdAt: IsoTimestampSchema,
});
export type CarrierTrackingEvent = z.infer<typeof CarrierTrackingEventSchema>;

export const CarrierBookingSchema = z.object({
  id: UuidSchema,
  shipmentId: UuidSchema,
  shipmentNumber: z.string().optional(),
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  carrierAccountId: UuidSchema,
  providerCode: CarrierProviderCodeSchema,
  serviceCode: z.string(),
  executionMode: z.enum(['sandbox_fixture', 'live_api']),
  carrierOrderRef: z.string().nullable(),
  carrierShipmentRef: z.string().nullable(),
  awbTrackingNumber: z.string().nullable(),
  bookingStatus: CarrierBookingStatusSchema,
  carrierTrackingStatus: CarrierTrackingStatusSchema,
  labelUrl: z.string().nullable(),
  labelFormat: z.string().nullable(),
  quotedRate: z.number().nullable(),
  currency: z.string(),
  errorMessage: z.string().nullable(),
  bookedAt: IsoTimestampSchema,
  cancelledAt: IsoTimestampSchema.nullable(),
  lastSyncedAt: IsoTimestampSchema.nullable(),
  events: z.array(CarrierTrackingEventSchema).optional(),
});
export type CarrierBooking = z.infer<typeof CarrierBookingSchema>;

export const ListCarrierBookingsQuerySchema = PaginationQuerySchema.extend({
  warehouseId: UuidSchema.optional(),
  bookingStatus: CarrierBookingStatusSchema.optional(),
  trackingStatus: CarrierTrackingStatusSchema.optional(),
  search: z.string().trim().max(120).optional(),
});
export type ListCarrierBookingsQuery = z.infer<typeof ListCarrierBookingsQuerySchema>;
