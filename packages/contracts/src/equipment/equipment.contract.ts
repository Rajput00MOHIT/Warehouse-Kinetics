import { z } from 'zod';

export const EquipmentCategorySchema = z.enum([
  'forklift',
  'reach_truck',
  'pallet_jack',
  'order_picker',
  'rf_scanner',
  'scale',
  'cart_trolley',
  'packaging_station',
  'other_mhe',
]);
export type EquipmentCategory = z.infer<typeof EquipmentCategorySchema>;

export const EquipmentStatusSchema = z.enum([
  'available',
  'assigned',
  'in_use',
  'under_maintenance',
  'damaged',
  'decommissioned',
]);
export type EquipmentStatus = z.infer<typeof EquipmentStatusSchema>;

export const EquipmentConditionSchema = z.enum([
  'excellent',
  'good',
  'fair',
  'poor',
  'critical',
]);
export type EquipmentCondition = z.infer<typeof EquipmentConditionSchema>;

export const EquipmentAssignmentStatusSchema = z.enum([
  'active',
  'returned',
  'cancelled',
]);
export type EquipmentAssignmentStatus = z.infer<typeof EquipmentAssignmentStatusSchema>;

export const EquipmentInspectionTypeSchema = z.enum([
  'pre_shift',
  'post_shift',
  'routine_safety',
  'post_repair',
]);
export type EquipmentInspectionType = z.infer<typeof EquipmentInspectionTypeSchema>;

export const EquipmentInspectionResultSchema = z.enum([
  'pass',
  'conditional_pass',
  'fail',
]);
export type EquipmentInspectionResult = z.infer<typeof EquipmentInspectionResultSchema>;

export const EquipmentMaintenanceTypeSchema = z.enum([
  'preventive',
  'breakdown',
  'corrective',
  'inspection_repair',
]);
export type EquipmentMaintenanceType = z.infer<typeof EquipmentMaintenanceTypeSchema>;

export const EquipmentMaintenanceStatusSchema = z.enum([
  'scheduled',
  'in_progress',
  'completed',
  'cancelled',
]);
export type EquipmentMaintenanceStatus = z.infer<typeof EquipmentMaintenanceStatusSchema>;

export const EquipmentMaintenancePrioritySchema = z.enum([
  'low',
  'medium',
  'high',
  'critical',
]);
export type EquipmentMaintenancePriority = z.infer<typeof EquipmentMaintenancePrioritySchema>;

