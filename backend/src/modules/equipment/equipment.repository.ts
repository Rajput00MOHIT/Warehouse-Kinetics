import type {
  AssignEquipmentInput,
  CreateEquipmentInput,
  CreateInspectionInput,
  CreateMaintenanceLogInput,
  Equipment,
  EquipmentAssignment,
  EquipmentCategory,
  EquipmentCondition,
  EquipmentInspection,
  EquipmentInspectionResult,
  EquipmentInspectionType,
  EquipmentMaintenanceLog,
  EquipmentMaintenancePriority,
  EquipmentMaintenanceStatus,
  EquipmentMaintenanceType,
  EquipmentStatus,
  EquipmentSummary,
  ListEquipmentQuery,
  ReturnEquipmentInput,
  UpdateEquipmentInput,
  UpdateMaintenanceLogInput,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface EquipmentDbRow {
  id: string;
  warehouse_id: string;
  warehouse_code?: string;
  asset_tag: string;
  name: string;
  category: EquipmentCategory;
  status: EquipmentStatus;
  condition: EquipmentCondition;
  serial_number: string | null;
  model_number: string | null;
  manufacturer: string | null;
  assigned_user_id: string | null;
  assigned_user_name?: string;
  assigned_zone_id: string | null;
  assigned_zone_code?: string;
  assigned_at: Date | null;
  purchase_date: string | null;
  warranty_expiry_date: string | null;
  operating_hours: string | number;
  battery_charge_percent: number | null;
  last_inspection_at: Date | null;
  next_inspection_due: string | null;
  last_maintenance_at: Date | null;
  next_maintenance_due: string | null;
  notes: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

export interface EquipmentAssignmentDbRow {
  id: string;
  equipment_id: string;
  equipment_asset_tag?: string;
  equipment_name?: string;
  warehouse_id: string;
  user_id: string;
  user_name?: string;
  shift_schedule_id: string | null;
  assigned_at: Date;
  returned_at: Date | null;
  status: 'active' | 'returned' | 'cancelled';
  checkout_operating_hours: string | number | null;
  checkin_operating_hours: string | number | null;
  checkout_condition: EquipmentCondition;
  checkin_condition: EquipmentCondition | null;
  checkout_notes: string | null;
  checkin_notes: string | null;
  created_at: Date;
}

export interface EquipmentInspectionDbRow {
  id: string;
  equipment_id: string;
  equipment_asset_tag?: string;
  equipment_name?: string;
  warehouse_id: string;
  inspector_user_id: string;
  inspector_name?: string;
  inspection_type: EquipmentInspectionType;
  result: EquipmentInspectionResult;
  checklist: Record<string, unknown>;
  odometer_hours: string | number | null;
  defects_reported: string | null;
  supervisor_reviewed_by: string | null;
  supervisor_reviewed_at: Date | null;
  notes: string | null;
  created_at: Date;
}

export interface EquipmentMaintenanceDbRow {
  id: string;
  equipment_id: string;
  equipment_asset_tag?: string;
  equipment_name?: string;
  warehouse_id: string;
  type: EquipmentMaintenanceType;
  status: EquipmentMaintenanceStatus;
  priority: EquipmentMaintenancePriority;
  title: string;
  description: string | null;
  reported_by: string | null;
  reported_by_name?: string;
  technician_name: string | null;
  vendor_name: string | null;
  scheduled_date: string | null;
  started_at: Date | null;
  completed_at: Date | null;
  cost: string | number;
  parts_replaced: string | null;
  downtime_minutes: number;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

export function mapEquipmentRow(row: EquipmentDbRow): Equipment {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    assetTag: row.asset_tag,
    name: row.name,
    category: row.category,
    status: row.status,
    condition: row.condition,
    serialNumber: row.serial_number,
    modelNumber: row.model_number,
    manufacturer: row.manufacturer,
    assignedUserId: row.assigned_user_id,
    assignedUserName: row.assigned_user_name,
    assignedZoneId: row.assigned_zone_id,
    assignedZoneCode: row.assigned_zone_code,
    assignedAt: row.assigned_at ? row.assigned_at.toISOString() : null,
    purchaseDate: row.purchase_date,
    warrantyExpiryDate: row.warranty_expiry_date,
    operatingHours: Number(row.operating_hours),
    batteryChargePercent: row.battery_charge_percent,
    lastInspectionAt: row.last_inspection_at ? row.last_inspection_at.toISOString() : null,
    nextInspectionDue: row.next_inspection_due,
    lastMaintenanceAt: row.last_maintenance_at ? row.last_maintenance_at.toISOString() : null,
    nextMaintenanceDue: row.next_maintenance_due,
    notes: row.notes,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function mapAssignmentRow(row: EquipmentAssignmentDbRow): EquipmentAssignment {
  return {
    id: row.id,
    equipmentId: row.equipment_id,
    equipmentAssetTag: row.equipment_asset_tag,
    equipmentName: row.equipment_name,
    warehouseId: row.warehouse_id,
    userId: row.user_id,
    userName: row.user_name,
    shiftScheduleId: row.shift_schedule_id,
    assignedAt: row.assigned_at.toISOString(),
    returnedAt: row.returned_at ? row.returned_at.toISOString() : null,
    status: row.status,
    checkoutOperatingHours: row.checkout_operating_hours !== null ? Number(row.checkout_operating_hours) : null,
    checkinOperatingHours: row.checkin_operating_hours !== null ? Number(row.checkin_operating_hours) : null,
    checkoutCondition: row.checkout_condition,
    checkinCondition: row.checkin_condition,
    checkoutNotes: row.checkout_notes,
    checkinNotes: row.checkin_notes,
    createdAt: row.created_at.toISOString(),
  };
}

export function mapInspectionRow(row: EquipmentInspectionDbRow): EquipmentInspection {
  return {
    id: row.id,
    equipmentId: row.equipment_id,
    equipmentAssetTag: row.equipment_asset_tag,
    equipmentName: row.equipment_name,
    warehouseId: row.warehouse_id,
    inspectorUserId: row.inspector_user_id,
    inspectorName: row.inspector_name,
    inspectionType: row.inspection_type,
    result: row.result,
    checklist: row.checklist || {},
    odometerHours: row.odometer_hours !== null ? Number(row.odometer_hours) : null,
    defectsReported: row.defects_reported,
    supervisorReviewedBy: row.supervisor_reviewed_by,
    supervisorReviewedAt: row.supervisor_reviewed_at ? row.supervisor_reviewed_at.toISOString() : null,
    notes: row.notes,
    createdAt: row.created_at.toISOString(),
  };
}

export function mapMaintenanceRow(row: EquipmentMaintenanceDbRow): EquipmentMaintenanceLog {
  return {
    id: row.id,
    equipmentId: row.equipment_id,
    equipmentAssetTag: row.equipment_asset_tag,
    equipmentName: row.equipment_name,
    warehouseId: row.warehouse_id,
    type: row.type,
    status: row.status,
    priority: row.priority,
    title: row.title,
    description: row.description,
    reportedBy: row.reported_by,
    reportedByName: row.reported_by_name,
    technicianName: row.technician_name,
    vendorName: row.vendor_name,
    scheduledDate: row.scheduled_date,
    startedAt: row.started_at ? row.started_at.toISOString() : null,
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
    cost: Number(row.cost),
    partsReplaced: row.parts_replaced,
    downtimeMinutes: row.downtime_minutes,
    notes: row.notes,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class EquipmentRepository {
  async createEquipment(
    db: SqlQueryable,
    id: string,
    input: CreateEquipmentInput,
  ): Promise<Equipment> {
    const sql = `
      INSERT INTO equipment (
        id, warehouse_id, asset_tag, name, category, condition,
        serial_number, model_number, manufacturer, assigned_zone_id,
        purchase_date, warranty_expiry_date, operating_hours,
        battery_charge_percent, notes, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'available')
      RETURNING *
    `;

    const res = await db.query<EquipmentDbRow>(sql, [
      id,
      input.warehouseId,
      input.assetTag,
      input.name,
      input.category,
      input.condition,
      input.serialNumber || null,
      input.modelNumber || null,
      input.manufacturer || null,
      input.assignedZoneId || null,
      input.purchaseDate || null,
      input.warrantyExpiryDate || null,
      input.operatingHours || 0,
      input.batteryChargePercent !== undefined ? input.batteryChargePercent : null,
      input.notes || null,
    ]);

    return mapEquipmentRow(res.rows[0]!);
  }

  async findEquipmentById(db: SqlQueryable, id: string): Promise<Equipment | null> {
    const sql = `
      SELECT
        e.*,
        w.code AS warehouse_code,
        u.full_name AS assigned_user_name,
        z.code AS assigned_zone_code
      FROM equipment e
      JOIN warehouses w ON w.id = e.warehouse_id
      LEFT JOIN users u ON u.id = e.assigned_user_id
      LEFT JOIN zones z ON z.id = e.assigned_zone_id
      WHERE e.id = $1
    `;
    const res = await db.query<EquipmentDbRow>(sql, [id]);
    return res.rows[0] ? mapEquipmentRow(res.rows[0]) : null;
  }

  async findEquipmentByAssetTag(
    db: SqlQueryable,
    warehouseId: string,
    assetTag: string,
  ): Promise<Equipment | null> {
    const sql = `
      SELECT e.*, w.code AS warehouse_code
      FROM equipment e
      JOIN warehouses w ON w.id = e.warehouse_id
      WHERE e.warehouse_id = $1 AND e.asset_tag = $2
    `;
    const res = await db.query<EquipmentDbRow>(sql, [warehouseId, assetTag]);
    return res.rows[0] ? mapEquipmentRow(res.rows[0]) : null;
  }

  async updateEquipment(
    db: SqlQueryable,
    id: string,
    input: UpdateEquipmentInput,
  ): Promise<Equipment> {
    const updates: string[] = ['updated_at = CURRENT_TIMESTAMP', 'version = version + 1'];
    const params: unknown[] = [id];

    if (input.name !== undefined) {
      params.push(input.name);
      updates.push(`name = $${params.length}`);
    }
    if (input.category !== undefined) {
      params.push(input.category);
      updates.push(`category = $${params.length}`);
    }
    if (input.status !== undefined) {
      params.push(input.status);
      updates.push(`status = $${params.length}`);
    }
    if (input.condition !== undefined) {
      params.push(input.condition);
      updates.push(`condition = $${params.length}`);
    }
    if (input.serialNumber !== undefined) {
      params.push(input.serialNumber || null);
      updates.push(`serial_number = $${params.length}`);
    }
    if (input.modelNumber !== undefined) {
      params.push(input.modelNumber || null);
      updates.push(`model_number = $${params.length}`);
    }
    if (input.manufacturer !== undefined) {
      params.push(input.manufacturer || null);
      updates.push(`manufacturer = $${params.length}`);
    }
    if (input.assignedZoneId !== undefined) {
      params.push(input.assignedZoneId);
      updates.push(`assigned_zone_id = $${params.length}`);
    }
    if (input.purchaseDate !== undefined) {
      params.push(input.purchaseDate);
      updates.push(`purchase_date = $${params.length}`);
    }
    if (input.warrantyExpiryDate !== undefined) {
      params.push(input.warrantyExpiryDate);
      updates.push(`warranty_expiry_date = $${params.length}`);
    }
    if (input.operatingHours !== undefined) {
      params.push(input.operatingHours);
      updates.push(`operating_hours = $${params.length}`);
    }
    if (input.batteryChargePercent !== undefined) {
      params.push(input.batteryChargePercent);
      updates.push(`battery_charge_percent = $${params.length}`);
    }
    if (input.nextInspectionDue !== undefined) {
      params.push(input.nextInspectionDue);
      updates.push(`next_inspection_due = $${params.length}`);
    }
    if (input.nextMaintenanceDue !== undefined) {
      params.push(input.nextMaintenanceDue);
      updates.push(`next_maintenance_due = $${params.length}`);
    }
    if (input.notes !== undefined) {
      params.push(input.notes);
      updates.push(`notes = $${params.length}`);
    }

    const sql = `
      UPDATE equipment
      SET ${updates.join(', ')}
      WHERE id = $1
      RETURNING *
    `;
    const res = await db.query<EquipmentDbRow>(sql, params);
    return mapEquipmentRow(res.rows[0]!);
  }

  async listEquipment(
    db: SqlQueryable,
    query: ListEquipmentQuery,
  ): Promise<{ items: Equipment[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.warehouseId) {
      params.push(query.warehouseId);
      conditions.push(`e.warehouse_id = $${params.length}`);
    }
    if (query.category) {
      params.push(query.category);
      conditions.push(`e.category = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      conditions.push(`e.status = $${params.length}`);
    }
    if (query.condition) {
      params.push(query.condition);
      conditions.push(`e.condition = $${params.length}`);
    }
    if (query.assignedUserId) {
      params.push(query.assignedUserId);
      conditions.push(`e.assigned_user_id = $${params.length}`);
    }
    if (query.search) {
      params.push(`%${query.search.trim().toLowerCase()}%`);
      const pIdx = params.length;
      conditions.push(`(
        LOWER(e.asset_tag) LIKE $${pIdx}
        OR LOWER(e.name) LIKE $${pIdx}
        OR LOWER(COALESCE(e.serial_number, '')) LIKE $${pIdx}
      )`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `SELECT COUNT(*) AS total FROM equipment e ${whereClause}`;
    const countRes = await db.query<{ total: string }>(countSql, params);
    const total = parseInt(countRes.rows[0]?.total || '0', 10);

    const offset = (query.page - 1) * query.pageSize;
    const listParams = [...params, query.pageSize, offset];

    const sql = `
      SELECT
        e.*,
        w.code AS warehouse_code,
        u.full_name AS assigned_user_name,
        z.code AS assigned_zone_code
      FROM equipment e
      JOIN warehouses w ON w.id = e.warehouse_id
      LEFT JOIN users u ON u.id = e.assigned_user_id
      LEFT JOIN zones z ON z.id = e.assigned_zone_id
      ${whereClause}
      ORDER BY e.category ASC, e.asset_tag ASC
      LIMIT $${listParams.length - 1} OFFSET $${listParams.length}
    `;

    const res = await db.query<EquipmentDbRow>(sql, listParams);
    return {
      items: res.rows.map(mapEquipmentRow),
      total,
    };
  }

  // Assignment / Checkout
  async assignEquipment(
    db: SqlQueryable,
    assignmentId: string,
    equipmentId: string,
    warehouseId: string,
    input: AssignEquipmentInput,
  ): Promise<EquipmentAssignment> {
    const insertSql = `
      INSERT INTO equipment_assignments (
        id, equipment_id, warehouse_id, user_id, shift_schedule_id,
        checkout_operating_hours, checkout_condition, checkout_notes, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
      RETURNING *
    `;

    const assignRes = await db.query<EquipmentAssignmentDbRow>(insertSql, [
      assignmentId,
      equipmentId,
      warehouseId,
      input.userId,
      input.shiftScheduleId || null,
      input.operatingHours || null,
      input.condition || 'good',
      input.notes || null,
    ]);

    // Update equipment status
    await db.query(
      `UPDATE equipment
       SET status = 'assigned',
           assigned_user_id = $1,
           assigned_at = CURRENT_TIMESTAMP,
           operating_hours = COALESCE($2, operating_hours),
           condition = COALESCE($3, condition),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4`,
      [input.userId, input.operatingHours || null, input.condition || null, equipmentId],
    );

    return mapAssignmentRow(assignRes.rows[0]!);
  }

  async returnEquipment(
    db: SqlQueryable,
    equipmentId: string,
    input: ReturnEquipmentInput,
  ): Promise<EquipmentAssignment> {
    const updateAssignmentSql = `
      UPDATE equipment_assignments
      SET status = 'returned',
          returned_at = CURRENT_TIMESTAMP,
          checkin_operating_hours = $1,
          checkin_condition = $2,
          checkin_notes = $3
      WHERE equipment_id = $4 AND status = 'active'
      RETURNING *
    `;

    const res = await db.query<EquipmentAssignmentDbRow>(updateAssignmentSql, [
      input.operatingHours || null,
      input.condition || null,
      input.notes || null,
      equipmentId,
    ]);

    // Mark equipment available
    await db.query(
      `UPDATE equipment
       SET status = 'available',
           assigned_user_id = NULL,
           assigned_at = NULL,
           operating_hours = COALESCE($1, operating_hours),
           condition = COALESCE($2, condition),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [input.operatingHours || null, input.condition || null, equipmentId],
    );

    return mapAssignmentRow(res.rows[0]!);
  }

  async findActiveAssignment(
    db: SqlQueryable,
    equipmentId: string,
  ): Promise<EquipmentAssignment | null> {
    const sql = `
      SELECT a.*, u.full_name AS user_name, e.asset_tag AS equipment_asset_tag, e.name AS equipment_name
      FROM equipment_assignments a
      JOIN users u ON u.id = a.user_id
      JOIN equipment e ON e.id = a.equipment_id
      WHERE a.equipment_id = $1 AND a.status = 'active'
      LIMIT 1
    `;
    const res = await db.query<EquipmentAssignmentDbRow>(sql, [equipmentId]);
    return res.rows[0] ? mapAssignmentRow(res.rows[0]) : null;
  }

  async listAssignments(
    db: SqlQueryable,
    equipmentId: string,
    limit = 20,
  ): Promise<EquipmentAssignment[]> {
    const sql = `
      SELECT a.*, u.full_name AS user_name, e.asset_tag AS equipment_asset_tag, e.name AS equipment_name
      FROM equipment_assignments a
      JOIN users u ON u.id = a.user_id
      JOIN equipment e ON e.id = a.equipment_id
      WHERE a.equipment_id = $1
      ORDER BY a.assigned_at DESC
      LIMIT $2
    `;
    const res = await db.query<EquipmentAssignmentDbRow>(sql, [equipmentId, limit]);
    return res.rows.map(mapAssignmentRow);
  }

  // Inspections
  async createInspection(
    db: SqlQueryable,
    id: string,
    warehouseId: string,
    inspectorUserId: string,
    input: CreateInspectionInput,
  ): Promise<EquipmentInspection> {
    const sql = `
      INSERT INTO equipment_inspections (
        id, equipment_id, warehouse_id, inspector_user_id,
        inspection_type, result, checklist, odometer_hours,
        defects_reported, notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
    `;

    const res = await db.query<EquipmentInspectionDbRow>(sql, [
      id,
      input.equipmentId,
      warehouseId,
      inspectorUserId,
      input.inspectionType,
      input.result,
      JSON.stringify(input.checklist || {}),
      input.odometerHours || null,
      input.defectsReported || null,
      input.notes || null,
    ]);

    // Update equipment's last_inspection_at and status if failed
    const newStatus = input.result === 'fail' ? 'damaged' : undefined;
    await db.query(
      `UPDATE equipment
       SET last_inspection_at = CURRENT_TIMESTAMP,
           status = COALESCE($1, status),
           operating_hours = COALESCE($2, operating_hours),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [newStatus || null, input.odometerHours || null, input.equipmentId],
    );

    return mapInspectionRow(res.rows[0]!);
  }

  async listInspections(
    db: SqlQueryable,
    equipmentId: string,
    limit = 25,
  ): Promise<EquipmentInspection[]> {
    const sql = `
      SELECT i.*, u.full_name AS inspector_name, e.asset_tag AS equipment_asset_tag, e.name AS equipment_name
      FROM equipment_inspections i
      JOIN users u ON u.id = i.inspector_user_id
      JOIN equipment e ON e.id = i.equipment_id
      WHERE i.equipment_id = $1
      ORDER BY i.created_at DESC
      LIMIT $2
    `;
    const res = await db.query<EquipmentInspectionDbRow>(sql, [equipmentId, limit]);
    return res.rows.map(mapInspectionRow);
  }

  // Maintenance
  async createMaintenanceLog(
    db: SqlQueryable,
    id: string,
    warehouseId: string,
    reportedBy: string,
    input: CreateMaintenanceLogInput,
  ): Promise<EquipmentMaintenanceLog> {
    const sql = `
      INSERT INTO equipment_maintenance_logs (
        id, equipment_id, warehouse_id, type, priority, title,
        description, reported_by, technician_name, vendor_name,
        scheduled_date, cost, notes, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'scheduled')
      RETURNING *
    `;

    const res = await db.query<EquipmentMaintenanceDbRow>(sql, [
      id,
      input.equipmentId,
      warehouseId,
      input.type,
      input.priority,
      input.title,
      input.description || null,
      reportedBy,
      input.technicianName || null,
      input.vendorName || null,
      input.scheduledDate || null,
      input.cost || 0,
      input.notes || null,
    ]);

    // If breakdown or corrective, put equipment into under_maintenance
    if (input.type === 'breakdown' || input.type === 'corrective') {
      await db.query(
        `UPDATE equipment
         SET status = 'under_maintenance',
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [input.equipmentId],
      );
    }

    return mapMaintenanceRow(res.rows[0]!);
  }

  async findMaintenanceLogById(
    db: SqlQueryable,
    id: string,
  ): Promise<EquipmentMaintenanceLog | null> {
    const sql = `
      SELECT m.*, u.full_name AS reported_by_name, e.asset_tag AS equipment_asset_tag, e.name AS equipment_name
      FROM equipment_maintenance_logs m
      LEFT JOIN users u ON u.id = m.reported_by
      JOIN equipment e ON e.id = m.equipment_id
      WHERE m.id = $1
    `;
    const res = await db.query<EquipmentMaintenanceDbRow>(sql, [id]);
    return res.rows[0] ? mapMaintenanceRow(res.rows[0]) : null;
  }

  async updateMaintenanceLog(
    db: SqlQueryable,
    id: string,
    input: UpdateMaintenanceLogInput,
  ): Promise<EquipmentMaintenanceLog> {
    const updates: string[] = ['updated_at = CURRENT_TIMESTAMP'];
    const params: unknown[] = [id];

    if (input.status !== undefined) {
      params.push(input.status);
      updates.push(`status = $${params.length}`);
    }
    if (input.priority !== undefined) {
      params.push(input.priority);
      updates.push(`priority = $${params.length}`);
    }
    if (input.startedAt !== undefined) {
      params.push(input.startedAt);
      updates.push(`started_at = $${params.length}`);
    }
    if (input.completedAt !== undefined) {
      params.push(input.completedAt);
      updates.push(`completed_at = $${params.length}`);
    }
    if (input.cost !== undefined) {
      params.push(input.cost);
      updates.push(`cost = $${params.length}`);
    }
    if (input.partsReplaced !== undefined) {
      params.push(input.partsReplaced);
      updates.push(`parts_replaced = $${params.length}`);
    }
    if (input.downtimeMinutes !== undefined) {
      params.push(input.downtimeMinutes);
      updates.push(`downtime_minutes = $${params.length}`);
    }
    if (input.notes !== undefined) {
      params.push(input.notes);
      updates.push(`notes = $${params.length}`);
    }

    const sql = `
      UPDATE equipment_maintenance_logs
      SET ${updates.join(', ')}
      WHERE id = $1
      RETURNING *
    `;
    const res = await db.query<EquipmentMaintenanceDbRow>(sql, params);
    const updated = mapMaintenanceRow(res.rows[0]!);

    // If completed, update equipment's last_maintenance_at and restore to available if was under_maintenance
    if (input.status === 'completed') {
      await db.query(
        `UPDATE equipment
         SET last_maintenance_at = CURRENT_TIMESTAMP,
             status = CASE WHEN status = 'under_maintenance' THEN 'available' ELSE status END,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [updated.equipmentId],
      );
    }

    return updated;
  }

  async listMaintenanceLogs(
    db: SqlQueryable,
    filter: {
      warehouseId?: string | undefined;
      equipmentId?: string | undefined;
      status?: string | undefined;
      priority?: string | undefined;
      limit?: number | undefined;
      offset?: number | undefined;
    },
  ): Promise<{ items: EquipmentMaintenanceLog[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.warehouseId) {
      params.push(filter.warehouseId);
      conditions.push(`m.warehouse_id = $${params.length}`);
    }
    if (filter.equipmentId) {
      params.push(filter.equipmentId);
      conditions.push(`m.equipment_id = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      conditions.push(`m.status = $${params.length}`);
    }
    if (filter.priority) {
      params.push(filter.priority);
      conditions.push(`m.priority = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countSql = `SELECT count(*)::int AS total FROM equipment_maintenance_logs m ${whereClause}`;
    const countRes = await db.query<{ total: number }>(countSql, params);
    const total = countRes.rows[0]?.total ?? 0;

    const limit = filter.limit ?? 50;
    const offset = filter.offset ?? 0;
    params.push(limit);
    params.push(offset);

    const sql = `
      SELECT m.*, u.full_name AS reported_by_name, e.asset_tag AS equipment_asset_tag, e.name AS equipment_name
      FROM equipment_maintenance_logs m
      LEFT JOIN users u ON u.id = m.reported_by
      JOIN equipment e ON e.id = m.equipment_id
      ${whereClause}
      ORDER BY m.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;

    const res = await db.query<EquipmentMaintenanceDbRow>(sql, params);
    return {
      items: res.rows.map(mapMaintenanceRow),
      total,
    };
  }

  async getEquipmentSummary(
    db: SqlQueryable,
    warehouseId?: string,
  ): Promise<EquipmentSummary> {
    const params: unknown[] = [];
    const whFilter = warehouseId ? `WHERE warehouse_id = $1` : '';
    if (warehouseId) params.push(warehouseId);

    const sql = `
      SELECT
        COUNT(*) AS total_assets,
        COUNT(*) FILTER (WHERE status = 'available') AS available_count,
        COUNT(*) FILTER (WHERE status IN ('assigned', 'in_use')) AS assigned_count,
        COUNT(*) FILTER (WHERE status = 'under_maintenance') AS under_maintenance_count,
        COUNT(*) FILTER (WHERE status = 'damaged') AS damaged_count,
        COUNT(*) FILTER (WHERE next_inspection_due <= CURRENT_DATE OR last_inspection_at IS NULL) AS inspections_due_count
      FROM equipment
      ${whFilter}
    `;

    const res = await db.query<{
      total_assets: string;
      available_count: string;
      assigned_count: string;
      under_maintenance_count: string;
      damaged_count: string;
      inspections_due_count: string;
    }>(sql, params);

    const row = res.rows[0];
    return {
      totalAssets: parseInt(row?.total_assets || '0', 10),
      availableCount: parseInt(row?.available_count || '0', 10),
      assignedCount: parseInt(row?.assigned_count || '0', 10),
      underMaintenanceCount: parseInt(row?.under_maintenance_count || '0', 10),
      damagedCount: parseInt(row?.damaged_count || '0', 10),
      inspectionsDueCount: parseInt(row?.inspections_due_count || '0', 10),
    };
  }
}
