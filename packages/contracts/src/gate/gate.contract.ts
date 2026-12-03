import { z } from 'zod';

export const GatePassDirectionSchema = z.enum([
  'inbound',
  'outbound',
  'both',
  'internal_transfer',
]);
export type GatePassDirection = z.infer<typeof GatePassDirectionSchema>;

export const GateVehicleTypeSchema = z.enum([
  'truck',
  'container',
  'van',
  'trailer',
  'other',
]);
export type GateVehicleType = z.infer<typeof GateVehicleTypeSchema>;

export const GatePassStatusSchema = z.enum([
  'registered',
  'checked_in',
  'dock_assigned',
  'at_dock',
  'work_completed',
  'checked_out',
  'cancelled',
]);
export type GatePassStatus = z.infer<typeof GatePassStatusSchema>;

export const GateMovementEventTypeSchema = z.enum([
  'registered',
  'checked_in',
  'dock_assigned',
  'dock_arrived',
  'work_completed',
  'checked_out',
  'dock_reassigned',
  'cancelled',
]);
export type GateMovementEventType = z.infer<typeof GateMovementEventTypeSchema>;

export const GateMovementSchema = z.object({
  id: z.string().uuid(),
  gatePassId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  eventType: GateMovementEventTypeSchema,
  fromStatus: GatePassStatusSchema,
  toStatus: GatePassStatusSchema,
  fromLocationId: z.string().uuid().nullable().optional(),
  toLocationId: z.string().uuid().nullable().optional(),
  fromYardSlot: z.string().nullable().optional(),
  toYardSlot: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  actorId: z.string().uuid(),
  actorName: z.string().optional(),
  actorRole: z.string().optional(),
  createdAt: z.string(),
});
export type GateMovement = z.infer<typeof GateMovementSchema>;

export const GatePassSchema = z.object({
  id: z.string().uuid(),
  passNumber: z.string(),
  warehouseId: z.string().uuid(),
  warehouseCode: z.string().optional(),
  direction: GatePassDirectionSchema,
  vehicleNumber: z.string(),
  trailerNumber: z.string().nullable().optional(),
  vehicleType: GateVehicleTypeSchema,
  carrierName: z.string().nullable().optional(),
  driverName: z.string(),
  driverPhone: z.string().nullable().optional(),
  driverLicenseNumber: z.string().nullable().optional(),
  status: GatePassStatusSchema,
  dockLocationId: z.string().uuid().nullable().optional(),
  dockLocationCode: z.string().nullable().optional(),
  yardSlot: z.string().nullable().optional(),
  inboundOrderId: z.string().uuid().nullable().optional(),
  inboundNumber: z.string().nullable().optional(),
  dispatchLoadId: z.string().uuid().nullable().optional(),
  loadNumber: z.string().nullable().optional(),
  purposeDescription: z.string().nullable().optional(),
  securitySealIn: z.string().nullable().optional(),
  securitySealOut: z.string().nullable().optional(),
  odometerIn: z.number().nullable().optional(),
  odometerOut: z.number().nullable().optional(),
  registeredAt: z.string(),
  checkedInAt: z.string().nullable().optional(),
  dockAssignedAt: z.string().nullable().optional(),
  dockArrivedAt: z.string().nullable().optional(),
  workCompletedAt: z.string().nullable().optional(),
  checkedOutAt: z.string().nullable().optional(),
  dwellTimeMinutes: z.number().nullable().optional(),
  checkedInBy: z.string().uuid().nullable().optional(),
  checkedOutBy: z.string().uuid().nullable().optional(),
  cancelledBy: z.string().uuid().nullable().optional(),
  cancelReason: z.string().nullable().optional(),
  remarks: z.string().nullable().optional(),
  version: z.number(),
  createdBy: z.string().uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
  movements: z.array(GateMovementSchema).optional(),
});
export type GatePass = z.infer<typeof GatePassSchema>;