// Domain Models
export const EquipmentSchema = z.object({
  id: z.string().uuid(),
  warehouseId: z.string().uuid(),
  warehouseCode: z.string().optional(),
  assetTag: z.string(),
  name: z.string(),
  category: EquipmentCategorySchema,
  status: EquipmentStatusSchema,
  condition: EquipmentConditionSchema,
  serialNumber: z.string().nullable().optional(),
  modelNumber: z.string().nullable().optional(),
  manufacturer: z.string().nullable().optional(),
  assignedUserId: z.string().uuid().nullable().optional(),
  assignedUserName: z.string().optional(),
  assignedZoneId: z.string().uuid().nullable().optional(),
  assignedZoneCode: z.string().optional(),
  assignedAt: z.string().nullable().optional(),
  purchaseDate: z.string().nullable().optional(),
  warrantyExpiryDate: z.string().nullable().optional(),
  operatingHours: z.number(),
  batteryChargePercent: z.number().int().min(0).max(100).nullable().optional(),
  lastInspectionAt: z.string().nullable().optional(),
  nextInspectionDue: z.string().nullable().optional(),
  lastMaintenanceAt: z.string().nullable().optional(),
  nextMaintenanceDue: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  version: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Equipment = z.infer<typeof EquipmentSchema>;

export const EquipmentAssignmentSchema = z.object({
  id: z.string().uuid(),
  equipmentId: z.string().uuid(),
  equipmentAssetTag: z.string().optional(),
  equipmentName: z.string().optional(),
  warehouseId: z.string().uuid(),
  userId: z.string().uuid(),
  userName: z.string().optional(),
  shiftScheduleId: z.string().uuid().nullable().optional(),
  assignedAt: z.string(),
  returnedAt: z.string().nullable().optional(),
  status: EquipmentAssignmentStatusSchema,
  checkoutOperatingHours: z.number().nullable().optional(),
  checkinOperatingHours: z.number().nullable().optional(),
  checkoutCondition: EquipmentConditionSchema,
  checkinCondition: EquipmentConditionSchema.nullable().optional(),
  checkoutNotes: z.string().nullable().optional(),
  checkinNotes: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type EquipmentAssignment = z.infer<typeof EquipmentAssignmentSchema>;

export const EquipmentInspectionSchema = z.object({
  id: z.string().uuid(),
  equipmentId: z.string().uuid(),
  equipmentAssetTag: z.string().optional(),
  equipmentName: z.string().optional(),
  warehouseId: z.string().uuid(),
  inspectorUserId: z.string().uuid(),
  inspectorName: z.string().optional(),
  inspectionType: EquipmentInspectionTypeSchema,
  result: EquipmentInspectionResultSchema,
  checklist: z.record(z.string(), z.any()),
  odometerHours: z.number().nullable().optional(),
  defectsReported: z.string().nullable().optional(),
  supervisorReviewedBy: z.string().uuid().nullable().optional(),
  supervisorReviewedAt: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type EquipmentInspection = z.infer<typeof EquipmentInspectionSchema>;

export const EquipmentMaintenanceLogSchema = z.object({
  id: z.string().uuid(),
  equipmentId: z.string().uuid(),
  equipmentAssetTag: z.string().optional(),
  equipmentName: z.string().optional(),
  warehouseId: z.string().uuid(),
  type: EquipmentMaintenanceTypeSchema,
  status: EquipmentMaintenanceStatusSchema,
  priority: EquipmentMaintenancePrioritySchema,
  title: z.string(),
  description: z.string().nullable().optional(),
  reportedBy: z.string().uuid().nullable().optional(),
  reportedByName: z.string().optional(),
  technicianName: z.string().nullable().optional(),
  vendorName: z.string().nullable().optional(),
  scheduledDate: z.string().nullable().optional(),
  startedAt: z.string().nullable().optional(),
  completedAt: z.string().nullable().optional(),
  cost: z.number(),
  partsReplaced: z.string().nullable().optional(),
  downtimeMinutes: z.number(),
  notes: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EquipmentMaintenanceLog = z.infer<typeof EquipmentMaintenanceLogSchema>;

// Inputs
export const CreateEquipmentSchema = z.object({
  warehouseId: z.string().uuid(),
  assetTag: z.string().min(1, 'Asset tag is required').max(48),
  name: z.string().min(1, 'Equipment name is required').max(128),
  category: EquipmentCategorySchema,
  condition: EquipmentConditionSchema.default('good'),
  serialNumber: z.string().max(64).optional(),
  modelNumber: z.string().max(64).optional(),
  manufacturer: z.string().max(64).optional(),
  assignedZoneId: z.string().uuid().optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD').optional(),
  warrantyExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD').optional(),
  operatingHours: z.number().nonnegative().default(0),
  batteryChargePercent: z.number().int().min(0).max(100).optional(),
  notes: z.string().max(1000).optional(),
});
export type CreateEquipmentInput = z.infer<typeof CreateEquipmentSchema>;

export const UpdateEquipmentSchema = z.object({
  name: z.string().min(1).max(128).optional(),
  category: EquipmentCategorySchema.optional(),
  status: EquipmentStatusSchema.optional(),
  condition: EquipmentConditionSchema.optional(),
  serialNumber: z.string().max(64).optional(),
  modelNumber: z.string().max(64).optional(),
  manufacturer: z.string().max(64).optional(),
  assignedZoneId: z.string().uuid().nullable().optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  warrantyExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  operatingHours: z.number().nonnegative().optional(),
  batteryChargePercent: z.number().int().min(0).max(100).nullable().optional(),
  nextInspectionDue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  nextMaintenanceDue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().max(1000).optional(),
});
export type UpdateEquipmentInput = z.infer<typeof UpdateEquipmentSchema>;

export const AssignEquipmentSchema = z.object({
  userId: z.string().uuid(),
  shiftScheduleId: z.string().uuid().optional(),
  operatingHours: z.number().nonnegative().optional(),
  condition: EquipmentConditionSchema.default('good'),
  notes: z.string().max(500).optional(),
});
export type AssignEquipmentInput = z.infer<typeof AssignEquipmentSchema>;

export const ReturnEquipmentSchema = z.object({
  operatingHours: z.number().nonnegative().optional(),
  condition: EquipmentConditionSchema.optional(),
  notes: z.string().max(500).optional(),
});
export type ReturnEquipmentInput = z.infer<typeof ReturnEquipmentSchema>;

export const CreateInspectionSchema = z.object({
  equipmentId: z.string().uuid().optional(),
  inspectionType: EquipmentInspectionTypeSchema.default('pre_shift'),
  result: EquipmentInspectionResultSchema.default('pass'),
  checklist: z.record(z.string(), z.any()).default({}),
  odometerHours: z.number().nonnegative().optional(),
  defectsReported: z.string().max(1000).optional(),
  notes: z.string().max(1000).optional(),
});
export type CreateInspectionInput = z.infer<typeof CreateInspectionSchema>;

export const CreateMaintenanceLogSchema = z.object({
  equipmentId: z.string().uuid(),
  type: EquipmentMaintenanceTypeSchema.default('preventive'),
  priority: EquipmentMaintenancePrioritySchema.default('medium'),
  title: z.string().min(1).max(128),
  description: z.string().max(2000).optional(),
  technicianName: z.string().max(64).optional(),
  vendorName: z.string().max(64).optional(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cost: z.number().nonnegative().default(0),
  notes: z.string().max(1000).optional(),
});
export type CreateMaintenanceLogInput = z.infer<typeof CreateMaintenanceLogSchema>;

export const UpdateMaintenanceLogSchema = z.object({
  status: EquipmentMaintenanceStatusSchema.optional(),
  priority: EquipmentMaintenancePrioritySchema.optional(),
  startedAt: z.string().optional(),
  completedAt: z.string().optional(),
  cost: z.number().nonnegative().optional(),
  partsReplaced: z.string().max(1000).optional(),
  downtimeMinutes: z.number().int().nonnegative().optional(),
  notes: z.string().max(1000).optional(),
});
export type UpdateMaintenanceLogInput = z.infer<typeof UpdateMaintenanceLogSchema>;

export const ListEquipmentQuerySchema = z.object({
  warehouseId: z.string().uuid().optional(),
  category: EquipmentCategorySchema.optional(),
  status: EquipmentStatusSchema.optional(),
  condition: EquipmentConditionSchema.optional(),
  assignedUserId: z.string().uuid().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListEquipmentQuery = z.infer<typeof ListEquipmentQuerySchema>;

export const EquipmentSummarySchema = z.object({
  totalAssets: z.number(),
  availableCount: z.number(),
  assignedCount: z.number(),
  underMaintenanceCount: z.number(),
  damagedCount: z.number(),
  inspectionsDueCount: z.number(),
});
export type EquipmentSummary = z.infer<typeof EquipmentSummarySchema>;
