import { z } from 'zod';
import { UuidSchema } from '../common/identifiers.js';

// -------------------------------------------------------------
// ENUMS & PRIMITIVES
// -------------------------------------------------------------

export const DamageCategorySchema = z.enum([
  'inbound_transit',
  'handling_accident',
  'equipment_impact',
  'water_environmental',
  'packaging_crush',
  'expired_spoiled',
  'manufacturing_defect',
  'infestation_contamination',
  'other',
]);
export type DamageCategory = z.infer<typeof DamageCategorySchema>;

export const DamageSeveritySchema = z.enum([
  'minor',
  'moderate',
  'severe',
  'total_loss',
]);
export type DamageSeverity = z.infer<typeof DamageSeveritySchema>;

export const DamageStatusSchema = z.enum([
  'reported',
  'inspecting',
  'pending_approval',
  'approved',
  'rejected',
  'dispositioned',
  'cancelled',
]);
export type DamageStatus = z.infer<typeof DamageStatusSchema>;

export const DamageSourceWorkflowSchema = z.enum([
  'receiving',
  'storage',
  'picking',
  'packing',
  'internal_movement',
  'equipment_incident',
  'customer_return',
  'cycle_count',
  'other',
]);
export type DamageSourceWorkflow = z.infer<typeof DamageSourceWorkflowSchema>;

export const DamageConditionGradeSchema = z.enum([
  'grade_a_minor',
  'grade_b_reworkable',
  'grade_c_damaged',
  'grade_d_scrap',
]);
export type DamageConditionGrade = z.infer<typeof DamageConditionGradeSchema>;

export const DispositionTypeSchema = z.enum([
  'return_to_stock',
  'repair_refurbish',
  'supplier_return',
  'scrap_dispose',
  'reclassify_grade',
]);
export type DispositionType = z.infer<typeof DispositionTypeSchema>;

export const DamageEvidenceTypeSchema = z.enum([
  'photo',
  'document',
  'inspection_report',
  'vendor_claim',
  'other',
]);
export type DamageEvidenceType = z.infer<typeof DamageEvidenceTypeSchema>;

export const DamageTimelineActionSchema = z.enum([
  'incident_reported',
  'quarantined',
  'inspection_started',
  'inspection_submitted',
  'approval_submitted',
  'approval_rejected',
  'disposition_executed',
  'evidence_added',
  'incident_cancelled',
]);
export type DamageTimelineAction = z.infer<typeof DamageTimelineActionSchema>;

// -------------------------------------------------------------
// EVIDENCE SCHEMA
// -------------------------------------------------------------

export const DamageEvidenceSchema = z.object({
  id: UuidSchema,
  incidentId: UuidSchema,
  evidenceType: DamageEvidenceTypeSchema,
  fileName: z.string().min(1).max(255),
  fileUrl: z.string().url().or(z.string().min(1)),
  mimeType: z.string().nullable().optional(),
  fileSizeBytes: z.number().int().nonnegative().nullable().optional(),
  caption: z.string().nullable().optional(),
  uploadedBy: UuidSchema,
  uploadedByName: z.string().optional(),
  createdAt: z.string(),
});
export type DamageEvidence = z.infer<typeof DamageEvidenceSchema>;

export const AddDamageEvidenceSchema = z.object({
  evidenceType: DamageEvidenceTypeSchema.default('photo'),
  fileName: z.string().min(1).max(255),
  fileUrl: z.string().min(1),
  mimeType: z.string().optional(),
  fileSizeBytes: z.number().int().nonnegative().optional(),
  caption: z.string().optional(),
});
export type AddDamageEvidenceInput = z.infer<typeof AddDamageEvidenceSchema>;

// -------------------------------------------------------------
// TIMELINE SCHEMA
// -------------------------------------------------------------

export const DamageTimelineEntrySchema = z.object({
  id: UuidSchema,
  incidentId: UuidSchema,
  action: DamageTimelineActionSchema,
  fromStatus: DamageStatusSchema.nullable().optional(),
  toStatus: DamageStatusSchema.nullable().optional(),
  actorId: UuidSchema,
  actorName: z.string().optional(),
  actorRole: z.string(),
  notes: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.any()),
  createdAt: z.string(),
});
export type DamageTimelineEntry = z.infer<typeof DamageTimelineEntrySchema>;

// -------------------------------------------------------------
// DAMAGE INCIDENT SCHEMA
// -------------------------------------------------------------

