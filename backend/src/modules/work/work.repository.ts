import type { DbPool } from '../../db/connection.js';
import type {
  WorkAssignmentHistory,
  WorkCategory,
  WorkDependencySummary,
  WorkItem,
  WorkItemStatus,
  WorkPriority,
  WorkSummary,
} from '@ops/contracts';

interface WorkItemRow {
  id: string;
  work_number: string;
  warehouse_id: string;
  warehouse_code: string | null;
  client_id: string | null;
  zone_id: string | null;
  zone_code: string | null;
  work_category: WorkCategory;
  source_module: string;
  source_entity_type: string;
  source_entity_id: string;
  source_reference: string;
  required_skill: string | null;
  priority: WorkPriority;
  priority_score: string;
  priority_explanation: string;
  priority_override_reason: string | null;
  status: WorkItemStatus;
  assigned_to: string | null;
  assigned_to_name: string | null;
  assigned_by: string | null;
  assigned_at: Date | null;
  accepted_at: Date | null;
  started_at: Date | null;
  completed_at: Date | null;
  due_at: Date | null;
  blocked_reason: string | null;
  cancel_reason: string | null;
  estimated_minutes: number;
  source_status_snapshot: string | null;
  has_blocking_deps: boolean;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface DependencyRow {
  id: string;
  depends_on_work_item_id: string;
  depends_on_work_number: string;
  depends_on_status: WorkItemStatus;
  depends_on_category: WorkCategory;
  dependency_type: string;
}

interface HistoryRow {
  id: string;
  work_item_id: string;
  action: string;
  from_user_id: string | null;
  from_user_name: string | null;
  to_user_id: string | null;
  to_user_name: string | null;
  from_status: string | null;
  to_status: string | null;
  actor_id: string | null;
  actor_name: string | null;
  reason: string | null;
  created_at: Date;
}

function mapWorkItem(row: WorkItemRow): WorkItem {
  return {
    id: row.id,
    workNumber: row.work_number,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code ?? undefined,
    clientId: row.client_id,
    zoneId: row.zone_id,
    zoneCode: row.zone_code ?? null,
    workCategory: row.work_category,
    sourceModule: row.source_module,
    sourceEntityType: row.source_entity_type,
    sourceEntityId: row.source_entity_id,
    sourceReference: row.source_reference,
    requiredSkill: row.required_skill,
    priority: row.priority,
    priorityScore: Number(row.priority_score),
    priorityExplanation: row.priority_explanation,
    priorityOverrideReason: row.priority_override_reason,
    status: row.status,
    assignedTo: row.assigned_to,
    assignedToName: row.assigned_to_name ?? null,
    assignedBy: row.assigned_by,
    assignedAt: row.assigned_at ? row.assigned_at.toISOString() : null,
    acceptedAt: row.accepted_at ? row.accepted_at.toISOString() : null,
    startedAt: row.started_at ? row.started_at.toISOString() : null,
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
    dueAt: row.due_at ? row.due_at.toISOString() : null,
    blockedReason: row.blocked_reason,
    cancelReason: row.cancel_reason,
    estimatedMinutes: row.estimated_minutes,
    sourceStatusSnapshot: row.source_status_snapshot,
    hasBlockingDependencies: row.has_blocking_deps,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const WORK_ITEM_SELECT = `
  SELECT wi.*,
         w.code AS warehouse_code,
         z.code AS zone_code,
         u.full_name AS assigned_to_name,
         EXISTS (
           SELECT 1
           FROM work_item_dependencies d
           JOIN work_items dep ON dep.id = d.depends_on_work_item_id
           WHERE d.work_item_id = wi.id
             AND dep.status NOT IN ('completed', 'cancelled')
         ) AS has_blocking_deps
  FROM work_items wi
  JOIN warehouses w ON w.id = wi.warehouse_id
  LEFT JOIN zones z ON z.id = wi.zone_id
  LEFT JOIN users u ON u.id = wi.assigned_to
`;

export class WorkRepository {
  public async listWorkItems(
    pool: DbPool,
    filters: {
      warehouseId?: string | undefined;
      status?: string | undefined;
      workCategory?: string | undefined;
      assignedTo?: string | undefined;
      unassignedOnly?: boolean | undefined;
    },
  ): Promise<WorkItem[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.warehouseId) {
      params.push(filters.warehouseId);
      conditions.push(`wi.warehouse_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`wi.status = $${params.length}`);
    }
    if (filters.workCategory) {
      params.push(filters.workCategory);
      conditions.push(`wi.work_category = $${params.length}`);
    }
    if (filters.assignedTo) {
      params.push(filters.assignedTo);
      conditions.push(`wi.assigned_to = $${params.length}`);
    }
    if (filters.unassignedOnly) {
      conditions.push(`wi.assigned_to IS NULL`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pool.query<WorkItemRow>(
      `${WORK_ITEM_SELECT} ${where}
       ORDER BY
         CASE WHEN wi.status IN ('completed', 'cancelled', 'failed') THEN 1 ELSE 0 END ASC,
         wi.priority_score DESC,
         wi.created_at ASC`,
      params,
    );
    return res.rows.map(mapWorkItem);
  }

  public async findById(pool: DbPool, id: string): Promise<WorkItem | null> {
    const res = await pool.query<WorkItemRow>(`${WORK_ITEM_SELECT} WHERE wi.id = $1`, [id]);
    if (!res.rows[0]) return null;
    const item = mapWorkItem(res.rows[0]);
    item.dependencies = await this.listDependencies(pool, id);
    return item;
  }

  public async listDependencies(pool: DbPool, workItemId: string): Promise<WorkDependencySummary[]> {
    const res = await pool.query<DependencyRow>(
      `SELECT d.id,
              d.depends_on_work_item_id,
              dep.work_number AS depends_on_work_number,
              dep.status AS depends_on_status,
              dep.work_category AS depends_on_category,
              d.dependency_type
       FROM work_item_dependencies d
       JOIN work_items dep ON dep.id = d.depends_on_work_item_id
       WHERE d.work_item_id = $1
       ORDER BY d.created_at ASC`,
      [workItemId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      dependsOnWorkItemId: r.depends_on_work_item_id,
      dependsOnWorkNumber: r.depends_on_work_number,
      dependsOnStatus: r.depends_on_status,
      dependsOnCategory: r.depends_on_category,
      dependencyType: r.dependency_type,
      isSatisfied: r.depends_on_status === 'completed' || r.depends_on_status === 'cancelled',
    }));
  }

  public async listHistory(pool: DbPool, workItemId: string): Promise<WorkAssignmentHistory[]> {
    const res = await pool.query<HistoryRow>(
      `SELECT h.*,
              fu.full_name AS from_user_name,
              tu.full_name AS to_user_name,
              au.full_name AS actor_name
       FROM work_assignment_history h
       LEFT JOIN users fu ON fu.id = h.from_user_id
       LEFT JOIN users tu ON tu.id = h.to_user_id
       LEFT JOIN users au ON au.id = h.actor_id
       WHERE h.work_item_id = $1
       ORDER BY h.created_at DESC`,
      [workItemId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      workItemId: r.work_item_id,
      action: r.action,
      fromUserId: r.from_user_id,
      fromUserName: r.from_user_name ?? null,
      toUserId: r.to_user_id,
      toUserName: r.to_user_name ?? null,
      fromStatus: r.from_status,
      toStatus: r.to_status,
      actorId: r.actor_id,
      actorName: r.actor_name ?? null,
      reason: r.reason,
      createdAt: r.created_at.toISOString(),
    }));
  }

  public async getSummary(pool: DbPool, warehouseId: string): Promise<WorkSummary> {
    const res = await pool.query<{
      queued_count: string;
      unassigned_count: string;
      active_count: string;
      blocked_count: string;
      overdue_count: string;
      completed_count: string;
      urgent_count: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE status IN ('available', 'queued')) AS queued_count,
         COUNT(*) FILTER (WHERE assigned_to IS NULL AND status NOT IN ('completed', 'cancelled', 'failed')) AS unassigned_count,
         COUNT(*) FILTER (WHERE status IN ('assigned', 'accepted', 'in_progress')) AS active_count,
         COUNT(*) FILTER (WHERE status = 'blocked') AS blocked_count,
         COUNT(*) FILTER (WHERE due_at IS NOT NULL AND due_at < CURRENT_TIMESTAMP AND status NOT IN ('completed', 'cancelled', 'failed')) AS overdue_count,
         COUNT(*) FILTER (WHERE status = 'completed') AS completed_count,
         COUNT(*) FILTER (WHERE priority IN ('urgent', 'emergency') AND status NOT IN ('completed', 'cancelled', 'failed')) AS urgent_count
       FROM work_items
       WHERE warehouse_id = $1`,
      [warehouseId],
    );
    const row = res.rows[0]!;
    return {
      warehouseId,
      queuedCount: Number(row.queued_count),
      unassignedCount: Number(row.unassigned_count),
      activeCount: Number(row.active_count),
      blockedCount: Number(row.blocked_count),
      overdueCount: Number(row.overdue_count),
      completedCount: Number(row.completed_count),
      urgentOrEmergencyCount: Number(row.urgent_count),
    };
  }
}
