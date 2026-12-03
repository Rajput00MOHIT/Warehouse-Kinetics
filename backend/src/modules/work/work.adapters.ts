import type { DbPool } from '../../db/connection.js';
import type { WorkCategory, WorkItemStatus, WorkPriority } from '@ops/contracts';

export interface WorkSourceRecord {
  workCategory: WorkCategory;
  sourceModule: string;
  sourceEntityType: string;
  sourceEntityId: string;
  sourceReference: string;
  clientId: string | null;
  requiredSkill: string;
  priority: WorkPriority;
  status: string;
  mappedStatus: WorkItemStatus;
  assignedTo: string | null;
  dueAt: Date | null;
  createdAt: Date;
  waveId?: string | null;
  pickTaskId?: string | null;
  packTaskId?: string | null;
}

export interface WorkSourceAdapter {
  readonly category: WorkCategory;
  readonly sourceModule: string;
  readonly sourceEntityType: string;
  fetchRecords(pool: DbPool, warehouseId: string): Promise<WorkSourceRecord[]>;
}

function normalizePriority(raw: string | null | undefined): WorkPriority {
  if (raw === 'emergency' || raw === 'urgent' || raw === 'high' || raw === 'normal' || raw === 'low') {
    return raw;
  }
  return 'normal';
}

function mapDefaultStatus(sourceStatus: string, assignedTo: string | null): WorkItemStatus {
  if (sourceStatus === 'completed' || sourceStatus === 'closed_short' || sourceStatus === 'dispatched' || sourceStatus === 'dispositioned' || sourceStatus === 'checked_out' || sourceStatus === 'work_completed') {
    return 'completed';
  }
  if (sourceStatus === 'cancelled' || sourceStatus === 'rejected') {
    return 'cancelled';
  }
  if (sourceStatus === 'failed') {
    return 'failed';
  }
  if (
    sourceStatus === 'in_progress' ||
    sourceStatus === 'under_inspection' ||
    sourceStatus === 'receiving' ||
    sourceStatus === 'partially_received' ||
    sourceStatus === 'pending_review' ||
    sourceStatus === 'loading' ||
    sourceStatus === 'received' ||
    sourceStatus === 'inspecting' ||
    sourceStatus === 'dock_assigned' ||
    sourceStatus === 'at_dock'
  ) {
    return 'in_progress';
  }
  if (sourceStatus === 'exception_hold') {
    return 'blocked';
  }
  if (sourceStatus === 'assigned' || assignedTo) {
    return 'assigned';
  }
  return 'queued';
}

