import type {
  GuidanceHandoffSummary,
  GuidanceIntelligenceSummary,
  GuidanceNextInitiableAction,
  GuidanceQuery,
  GuidanceWorkstream,
  OperationalGuidanceItem,
  OperationalGuidanceResponse,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import {
  evaluateBillingGuidance,
  evaluateInboundAndPutawayGuidance,
  evaluateInventoryAndDamageGuidance,
  evaluateOperationalIntelligenceGuidance,
  evaluateOutboundGuidance,
  evaluateReturnsAndIntegrationsGuidance,
  evaluateSetupGuidance,
  type GuidanceEvalScope,
} from './guidance.evaluators.js';

function scoreGuidanceItem(
  item: OperationalGuidanceItem,
  principal: RequestPrincipal,
  query?: GuidanceQuery,
): number {
  const isViewer = principal.roles.every((r) => r === 'viewer');
  const isFinanceOnly =
    principal.roles.includes('finance_manager') &&
    !principal.roles.includes('warehouse_admin') &&
    !principal.roles.includes('warehouse_manager');

  let score = 0;

  // Phase 1.4 precedence:
  // 1. Critical blockers
  if (item.category === 'BLOCKED') score += 7000;
  // 2. Overdue actions
  else if (item.category === 'OVERDUE') score += 6000;
  // 3. Assigned directly to current employee
  else if (item.responsibleEmployeeId === principal.userId) score += 5000;
  // 4. Eligible for current role
  else if (item.isExecutableByCurrentUser) score += 4000;
  // 5. Pending handoff / waiting for another role
  else if (
    item.category === 'WAITING_FOR_ANOTHER_ROLE' ||
    item.category === 'HANDOFF_REQUIRED'
  ) {
    score += 3000;
  }
  // 6. Initial setup
  else if (item.category === 'SETUP_REQUIRED') score += 2000;
  // 7. Informational / Completed
  else score += 1000;

  // Priority tie-breaker
  if (item.priority === 'critical') score += 400;
  else if (item.priority === 'high') score += 300;
  else if (item.priority === 'medium') score += 200;
  else score += 100;

  // Role relevance boost (non-intrusive)
  if (item.isExecutableByCurrentUser) score += 250;
  if (isFinanceOnly && (item.sourceModule === 'WH-13' || item.sourceModule === 'WH-02')) {
    score += 500;
  }
  if (
    principal.roles.includes('receiving_operator') &&
    (item.sourceModule === 'WH-04' || item.sourceModule === 'WH-05')
  ) {
    score += 300;
  }
  if (
    principal.roles.includes('picking_operator') &&
    (item.sourceModule === 'WH-09' || item.sourceModule === 'WH-10' || item.sourceModule === 'WH-11')
  ) {
    score += 300;
  }
  if (
    principal.roles.includes('inventory_controller') &&
    (item.sourceModule === 'WH-06' || item.sourceModule === 'DAMAGE' || item.sourceModule === 'WH-03')
  ) {
    score += 300;
  }
  if (isViewer && item.category !== 'SETUP_REQUIRED') {
    score += 50;
  }

  // Dynamic SLA / Cutoff proximity boost
  const nowMs = Date.now();
  if (item.dueAt) {
    const hoursLeft = (new Date(item.dueAt).getTime() - nowMs) / 3_600_000;
    if (hoursLeft < 0) score += 600;
    else if (hoursLeft <= 2) score += 450;
    else if (hoursLeft <= 6) score += 250;
    else if (hoursLeft <= 24) score += 120;
  }

  // Dwell-time escalation for stale records
  const ageHours = (nowMs - new Date(item.createdAt).getTime()) / 3_600_000;
  if (ageHours >= 72) score += 240;
  else if (ageHours >= 24) score += 120;

  // Cross-module blast-radius / impact boost
  if (item.impactScore && item.impactScore > 0) {
    score += Math.min(300, Math.round(item.impactScore * 3));
  }

  // Exact context match boost when a specific warehouse or client is selected
  if (query?.warehouseId && item.warehouseId === query.warehouseId) {
    score += 350;
  }
  if (query?.clientId && item.clientId === query.clientId) {
    score += 350;
  }

  return score;
}

const WORKSTREAM_META: Array<{ key: string; label: string }> = [
  { key: 'setup', label: 'Setup & Onboarding' },
  { key: 'inbound', label: 'Inbound & Gate' },
  { key: 'putaway', label: 'Putaway & Replenish' },
  { key: 'inventory', label: 'Inventory & Safety' },
  { key: 'outbound', label: 'Outbound & Waves' },
  { key: 'returns', label: 'Returns & RTV' },
  { key: 'billing', label: 'Billing & Finance' },
  { key: 'operations', label: 'Fleet & Workforce' },
  { key: 'integrations', label: 'Integrations' },
];

function buildWorkstreams(items: OperationalGuidanceItem[]): GuidanceWorkstream[] {
  const byKey = new Map<string, OperationalGuidanceItem[]>();
  for (const item of items) {
    const key = item.workstreamKey ?? 'operations';
    const arr = byKey.get(key) ?? [];
    arr.push(item);
    byKey.set(key, arr);
  }
  const result: GuidanceWorkstream[] = [];
  for (const meta of WORKSTREAM_META) {
    const list = byKey.get(meta.key);
    if (!list || list.length === 0) continue;
    result.push({
      key: meta.key,
      label: meta.label,
      pendingCount: list.length,
      blockedCount: list.filter((i) => i.category === 'BLOCKED' || i.category === 'OVERDUE').length,
      executableCount: list.filter((i) => i.isExecutableByCurrentUser).length,
      items: list.slice(0, 6),
    });
  }
  return result;
}

function buildNextInitiableActions(principal: RequestPrincipal): GuidanceNextInitiableAction[] {
  const actions: GuidanceNextInitiableAction[] = [];
  const roles = principal.roles;
  if (roles.some((r) => ['warehouse_admin', 'warehouse_manager', 'operations_supervisor'].includes(r))) {
    actions.push({
      title: 'Create Inbound Order / ASN',
      description: 'Schedule expected vendor deliveries for dock check-in and receiving.',
      deepLink: '/inbound',
      module: 'WH-04',
    });
    actions.push({
      title: 'Create Outbound Sales Order',
      description: 'Enter a new customer order to allocate stock and release to picking.',
      deepLink: '/orders',
      module: 'WH-08',
    });
  }
  if (roles.some((r) => ['warehouse_admin', 'warehouse_manager', 'finance_manager'].includes(r))) {
    actions.push({
      title: 'Prepare Billing Run',
      description: 'Rate storage snapshots and operational events into a client statement.',
      deepLink: '/billing',
      module: 'WH-13',
    });
  }
  if (roles.some((r) => ['warehouse_admin', 'warehouse_manager', 'inventory_controller'].includes(r))) {
    actions.push({
      title: 'Start Cycle Count / Inventory Check',
      description: 'Verify bin stock accuracy or manage VAS kitting work orders.',
      deepLink: '/inventory',
      module: 'WH-06',
    });
  }
  if (roles.includes('receiving_operator')) {
    actions.push({
      title: 'Check Inbound & Putaway Queues',
      description: 'Monitor arrived deliveries or open putaway assignments.',
      deepLink: '/inbound',
      module: 'WH-04',
    });
  }
  if (roles.includes('picking_operator')) {
    actions.push({
      title: 'Check Picking & Packing Queues',
      description: 'Claim available pick or pack tasks from the work queue.',
      deepLink: '/picking',
      module: 'WH-09',
    });
  }
  if (roles.every((r) => r === 'viewer')) {
    actions.push({
      title: 'View Operational Reports',
      description: 'Review live throughput, inventory health, and exception summaries.',
      deepLink: '/reports',
      module: 'WH-14',
    });
  }
  return actions;
}

function buildIntelligenceSummary(items: OperationalGuidanceItem[]): GuidanceIntelligenceSummary {
  if (items.length === 0) {
    return {
      healthScore: 100,
      healthLabel: 'optimal',
      topBottleneck: null,
      slaAtRiskCount: 0,
      blockedCount: 0,
      activeSignalsCount: 0,
    };
  }
  const nowMs = Date.now();
  let blockedCount = 0;
  let slaAtRiskCount = 0;
  let penalty = 0;

  for (const item of items) {
    if (item.category === 'BLOCKED') {
      blockedCount += 1;
      penalty += 14;
    } else if (item.category === 'OVERDUE') {
      slaAtRiskCount += 1;
      penalty += 12;
    } else if (item.dueAt && (new Date(item.dueAt).getTime() - nowMs) / 3_600_000 <= 6) {
      slaAtRiskCount += 1;
      penalty += 8;
    } else if (item.priority === 'critical' || item.priority === 'high') {
      penalty += 4;
    } else if (item.priority === 'medium') {
      penalty += 1;
    }
  }

  const healthScore = Math.max(15, Math.min(100, 100 - penalty));
  const healthLabel: GuidanceIntelligenceSummary['healthLabel'] =
    healthScore >= 85
      ? 'optimal'
      : healthScore >= 65
        ? 'attention'
        : healthScore >= 40
          ? 'at_risk'
          : 'critical';

  const bottleneckItem =
    items.find((i) => i.category === 'BLOCKED' || i.category === 'OVERDUE') ??
    items.find((i) => Boolean(i.intelligenceReason));

  return {
    healthScore,
    healthLabel,
    topBottleneck: bottleneckItem
      ? bottleneckItem.intelligenceReason ?? bottleneckItem.blockerReason ?? bottleneckItem.actionTitle
      : null,
    slaAtRiskCount,
    blockedCount,
    activeSignalsCount: items.length,
  };
}

function buildHandoffSummary(item: OperationalGuidanceItem | null): GuidanceHandoffSummary | null {
  if (!item) return null;
  if (item.isExecutableByCurrentUser && !item.initiatingRole && !item.nextExpectedRole) {
    return null;
  }
  return {
    initiatedByRole: item.initiatingRole ?? null,
    currentOwnerRole: item.responsibleRole,
    currentOwnerName: item.responsibleEmployeeName ?? null,
    status: item.currentWorkflowState,
    nextExpectedRole: item.nextExpectedRole ?? null,
    summary: item.isExecutableByCurrentUser
      ? `Owned by ${item.responsibleRole}. ${item.whatHappensNext}`
      : `${item.canExecuteReason} Current owner: ${item.responsibleRole}${item.responsibleEmployeeName ? ` (${item.responsibleEmployeeName})` : ''}.`,
  };
}

export class GuidanceService {
  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  public async getCurrentGuidance(
    principal: RequestPrincipal,
    query: GuidanceQuery,
  ): Promise<OperationalGuidanceResponse> {
    const pool = this.requirePool();

    if (query.warehouseId) {
      assertWarehouseScope(principal, query.warehouseId);
    }

    const isClientUser = principal.roles.includes('client_user');
    const allowedClientIds = isClientUser ? (principal.clientIds ?? []) : null;
    if (query.clientId && allowedClientIds !== null && !allowedClientIds.includes(query.clientId)) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'You do not have access to this client.',
      });
    }

    const effectiveWarehouseIds: string[] | null = query.warehouseId
      ? [query.warehouseId]
      : principal.hasGlobalWarehouseAccess
        ? null
        : principal.warehouseIds;

    const hasWarehouseScope =
      principal.hasGlobalWarehouseAccess || principal.warehouseIds.length > 0;

    // Resolve warehouse & client context labels + orientation flag
    const [whInfoRes, clInfoRes, userOrientRes] = await Promise.all([
      query.warehouseId
        ? pool.query<{ code: string; name: string }>(
            `SELECT code, name FROM warehouses WHERE id = $1`,
            [query.warehouseId],
          )
        : Promise.resolve({ rows: [] as Array<{ code: string; name: string }> }),
      query.clientId
        ? pool.query<{ display_name: string }>(
            `SELECT display_name FROM clients WHERE id = $1`,
            [query.clientId],
          )
        : Promise.resolve({ rows: [] as Array<{ display_name: string }> }),
      pool
        .query<{ orientation_acknowledged_at: Date | null }>(
          `SELECT orientation_acknowledged_at FROM users WHERE id = $1`,
          [principal.userId],
        )
        .catch(() => ({ rows: [{ orientation_acknowledged_at: new Date() }] })),
    ]);

    const warehouseCode = whInfoRes.rows[0]?.code ?? null;
    const warehouseName = whInfoRes.rows[0]?.name ?? null;
    const clientName = clInfoRes.rows[0]?.display_name ?? null;
    const isFirstLoginOrientationPending =
      userOrientRes.rows[0]?.orientation_acknowledged_at === null;

    if (!hasWarehouseScope && !isClientUser) {
      const noScopeItem: OperationalGuidanceItem = {
        id: `USERS:scope:${principal.userId}`,
        sourceModule: 'USERS',
        sourceEntityType: 'user_warehouse_scope',
        sourceEntityId: principal.userId,
        category: 'SETUP_REQUIRED',
        priority: 'high',
        actionTitle: 'Warehouse access not assigned yet',
        actionDescription:
          'Your account does not have an assigned warehouse scope yet, so operational queues are unavailable.',
        businessReason:
          'WMS operational records are strictly isolated by warehouse scope.',
        currentWorkflowState: 'unassigned_scope',
        requiredNextAction:
          'Ask your Warehouse Admin or Warehouse Manager to assign at least one warehouse to your employee profile.',
        responsibleRole: 'warehouse_admin',
        responsibleEmployeeId: null,
        responsibleEmployeeName: null,
        initiatingRole: null,
        warehouseId: null,
        warehouseCode: null,
        clientId: null,
        clientName: null,
        requiredPermissions: ['warehouse_admin', 'warehouse_manager'],
        isExecutableByCurrentUser: false,
        canExecuteReason: 'Requires Warehouse Admin or Manager to assign warehouse access.',
        prerequisites: ['At least 1 assigned warehouse or Global Warehouse Access'],
        blockerReason: 'No warehouse scope assigned to this employee.',
        whatHappensNext: 'Once assigned, your role-specific operational guidance and queues will appear immediately.',
        nextExpectedRole: principal.roles[0] ?? null,
        dueAt: null,
        deepLink: '/users',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      return {
        context: {
          warehouseId: null,
          warehouseCode: null,
          warehouseName: null,
          clientId: query.clientId ?? null,
          clientName,
          activeRoles: principal.roles,
          hasWarehouseScope: false,
          isFirstLoginOrientationPending,
        },
        primaryAction: noScopeItem,
        handoff: buildHandoffSummary(noScopeItem),
        setupItems: [noScopeItem],
        unresolvedCount: 1,
        totalEvaluatedCount: 1,
        emptyStateMessage: null,
        generatedAt: new Date().toISOString(),
      };
    }

    const scope: GuidanceEvalScope = {
      warehouseIds: effectiveWarehouseIds,
      clientId: query.clientId ?? null,
      clientIds: allowedClientIds,
      principal,
    };

    const isFinanceOnly =
      principal.roles.includes('finance_manager') &&
      !principal.roles.includes('warehouse_admin') &&
      !principal.roles.includes('warehouse_manager');

    const evaluatorBatches = await Promise.all([
      evaluateSetupGuidance(pool, scope),
      evaluateBillingGuidance(pool, scope),
      isFinanceOnly ? Promise.resolve([]) : evaluateInboundAndPutawayGuidance(pool, scope),
      isFinanceOnly ? Promise.resolve([]) : evaluateInventoryAndDamageGuidance(pool, scope),
      isFinanceOnly ? Promise.resolve([]) : evaluateOutboundGuidance(pool, scope),
      isFinanceOnly ? Promise.resolve([]) : evaluateReturnsAndIntegrationsGuidance(pool, scope),
      isFinanceOnly ? Promise.resolve([]) : evaluateOperationalIntelligenceGuidance(pool, scope),
    ]);

    // Deduplicate by id
    const byId = new Map<string, OperationalGuidanceItem>();
    for (const batch of evaluatorBatches) {
      for (const item of batch) {
        if (!byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
    }

    const allItems = Array.from(byId.values()).sort(
      (a, b) => scoreGuidanceItem(b, principal, query) - scoreGuidanceItem(a, principal, query),
    );

    const primaryAction = allItems[0] ?? null;
    const setupItems = allItems.filter((i) => i.category === 'SETUP_REQUIRED');
    const workstreams = buildWorkstreams(allItems);
    const nextInitiableActions = buildNextInitiableActions(principal);
    const intelligenceSummary = buildIntelligenceSummary(allItems);

    return {
      context: {
        warehouseId: query.warehouseId ?? null,
        warehouseCode,
        warehouseName,
        clientId: query.clientId ?? null,
        clientName,
        activeRoles: principal.roles,
        hasWarehouseScope,
        isFirstLoginOrientationPending,
      },
      primaryAction,
      handoff: buildHandoffSummary(primaryAction),
      workstreams,
      setupItems,
      nextInitiableActions,
      intelligenceSummary,
      unresolvedCount: allItems.length,
      totalEvaluatedCount: allItems.length,
      emptyStateMessage:
        primaryAction === null
          ? 'All active operational queues in this scope are caught up. You can start a new workflow below.'
          : null,
      generatedAt: new Date().toISOString(),
    };
  }

  public async acknowledgeOrientation(
    principal: RequestPrincipal,
  ): Promise<{ acknowledged: true; acknowledgedAt: string }> {
    const pool = this.requirePool();
    const res = await pool.query<{ orientation_acknowledged_at: Date }>(
      `UPDATE users
       SET orientation_acknowledged_at = COALESCE(orientation_acknowledged_at, CURRENT_TIMESTAMP)
       WHERE id = $1
       RETURNING orientation_acknowledged_at`,
      [principal.userId],
    );
    const ts = res.rows[0]?.orientation_acknowledged_at ?? new Date();
    return {
      acknowledged: true,
      acknowledgedAt: ts instanceof Date ? ts.toISOString() : new Date(ts).toISOString(),
    };
  }
}
