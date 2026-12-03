import { randomUUID } from 'node:crypto';
import type {
  AddDamageEvidenceInput,
  DamageCategory,
  DamageConditionGrade,
  DamageEvidence,
  DamageIncident,
  DamageSeverity,
  DamageSourceWorkflow,
  DamageStatus,
  DamageSummary,
  DamageTimelineAction,
  DamageTimelineEntry,
  DispositionType,
  ListDamageIncidentsQuery,
  ReportDamageInput,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface DamageIncidentDbRow {
  id: string;
  incident_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  client_id: string;
  client_code?: string;
  client_name?: string;
  product_id: string;
  sku_code?: string;
  product_name?: string;
  base_uom?: string;
  location_id: string;
  location_code?: string;
  target_location_id: string | null;
  target_location_code?: string | null;
  source_workflow: DamageSourceWorkflow;
  source_reference_id: string | null;
  damage_category: DamageCategory;
  damage_severity: DamageSeverity;
  status: DamageStatus;
  qty_damaged_base: string | number;
  qty_dispositioned_base: string | number;
  batch_number: string | null;
  serial_number: string | null;
  expiry_date: string | Date | null;
  reason_description: string;
  reported_by: string;
  reported_by_name?: string;
  reported_at: string | Date;
  quarantine_ledger_entry_id: string | null;
  inspected_by: string | null;
  inspected_by_name?: string | null;
  inspected_at: string | Date | null;
  condition_grade: DamageConditionGrade | null;
  inspection_notes: string | null;
  recommended_disposition: DispositionType | null;
  approved_by: string | null;
  approved_by_name?: string | null;
  approved_at: string | Date | null;
  approval_status: 'pending' | 'approved' | 'rejected' | null;
  approval_notes: string | null;
  approved_disposition: DispositionType | null;
  dispositioned_by: string | null;
  dispositioned_by_name?: string | null;
  dispositioned_at: string | Date | null;
  disposition_ledger_entry_id: string | null;
  disposition_notes: string | null;
  estimated_loss_amount: string | number | null;
  currency: string;
  version: number;
  created_at: string | Date;
  updated_at: string | Date;
}

export function mapIncidentRow(row: DamageIncidentDbRow): DamageIncident {
  return {
    id: row.id,
    incidentNumber: row.incident_number,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    clientId: row.client_id,
    clientCode: row.client_code,
    clientName: row.client_name,
    productId: row.product_id,
    skuCode: row.sku_code,
    productName: row.product_name,
    baseUom: row.base_uom,
    locationId: row.location_id,
    locationCode: row.location_code,
    targetLocationId: row.target_location_id,
    targetLocationCode: row.target_location_code,
    sourceWorkflow: row.source_workflow,
    sourceReferenceId: row.source_reference_id,
    damageCategory: row.damage_category,
    damageSeverity: row.damage_severity,
    status: row.status,
    qtyDamagedBase: Number(row.qty_damaged_base),
    qtyDispositionedBase: Number(row.qty_dispositioned_base || 0),
    batchNumber: row.batch_number,
    serialNumber: row.serial_number,
    expiryDate: row.expiry_date
      ? typeof row.expiry_date === 'string'
        ? row.expiry_date.slice(0, 10)
        : row.expiry_date.toISOString().slice(0, 10)
      : null,
    reasonDescription: row.reason_description,
    reportedBy: row.reported_by,
    reportedByName: row.reported_by_name,
    reportedAt: new Date(row.reported_at).toISOString(),
    quarantineLedgerEntryId: row.quarantine_ledger_entry_id,
    inspectedBy: row.inspected_by,
    inspectedByName: row.inspected_by_name,
    inspectedAt: row.inspected_at ? new Date(row.inspected_at).toISOString() : null,
    conditionGrade: row.condition_grade,
    inspectionNotes: row.inspection_notes,
    recommendedDisposition: row.recommended_disposition,
    approvedBy: row.approved_by,
    approvedByName: row.approved_by_name,
    approvedAt: row.approved_at ? new Date(row.approved_at).toISOString() : null,
    approvalStatus: row.approval_status,
    approvalNotes: row.approval_notes,
    approvedDisposition: row.approved_disposition,
    dispositionedBy: row.dispositioned_by,
    dispositionedByName: row.dispositioned_by_name,
    dispositionedAt: row.dispositioned_at ? new Date(row.dispositioned_at).toISOString() : null,
    dispositionLedgerEntryId: row.disposition_ledger_entry_id,
    dispositionNotes: row.disposition_notes,
    estimatedLossAmount: Number(row.estimated_loss_amount || 0),
    currency: row.currency || 'USD',
    version: row.version,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export class DamageRepository {
  // 1. Queries
  async listIncidents(
    db: SqlQueryable,
    query: Partial<ListDamageIncidentsQuery> = {},
    warehouseIds?: string[],
  ): Promise<{ items: DamageIncident[]; total: number }> {
    const conditions: string[] = [];
    const params: any[] = [];
    let pIdx = 1;

    if (query.warehouseId) {
      conditions.push(`di.warehouse_id = $${pIdx++}`);
      params.push(query.warehouseId);
    } else if (warehouseIds && warehouseIds.length > 0) {
      conditions.push(`di.warehouse_id = ANY($${pIdx++})`);
      params.push(warehouseIds);
    }

    if (query.clientId) {
      conditions.push(`di.client_id = $${pIdx++}`);
      params.push(query.clientId);
    }

    if (query.status) {
      conditions.push(`di.status = $${pIdx++}`);
      params.push(query.status);
    }

    if (query.damageCategory) {
      conditions.push(`di.damage_category = $${pIdx++}`);
      params.push(query.damageCategory);
    }

    if (query.damageSeverity) {
      conditions.push(`di.damage_severity = $${pIdx++}`);
      params.push(query.damageSeverity);
    }

    if (query.search) {
      conditions.push(`(
        di.incident_number ILIKE $${pIdx} OR
        p.sku_code ILIKE $${pIdx} OR
        p.name ILIKE $${pIdx} OR
        loc.location_code ILIKE $${pIdx} OR
        di.reason_description ILIKE $${pIdx}
      )`);
      params.push(`%${query.search}%`);
      pIdx++;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Total Count
    const countSql = `
      SELECT COUNT(*)::int AS cnt
      FROM damage_incidents di
      JOIN products p ON p.id = di.product_id
      JOIN locations loc ON loc.id = di.location_id
      ${whereClause}
    `;
    const countRes = await db.query<{ cnt: number }>(countSql, params);
    const total = countRes.rows[0]?.cnt ?? 0;

    // Items
    const limit = query.limit ?? query.pageSize ?? 25;
    const offset = query.offset ?? ((query.page ? query.page - 1 : 0) * limit);

    const dataSql = `
      SELECT di.*,
             w.code AS warehouse_code,
             c.code AS client_code, c.display_name AS client_name,
             p.sku_code, p.name AS product_name, p.base_uom,
             loc.location_code,
             tloc.location_code AS target_location_code,
             ur.full_name AS reported_by_name,
             ui.full_name AS inspected_by_name,
             ua.full_name AS approved_by_name,
             ud.full_name AS dispositioned_by_name
      FROM damage_incidents di
      JOIN warehouses w ON w.id = di.warehouse_id
      JOIN clients c ON c.id = di.client_id
      JOIN products p ON p.id = di.product_id
      JOIN locations loc ON loc.id = di.location_id
      LEFT JOIN locations tloc ON tloc.id = di.target_location_id
      LEFT JOIN users ur ON ur.id = di.reported_by
      LEFT JOIN users ui ON ui.id = di.inspected_by
      LEFT JOIN users ua ON ua.id = di.approved_by
      LEFT JOIN users ud ON ud.id = di.dispositioned_by
      ${whereClause}
      ORDER BY di.reported_at DESC
      LIMIT $${pIdx++} OFFSET $${pIdx++}
    `;

    const dataRes = await db.query<DamageIncidentDbRow>(dataSql, [...params, limit, offset]);
    return {
      items: dataRes.rows.map(mapIncidentRow),
      total,
    };
  }

  async getIncidentById(db: SqlQueryable, id: string): Promise<DamageIncident | null> {
    const sql = `
      SELECT di.*,
             w.code AS warehouse_code,
             c.code AS client_code, c.display_name AS client_name,
             p.sku_code, p.name AS product_name, p.base_uom,
             loc.location_code,
             tloc.location_code AS target_location_code,
             ur.full_name AS reported_by_name,
             ui.full_name AS inspected_by_name,
             ua.full_name AS approved_by_name,
             ud.full_name AS dispositioned_by_name
      FROM damage_incidents di
      JOIN warehouses w ON w.id = di.warehouse_id
      JOIN clients c ON c.id = di.client_id
      JOIN products p ON p.id = di.product_id
      JOIN locations loc ON loc.id = di.location_id
      LEFT JOIN locations tloc ON tloc.id = di.target_location_id
      LEFT JOIN users ur ON ur.id = di.reported_by
      LEFT JOIN users ui ON ui.id = di.inspected_by
      LEFT JOIN users ua ON ua.id = di.approved_by
      LEFT JOIN users ud ON ud.id = di.dispositioned_by
      WHERE di.id = $1
      LIMIT 1
    `;
    const res = await db.query<DamageIncidentDbRow>(sql, [id]);
    if (!res.rows[0]) return null;

    const incident = mapIncidentRow(res.rows[0]);
    incident.evidence = await this.listEvidence(db, id);
    incident.timeline = await this.listTimeline(db, id);
    return incident;
  }

  async lockIncidentForUpdate(db: SqlQueryable, id: string): Promise<DamageIncidentDbRow | null> {
    const sql = `
      SELECT *
      FROM damage_incidents
      WHERE id = $1
      FOR UPDATE
    `;
    const res = await db.query<DamageIncidentDbRow>(sql, [id]);
    return res.rows[0] ?? null;
  }

  // 2. Incident Lifecycle
  async createIncident(
    db: SqlQueryable,
    data: {
      id: string;
      incidentNumber: string;
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      targetLocationId?: string | null | undefined;
      sourceWorkflow: DamageSourceWorkflow;
      sourceReferenceId?: string | null | undefined;
      damageCategory: DamageCategory;
      damageSeverity: DamageSeverity;
      qtyDamagedBase: number;
      batchNumber?: string | null | undefined;
      serialNumber?: string | null | undefined;
      expiryDate?: string | null | undefined;
      reasonDescription: string;
      reportedBy: string;
      quarantineLedgerEntryId?: string | null | undefined;
      estimatedLossAmount?: number | undefined;
    },
  ): Promise<DamageIncidentDbRow> {
    const sql = `
      INSERT INTO damage_incidents (
        id, incident_number, warehouse_id, client_id, product_id, location_id,
        target_location_id, source_workflow, source_reference_id,
        damage_category, damage_severity, status, qty_damaged_base,
        batch_number, serial_number, expiry_date, reason_description,
        reported_by, reported_at, quarantine_ledger_entry_id, estimated_loss_amount
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9,
        $10, $11, 'reported', $12,
        $13, $14, $15, $16,
        $17, NOW(), $18, $19
      )
      RETURNING *
    `;
    const res = await db.query<DamageIncidentDbRow>(sql, [
      data.id,
      data.incidentNumber,
      data.warehouseId,
      data.clientId,
      data.productId,
      data.locationId,
      data.targetLocationId ?? null,
      data.sourceWorkflow,
      data.sourceReferenceId ?? null,
      data.damageCategory,
      data.damageSeverity,
      data.qtyDamagedBase,
      data.batchNumber ?? null,
      data.serialNumber ?? null,
      data.expiryDate ?? null,
      data.reasonDescription,
      data.reportedBy,
      data.quarantineLedgerEntryId ?? null,
      data.estimatedLossAmount ?? 0,
    ]);
    return res.rows[0]!;
  }

  async updateInspection(
    db: SqlQueryable,
    id: string,
    currentVersion: number,
    data: {
      inspectedBy: string;
      conditionGrade: DamageConditionGrade;
      recommendedDisposition: DispositionType;
      inspectionNotes: string;
    },
  ): Promise<DamageIncidentDbRow> {
    const sql = `
      UPDATE damage_incidents
      SET inspected_by = $1,
          inspected_at = NOW(),
          condition_grade = $2,
          recommended_disposition = $3,
          inspection_notes = $4,
          status = 'pending_approval',
          version = version + 1,
          updated_at = NOW()
      WHERE id = $5 AND version = $6
      RETURNING *
    `;
    const res = await db.query<DamageIncidentDbRow>(sql, [
      data.inspectedBy,
      data.conditionGrade,
      data.recommendedDisposition,
      data.inspectionNotes,
      id,
      currentVersion,
    ]);
    return res.rows[0]!;
  }

  async updateApproval(
    db: SqlQueryable,
    id: string,
    currentVersion: number,
    data: {
      approvedBy: string;
      approvalStatus: 'approved' | 'rejected';
      approvedDisposition?: DispositionType | null;
      approvalNotes: string;
    },
  ): Promise<DamageIncidentDbRow> {
    const nextStatus = data.approvalStatus === 'approved' ? 'approved' : 'rejected';
    const sql = `
      UPDATE damage_incidents
      SET approved_by = $1,
          approved_at = NOW(),
          approval_status = $2,
          approved_disposition = $3,
          approval_notes = $4,
          status = $5,
          version = version + 1,
          updated_at = NOW()
      WHERE id = $6 AND version = $7
      RETURNING *
    `;
    const res = await db.query<DamageIncidentDbRow>(sql, [
      data.approvedBy,
      data.approvalStatus,
      data.approvedDisposition ?? null,
      data.approvalNotes,
      nextStatus,
      id,
      currentVersion,
    ]);
    return res.rows[0]!;
  }

  async updateDispositionExecution(
    db: SqlQueryable,
    id: string,
    currentVersion: number,
    data: {
      dispositionedBy: string;
      dispositionNotes?: string | null | undefined;
      dispositionLedgerEntryId?: string | null | undefined;
      targetLocationId?: string | null | undefined;
      qtyDispositionedBase: number;
    },
  ): Promise<DamageIncidentDbRow> {
    const sql = `
      UPDATE damage_incidents
      SET dispositioned_by = $1,
          dispositioned_at = NOW(),
          disposition_notes = $2,
          disposition_ledger_entry_id = $3,
          target_location_id = COALESCE($4, target_location_id),
          qty_dispositioned_base = $5,
          status = 'dispositioned',
          version = version + 1,
          updated_at = NOW()
      WHERE id = $6 AND version = $7
      RETURNING *
    `;
    const res = await db.query<DamageIncidentDbRow>(sql, [
      data.dispositionedBy,
      data.dispositionNotes ?? null,
      data.dispositionLedgerEntryId ?? null,
      data.targetLocationId ?? null,
      data.qtyDispositionedBase,
      id,
      currentVersion,
    ]);
    return res.rows[0]!;
  }

  async cancelIncident(
    db: SqlQueryable,
    id: string,
    currentVersion: number,
    notes: string,
  ): Promise<DamageIncidentDbRow> {
    const sql = `
      UPDATE damage_incidents
      SET status = 'cancelled',
          disposition_notes = $1,
          version = version + 1,
          updated_at = NOW()
      WHERE id = $2 AND version = $3
      RETURNING *
    `;
    const res = await db.query<DamageIncidentDbRow>(sql, [notes, id, currentVersion]);
    return res.rows[0]!;
  }

  // 3. Evidence
  async addEvidence(
    db: SqlQueryable,
    incidentId: string,
    evidence: AddDamageEvidenceInput,
    uploadedBy: string,
  ): Promise<DamageEvidence> {
    const id = randomUUID();
    const sql = `
      INSERT INTO damage_evidence (
        id, incident_id, evidence_type, file_name, file_url,
        mime_type, file_size_bytes, caption, uploaded_by, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
      RETURNING *
    `;
    const res = await db.query<any>(sql, [
      id,
      incidentId,
      evidence.evidenceType,
      evidence.fileName,
      evidence.fileUrl,
      evidence.mimeType ?? null,
      evidence.fileSizeBytes ?? null,
      evidence.caption ?? null,
      uploadedBy,
    ]);
    const row = res.rows[0];
    return {
      id: row.id,
      incidentId: row.incident_id,
      evidenceType: row.evidence_type,
      fileName: row.file_name,
      fileUrl: row.file_url,
      mimeType: row.mime_type,
      fileSizeBytes: row.file_size_bytes,
      caption: row.caption,
      uploadedBy: row.uploaded_by,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async listEvidence(db: SqlQueryable, incidentId: string): Promise<DamageEvidence[]> {
    const sql = `
      SELECT de.*, u.full_name AS uploaded_by_name
      FROM damage_evidence de
      JOIN users u ON u.id = de.uploaded_by
      WHERE de.incident_id = $1
      ORDER BY de.created_at ASC
    `;
    const res = await db.query<any>(sql, [incidentId]);
    return res.rows.map((row) => ({
      id: row.id,
      incidentId: row.incident_id,
      evidenceType: row.evidence_type,
      fileName: row.file_name,
      fileUrl: row.file_url,
      mimeType: row.mime_type,
      fileSizeBytes: row.file_size_bytes,
      caption: row.caption,
      uploadedBy: row.uploaded_by,
      uploadedByName: row.uploaded_by_name,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  // 4. Audit Timeline
  async insertTimeline(
    db: SqlQueryable,
    entry: {
      incidentId: string;
      action: DamageTimelineAction;
      fromStatus?: DamageStatus | null;
      toStatus?: DamageStatus | null;
      actorId: string;
      actorRole: string;
      notes?: string | null;
      metadata?: Record<string, any>;
    },
  ): Promise<void> {
    const sql = `
      INSERT INTO damage_audit_timeline (
        id, incident_id, action, from_status, to_status,
        actor_id, actor_role, notes, metadata, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
    `;
    await db.query(sql, [
      randomUUID(),
      entry.incidentId,
      entry.action,
      entry.fromStatus ?? null,
      entry.toStatus ?? null,
      entry.actorId,
      entry.actorRole,
      entry.notes ?? null,
      JSON.stringify(entry.metadata ?? {}),
    ]);
  }

  async listTimeline(db: SqlQueryable, incidentId: string): Promise<DamageTimelineEntry[]> {
    const sql = `
      SELECT dt.*, u.full_name AS actor_name
      FROM damage_audit_timeline dt
      JOIN users u ON u.id = dt.actor_id
      WHERE dt.incident_id = $1
      ORDER BY dt.created_at ASC
    `;
    const res = await db.query<any>(sql, [incidentId]);
    return res.rows.map((row) => ({
      id: row.id,
      incidentId: row.incident_id,
      action: row.action,
      fromStatus: row.from_status,
      toStatus: row.to_status,
      actorId: row.actor_id,
      actorName: row.actor_name,
      actorRole: row.actor_role,
      notes: row.notes,
      metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata || {},
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  // 5. Summary Metrics
  async getSummary(db: SqlQueryable, warehouseId?: string): Promise<DamageSummary> {
    const pClause = warehouseId ? 'WHERE warehouse_id = $1' : '';
    const params = warehouseId ? [warehouseId] : [];

    const sql = `
      SELECT
        COUNT(*)::int AS total_incidents,
        COUNT(*) FILTER (WHERE status = 'reported' OR status = 'inspecting')::int AS pending_inspection,
        COUNT(*) FILTER (WHERE status = 'pending_approval')::int AS pending_approval,
        COUNT(*) FILTER (WHERE status = 'approved')::int AS approved_ready,
        COUNT(*) FILTER (WHERE status = 'dispositioned')::int AS dispositioned,
        COALESCE(SUM(qty_damaged_base) FILTER (WHERE status NOT IN ('dispositioned', 'cancelled')), 0)::float AS total_quarantined_qty,
        COALESCE(SUM(estimated_loss_amount) FILTER (WHERE status <> 'cancelled'), 0)::float AS total_estimated_loss
      FROM damage_incidents
      ${pClause}
    `;
    const res = await db.query<any>(sql, params);
    const row = res.rows[0];
    return {
      totalIncidents: row?.total_incidents ?? 0,
      pendingInspection: row?.pending_inspection ?? 0,
      pendingApproval: row?.pending_approval ?? 0,
      approvedReady: row?.approved_ready ?? 0,
      dispositioned: row?.dispositioned ?? 0,
      totalQuarantinedQty: Number(row?.total_quarantined_qty ?? 0),
      totalEstimatedLoss: Number(row?.total_estimated_loss ?? 0),
    };
  }

  // 6. Direct Authoritative Ledger Operations
  async lockAndGetBalance(
    db: SqlQueryable,
    warehouseId: string,
    clientId: string,
    productId: string,
    locationId: string,
    stockState: string,
    batchNumber?: string | null,
    serialNumber?: string | null,
    expiryDate?: string | null,
  ): Promise<{ id: string; onHandQtyBase: number; reservedQtyBase: number; baseUom: string } | null> {
    const sql = `
      SELECT id, on_hand_qty_base, reserved_qty_base, base_uom
      FROM inventory_balances
      WHERE warehouse_id = $1
        AND client_id = $2
        AND product_id = $3
        AND location_id = $4
        AND stock_state = $5
        AND batch_number IS NOT DISTINCT FROM $6
        AND serial_number IS NOT DISTINCT FROM $7
        AND expiry_date IS NOT DISTINCT FROM $8
      FOR UPDATE
    `;
    const res = await db.query<any>(sql, [
      warehouseId,
      clientId,
      productId,
      locationId,
      stockState,
      batchNumber ?? null,
      serialNumber ?? null,
      expiryDate ?? null,
    ]);
    if (!res.rows[0]) return null;
    return {
      id: res.rows[0].id,
      onHandQtyBase: Number(res.rows[0].on_hand_qty_base),
      reservedQtyBase: Number(res.rows[0].reserved_qty_base),
      baseUom: res.rows[0].base_uom,
    };
  }

  async upsertAndLockBalance(
    db: SqlQueryable,
    warehouseId: string,
    clientId: string,
    productId: string,
    locationId: string,
    stockState: string,
    baseUom: string,
    batchNumber?: string | null,
    serialNumber?: string | null,
    expiryDate?: string | null,
  ): Promise<{ id: string; onHandQtyBase: number; reservedQtyBase: number }> {
    const existing = await this.lockAndGetBalance(
      db,
      warehouseId,
      clientId,
      productId,
      locationId,
      stockState,
      batchNumber,
      serialNumber,
      expiryDate,
    );
    if (existing) {
      return existing;
    }

    const id = randomUUID();
    const insertSql = `
      INSERT INTO inventory_balances (
        id, warehouse_id, client_id, product_id, location_id,
        base_uom, stock_state, batch_number, serial_number, expiry_date,
        on_hand_qty_base, reserved_qty_base, first_received_at, last_movement_at, version
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        0, 0, NOW(), NOW(), 1
      )
      RETURNING id, on_hand_qty_base, reserved_qty_base
    `;
    const res = await db.query<any>(insertSql, [
      id,
      warehouseId,
      clientId,
      productId,
      locationId,
      baseUom,
      stockState,
      batchNumber ?? null,
      serialNumber ?? null,
      expiryDate ?? null,
    ]);
    return {
      id: res.rows[0].id,
      onHandQtyBase: Number(res.rows[0].on_hand_qty_base),
      reservedQtyBase: Number(res.rows[0].reserved_qty_base),
    };
  }

  async updateBalanceOnHand(
    db: SqlQueryable,
    balanceId: string,
    newOnHand: number,
  ): Promise<void> {
    const sql = `
      UPDATE inventory_balances
      SET on_hand_qty_base = $1,
          last_movement_at = NOW(),
          version = version + 1,
          updated_at = NOW()
      WHERE id = $2
    `;
    await db.query(sql, [newOnHand, balanceId]);
  }

  async insertStateTransferLedger(
    db: SqlQueryable,
    params: {
      warehouseId: string;
      clientId: string;
      productId: string;
      fromLocationId: string;
      fromBalanceId: string;
      fromState: string;
      fromAfter: number;
      toLocationId: string;
      toBalanceId: string;
      toState: string;
      toAfter: number;
      baseUom: string;
      qtyBase: number;
      batchNumber?: string | null | undefined;
      serialNumber?: string | null | undefined;
      expiryDate?: string | null | undefined;
      sourceEntityId: string;
      sourceEntityType: string;
      reasonCode: string;
      reasonNotes?: string | null | undefined;
      actorId: string;
      actorRole: string;
    },
  ): Promise<{ outId: string; inId: string }> {
    const transferGroupId = randomUUID();
    const outId = randomUUID();
    const inId = randomUUID();
    const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const outNum = `LED-${ymd}-${outId.slice(0, 8).toUpperCase()}`;
    const inNum = `LED-${ymd}-${inId.slice(0, 8).toUpperCase()}`;

    const sql = `
      INSERT INTO inventory_ledger_entries (
        id, entry_number, warehouse_id, client_id, product_id, location_id,
        balance_id, base_uom, stock_state, batch_number, serial_number, expiry_date,
        movement_type, qty_delta_base, balance_after_base,
        source_module, source_entity_type, source_entity_id, transfer_group_id,
        reason_code, reason_notes, actor_id, actor_role, created_at
      ) VALUES
      ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'state_transfer_out', $13, $14, 'WH-DAMAGE', $15, $16, $17, $18, $19, $20, $21, NOW()),
      ($22, $23, $3, $4, $5, $24, $25, $8, $26, $10, $11, $12, 'state_transfer_in', $27, $28, 'WH-DAMAGE', $15, $16, $17, $18, $19, $20, $21, NOW())
    `;

    await db.query(sql, [
      outId,
      outNum,
      params.warehouseId,
      params.clientId,
      params.productId,
      params.fromLocationId,
      params.fromBalanceId,
      params.baseUom,
      params.fromState,
      params.batchNumber ?? null,
      params.serialNumber ?? null,
      params.expiryDate ?? null,
      -params.qtyBase,
      params.fromAfter,
      params.sourceEntityType,
      params.sourceEntityId,
      transferGroupId,
      params.reasonCode,
      params.reasonNotes ?? null,
      params.actorId,
      params.actorRole,
      inId,
      inNum,
      params.toLocationId,
      params.toBalanceId,
      params.toState,
      params.qtyBase,
      params.toAfter,
    ]);

    return { outId, inId };
  }

  async insertAdjustmentOutLedger(
    db: SqlQueryable,
    params: {
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      balanceId: string;
      baseUom: string;
      stockState: string;
      qtyBase: number;
      balanceAfterBase: number;
      batchNumber?: string | null | undefined;
      serialNumber?: string | null | undefined;
      expiryDate?: string | null | undefined;
      sourceEntityId: string;
      sourceEntityType: string;
      reasonCode: string;
      reasonNotes?: string | null | undefined;
      actorId: string;
      actorRole: string;
    },
  ): Promise<string> {
    const entryId = randomUUID();
    const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const entryNum = `LED-${ymd}-${entryId.slice(0, 8).toUpperCase()}`;

    const sql = `
      INSERT INTO inventory_ledger_entries (
        id, entry_number, warehouse_id, client_id, product_id, location_id,
        balance_id, base_uom, stock_state, batch_number, serial_number, expiry_date,
        movement_type, qty_delta_base, balance_after_base,
        source_module, source_entity_type, source_entity_id,
        reason_code, reason_notes, actor_id, actor_role, created_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11, $12,
        'adjustment_out', $13, $14,
        'WH-DAMAGE', $15, $16,
        $17, $18, $19, $20, NOW()
      )
    `;

    await db.query(sql, [
      entryId,
      entryNum,
      params.warehouseId,
      params.clientId,
      params.productId,
      params.locationId,
      params.balanceId,
      params.baseUom,
      params.stockState,
      params.batchNumber ?? null,
      params.serialNumber ?? null,
      params.expiryDate ?? null,
      -params.qtyBase,
      params.balanceAfterBase,
      params.sourceEntityType,
      params.sourceEntityId,
      params.reasonCode,
      params.reasonNotes ?? null,
      params.actorId,
      params.actorRole,
    ]);

    return entryId;
  }
}