export const PHASE1_AND_PHASE2_ADAPTERS: WorkSourceAdapter[] = [
  // Phase 1 Adapters
  {
    category: 'putaway',
    sourceModule: 'WH-05',
    sourceEntityType: 'putaway_task',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        task_number: string;
        client_id: string;
        priority: string;
        status: string;
        assigned_to: string | null;
        created_at: Date;
      }>(
        `SELECT id, task_number, client_id, priority, status, assigned_to, created_at
         FROM putaway_tasks WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'putaway',
        sourceModule: 'WH-05',
        sourceEntityType: 'putaway_task',
        sourceEntityId: r.id,
        sourceReference: r.task_number,
        clientId: r.client_id,
        requiredSkill: 'putaway',
        priority: normalizePriority(r.priority),
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.assigned_to),
        assignedTo: r.assigned_to,
        dueAt: null,
        createdAt: r.created_at,
      }));
    },
  },
  {
    category: 'internal_movement',
    sourceModule: 'WH-07',
    sourceEntityType: 'internal_movement_task',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        task_number: string;
        client_id: string;
        priority: string;
        status: string;
        assigned_to: string | null;
        created_at: Date;
      }>(
        `SELECT id, task_number, client_id, priority, status, assigned_to, created_at
         FROM internal_movement_tasks WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'internal_movement',
        sourceModule: 'WH-07',
        sourceEntityType: 'internal_movement_task',
        sourceEntityId: r.id,
        sourceReference: r.task_number,
        clientId: r.client_id,
        requiredSkill: 'movement',
        priority: normalizePriority(r.priority),
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.assigned_to),
        assignedTo: r.assigned_to,
        dueAt: null,
        createdAt: r.created_at,
      }));
    },
  },
  {
    category: 'replenishment',
    sourceModule: 'WH-REPLENISH',
    sourceEntityType: 'replenishment_recommendation',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        recommendation_number: string;
        client_id: string;
        wave_id: string | null;
        priority: string;
        status: string;
        assigned_to: string | null;
        created_at: Date;
      }>(
        `SELECT id, recommendation_number, client_id, wave_id, priority, status, assigned_to, created_at
         FROM replenishment_recommendations WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'replenishment',
        sourceModule: 'WH-REPLENISH',
        sourceEntityType: 'replenishment_recommendation',
        sourceEntityId: r.id,
        sourceReference: r.recommendation_number,
        clientId: r.client_id,
        requiredSkill: 'replenishment',
        priority: normalizePriority(r.priority),
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.assigned_to),
        assignedTo: r.assigned_to,
        dueAt: null,
        createdAt: r.created_at,
        waveId: r.wave_id,
      }));
    },
  },
  {
    category: 'picking',
    sourceModule: 'WH-09',
    sourceEntityType: 'pick_task',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        task_number: string;
        client_id: string;
        priority: string;
        status: string;
        assigned_to: string | null;
        created_at: Date;
      }>(
        `SELECT id, task_number, client_id, priority, status, assigned_to, created_at
         FROM pick_tasks WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'picking',
        sourceModule: 'WH-09',
        sourceEntityType: 'pick_task',
        sourceEntityId: r.id,
        sourceReference: r.task_number,
        clientId: r.client_id,
        requiredSkill: 'picking',
        priority: normalizePriority(r.priority),
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.assigned_to),
        assignedTo: r.assigned_to,
        dueAt: null,
        createdAt: r.created_at,
      }));
    },
  },
  {
    category: 'wave_picking',
    sourceModule: 'WMS-WAVE01',
    sourceEntityType: 'pick_wave',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        wave_number: string;
        priority: string;
        status: string;
        assigned_to: string | null;
        cutoff_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id, wave_number, priority, status, assigned_to, cutoff_at, created_at
         FROM pick_waves WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'wave_picking',
        sourceModule: 'WMS-WAVE01',
        sourceEntityType: 'pick_wave',
        sourceEntityId: r.id,
        sourceReference: r.wave_number,
        clientId: null,
        requiredSkill: 'picking',
        priority: normalizePriority(r.priority),
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.assigned_to),
        assignedTo: r.assigned_to,
        dueAt: r.cutoff_at,
        createdAt: r.created_at,
      }));
    },
  },
  {
    category: 'packing',
    sourceModule: 'WH-10',
    sourceEntityType: 'pack_task',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        task_number: string;
        client_id: string;
        pick_task_id: string | null;
        priority: string;
        status: string;
        assigned_to: string | null;
        created_at: Date;
      }>(
        `SELECT id, task_number, client_id, pick_task_id, priority, status, assigned_to, created_at
         FROM pack_tasks WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'packing',
        sourceModule: 'WH-10',
        sourceEntityType: 'pack_task',
        sourceEntityId: r.id,
        sourceReference: r.task_number,
        clientId: r.client_id,
        requiredSkill: 'packing',
        priority: normalizePriority(r.priority),
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.assigned_to),
        assignedTo: r.assigned_to,
        dueAt: null,
        createdAt: r.created_at,
        pickTaskId: r.pick_task_id,
      }));
    },
  },
  {
    category: 'damage_inspection',
    sourceModule: 'WMS-DAMAGE01',
    sourceEntityType: 'damage_incident',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        incident_number: string;
        client_id: string;
        damage_severity: string;
        status: string;
        inspected_by: string | null;
        created_at: Date;
      }>(
        `SELECT id, incident_number, client_id, damage_severity, status, inspected_by, created_at
         FROM damage_incidents WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'damage_inspection',
        sourceModule: 'WMS-DAMAGE01',
        sourceEntityType: 'damage_incident',
        sourceEntityId: r.id,
        sourceReference: r.incident_number,
        clientId: r.client_id,
        requiredSkill: 'damage_inspection',
        priority:
          r.damage_severity === 'total_loss' || r.damage_severity === 'severe' ? 'urgent' : 'high',
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.inspected_by),
        assignedTo: r.inspected_by,
        dueAt: null,
        createdAt: r.created_at,
      }));
    },
  },

  // Phase 2 Adapters (Task #42 / Backlog 03)
  {
    category: 'receiving',
    sourceModule: 'WH-04',
    sourceEntityType: 'inbound_order',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        inbound_number: string;
        client_id: string;
        status: string;
        expected_arrival_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id, inbound_number, client_id, status, expected_arrival_at, created_at
         FROM inbound_orders WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'receiving',
        sourceModule: 'WH-04',
        sourceEntityType: 'inbound_order',
        sourceEntityId: r.id,
        sourceReference: r.inbound_number,
        clientId: r.client_id,
        requiredSkill: 'receiving',
        priority: r.status === 'arrived' ? 'high' : 'normal',
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, null),
        assignedTo: null,
        dueAt: r.expected_arrival_at,
        createdAt: r.created_at,
      }));
    },
  },
  {
    category: 'cycle_count',
    sourceModule: 'WH-06',
    sourceEntityType: 'cycle_count_session',
    async fetchRecords(pool, warehouseId) {
      // Never select expected/system quantities to preserve WH-06 blind-count integrity
      const res = await pool.query<{
        id: string;
        count_number: string;
        client_id: string | null;
        status: string;
        assigned_to: string | null;
        created_at: Date;
      }>(
        `SELECT id, count_number, client_id, status, assigned_to, created_at
         FROM cycle_count_sessions WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'cycle_count',
        sourceModule: 'WH-06',
        sourceEntityType: 'cycle_count_session',
        sourceEntityId: r.id,
        sourceReference: r.count_number,
        clientId: r.client_id,
        requiredSkill: 'cycle_count',
        priority: r.status === 'pending_review' ? 'high' : 'normal',
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.assigned_to),
        assignedTo: r.assigned_to,
        dueAt: null,
        createdAt: r.created_at,
      }));
    },
  },
  {
    category: 'dispatch',
    sourceModule: 'WH-11',
    sourceEntityType: 'shipment',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        shipment_number: string;
        client_id: string;
        pack_task_id: string | null;
        status: string;
        assigned_to: string | null;
        created_at: Date;
      }>(
        `SELECT id, shipment_number, client_id, pack_task_id, status, assigned_to, created_at
         FROM shipments WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'dispatch',
        sourceModule: 'WH-11',
        sourceEntityType: 'shipment',
        sourceEntityId: r.id,
        sourceReference: r.shipment_number,
        clientId: r.client_id,
        requiredSkill: 'dispatch',
        priority: r.status === 'loading' ? 'high' : 'normal',
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.assigned_to),
        assignedTo: r.assigned_to,
        dueAt: null,
        createdAt: r.created_at,
        packTaskId: r.pack_task_id,
      }));
    },
  },
  {
    category: 'returns',
    sourceModule: 'WH-12',
    sourceEntityType: 'rma_request',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        rma_number: string;
        client_id: string;
        status: string;
        assigned_to: string | null;
        created_at: Date;
      }>(
        `SELECT id, rma_number, client_id, status, assigned_to, created_at
         FROM rma_requests WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'returns',
        sourceModule: 'WH-12',
        sourceEntityType: 'rma_request',
        sourceEntityId: r.id,
        sourceReference: r.rma_number,
        clientId: r.client_id,
        requiredSkill: 'returns',
        priority: r.status === 'exception_hold' ? 'urgent' : 'normal',
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, r.assigned_to),
        assignedTo: r.assigned_to,
        dueAt: null,
        createdAt: r.created_at,
      }));
    },
  },
  {
    category: 'gate_yard',
    sourceModule: 'WMS-GATE01',
    sourceEntityType: 'gate_pass',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        pass_number: string;
        status: string;
        created_at: Date;
      }>(
        `SELECT id, pass_number, status, created_at
         FROM gate_passes WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'gate_yard',
        sourceModule: 'WMS-GATE01',
        sourceEntityType: 'gate_pass',
        sourceEntityId: r.id,
        sourceReference: r.pass_number,
        clientId: null,
        requiredSkill: 'gate_yard',
        priority: r.status === 'checked_in' ? 'high' : 'normal',
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, null),
        assignedTo: null,
        dueAt: null,
        createdAt: r.created_at,
      }));
    },
  },
  {
    category: 'equipment',
    sourceModule: 'WMS-EQUIP01',
    sourceEntityType: 'equipment_maintenance',
    async fetchRecords(pool, warehouseId) {
      const res = await pool.query<{
        id: string;
        title: string;
        priority: string;
        status: string;
        scheduled_date: Date | null;
        created_at: Date;
      }>(
        `SELECT id, title, priority, status, scheduled_date, created_at
         FROM equipment_maintenance_logs WHERE warehouse_id = $1`,
        [warehouseId],
      );
      return res.rows.map((r) => ({
        workCategory: 'equipment',
        sourceModule: 'WMS-EQUIP01',
        sourceEntityType: 'equipment_maintenance',
        sourceEntityId: r.id,
        sourceReference: r.title,
        clientId: null,
        requiredSkill: 'equipment',
        priority: normalizePriority(r.priority === 'critical' ? 'emergency' : r.priority === 'medium' ? 'normal' : r.priority),
        status: r.status,
        mappedStatus: mapDefaultStatus(r.status, null),
        assignedTo: null,
        dueAt: r.scheduled_date,
        createdAt: r.created_at,
      }));
    },
  },
];