export const CreateGatePassSchema = z.object({
  warehouseId: z.string().uuid(),
  direction: GatePassDirectionSchema,
  vehicleNumber: z.string().min(1, 'Vehicle number is required').max(64),
  trailerNumber: z.string().max(64).optional(),
  vehicleType: GateVehicleTypeSchema.default('truck'),
  carrierName: z.string().max(120).optional(),
  driverName: z.string().min(1, 'Driver name is required').max(120),
  driverPhone: z.string().max(32).optional(),
  driverLicenseNumber: z.string().max(64).optional(),
  inboundOrderId: z.string().uuid().optional(),
  dispatchLoadId: z.string().uuid().optional(),
  purposeDescription: z.string().max(500).optional(),
  yardSlot: z.string().max(48).optional(),
  securitySealIn: z.string().max(64).optional(),
  odometerIn: z.number().int().nonnegative().optional(),
  autoCheckIn: z.boolean().default(false),
});
export type CreateGatePassInput = z.infer<typeof CreateGatePassSchema>;

export const CheckInGatePassSchema = z.object({
  securitySealIn: z.string().max(64).optional(),
  odometerIn: z.number().int().nonnegative().optional(),
  yardSlot: z.string().max(48).optional(),
  notes: z.string().max(500).optional(),
});
export type CheckInGatePassInput = z.infer<typeof CheckInGatePassSchema>;

export const AssignDockSchema = z.object({
  dockLocationId: z.string().uuid().nullable().optional(),
  yardSlot: z.string().max(48).nullable().optional(),
  notes: z.string().max(500).optional(),
}).refine(
  (data) => data.dockLocationId !== undefined || data.yardSlot !== undefined,
  { message: 'Either dockLocationId or yardSlot must be provided' },
);
export type AssignDockInput = z.infer<typeof AssignDockSchema>;

export const DockArrivedSchema = z.object({
  notes: z.string().max(500).optional(),
});
export type DockArrivedInput = z.infer<typeof DockArrivedSchema>;

export const CompleteWorkSchema = z.object({
  notes: z.string().max(500).optional(),
});
export type CompleteWorkInput = z.infer<typeof CompleteWorkSchema>;

export const CheckOutGatePassSchema = z.object({
  securitySealOut: z.string().max(64).optional(),
  odometerOut: z.number().int().nonnegative().optional(),
  notes: z.string().max(500).optional(),
});
export type CheckOutGatePassInput = z.infer<typeof CheckOutGatePassSchema>;

export const CancelGatePassSchema = z.object({
  cancelReason: z.string().min(1, 'Cancel reason is required').max(500),
});
export type CancelGatePassInput = z.infer<typeof CancelGatePassSchema>;

export const ListGatePassesQuerySchema = z.object({
  warehouseId: z.string().uuid().optional(),
  status: GatePassStatusSchema.optional(),
  direction: GatePassDirectionSchema.optional(),
  search: z.string().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListGatePassesQuery = z.infer<typeof ListGatePassesQuerySchema>;

export const DockOccupancyStatusSchema = z.enum([
  'available',
  'reserved',
  'occupied',
  'blocked',
]);
export type DockOccupancyStatus = z.infer<typeof DockOccupancyStatusSchema>;

export const DockSlotOverviewSchema = z.object({
  id: z.string().uuid(),
  warehouseId: z.string().uuid(),
  locationCode: z.string(),
  barcodeValue: z.string().nullable().optional(),
  zoneCode: z.string().optional(),
  locationStatus: z.enum(['active', 'blocked', 'inactive']),
  occupancyStatus: DockOccupancyStatusSchema,
  currentPass: GatePassSchema.nullable(),
});
export type DockSlotOverview = z.infer<typeof DockSlotOverviewSchema>;

export const GateSummarySchema = z.object({
  totalActiveInYard: z.number(),
  waitingCheckIn: z.number(),
  atDock: z.number(),
  checkedOutToday: z.number(),
  avgDwellTimeMinutes: z.number(),
});
export type GateSummary = z.infer<typeof GateSummarySchema>;