export const DamageIncidentSchema = z.object({
  id: UuidSchema,
  incidentNumber: z.string(),
  warehouseId: UuidSchema,
  warehouseCode: z.string().optional(),
  clientId: UuidSchema,
  clientCode: z.string().optional(),
  clientName: z.string().optional(),
  productId: UuidSchema,
  skuCode: z.string().optional(),
  productName: z.string().optional(),
  baseUom: z.string().optional(),
  locationId: UuidSchema,
  locationCode: z.string().optional(),
  targetLocationId: UuidSchema.nullable().optional(),
  targetLocationCode: z.string().nullable().optional(),
  sourceWorkflow: DamageSourceWorkflowSchema,
  sourceReferenceId: z.string().nullable().optional(),
  damageCategory: DamageCategorySchema,
  damageSeverity: DamageSeveritySchema,
  status: DamageStatusSchema,
  qtyDamagedBase: z.number().positive(),
  qtyDispositionedBase: z.number().nonnegative(),
  batchNumber: z.string().nullable().optional(),
  serialNumber: z.string().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
  reasonDescription: z.string(),
  reportedBy: UuidSchema,
  reportedByName: z.string().optional(),
  reportedAt: z.string(),
  quarantineLedgerEntryId: UuidSchema.nullable().optional(),

  // Quality Assessment / Inspection
  inspectedBy: UuidSchema.nullable().optional(),
  inspectedByName: z.string().nullable().optional(),
  inspectedAt: z.string().nullable().optional(),
  conditionGrade: DamageConditionGradeSchema.nullable().optional(),
  inspectionNotes: z.string().nullable().optional(),
  recommendedDisposition: DispositionTypeSchema.nullable().optional(),

  // Disposition Approval
  approvedBy: UuidSchema.nullable().optional(),
  approvedByName: z.string().nullable().optional(),
  approvedAt: z.string().nullable().optional(),
  approvalStatus: z.enum(['pending', 'approved', 'rejected']).nullable().optional(),
  approvalNotes: z.string().nullable().optional(),
  approvedDisposition: DispositionTypeSchema.nullable().optional(),

  // Disposition Execution
  dispositionedBy: UuidSchema.nullable().optional(),
  dispositionedByName: z.string().nullable().optional(),
  dispositionedAt: z.string().nullable().optional(),
  dispositionLedgerEntryId: UuidSchema.nullable().optional(),
  dispositionNotes: z.string().nullable().optional(),

  estimatedLossAmount: z.number().nonnegative().optional(),
  currency: z.string().default('USD'),
  version: z.number().int(),
  evidence: z.array(DamageEvidenceSchema).optional(),
  timeline: z.array(DamageTimelineEntrySchema).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DamageIncident = z.infer<typeof DamageIncidentSchema>;

// -------------------------------------------------------------
// INPUT SCHEMAS
// -------------------------------------------------------------

export const ReportDamageInputSchema = z.object({
  warehouseId: UuidSchema,
  clientId: UuidSchema,
  productId: UuidSchema,
  locationId: UuidSchema,
  targetQuarantineLocationId: UuidSchema.optional(),
  sourceWorkflow: DamageSourceWorkflowSchema.default('storage'),
  sourceReferenceId: z.string().max(128).optional(),
  damageCategory: DamageCategorySchema,
  damageSeverity: DamageSeveritySchema,
  qtyDamagedBase: z.number().positive(),
  batchNumber: z.string().optional(),
  serialNumber: z.string().optional(),
  expiryDate: z.string().optional(),
  reasonDescription: z.string().min(3).max(1000),
  estimatedLossAmount: z.number().nonnegative().optional(),
  evidence: z.array(AddDamageEvidenceSchema).optional(),
  idempotencyKey: z.string().optional(),
});
export type ReportDamageInput = z.infer<typeof ReportDamageInputSchema>;

export const InspectDamageInputSchema = z.object({
  conditionGrade: DamageConditionGradeSchema,
  recommendedDisposition: DispositionTypeSchema,
  inspectionNotes: z.string().min(3).max(1000),
  version: z.number().int(),
});
export type InspectDamageInput = z.infer<typeof InspectDamageInputSchema>;

export const ApproveDispositionInputSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  approvedDisposition: DispositionTypeSchema.optional(),
  approvalNotes: z.string().min(3).max(1000),
  version: z.number().int(),
});
export type ApproveDispositionInput = z.infer<typeof ApproveDispositionInputSchema>;

export const ExecuteDispositionInputSchema = z.object({
  targetLocationId: UuidSchema.optional(),
  dispositionNotes: z.string().max(1000).optional(),
  version: z.number().int(),
  idempotencyKey: z.string().optional(),
});
export type ExecuteDispositionInput = z.infer<typeof ExecuteDispositionInputSchema>;

// -------------------------------------------------------------
// QUERY & SUMMARY SCHEMAS
// -------------------------------------------------------------

export const ListDamageIncidentsQuerySchema = z.object({
  warehouseId: UuidSchema.optional(),
  clientId: UuidSchema.optional(),
  status: DamageStatusSchema.optional(),
  damageCategory: DamageCategorySchema.optional(),
  damageSeverity: DamageSeveritySchema.optional(),
  search: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
export type ListDamageIncidentsQuery = z.infer<typeof ListDamageIncidentsQuerySchema>;

export const DamageSummarySchema = z.object({
  totalIncidents: z.number(),
  pendingInspection: z.number(),
  pendingApproval: z.number(),
  approvedReady: z.number(),
  dispositioned: z.number(),
  totalQuarantinedQty: z.number(),
  totalEstimatedLoss: z.number(),
});
export type DamageSummary = z.infer<typeof DamageSummarySchema>;
