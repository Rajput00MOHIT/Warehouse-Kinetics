import type {
  GuidanceCategory,
  GuidancePriority,
  OperationalGuidanceItem,
  Role,
} from '@ops/contracts';
import {
  DAMAGE_APPROVE_ROLES,
  DAMAGE_INSPECT_ROLES,
  GATE_EXECUTE_ROLES,
  WH01_WRITE_ROLES,
  WH02_APPROVE_ROLES,
  WH02_WRITE_ROLES,
  WH03_WRITE_ROLES,
  WH04_APPROVE_ROLES,
  WH04_PLAN_ROLES,
  WH04_RECEIVE_ROLES,
  WH05_EXECUTE_ROLES,
  WH05_MANAGE_ROLES,
  WH06_MANAGE_ROLES,
  WH08_APPROVE_ROLES,
  WH08_MANAGE_ROLES,
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  WH10_EXECUTE_ROLES,
  WH10_MANAGE_ROLES,
  WH11_EXECUTE_ROLES,
  WH11_MANAGE_ROLES,
  WH12_MANAGE_ROLES,
  WH13_APPROVE_ROLES,
  WH13_PREPARE_ROLES,
  WH15_MANAGE_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';

export interface GuidanceEvalScope {
  warehouseIds: string[] | null;
  clientId: string | null;
  clientIds: string[] | null;
  principal: RequestPrincipal;
}

function iso(v: Date | string | null | undefined): string {
  if (!v) return new Date().toISOString();
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function checkExecutable(
  principal: RequestPrincipal,
  requiredPermissions: readonly Role[],
  assignedEmployeeId: string | null,
  blockedByUserId?: string | null,
  blockerReason?: string | null,
): { executable: boolean; reason: string } {
  if (blockerReason) {
    return { executable: false, reason: blockerReason };
  }
  if (principal.roles.every((r) => r === 'viewer')) {
    return {
      executable: false,
      reason: 'Read-only Viewer role: you can monitor progress and ownership but cannot execute workflow actions.',
    };
  }
  const hasRole = principal.roles.some((r) => requiredPermissions.includes(r));
  if (!hasRole) {
    return {
      executable: false,
      reason: `Requires one of: ${requiredPermissions.join(', ')}. Your role(s): ${principal.roles.join(', ')}.`,
    };
  }
  if (blockedByUserId && blockedByUserId === principal.userId) {
    return {
      executable: false,
      reason: 'Separation of duties: the creator/preparer cannot self-approve this record.',
    };
  }
  if (assignedEmployeeId && assignedEmployeeId !== principal.userId) {
    return {
      executable: false,
      reason: 'Currently assigned to another employee.',
    };
  }
  return { executable: true, reason: 'You are authorized and prerequisites are satisfied.' };
}

function resolveWorkstreamKey(sourceModule: string, category: GuidanceCategory): string {
  if (category === 'SETUP_REQUIRED' && ['WH-01', 'WH-02', 'WH-03', 'USERS'].includes(sourceModule)) {
    return 'setup';
  }
  switch (sourceModule) {
    case 'WH-01':
    case 'WH-02':
    case 'WH-03':
    case 'USERS':
      return 'setup';
    case 'GATE':
    case 'WH-04':
      return 'inbound';
    case 'WH-05':
    case 'REPLENISH':
    case 'CROSSDOCK':
      return 'putaway';
    case 'WH-06':
    case 'DAMAGE':
    case 'ENV':
    case 'VAS':
      return 'inventory';
    case 'WH-08':
    case 'WH-09':
    case 'WH-10':
    case 'WH-11':
    case 'WAVE':
    case 'CARRIER':
      return 'outbound';
    case 'WH-12':
    case 'RTV':
      return 'returns';
    case 'WH-13':
      return 'billing';
    case 'WH-15':
      return 'integrations';
    case 'EQUIP':
    case 'LABOUR':
      return 'operations';
    default:
      return 'operations';
  }
}

function buildItem(
  scope: GuidanceEvalScope,
  params: {
    sourceModule: string;
    sourceEntityType: string;
    sourceEntityId: string;
    category: GuidanceCategory;
    priority: GuidancePriority;
    actionTitle: string;
    actionDescription: string;
    businessReason: string;
    currentWorkflowState: string;
    requiredNextAction: string;
    stepByStepInstructions?: string[];
    responsibleRole: Role;
    responsibleEmployeeId?: string | null;
    responsibleEmployeeName?: string | null;
    initiatingRole?: Role | null;
    warehouseId?: string | null;
    warehouseCode?: string | null;
    clientId?: string | null;
    clientName?: string | null;
    requiredPermissions: readonly Role[];
    blockedByUserId?: string | null;
    prerequisites?: string[];
    blockerReason?: string | null;
    whatHappensNext: string;
    nextExpectedRole?: Role | null;
    dueAt?: Date | string | null;
    intelligenceReason?: string | null;
    impactScore?: number;
    deepLink: string;
    createdAt?: Date | string | null;
    updatedAt?: Date | string | null;
  },
): OperationalGuidanceItem {
  const exec = checkExecutable(
    scope.principal,
    params.requiredPermissions,
    params.responsibleEmployeeId ?? null,
    params.blockedByUserId,
    params.blockerReason,
  );
  const category: GuidanceCategory =
    !exec.executable &&
    (params.category === 'ACTION_REQUIRED' || params.category === 'APPROVAL_REQUIRED') &&
    !params.blockerReason
      ? 'WAITING_FOR_ANOTHER_ROLE'
      : params.category;

  const humanRole = params.responsibleRole
    .split('_')
    .map((s) => (s ? s[0]!.toUpperCase() + s.slice(1) : s))
    .join(' ');
  const humanNextRole = params.nextExpectedRole
    ? params.nextExpectedRole
        .split('_')
        .map((s) => (s ? s[0]!.toUpperCase() + s.slice(1) : s))
        .join(' ')
    : null;

  const stepByStepInstructions = params.stepByStepInstructions ?? [
    params.requiredNextAction,
    exec.executable
      ? `You can complete this now as ${humanRole}.`
      : `Handled by ${humanRole}${params.responsibleEmployeeName ? ` (${params.responsibleEmployeeName})` : ''}.`,
    `${params.whatHappensNext}${humanNextRole && humanNextRole !== humanRole ? ` Next owner: ${humanNextRole}.` : ''}`,
  ];

  return {
    id: `${params.sourceModule}:${params.sourceEntityType}:${params.sourceEntityId}`,
    sourceModule: params.sourceModule,
    sourceEntityType: params.sourceEntityType,
    sourceEntityId: params.sourceEntityId,
    workstreamKey: resolveWorkstreamKey(params.sourceModule, category),
    category,
    priority: params.priority,
    actionTitle: params.actionTitle,
    actionDescription: params.actionDescription,
    businessReason: params.businessReason,
    currentWorkflowState: params.currentWorkflowState,
    requiredNextAction: params.requiredNextAction,
    stepByStepInstructions,
    responsibleRole: params.responsibleRole,
    responsibleEmployeeId: params.responsibleEmployeeId ?? null,
    responsibleEmployeeName: params.responsibleEmployeeName ?? null,
    initiatingRole: params.initiatingRole ?? null,
    warehouseId: params.warehouseId ?? null,
    warehouseCode: params.warehouseCode ?? null,
    clientId: params.clientId ?? null,
    clientName: params.clientName ?? null,
    requiredPermissions: [...params.requiredPermissions],
    isExecutableByCurrentUser: exec.executable,
    canExecuteReason: exec.reason,
    prerequisites: params.prerequisites ?? [],
    blockerReason: params.blockerReason ?? null,
    whatHappensNext: params.whatHappensNext,
    nextExpectedRole: params.nextExpectedRole ?? null,
    dueAt: params.dueAt ? iso(params.dueAt) : null,
    ...(params.intelligenceReason !== undefined ? { intelligenceReason: params.intelligenceReason } : {}),
    ...(params.impactScore !== undefined ? { impactScore: params.impactScore } : {}),
    deepLink: params.deepLink,
    createdAt: iso(params.createdAt),
    updatedAt: iso(params.updatedAt),
  };
}

function appendScope(
  conditions: string[],
  params: unknown[],
  whCol: string | null,
  clCol: string | null,
  scope: GuidanceEvalScope,
): void {
  if (whCol && scope.warehouseIds !== null) {
    params.push(scope.warehouseIds);
    conditions.push(`${whCol} = ANY($${params.length}::uuid[])`);
  }
  if (clCol && scope.clientId) {
    params.push(scope.clientId);
    conditions.push(`${clCol} = $${params.length}`);
  } else if (clCol && scope.clientIds !== null) {
    params.push(scope.clientIds);
    conditions.push(`${clCol} = ANY($${params.length}::uuid[])`);
  }
}

export async function evaluateSetupGuidance(
  pool: DbPool,
  scope: GuidanceEvalScope,
): Promise<OperationalGuidanceItem[]> {
  const items: OperationalGuidanceItem[] = [];

  // 1. Warehouse setup & readiness
  const whConds: string[] = [];
  const whParams: unknown[] = [];
  if (scope.warehouseIds !== null) {
    whParams.push(scope.warehouseIds);
    whConds.push(`w.id = ANY($${whParams.length}::uuid[])`);
  }
  const whWhere = whConds.length ? `WHERE ${whConds.join(' AND ')}` : '';
  const whRes = await pool.query<{
    id: string;
    code: string;
    name: string;
    status: string;
    active_zones: string;
    active_storable: string;
    active_dock_staging: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT w.id, w.code, w.name, w.status, w.created_at, w.updated_at,
            (SELECT COUNT(*)::text FROM zones z WHERE z.warehouse_id = w.id AND z.status = 'active') AS active_zones,
            (SELECT COUNT(*)::text FROM locations l WHERE l.warehouse_id = w.id AND l.status = 'active' AND l.is_putaway_eligible = true) AS active_storable,
            (SELECT COUNT(*)::text FROM locations l WHERE l.warehouse_id = w.id AND l.status = 'active' AND l.location_type IN ('dock', 'staging', 'receiving')) AS active_dock_staging
     FROM warehouses w
     ${whWhere}
     ORDER BY (w.status = 'draft') DESC, w.created_at DESC
     LIMIT 5`,
    whParams,
  );

  if (whRes.rows.length === 0 && scope.principal.hasGlobalWarehouseAccess) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-01',
        sourceEntityType: 'warehouse',
        sourceEntityId: 'initial-warehouse',
        category: 'SETUP_REQUIRED',
        priority: 'high',
        actionTitle: 'Create your first warehouse',
        actionDescription: 'No warehouses exist in the system yet.',
        businessReason: 'Zones, storage bins, inventory, and inbound/outbound operations require an active warehouse.',
        currentWorkflowState: 'not_created',
        requiredNextAction: 'Create a warehouse and configure zones and storage locations.',
        responsibleRole: 'warehouse_admin',
        requiredPermissions: WH01_WRITE_ROLES,
        prerequisites: [],
        whatHappensNext: 'Once created and activated, you can onboard clients, employees, and inventory.',
        nextExpectedRole: 'warehouse_admin',
        deepLink: '/warehouses',
      }),
    );
  }

  for (const w of whRes.rows) {
    if (w.status === 'draft') {
      const missing: string[] = [];
      if (Number(w.active_zones) === 0) missing.push('at least 1 active zone');
      if (Number(w.active_storable) === 0) missing.push('at least 1 active putaway-eligible location');
      if (Number(w.active_dock_staging) === 0) missing.push('at least 1 dock/receiving/staging location');
      items.push(
        buildItem(scope, {
          sourceModule: 'WH-01',
          sourceEntityType: 'warehouse',
          sourceEntityId: w.id,
          category: 'SETUP_REQUIRED',
          priority: 'high',
          actionTitle: `Complete setup & activate warehouse ${w.code}`,
          actionDescription:
            missing.length > 0
              ? `Warehouse ${w.code} (${w.name}) is in draft and missing: ${missing.join(', ')}.`
              : `Warehouse ${w.code} (${w.name}) meets readiness checks and is ready to activate.`,
          businessReason: 'Operations (receiving, putaway, picking) cannot start until the warehouse is active.',
          currentWorkflowState: 'draft',
          requiredNextAction:
            missing.length > 0 ? `Add ${missing.join(', ')} then activate ${w.code}.` : `Activate warehouse ${w.code}.`,
          responsibleRole: 'warehouse_admin',
          warehouseId: w.id,
          warehouseCode: w.code,
          requiredPermissions: WH01_WRITE_ROLES,
          prerequisites: missing,
          whatHappensNext: 'Warehouse becomes active for client allocations, employees, and inbound orders.',
          nextExpectedRole: 'warehouse_manager',
          deepLink: `/warehouses/${w.id}`,
          createdAt: w.created_at,
          updatedAt: w.updated_at,
        }),
      );
    }
  }

  // 2. Client onboarding & contracts (WH-02)
  const clConds: string[] = [`c.status = 'onboarding'`];
  const clParams: unknown[] = [];
  if (scope.clientId) {
    clParams.push(scope.clientId);
    clConds.push(`c.id = $${clParams.length}`);
  } else if (scope.clientIds !== null) {
    clParams.push(scope.clientIds);
    clConds.push(`c.id = ANY($${clParams.length}::uuid[])`);
  }
  const clRes = await pool.query<{
    id: string;
    code: string;
    display_name: string;
    alloc_cnt: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT c.id, c.code, c.display_name, c.created_at, c.updated_at,
            (SELECT COUNT(*)::text FROM client_warehouse_allocations a WHERE a.client_id = c.id AND a.is_active = true) AS alloc_cnt
     FROM clients c
     WHERE ${clConds.join(' AND ')}
     ORDER BY c.created_at DESC
     LIMIT 5`,
    clParams,
  );

  for (const c of clRes.rows) {
    const hasAlloc = Number(c.alloc_cnt) > 0;
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-02',
        sourceEntityType: 'client',
        sourceEntityId: c.id,
        category: 'SETUP_REQUIRED',
        priority: 'medium',
        actionTitle: `Complete onboarding for client ${c.code}`,
        actionDescription: hasAlloc
          ? `Client ${c.display_name} has a warehouse allocation and is ready to activate.`
          : `Client ${c.display_name} is in onboarding and needs an active warehouse allocation.`,
        businessReason: 'Clients require an active warehouse allocation before SKUs, orders, and contracts can operate.',
        currentWorkflowState: 'onboarding',
        requiredNextAction: hasAlloc ? 'Activate client account.' : 'Assign a warehouse allocation and activate client.',
        responsibleRole: 'warehouse_manager',
        clientId: c.id,
        clientName: c.display_name,
        requiredPermissions: WH02_WRITE_ROLES,
        prerequisites: hasAlloc ? [] : ['At least 1 active warehouse allocation'],
        whatHappensNext: 'After activation, Finance/Manager can create a rate-card contract and SKUs.',
        nextExpectedRole: 'finance_manager',
        deepLink: `/clients/${c.id}`,
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      }),
    );
  }

  // Contracts pending approval or draft
  const ctConds: string[] = [`cc.status IN ('draft', 'pending_approval')`];
  const ctParams: unknown[] = [];
  appendScope(ctConds, ctParams, 'cc.warehouse_id', 'cc.client_id', scope);
  const ctRes = await pool.query<{
    id: string;
    contract_number: string;
    status: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    created_by: string;
    rule_cnt: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT cc.id, cc.contract_number, cc.status, cc.warehouse_id, w.code AS warehouse_code,
            cc.client_id, c.display_name AS client_name, cc.created_by, cc.created_at, cc.updated_at,
            (SELECT COUNT(*)::text FROM rate_card_rules r WHERE r.contract_id = cc.id) AS rule_cnt
     FROM client_contracts cc
     JOIN warehouses w ON w.id = cc.warehouse_id
     JOIN clients c ON c.id = cc.client_id
     WHERE ${ctConds.join(' AND ')}
     ORDER BY (cc.status = 'pending_approval') DESC, cc.created_at DESC
     LIMIT 5`,
    ctParams,
  );

  for (const ct of ctRes.rows) {
    const isPendingApproval = ct.status === 'pending_approval';
    const hasRules = Number(ct.rule_cnt) > 0;
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-02',
        sourceEntityType: 'client_contract',
        sourceEntityId: ct.id,
        category: isPendingApproval ? 'APPROVAL_REQUIRED' : 'SETUP_REQUIRED',
        priority: isPendingApproval ? 'high' : 'medium',
        actionTitle: isPendingApproval
          ? `Approve contract ${ct.contract_number} (${ct.client_name})`
          : `Complete draft contract ${ct.contract_number} (${ct.client_name})`,
        actionDescription: isPendingApproval
          ? `Contract ${ct.contract_number} is awaiting independent approval from Finance Manager or Warehouse Owner.`
          : hasRules
            ? `Draft contract ${ct.contract_number} has rate rules and is ready to submit for approval.`
            : `Draft contract ${ct.contract_number} needs at least 1 rate card rule before submission.`,
        businessReason: 'Active contracts and rate rules are required to rate 3PL billable events in WH-13.',
        currentWorkflowState: ct.status,
        requiredNextAction: isPendingApproval
          ? 'Review and approve (or reject) contract.'
          : hasRules
            ? 'Submit contract for approval.'
            : 'Add rate card rules, then submit for approval.',
        responsibleRole: isPendingApproval ? 'finance_manager' : 'warehouse_manager',
        initiatingRole: isPendingApproval ? 'warehouse_manager' : null,
        warehouseId: ct.warehouse_id,
        warehouseCode: ct.warehouse_code,
        clientId: ct.client_id,
        clientName: ct.client_name,
        requiredPermissions: isPendingApproval ? WH02_APPROVE_ROLES : WH02_WRITE_ROLES,
        blockedByUserId: isPendingApproval ? ct.created_by : null,
        prerequisites: isPendingApproval ? [] : hasRules ? [] : ['At least 1 rate card rule'],
        whatHappensNext: isPendingApproval
          ? 'Contract becomes active and WH-13 can rate billable events for this client & warehouse.'
          : 'Contract moves to pending_approval for Finance Manager or Owner review.',
        nextExpectedRole: isPendingApproval ? 'finance_manager' : 'finance_manager',
        deepLink: `/clients/${ct.client_id}`,
        createdAt: ct.created_at,
        updatedAt: ct.updated_at,
      }),
    );
  }

  // Draft products (WH-03)
  const prConds: string[] = [`p.status = 'draft'`];
  const prParams: unknown[] = [];
  if (scope.clientId) {
    prParams.push(scope.clientId);
    prConds.push(`p.client_id = $${prParams.length}`);
  } else if (scope.clientIds !== null) {
    prParams.push(scope.clientIds);
    prConds.push(`p.client_id = ANY($${prParams.length}::uuid[])`);
  }
  const prRes = await pool.query<{
    id: string;
    sku_code: string;
    name: string;
    client_id: string;
    client_name: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT p.id, p.sku_code, p.name, p.client_id, c.display_name AS client_name, p.created_at, p.updated_at
     FROM products p
     JOIN clients c ON c.id = p.client_id
     WHERE ${prConds.join(' AND ')}
     ORDER BY p.created_at DESC
     LIMIT 3`,
    prParams,
  );
  for (const pr of prRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-03',
        sourceEntityType: 'product',
        sourceEntityId: pr.id,
        category: 'SETUP_REQUIRED',
        priority: 'low',
        actionTitle: `Activate draft SKU ${pr.sku_code}`,
        actionDescription: `Product ${pr.sku_code} (${pr.name}) for ${pr.client_name} is still in draft.`,
        businessReason: 'Only active SKUs can be received in WH-04 or ordered in WH-08.',
        currentWorkflowState: 'draft',
        requiredNextAction: 'Verify UOMs/barcodes and activate SKU.',
        responsibleRole: 'inventory_controller',
        clientId: pr.client_id,
        clientName: pr.client_name,
        requiredPermissions: WH03_WRITE_ROLES,
        whatHappensNext: 'SKU becomes available for inbound ASNs and outbound orders.',
        deepLink: `/products/${pr.id}`,
        createdAt: pr.created_at,
        updatedAt: pr.updated_at,
      }),
    );
  }

  // 4. Billing adjustments pending_approval
  const baConds: string[] = [`ba.status = 'pending_approval'`];
  const baParams: unknown[] = [];
  appendScope(baConds, baParams, 'ba.warehouse_id', 'ba.client_id', scope);
  const baRes = await pool.query<{
    id: string;
    adjustment_type: string;
    amount: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    created_by: string;
    statement_id: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT ba.id, ba.adjustment_type, ba.amount::text, ba.warehouse_id, w.code AS warehouse_code,
            ba.client_id, c.display_name AS client_name, ba.created_by, ba.statement_id,
            ba.created_at, ba.updated_at
     FROM billing_adjustments ba
     JOIN warehouses w ON w.id = ba.warehouse_id
     JOIN clients c ON c.id = ba.client_id
     WHERE ${baConds.join(' AND ')}
     ORDER BY ba.created_at ASC
     LIMIT 3`,
    baParams,
  );
  for (const ba of baRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-13',
        sourceEntityType: 'billing_adjustment',
        sourceEntityId: ba.id,
        category: 'APPROVAL_REQUIRED',
        priority: 'high',
        actionTitle: `Approve ${ba.adjustment_type} adjustment (${ba.client_name})`,
        actionDescription: `Billing ${ba.adjustment_type} adjustment of ${Number(ba.amount).toFixed(2)} awaits independent Finance approval.`,
        businessReason: 'Pending billing adjustments require dual-control approval before applying to client statements.',
        currentWorkflowState: 'pending_approval',
        requiredNextAction: 'Approve or reject billing adjustment.',
        responsibleRole: 'finance_manager',
        initiatingRole: 'warehouse_manager',
        warehouseId: ba.warehouse_id,
        warehouseCode: ba.warehouse_code,
        clientId: ba.client_id,
        clientName: ba.client_name,
        requiredPermissions: WH13_APPROVE_ROLES,
        blockedByUserId: ba.created_by,
        whatHappensNext: 'Approved adjustment is included in statement totals.',
        deepLink: ba.statement_id ? `/billing/statements/${ba.statement_id}` : '/billing',
        createdAt: ba.created_at,
        updatedAt: ba.updated_at,
      }),
    );
  }

  return items;
}

export async function evaluateBillingGuidance(
  pool: DbPool,
  scope: GuidanceEvalScope,
): Promise<OperationalGuidanceItem[]> {
  const items: OperationalGuidanceItem[] = [];

  // 1. Overdue unpaid finalized statements
  const ovConds: string[] = [
    `bs.status = 'finalized'`,
    `bs.payment_status IN ('unpaid', 'partially_paid')`,
    `bs.statement_total > 0`,
    `bs.due_date_utc IS NOT NULL`,
    `bs.due_date_utc < NOW()`,
  ];
  const ovParams: unknown[] = [];
  appendScope(ovConds, ovParams, 'bs.warehouse_id', 'bs.client_id', scope);
  const ovRes = await pool.query<{
    id: string;
    statement_number: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    currency: string;
    statement_total: string;
    due_date_utc: Date;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT bs.id, bs.statement_number, bs.warehouse_id, w.code AS warehouse_code,
            bs.client_id, c.display_name AS client_name, bs.currency, bs.statement_total::text,
            bs.due_date_utc, bs.created_at, bs.updated_at
     FROM billing_statements bs
     JOIN warehouses w ON w.id = bs.warehouse_id
     JOIN clients c ON c.id = bs.client_id
     WHERE ${ovConds.join(' AND ')}
     ORDER BY bs.due_date_utc ASC
     LIMIT 3`,
    ovParams,
  );
  for (const s of ovRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-13',
        sourceEntityType: 'billing_statement',
        sourceEntityId: s.id,
        category: 'OVERDUE',
        priority: 'high',
        actionTitle: `Follow up overdue statement ${s.statement_number}`,
        actionDescription: `Statement ${s.statement_number} (${s.currency} ${Number(s.statement_total).toFixed(2)}) for ${s.client_name} is past due.`,
        businessReason: 'Overdue client invoice requires payment reminder or payment status reconciliation.',
        currentWorkflowState: 'finalized_unpaid_overdue',
        requiredNextAction: 'Send payment reminder or mark statement as paid once settled.',
        responsibleRole: 'finance_manager',
        warehouseId: s.warehouse_id,
        warehouseCode: s.warehouse_code,
        clientId: s.client_id,
        clientName: s.client_name,
        requiredPermissions: WH13_PREPARE_ROLES,
        whatHappensNext: 'Statement moves to paid and closes the receivables cycle.',
        dueAt: s.due_date_utc,
        deepLink: `/billing/statements/${s.id}`,
        createdAt: s.created_at,
        updatedAt: s.updated_at,
      }),
    );
  }

  // 2. Billing runs awaiting approval / finalization
  const brConds: string[] = [`br.status IN ('pending_review', 'approved')`];
  const brParams: unknown[] = [];
  appendScope(brConds, brParams, 'br.warehouse_id', 'br.client_id', scope);
  const brRes = await pool.query<{
    id: string;
    run_number: string;
    status: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    prepared_by: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT br.id, br.run_number, br.status, br.warehouse_id, w.code AS warehouse_code,
            br.client_id, c.display_name AS client_name, br.prepared_by, br.created_at, br.updated_at
     FROM billing_runs br
     JOIN warehouses w ON w.id = br.warehouse_id
     JOIN clients c ON c.id = br.client_id
     WHERE ${brConds.join(' AND ')}
     ORDER BY br.created_at ASC
     LIMIT 3`,
    brParams,
  );
  for (const br of brRes.rows) {
    const isReview = br.status === 'pending_review';
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-13',
        sourceEntityType: 'billing_run',
        sourceEntityId: br.id,
        category: isReview ? 'APPROVAL_REQUIRED' : 'ACTION_REQUIRED',
        priority: 'high',
        actionTitle: isReview ? `Approve billing run ${br.run_number}` : `Finalize billing run ${br.run_number}`,
        actionDescription: isReview
          ? `Billing run ${br.run_number} for ${br.client_name} is awaiting Finance approval.`
          : `Approved billing run ${br.run_number} is ready to finalize and send to ${br.client_name}.`,
        businessReason: 'Finalizing locks the statement and notifies the client in Portal & Email.',
        currentWorkflowState: br.status,
        requiredNextAction: isReview ? 'Approve billing run.' : 'Finalize billing run.',
        responsibleRole: 'finance_manager',
        initiatingRole: 'warehouse_manager',
        warehouseId: br.warehouse_id,
        warehouseCode: br.warehouse_code,
        clientId: br.client_id,
        clientName: br.client_name,
        requiredPermissions: isReview ? WH13_APPROVE_ROLES : WH13_PREPARE_ROLES,
        blockedByUserId: isReview ? br.prepared_by : null,
        whatHappensNext: isReview
          ? 'Run moves to approved and can then be finalized.'
          : 'Statement is finalized, locked, and emailed to the client.',
        nextExpectedRole: 'finance_manager',
        deepLink: '/billing',
        createdAt: br.created_at,
        updatedAt: br.updated_at,
      }),
    );
  }

  // 3. Held billable events missing rate rules
  const heldConds: string[] = [`be.status = 'held_missing_rate'`];
  const heldParams: unknown[] = [];
  appendScope(heldConds, heldParams, 'be.warehouse_id', 'be.client_id', scope);
  const heldRes = await pool.query<{
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    activity_type: string;
    cnt: string;
    latest_at: Date;
  }>(
    `SELECT be.warehouse_id, w.code AS warehouse_code, be.client_id, c.display_name AS client_name,
            be.activity_type, COUNT(*)::text AS cnt, MAX(be.created_at) AS latest_at
     FROM billable_events be
     JOIN warehouses w ON w.id = be.warehouse_id
     JOIN clients c ON c.id = be.client_id
     WHERE ${heldConds.join(' AND ')}
     GROUP BY be.warehouse_id, w.code, be.client_id, c.display_name, be.activity_type
     ORDER BY MAX(be.created_at) DESC
     LIMIT 3`,
    heldParams,
  );
  for (const h of heldRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-13',
        sourceEntityType: 'billable_event_hold',
        sourceEntityId: `${h.warehouse_id}:${h.client_id}:${h.activity_type}`,
        category: 'BLOCKED',
        priority: 'high',
        actionTitle: `Resolve ${h.cnt} held billing event(s) for ${h.client_name}`,
        actionDescription: `${h.cnt} '${h.activity_type}' event(s) are held because no active contract rate rule matched.`,
        businessReason: 'Held events cannot be included in billing runs until a matching WH-02 rate rule exists and is re-rated.',
        currentWorkflowState: 'held_missing_rate',
        requiredNextAction: `Add '${h.activity_type}' rate rule in Client Contract, then click Re-Rate Held Events.`,
        responsibleRole: 'finance_manager',
        warehouseId: h.warehouse_id,
        warehouseCode: h.warehouse_code,
        clientId: h.client_id,
        clientName: h.client_name,
        requiredPermissions: WH02_WRITE_ROLES,
        blockerReason: `Missing active rate card rule for '${h.activity_type}'.`,
        whatHappensNext: 'Events become rated and eligible for the next billing run.',
        nextExpectedRole: 'finance_manager',
        deepLink: `/clients/${h.client_id}`,
        createdAt: h.latest_at,
        updatedAt: h.latest_at,
      }),
    );
  }

  // 4. Billing adjustments pending_approval
  const baConds: string[] = [`ba.status = 'pending_approval'`];
  const baParams: unknown[] = [];
  appendScope(baConds, baParams, 'ba.warehouse_id', 'ba.client_id', scope);
  const baRes = await pool.query<{
    id: string;
    adjustment_type: string;
    amount: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    created_by: string;
    statement_id: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT ba.id, ba.adjustment_type, ba.amount::text, ba.warehouse_id, w.code AS warehouse_code,
            ba.client_id, c.display_name AS client_name, ba.created_by, ba.statement_id,
            ba.created_at, ba.updated_at
     FROM billing_adjustments ba
     JOIN warehouses w ON w.id = ba.warehouse_id
     JOIN clients c ON c.id = ba.client_id
     WHERE ${baConds.join(' AND ')}
     ORDER BY ba.created_at ASC
     LIMIT 3`,
    baParams,
  );
  for (const ba of baRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-13',
        sourceEntityType: 'billing_adjustment',
        sourceEntityId: ba.id,
        category: 'APPROVAL_REQUIRED',
        priority: 'high',
        actionTitle: `Approve ${ba.adjustment_type} adjustment (${ba.client_name})`,
        actionDescription: `Billing ${ba.adjustment_type} adjustment of ${Number(ba.amount).toFixed(2)} awaits independent Finance approval.`,
        businessReason: 'Pending billing adjustments require dual-control approval before applying to client statements.',
        currentWorkflowState: 'pending_approval',
        requiredNextAction: 'Approve or reject billing adjustment.',
        responsibleRole: 'finance_manager',
        initiatingRole: 'warehouse_manager',
        warehouseId: ba.warehouse_id,
        warehouseCode: ba.warehouse_code,
        clientId: ba.client_id,
        clientName: ba.client_name,
        requiredPermissions: WH13_APPROVE_ROLES,
        blockedByUserId: ba.created_by,
        whatHappensNext: 'Approved adjustment is included in statement totals.',
        deepLink: ba.statement_id ? `/billing/statements/${ba.statement_id}` : '/billing',
        createdAt: ba.created_at,
        updatedAt: ba.updated_at,
      }),
    );
  }

  return items;
}

export async function evaluateInboundAndPutawayGuidance(
  pool: DbPool,
  scope: GuidanceEvalScope,
): Promise<OperationalGuidanceItem[]> {
  const items: OperationalGuidanceItem[] = [];

  // 1. Gate dwell > 4 hours
  const gpConds: string[] = [
    `gp.status IN ('checked_in', 'dock_assigned', 'at_dock')`,
    `gp.checked_in_at IS NOT NULL`,
    `gp.checked_in_at <= NOW() - INTERVAL '4 hours'`,
  ];
  const gpParams: unknown[] = [];
  appendScope(gpConds, gpParams, 'gp.warehouse_id', null, scope);
  const gpRes = await pool.query<{
    id: string;
    pass_number: string;
    vehicle_number: string;
    warehouse_id: string;
    warehouse_code: string;
    status: string;
    checked_in_at: Date;
  }>(
    `SELECT gp.id, gp.pass_number, gp.vehicle_number, gp.warehouse_id, w.code AS warehouse_code, gp.status, gp.checked_in_at
     FROM gate_passes gp
     JOIN warehouses w ON w.id = gp.warehouse_id
     WHERE ${gpConds.join(' AND ')}
     ORDER BY gp.checked_in_at ASC
     LIMIT 3`,
    gpParams,
  );
  for (const gp of gpRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'GATE',
        sourceEntityType: 'gate_pass',
        sourceEntityId: gp.id,
        category: 'OVERDUE',
        priority: 'high',
        actionTitle: `Clear overdue yard/dock vehicle ${gp.vehicle_number} (${gp.pass_number})`,
        actionDescription: `Gate pass ${gp.pass_number} has exceeded the 4-hour yard/dock dwell threshold.`,
        businessReason: 'Long dwell blocks dock doors and causes carrier detention charges.',
        currentWorkflowState: gp.status,
        requiredNextAction: 'Complete dock work and check out vehicle.',
        responsibleRole: 'operations_supervisor',
        warehouseId: gp.warehouse_id,
        warehouseCode: gp.warehouse_code,
        requiredPermissions: GATE_EXECUTE_ROLES,
        whatHappensNext: 'Gate pass closes with final dwell duration recorded.',
        dueAt: new Date(new Date(gp.checked_in_at).getTime() + 4 * 3600 * 1000),
        deepLink: '/gate',
        createdAt: gp.checked_in_at,
        updatedAt: gp.checked_in_at,
      }),
    );
  }

  // 2. Receipts pending discrepancy approval or in_progress
  const rcConds: string[] = [`r.status IN ('pending_approval', 'in_progress')`];
  const rcParams: unknown[] = [];
  appendScope(rcConds, rcParams, 'r.warehouse_id', 'r.client_id', scope);
  const rcRes = await pool.query<{
    id: string;
    grn_number: string;
    status: string;
    has_discrepancies: boolean;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    received_by: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT r.id, r.grn_number, r.status, r.has_discrepancies, r.warehouse_id, w.code AS warehouse_code,
            r.client_id, c.display_name AS client_name, r.received_by, r.created_at, r.updated_at
     FROM receipts r
     JOIN warehouses w ON w.id = r.warehouse_id
     JOIN clients c ON c.id = r.client_id
     WHERE ${rcConds.join(' AND ')}
     ORDER BY (r.status = 'pending_approval') DESC, r.created_at ASC
     LIMIT 4`,
    rcParams,
  );
  for (const r of rcRes.rows) {
    const isApproval = r.status === 'pending_approval';
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-04',
        sourceEntityType: 'receipt',
        sourceEntityId: r.id,
        category: isApproval ? 'APPROVAL_REQUIRED' : 'ACTION_REQUIRED',
        priority: isApproval ? 'high' : 'medium',
        actionTitle: isApproval
          ? `Review & approve receipt ${r.grn_number}`
          : `Complete receiving count on ${r.grn_number}`,
        actionDescription: isApproval
          ? `Receipt ${r.grn_number} has discrepancies awaiting supervisor/manager approval.`
          : `Receiving session ${r.grn_number} is in progress for ${r.client_name}.`,
        businessReason: 'Completing the GRN hands stock off to WH-05 Putaway and updates inbound status.',
        currentWorkflowState: r.status,
        requiredNextAction: isApproval ? 'Approve discrepancies and complete receipt.' : 'Record counts and complete receipt.',
        responsibleRole: isApproval ? 'operations_supervisor' : 'receiving_operator',
        initiatingRole: isApproval ? 'receiving_operator' : null,
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        clientId: r.client_id,
        clientName: r.client_name,
        requiredPermissions: isApproval ? WH04_APPROVE_ROLES : WH04_RECEIVE_ROLES,
        blockedByUserId: isApproval ? r.received_by : null,
        whatHappensNext: 'WH-05 putaway tasks are automatically materialized for accepted units.',
        nextExpectedRole: 'receiving_operator',
        deepLink: `/inbound/receipts/${r.id}`,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }),
    );
  }

  // 3. Inbound orders draft / arrived / expected
  const inConds: string[] = [`io.status IN ('arrived', 'expected', 'draft')`];
  const inParams: unknown[] = [];
  appendScope(inConds, inParams, 'io.warehouse_id', 'io.client_id', scope);
  const inRes = await pool.query<{
    id: string;
    inbound_number: string;
    status: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    expected_arrival_at: Date | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT io.id, io.inbound_number, io.status, io.warehouse_id, w.code AS warehouse_code,
            io.client_id, c.display_name AS client_name, io.expected_arrival_at, io.created_at, io.updated_at
     FROM inbound_orders io
     JOIN warehouses w ON w.id = io.warehouse_id
     JOIN clients c ON c.id = io.client_id
     WHERE ${inConds.join(' AND ')}
     ORDER BY (io.status = 'arrived') DESC, (io.status = 'expected') DESC, io.created_at ASC
     LIMIT 3`,
    inParams,
  );
  for (const io of inRes.rows) {
    const isArrived = io.status === 'arrived';
    const isDraft = io.status === 'draft';
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-04',
        sourceEntityType: 'inbound_order',
        sourceEntityId: io.id,
        category: 'ACTION_REQUIRED',
        priority: isArrived ? 'high' : isDraft ? 'low' : 'medium',
        actionTitle: isArrived
          ? `Start receiving session for ${io.inbound_number}`
          : isDraft
            ? `Release draft inbound ${io.inbound_number} to dock`
            : `Check in expected delivery ${io.inbound_number}`,
        actionDescription: isArrived
          ? `Inbound ${io.inbound_number} (${io.client_name}) has arrived at the dock and awaits receiving.`
          : isDraft
            ? `Draft inbound ${io.inbound_number} (${io.client_name}) needs expected lines and release to dock.`
            : `Inbound ${io.inbound_number} (${io.client_name}) is expected and awaiting dock check-in.`,
        businessReason: 'Inventory cannot enter putaway until the delivery is released, checked in, and received.',
        currentWorkflowState: io.status,
        requiredNextAction: isArrived
          ? 'Start receiving session.'
          : isDraft
            ? 'Add expected product lines and click Release to Dock.'
            : 'Check in delivery upon arrival.',
        responsibleRole: isArrived ? 'receiving_operator' : 'operations_supervisor',
        warehouseId: io.warehouse_id,
        warehouseCode: io.warehouse_code,
        clientId: io.client_id,
        clientName: io.client_name,
        requiredPermissions: isArrived ? WH04_RECEIVE_ROLES : WH04_PLAN_ROLES,
        whatHappensNext: isArrived
          ? 'Receiving counts can be scanned and recorded.'
          : isDraft
            ? 'Inbound becomes expected so dock check-in can occur on arrival.'
            : 'Order moves to arrived so receiving operators can begin counting.',
        nextExpectedRole: 'receiving_operator',
        dueAt: io.expected_arrival_at,
        deepLink: `/inbound/${io.id}`,
        createdAt: io.created_at,
        updatedAt: io.updated_at,
      }),
    );
  }

  // 4. Putaway tasks (exception_hold, assigned, pending)
  const ptConds: string[] = [`pt.status IN ('exception_hold', 'assigned', 'in_progress', 'pending')`];
  const ptParams: unknown[] = [];
  appendScope(ptConds, ptParams, 'pt.warehouse_id', 'pt.client_id', scope);
  const ptRes = await pool.query<{
    id: string;
    task_number: string;
    status: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    assigned_to: string | null;
    assigned_name: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT pt.id, pt.task_number, pt.status, pt.warehouse_id, w.code AS warehouse_code,
            pt.client_id, c.display_name AS client_name, pt.assigned_to, u.full_name AS assigned_name,
            pt.created_at, pt.updated_at
     FROM putaway_tasks pt
     JOIN warehouses w ON w.id = pt.warehouse_id
     JOIN clients c ON c.id = pt.client_id
     LEFT JOIN users u ON u.id = pt.assigned_to
     WHERE ${ptConds.join(' AND ')}
     ORDER BY (pt.status = 'exception_hold') DESC, (pt.assigned_to = $${ptParams.length + 1}) DESC, pt.created_at ASC
     LIMIT 4`,
    [...ptParams, scope.principal.userId],
  );
  for (const pt of ptRes.rows) {
    const isHold = pt.status === 'exception_hold';
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-05',
        sourceEntityType: 'putaway_task',
        sourceEntityId: pt.id,
        category: isHold ? 'BLOCKED' : 'ACTION_REQUIRED',
        priority: isHold ? 'critical' : pt.assigned_to === scope.principal.userId ? 'high' : 'medium',
        actionTitle: isHold
          ? `Resolve putaway hold on ${pt.task_number}`
          : `Execute putaway task ${pt.task_number}`,
        actionDescription: isHold
          ? `Putaway task ${pt.task_number} is on exception_hold and requires supervisor resolution.`
          : `Place received stock for ${pt.client_name} into storage bin.`,
        businessReason: 'Stock is not available for outbound allocation until putaway posts to WH-06 inventory.',
        currentWorkflowState: pt.status,
        requiredNextAction: isHold ? 'Resolve putaway exception.' : 'Claim/start task and confirm bin placement.',
        responsibleRole: isHold ? 'operations_supervisor' : 'receiving_operator',
        responsibleEmployeeId: isHold ? null : pt.assigned_to,
        responsibleEmployeeName: isHold ? null : pt.assigned_name,
        warehouseId: pt.warehouse_id,
        warehouseCode: pt.warehouse_code,
        clientId: pt.client_id,
        clientName: pt.client_name,
        requiredPermissions: isHold ? WH05_MANAGE_ROLES : WH05_EXECUTE_ROLES,
        blockerReason: isHold ? 'Putaway task is held pending exception resolution.' : null,
        whatHappensNext: 'Inventory becomes available in WH-06 for outbound order allocation.',
        nextExpectedRole: 'inventory_controller',
        deepLink: `/putaway/tasks/${pt.id}`,
        createdAt: pt.created_at,
        updatedAt: pt.updated_at,
      }),
    );
  }

  // 4. Billing adjustments pending_approval
  const baConds: string[] = [`ba.status = 'pending_approval'`];
  const baParams: unknown[] = [];
  appendScope(baConds, baParams, 'ba.warehouse_id', 'ba.client_id', scope);
  const baRes = await pool.query<{
    id: string;
    adjustment_type: string;
    amount: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    created_by: string;
    statement_id: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT ba.id, ba.adjustment_type, ba.amount::text, ba.warehouse_id, w.code AS warehouse_code,
            ba.client_id, c.display_name AS client_name, ba.created_by, ba.statement_id,
            ba.created_at, ba.updated_at
     FROM billing_adjustments ba
     JOIN warehouses w ON w.id = ba.warehouse_id
     JOIN clients c ON c.id = ba.client_id
     WHERE ${baConds.join(' AND ')}
     ORDER BY ba.created_at ASC
     LIMIT 3`,
    baParams,
  );
  for (const ba of baRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-13',
        sourceEntityType: 'billing_adjustment',
        sourceEntityId: ba.id,
        category: 'APPROVAL_REQUIRED',
        priority: 'high',
        actionTitle: `Approve ${ba.adjustment_type} adjustment (${ba.client_name})`,
        actionDescription: `Billing ${ba.adjustment_type} adjustment of ${Number(ba.amount).toFixed(2)} awaits independent Finance approval.`,
        businessReason: 'Pending billing adjustments require dual-control approval before applying to client statements.',
        currentWorkflowState: 'pending_approval',
        requiredNextAction: 'Approve or reject billing adjustment.',
        responsibleRole: 'finance_manager',
        initiatingRole: 'warehouse_manager',
        warehouseId: ba.warehouse_id,
        warehouseCode: ba.warehouse_code,
        clientId: ba.client_id,
        clientName: ba.client_name,
        requiredPermissions: WH13_APPROVE_ROLES,
        blockedByUserId: ba.created_by,
        whatHappensNext: 'Approved adjustment is included in statement totals.',
        deepLink: ba.statement_id ? `/billing/statements/${ba.statement_id}` : '/billing',
        createdAt: ba.created_at,
        updatedAt: ba.updated_at,
      }),
    );
  }

  return items;
}

export async function evaluateInventoryAndDamageGuidance(
  pool: DbPool,
  scope: GuidanceEvalScope,
): Promise<OperationalGuidanceItem[]> {
  const items: OperationalGuidanceItem[] = [];

  // 1. Damage incidents pending_approval or reported
  const dmConds: string[] = [`di.status IN ('pending_approval', 'reported', 'inspecting')`];
  const dmParams: unknown[] = [];
  appendScope(dmConds, dmParams, 'di.warehouse_id', 'di.client_id', scope);
  const dmRes = await pool.query<{
    id: string;
    incident_number: string;
    status: string;
    damage_severity: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    reported_by: string;
    inspected_by: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT di.id, di.incident_number, di.status, di.damage_severity, di.warehouse_id, w.code AS warehouse_code,
            di.client_id, c.display_name AS client_name, di.reported_by, di.inspected_by, di.created_at, di.updated_at
     FROM damage_incidents di
     JOIN warehouses w ON w.id = di.warehouse_id
     JOIN clients c ON c.id = di.client_id
     WHERE ${dmConds.join(' AND ')}
     ORDER BY (di.status = 'pending_approval') DESC, di.created_at ASC
     LIMIT 3`,
    dmParams,
  );
  for (const d of dmRes.rows) {
    const isApproval = d.status === 'pending_approval';
    items.push(
      buildItem(scope, {
        sourceModule: 'DAMAGE',
        sourceEntityType: 'damage_incident',
        sourceEntityId: d.id,
        category: isApproval ? 'APPROVAL_REQUIRED' : 'ACTION_REQUIRED',
        priority: d.damage_severity === 'critical' || isApproval ? 'high' : 'medium',
        actionTitle: isApproval
          ? `Approve damage disposition ${d.incident_number}`
          : `Inspect damage incident ${d.incident_number}`,
        actionDescription: isApproval
          ? `Damage incident ${d.incident_number} (${d.damage_severity}) awaits independent disposition approval.`
          : `Damage incident ${d.incident_number} (${d.damage_severity}) for ${d.client_name} needs inspection.`,
        businessReason: 'Quarantined damaged stock remains locked until dispositioned (restock, RTV, or scrap).',
        currentWorkflowState: d.status,
        requiredNextAction: isApproval ? 'Approve or reject disposition.' : 'Inspect damaged goods and submit disposition.',
        responsibleRole: isApproval ? 'warehouse_manager' : 'inventory_controller',
        initiatingRole: isApproval ? 'inventory_controller' : 'receiving_operator',
        warehouseId: d.warehouse_id,
        warehouseCode: d.warehouse_code,
        clientId: d.client_id,
        clientName: d.client_name,
        requiredPermissions: isApproval ? DAMAGE_APPROVE_ROLES : DAMAGE_INSPECT_ROLES,
        blockedByUserId: isApproval ? (d.inspected_by ?? d.reported_by) : null,
        whatHappensNext: isApproval
          ? 'Approved disposition can be executed to update WH-06 stock balances.'
          : 'Incident moves to pending_approval for manager sign-off.',
        deepLink: '/damage',
        createdAt: d.created_at,
        updatedAt: d.updated_at,
      }),
    );
  }

  // 2. Inventory adjustments pending_approval
  const adjConds: string[] = [`ia.status = 'pending_approval'`];
  const adjParams: unknown[] = [];
  appendScope(adjConds, adjParams, 'ia.warehouse_id', 'ia.client_id', scope);
  const adjRes = await pool.query<{
    id: string;
    adjustment_number: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    requested_by: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT ia.id, ia.adjustment_number, ia.warehouse_id, w.code AS warehouse_code,
            ia.client_id, c.display_name AS client_name, ia.requested_by, ia.created_at, ia.updated_at
     FROM inventory_adjustments ia
     JOIN warehouses w ON w.id = ia.warehouse_id
     JOIN clients c ON c.id = ia.client_id
     WHERE ${adjConds.join(' AND ')}
     ORDER BY ia.created_at ASC
     LIMIT 3`,
    adjParams,
  );
  for (const ia of adjRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-06',
        sourceEntityType: 'inventory_adjustment',
        sourceEntityId: ia.id,
        category: 'APPROVAL_REQUIRED',
        priority: 'high',
        actionTitle: `Approve inventory adjustment ${ia.adjustment_number}`,
        actionDescription: `Inventory adjustment ${ia.adjustment_number} for ${ia.client_name} awaits independent approval.`,
        businessReason: 'Stock balance adjustments require dual-control approval before posting to the immutable ledger.',
        currentWorkflowState: 'pending_approval',
        requiredNextAction: 'Approve or reject inventory adjustment.',
        responsibleRole: 'warehouse_manager',
        initiatingRole: 'inventory_controller',
        warehouseId: ia.warehouse_id,
        warehouseCode: ia.warehouse_code,
        clientId: ia.client_id,
        clientName: ia.client_name,
        requiredPermissions: WH06_MANAGE_ROLES,
        blockedByUserId: ia.requested_by,
        whatHappensNext: 'WH-06 posts the ledger entry and updates available inventory.',
        deepLink: '/inventory',
        createdAt: ia.created_at,
        updatedAt: ia.updated_at,
      }),
    );
  }

  // 3. Cycle counts pending_review
  const ccConds: string[] = [`cc.status IN ('pending_review', 'in_progress')`];
  const ccParams: unknown[] = [];
  appendScope(ccConds, ccParams, 'cc.warehouse_id', 'cc.client_id', scope);
  const ccRes = await pool.query<{
    id: string;
    count_number: string;
    status: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT cc.id, cc.count_number, cc.status, cc.warehouse_id, w.code AS warehouse_code,
            cc.client_id, cc.created_at, cc.updated_at
     FROM cycle_count_sessions cc
     JOIN warehouses w ON w.id = cc.warehouse_id
     WHERE ${ccConds.join(' AND ')}
     ORDER BY (cc.status = 'pending_review') DESC, cc.created_at ASC
     LIMIT 3`,
    ccParams,
  );
  for (const cc of ccRes.rows) {
    const isReview = cc.status === 'pending_review';
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-06',
        sourceEntityType: 'cycle_count',
        sourceEntityId: cc.id,
        category: isReview ? 'APPROVAL_REQUIRED' : 'ACTION_REQUIRED',
        priority: isReview ? 'high' : 'medium',
        actionTitle: isReview
          ? `Review cycle count variances on ${cc.count_number}`
          : `Complete cycle count ${cc.count_number}`,
        actionDescription: isReview
          ? `Cycle count ${cc.count_number} is awaiting variance approval.`
          : `Cycle count ${cc.count_number} is in progress.`,
        businessReason: 'Resolving cycle counts keeps bin inventory accurate for order allocation.',
        currentWorkflowState: cc.status,
        requiredNextAction: isReview ? 'Approve or request recount on counted lines.' : 'Submit remaining bin counts.',
        responsibleRole: 'inventory_controller',
        warehouseId: cc.warehouse_id,
        warehouseCode: cc.warehouse_code,
        clientId: cc.client_id,
        requiredPermissions: WH06_MANAGE_ROLES,
        whatHappensNext: 'Approved variances post to WH-06 ledger and close the count session.',
        deepLink: `/inventory/cycle-counts/${cc.id}`,
        createdAt: cc.created_at,
        updatedAt: cc.updated_at,
      }),
    );
  }

  // 4. Billing adjustments pending_approval
  const baConds: string[] = [`ba.status = 'pending_approval'`];
  const baParams: unknown[] = [];
  appendScope(baConds, baParams, 'ba.warehouse_id', 'ba.client_id', scope);
  const baRes = await pool.query<{
    id: string;
    adjustment_type: string;
    amount: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    created_by: string;
    statement_id: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT ba.id, ba.adjustment_type, ba.amount::text, ba.warehouse_id, w.code AS warehouse_code,
            ba.client_id, c.display_name AS client_name, ba.created_by, ba.statement_id,
            ba.created_at, ba.updated_at
     FROM billing_adjustments ba
     JOIN warehouses w ON w.id = ba.warehouse_id
     JOIN clients c ON c.id = ba.client_id
     WHERE ${baConds.join(' AND ')}
     ORDER BY ba.created_at ASC
     LIMIT 3`,
    baParams,
  );
  for (const ba of baRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-13',
        sourceEntityType: 'billing_adjustment',
        sourceEntityId: ba.id,
        category: 'APPROVAL_REQUIRED',
        priority: 'high',
        actionTitle: `Approve ${ba.adjustment_type} adjustment (${ba.client_name})`,
        actionDescription: `Billing ${ba.adjustment_type} adjustment of ${Number(ba.amount).toFixed(2)} awaits independent Finance approval.`,
        businessReason: 'Pending billing adjustments require dual-control approval before applying to client statements.',
        currentWorkflowState: 'pending_approval',
        requiredNextAction: 'Approve or reject billing adjustment.',
        responsibleRole: 'finance_manager',
        initiatingRole: 'warehouse_manager',
        warehouseId: ba.warehouse_id,
        warehouseCode: ba.warehouse_code,
        clientId: ba.client_id,
        clientName: ba.client_name,
        requiredPermissions: WH13_APPROVE_ROLES,
        blockedByUserId: ba.created_by,
        whatHappensNext: 'Approved adjustment is included in statement totals.',
        deepLink: ba.statement_id ? `/billing/statements/${ba.statement_id}` : '/billing',
        createdAt: ba.created_at,
        updatedAt: ba.updated_at,
      }),
    );
  }

  return items;
}

export async function evaluateOutboundGuidance(
  pool: DbPool,
  scope: GuidanceEvalScope,
): Promise<OperationalGuidanceItem[]> {
  const items: OperationalGuidanceItem[] = [];

  // 1. Outbound orders draft / blocked / confirmed / allocated
  const ooConds: string[] = [
    `o.status IN ('draft', 'confirmed', 'allocated', 'partially_allocated', 'backordered')`,
  ];
  const ooParams: unknown[] = [];
  appendScope(ooConds, ooParams, 'o.warehouse_id', 'o.client_id', scope);
  const ooRes = await pool.query<{
    id: string;
    order_number: string;
    status: string;
    promise_status: string | null;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    cutoff_at: Date | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT o.id, o.order_number, o.status, o.promise_status, o.warehouse_id, w.code AS warehouse_code,
            o.client_id, c.display_name AS client_name, o.cutoff_at, o.created_at, o.updated_at
     FROM outbound_orders o
     JOIN warehouses w ON w.id = o.warehouse_id
     JOIN clients c ON c.id = o.client_id
     WHERE ${ooConds.join(' AND ')}
     ORDER BY (o.status = 'backordered') DESC, o.cutoff_at ASC NULLS LAST, o.created_at ASC
     LIMIT 4`,
    ooParams,
  );
  for (const o of ooRes.rows) {
    const isBlocked =
      o.status === 'backordered' ||
      (o.promise_status != null && o.promise_status.startsWith('blocked_'));
    const isAllocated = o.status === 'allocated';
    const isDraft = o.status === 'draft';
    const isOverdue = o.cutoff_at ? new Date(o.cutoff_at).getTime() < Date.now() : false;
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-08',
        sourceEntityType: 'outbound_order',
        sourceEntityId: o.id,
        category: isBlocked ? 'BLOCKED' : isOverdue ? 'OVERDUE' : 'ACTION_REQUIRED',
        priority: isBlocked || isOverdue ? 'high' : isDraft ? 'low' : 'medium',
        actionTitle: isBlocked
          ? `Unblock order ${o.order_number} (${o.promise_status ?? o.status})`
          : isAllocated
            ? `Release allocated order ${o.order_number} to picking`
            : isDraft
              ? `Confirm draft outbound order ${o.order_number}`
              : `Allocate inventory for order ${o.order_number}`,
        actionDescription: isBlocked
          ? `Order ${o.order_number} for ${o.client_name} is blocked (${o.promise_status ?? o.status}).`
          : isAllocated
            ? `Order ${o.order_number} is allocated and ready to release to WH-09 Picking.`
            : isDraft
              ? `Draft order ${o.order_number} for ${o.client_name} needs confirmation before allocation.`
              : `Confirmed order ${o.order_number} needs FIFO/FEFO stock allocation.`,
        businessReason: 'Orders must be confirmed, allocated, and released before pickers can fulfill them.',
        currentWorkflowState: o.status,
        requiredNextAction: isBlocked
          ? 'Replenish stock or resolve shelf-life/hold blocker.'
          : isAllocated
            ? 'Release order to picking.'
            : isDraft
              ? 'Add order lines and confirm order.'
              : 'Run allocation for order.',
        responsibleRole: isAllocated ? 'operations_supervisor' : 'warehouse_manager',
        warehouseId: o.warehouse_id,
        warehouseCode: o.warehouse_code,
        clientId: o.client_id,
        clientName: o.client_name,
        requiredPermissions: isAllocated ? WH08_APPROVE_ROLES : WH08_MANAGE_ROLES,
        blockerReason: isBlocked ? `Order is ${o.promise_status ?? o.status}.` : null,
        whatHappensNext: isAllocated
          ? 'WH-09 pick task is materialized for picking operators.'
          : 'Stock is reserved and order becomes ready for release to picking.',
        nextExpectedRole: isAllocated ? 'picking_operator' : 'operations_supervisor',
        dueAt: o.cutoff_at,
        deepLink: `/orders/${o.id}`,
        createdAt: o.created_at,
        updatedAt: o.updated_at,
      }),
    );
  }

  // 2. Pick tasks (exception_hold, assigned, pending)
  const pkConds: string[] = [`pk.status IN ('exception_hold', 'assigned', 'in_progress', 'pending')`];
  const pkParams: unknown[] = [];
  appendScope(pkConds, pkParams, 'pk.warehouse_id', 'pk.client_id', scope);
  const pkRes = await pool.query<{
    id: string;
    task_number: string;
    status: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    assigned_to: string | null;
    assigned_name: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT pk.id, pk.task_number, pk.status, pk.warehouse_id, w.code AS warehouse_code,
            pk.client_id, c.display_name AS client_name, pk.assigned_to, u.full_name AS assigned_name,
            pk.created_at, pk.updated_at
     FROM pick_tasks pk
     JOIN warehouses w ON w.id = pk.warehouse_id
     JOIN clients c ON c.id = pk.client_id
     LEFT JOIN users u ON u.id = pk.assigned_to
     WHERE ${pkConds.join(' AND ')}
     ORDER BY (pk.status = 'exception_hold') DESC, (pk.assigned_to = $${pkParams.length + 1}) DESC, pk.created_at ASC
     LIMIT 4`,
    [...pkParams, scope.principal.userId],
  );
  for (const pk of pkRes.rows) {
    const isHold = pk.status === 'exception_hold';
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-09',
        sourceEntityType: 'pick_task',
        sourceEntityId: pk.id,
        category: isHold ? 'BLOCKED' : 'ACTION_REQUIRED',
        priority: isHold ? 'critical' : pk.assigned_to === scope.principal.userId ? 'high' : 'medium',
        actionTitle: isHold ? `Resolve pick exception on ${pk.task_number}` : `Execute pick task ${pk.task_number}`,
        actionDescription: isHold
          ? `Pick task ${pk.task_number} is on exception_hold and blocked from packing.`
          : `Pick items for ${pk.client_name} (${pk.status}).`,
        businessReason: 'Completed picks automatically trigger WH-10 packing tasks.',
        currentWorkflowState: pk.status,
        requiredNextAction: isHold ? 'Resolve pick exception.' : 'Claim/start task and confirm picked quantities.',
        responsibleRole: isHold ? 'operations_supervisor' : 'picking_operator',
        responsibleEmployeeId: isHold ? null : pk.assigned_to,
        responsibleEmployeeName: isHold ? null : pk.assigned_name,
        warehouseId: pk.warehouse_id,
        warehouseCode: pk.warehouse_code,
        clientId: pk.client_id,
        clientName: pk.client_name,
        requiredPermissions: isHold ? WH09_MANAGE_ROLES : WH09_EXECUTE_ROLES,
        blockerReason: isHold ? 'Pick exception requires supervisor resolution.' : null,
        whatHappensNext: 'WH-10 pack task is materialized once picking completes.',
        nextExpectedRole: 'picking_operator',
        deepLink: `/picking/tasks/${pk.id}`,
        createdAt: pk.created_at,
        updatedAt: pk.updated_at,
      }),
    );
  }

  // 3. Pack tasks
  const paConds: string[] = [`pa.status IN ('exception_hold', 'assigned', 'in_progress', 'pending')`];
  const paParams: unknown[] = [];
  appendScope(paConds, paParams, 'pa.warehouse_id', 'pa.client_id', scope);
  const paRes = await pool.query<{
    id: string;
    task_number: string;
    status: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    assigned_to: string | null;
    assigned_name: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT pa.id, pa.task_number, pa.status, pa.warehouse_id, w.code AS warehouse_code,
            pa.client_id, c.display_name AS client_name, pa.assigned_to, u.full_name AS assigned_name,
            pa.created_at, pa.updated_at
     FROM pack_tasks pa
     JOIN warehouses w ON w.id = pa.warehouse_id
     JOIN clients c ON c.id = pa.client_id
     LEFT JOIN users u ON u.id = pa.assigned_to
     WHERE ${paConds.join(' AND ')}
     ORDER BY (pa.status = 'exception_hold') DESC, (pa.assigned_to = $${paParams.length + 1}) DESC, pa.created_at ASC
     LIMIT 3`,
    [...paParams, scope.principal.userId],
  );
  for (const pa of paRes.rows) {
    const isHold = pa.status === 'exception_hold';
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-10',
        sourceEntityType: 'pack_task',
        sourceEntityId: pa.id,
        category: isHold ? 'BLOCKED' : 'ACTION_REQUIRED',
        priority: isHold ? 'critical' : pa.assigned_to === scope.principal.userId ? 'high' : 'medium',
        actionTitle: isHold ? `Resolve pack hold on ${pa.task_number}` : `Pack & seal cartons for ${pa.task_number}`,
        actionDescription: isHold
          ? `Pack task ${pa.task_number} is on exception_hold.`
          : `Pack picked items for ${pa.client_name} and seal LPN cartons.`,
        businessReason: 'Sealed cartons are required before WH-11 shipment dispatch.',
        currentWorkflowState: pa.status,
        requiredNextAction: isHold ? 'Resolve pack exception.' : 'Pack items, seal packages, and complete pack task.',
        responsibleRole: isHold ? 'operations_supervisor' : 'picking_operator',
        responsibleEmployeeId: isHold ? null : pa.assigned_to,
        responsibleEmployeeName: isHold ? null : pa.assigned_name,
        warehouseId: pa.warehouse_id,
        warehouseCode: pa.warehouse_code,
        clientId: pa.client_id,
        clientName: pa.client_name,
        requiredPermissions: isHold ? WH10_MANAGE_ROLES : WH10_EXECUTE_ROLES,
        blockerReason: isHold ? 'Pack exception requires supervisor resolution.' : null,
        whatHappensNext: 'Order is ready for WH-11 shipment staging and carrier booking.',
        deepLink: `/packing/tasks/${pa.id}`,
        createdAt: pa.created_at,
        updatedAt: pa.updated_at,
      }),
    );
  }

  // 4. Shipments staged / loading / exception_hold
  const shConds: string[] = [`s.status IN ('exception_hold', 'loading', 'staged')`];
  const shParams: unknown[] = [];
  appendScope(shConds, shParams, 's.warehouse_id', 's.client_id', scope);
  const shRes = await pool.query<{
    id: string;
    shipment_number: string;
    status: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT s.id, s.shipment_number, s.status, s.warehouse_id, w.code AS warehouse_code,
            s.client_id, c.display_name AS client_name, s.created_at, s.updated_at
     FROM shipments s
     JOIN warehouses w ON w.id = s.warehouse_id
     JOIN clients c ON c.id = s.client_id
     WHERE ${shConds.join(' AND ')}
     ORDER BY (s.status = 'exception_hold') DESC, s.created_at ASC
     LIMIT 3`,
    shParams,
  );
  for (const s of shRes.rows) {
    const isHold = s.status === 'exception_hold';
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-11',
        sourceEntityType: 'shipment',
        sourceEntityId: s.id,
        category: isHold ? 'BLOCKED' : 'ACTION_REQUIRED',
        priority: isHold ? 'critical' : 'medium',
        actionTitle: isHold ? `Resolve dispatch hold on ${s.shipment_number}` : `Load & dispatch shipment ${s.shipment_number}`,
        actionDescription: isHold
          ? `Shipment ${s.shipment_number} is on exception_hold.`
          : `Shipment ${s.shipment_number} for ${s.client_name} is ${s.status} and awaiting dispatch.`,
        businessReason: 'Completing dispatch ships the order and records outbound carrier tracking.',
        currentWorkflowState: s.status,
        requiredNextAction: isHold ? 'Resolve dispatch exception.' : 'Verify LPNs and confirm dispatch.',
        responsibleRole: isHold ? 'operations_supervisor' : 'picking_operator',
        warehouseId: s.warehouse_id,
        warehouseCode: s.warehouse_code,
        clientId: s.client_id,
        clientName: s.client_name,
        requiredPermissions: isHold ? WH11_MANAGE_ROLES : WH11_EXECUTE_ROLES,
        blockerReason: isHold ? 'Dispatch exception requires resolution.' : null,
        whatHappensNext: 'Shipment is marked dispatched and tracking syncs to the Client Portal.',
        deepLink: `/dispatch/shipments/${s.id}`,
        createdAt: s.created_at,
        updatedAt: s.updated_at,
      }),
    );
  }

  // 4. Billing adjustments pending_approval
  const baConds: string[] = [`ba.status = 'pending_approval'`];
  const baParams: unknown[] = [];
  appendScope(baConds, baParams, 'ba.warehouse_id', 'ba.client_id', scope);
  const baRes = await pool.query<{
    id: string;
    adjustment_type: string;
    amount: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    created_by: string;
    statement_id: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT ba.id, ba.adjustment_type, ba.amount::text, ba.warehouse_id, w.code AS warehouse_code,
            ba.client_id, c.display_name AS client_name, ba.created_by, ba.statement_id,
            ba.created_at, ba.updated_at
     FROM billing_adjustments ba
     JOIN warehouses w ON w.id = ba.warehouse_id
     JOIN clients c ON c.id = ba.client_id
     WHERE ${baConds.join(' AND ')}
     ORDER BY ba.created_at ASC
     LIMIT 3`,
    baParams,
  );
  for (const ba of baRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-13',
        sourceEntityType: 'billing_adjustment',
        sourceEntityId: ba.id,
        category: 'APPROVAL_REQUIRED',
        priority: 'high',
        actionTitle: `Approve ${ba.adjustment_type} adjustment (${ba.client_name})`,
        actionDescription: `Billing ${ba.adjustment_type} adjustment of ${Number(ba.amount).toFixed(2)} awaits independent Finance approval.`,
        businessReason: 'Pending billing adjustments require dual-control approval before applying to client statements.',
        currentWorkflowState: 'pending_approval',
        requiredNextAction: 'Approve or reject billing adjustment.',
        responsibleRole: 'finance_manager',
        initiatingRole: 'warehouse_manager',
        warehouseId: ba.warehouse_id,
        warehouseCode: ba.warehouse_code,
        clientId: ba.client_id,
        clientName: ba.client_name,
        requiredPermissions: WH13_APPROVE_ROLES,
        blockedByUserId: ba.created_by,
        whatHappensNext: 'Approved adjustment is included in statement totals.',
        deepLink: ba.statement_id ? `/billing/statements/${ba.statement_id}` : '/billing',
        createdAt: ba.created_at,
        updatedAt: ba.updated_at,
      }),
    );
  }

  return items;
}

export async function evaluateReturnsAndIntegrationsGuidance(
  pool: DbPool,
  scope: GuidanceEvalScope,
): Promise<OperationalGuidanceItem[]> {
  const items: OperationalGuidanceItem[] = [];

  // 1. RMAs awaiting inspection/disposition
  const rmaConds: string[] = [`r.status IN ('inspecting', 'received')`];
  const rmaParams: unknown[] = [];
  appendScope(rmaConds, rmaParams, 'r.warehouse_id', 'r.client_id', scope);
  const rmaRes = await pool.query<{
    id: string;
    rma_number: string;
    status: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT r.id, r.rma_number, r.status, r.warehouse_id, w.code AS warehouse_code,
            r.client_id, c.display_name AS client_name, r.created_at, r.updated_at
     FROM rma_requests r
     JOIN warehouses w ON w.id = r.warehouse_id
     JOIN clients c ON c.id = r.client_id
     WHERE ${rmaConds.join(' AND ')}
     ORDER BY r.created_at ASC
     LIMIT 3`,
    rmaParams,
  );
  for (const r of rmaRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-12',
        sourceEntityType: 'rma',
        sourceEntityId: r.id,
        category: 'ACTION_REQUIRED',
        priority: 'medium',
        actionTitle: `Inspect & disposition RMA ${r.rma_number}`,
        actionDescription: `Returned goods for ${r.rma_number} (${r.client_name}) are awaiting inspection/disposition.`,
        businessReason: 'Returned stock stays quarantined until dispositioned (restock, RTV, or scrap).',
        currentWorkflowState: r.status,
        requiredNextAction: 'Inspect items and approve disposition.',
        responsibleRole: 'inventory_controller',
        warehouseId: r.warehouse_id,
        warehouseCode: r.warehouse_code,
        clientId: r.client_id,
        clientName: r.client_name,
        requiredPermissions: WH12_MANAGE_ROLES,
        whatHappensNext: 'WH-06 stock balances update according to the approved disposition.',
        deepLink: `/returns/rmas/${r.id}`,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }),
    );
  }

  // 2. WH-15 Dead-letter integration outbox
  if (scope.principal.roles.some((r) => WH15_MANAGE_ROLES.includes(r))) {
    const dlqConds: string[] = [`o.status = 'dead_letter'`];
    const dlqParams: unknown[] = [];
    appendScope(dlqConds, dlqParams, 'o.warehouse_id', 'o.client_id', scope);
    const dlqRes = await pool.query<{
      id: string;
      event_type: string;
      warehouse_id: string | null;
      client_id: string | null;
      created_at: Date;
    }>(
      `SELECT o.id, o.event_type, o.warehouse_id, o.client_id, o.created_at
       FROM integration_outbound_outbox o
       WHERE ${dlqConds.join(' AND ')}
       ORDER BY o.created_at DESC
       LIMIT 2`,
      dlqParams,
    );
    for (const d of dlqRes.rows) {
      items.push(
        buildItem(scope, {
          sourceModule: 'WH-15',
          sourceEntityType: 'integration_outbox',
          sourceEntityId: d.id,
          category: 'BLOCKED',
          priority: 'high',
          actionTitle: `Replay dead-letter webhook (${d.event_type})`,
          actionDescription: `Outbound webhook ${d.event_type} failed all retries and moved to dead_letter.`,
          businessReason: 'External ERP/e-commerce systems missed this operational event notification.',
          currentWorkflowState: 'dead_letter',
          requiredNextAction: 'Inspect connector endpoint health and replay dead-letter event.',
          responsibleRole: 'warehouse_admin',
          warehouseId: d.warehouse_id,
          clientId: d.client_id,
          requiredPermissions: WH15_MANAGE_ROLES,
          blockerReason: 'Webhook delivery exhausted retry budget.',
          whatHappensNext: 'Event is re-queued for delivery via wh15.outbox_dispatch.',
          deepLink: '/integrations',
          createdAt: d.created_at,
          updatedAt: d.created_at,
        }),
      );
    }
  }

  // 4. Billing adjustments pending_approval
  const baConds: string[] = [`ba.status = 'pending_approval'`];
  const baParams: unknown[] = [];
  appendScope(baConds, baParams, 'ba.warehouse_id', 'ba.client_id', scope);
  const baRes = await pool.query<{
    id: string;
    adjustment_type: string;
    amount: string;
    warehouse_id: string;
    warehouse_code: string;
    client_id: string;
    client_name: string;
    created_by: string;
    statement_id: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT ba.id, ba.adjustment_type, ba.amount::text, ba.warehouse_id, w.code AS warehouse_code,
            ba.client_id, c.display_name AS client_name, ba.created_by, ba.statement_id,
            ba.created_at, ba.updated_at
     FROM billing_adjustments ba
     JOIN warehouses w ON w.id = ba.warehouse_id
     JOIN clients c ON c.id = ba.client_id
     WHERE ${baConds.join(' AND ')}
     ORDER BY ba.created_at ASC
     LIMIT 3`,
    baParams,
  );
  for (const ba of baRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-13',
        sourceEntityType: 'billing_adjustment',
        sourceEntityId: ba.id,
        category: 'APPROVAL_REQUIRED',
        priority: 'high',
        actionTitle: `Approve ${ba.adjustment_type} adjustment (${ba.client_name})`,
        actionDescription: `Billing ${ba.adjustment_type} adjustment of ${Number(ba.amount).toFixed(2)} awaits independent Finance approval.`,
        businessReason: 'Pending billing adjustments require dual-control approval before applying to client statements.',
        currentWorkflowState: 'pending_approval',
        requiredNextAction: 'Approve or reject billing adjustment.',
        responsibleRole: 'finance_manager',
        initiatingRole: 'warehouse_manager',
        warehouseId: ba.warehouse_id,
        warehouseCode: ba.warehouse_code,
        clientId: ba.client_id,
        clientName: ba.client_name,
        requiredPermissions: WH13_APPROVE_ROLES,
        blockedByUserId: ba.created_by,
        whatHappensNext: 'Approved adjustment is included in statement totals.',
        deepLink: ba.statement_id ? `/billing/statements/${ba.statement_id}` : '/billing',
        createdAt: ba.created_at,
        updatedAt: ba.updated_at,
      }),
    );
  }

  return items;
}

export async function evaluateOperationalIntelligenceGuidance(
  pool: DbPool,
  scope: GuidanceEvalScope,
): Promise<OperationalGuidanceItem[]> {
  const items: OperationalGuidanceItem[] = [];

  // 1. Environmental / Cold-Chain Violations (warehouse-level risk)
  if (!scope.clientId && scope.clientIds === null) {
    const envConds: string[] = [`ev.status IN ('open', 'acknowledged', 'investigating')`];
    const envParams: unknown[] = [];
    appendScope(envConds, envParams, 'ev.warehouse_id', null, scope);
    const envRes = await pool
      .query<{
        id: string;
        warehouse_id: string;
        warehouse_code: string;
        violation_type: string;
        measured_value: string;
        affected_sku_count: number;
        status: string;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT ev.id, ev.warehouse_id, w.code AS warehouse_code, ev.violation_type,
                ev.measured_value::text, ev.affected_sku_count, ev.status, ev.created_at, ev.updated_at
         FROM environmental_violations ev
         JOIN warehouses w ON w.id = ev.warehouse_id
         WHERE ${envConds.join(' AND ')}
         ORDER BY ev.affected_sku_count DESC, ev.created_at ASC
         LIMIT 3`,
        envParams,
      )
      .catch(() => ({ rows: [] }));

    for (const ev of envRes.rows) {
      items.push(
        buildItem(scope, {
          sourceModule: 'ENV',
          sourceEntityType: 'environmental_violation',
          sourceEntityId: ev.id,
          category: 'BLOCKED',
          priority: 'critical',
          actionTitle: `Resolve ${ev.violation_type.replace(/_/g, ' ')} alert (${ev.warehouse_code})`,
          actionDescription: `Measured ${ev.measured_value} affecting ${ev.affected_sku_count} SKU(s). Quarantine or inspect exposed stock.`,
          businessReason: 'Unresolved environmental excursions risk spoilage and compliance failure.',
          currentWorkflowState: ev.status,
          requiredNextAction: 'Inspect affected zone, quarantine compromised lots if needed, and resolve the violation.',
          responsibleRole: 'warehouse_manager',
          warehouseId: ev.warehouse_id,
          warehouseCode: ev.warehouse_code,
          requiredPermissions: WH06_MANAGE_ROLES,
          blockerReason: `Active environmental excursion (${ev.violation_type.replace(/_/g, ' ')}: ${ev.measured_value}).`,
          whatHappensNext: 'Zone returns to compliant status and unaffected inventory remains shippable.',
          intelligenceReason: `Cold-chain / environmental risk impacting ${ev.affected_sku_count} SKU(s).`,
          impactScore: 95 + Math.min(20, ev.affected_sku_count * 3),
          deepLink: '/capacity',
          createdAt: ev.created_at,
          updatedAt: ev.updated_at,
        }),
      );
    }

    // 2. Unreviewed Failed Equipment Inspections
    const eqConds: string[] = [`ei.result = 'fail'`, `ei.supervisor_reviewed_by IS NULL`];
    const eqParams: unknown[] = [];
    appendScope(eqConds, eqParams, 'ei.warehouse_id', null, scope);
    const eqRes = await pool
      .query<{
        id: string;
        warehouse_id: string;
        warehouse_code: string;
        equipment_code: string;
        inspection_type: string;
        defects_reported: string | null;
        created_at: Date;
      }>(
        `SELECT ei.id, ei.warehouse_id, w.code AS warehouse_code, e.equipment_code,
                ei.inspection_type, ei.defects_reported, ei.created_at
         FROM equipment_inspections ei
         JOIN equipment e ON e.id = ei.equipment_id
         JOIN warehouses w ON w.id = ei.warehouse_id
         WHERE ${eqConds.join(' AND ')}
         ORDER BY ei.created_at ASC
         LIMIT 3`,
        eqParams,
      )
      .catch(() => ({ rows: [] }));

    for (const eq of eqRes.rows) {
      items.push(
        buildItem(scope, {
          sourceModule: 'EQUIP',
          sourceEntityType: 'equipment_inspection',
          sourceEntityId: eq.id,
          category: 'APPROVAL_REQUIRED',
          priority: 'high',
          actionTitle: `Review failed ${eq.inspection_type.replace(/_/g, ' ')} check: ${eq.equipment_code}`,
          actionDescription: eq.defects_reported
            ? `Defects reported on ${eq.equipment_code}: ${eq.defects_reported}`
            : `Equipment ${eq.equipment_code} failed safety inspection and awaits supervisor review.`,
          businessReason: 'Failed MHE/equipment cannot safely operate on the floor until reviewed or locked out.',
          currentWorkflowState: 'failed_unreviewed',
          requiredNextAction: 'Review inspection defects and tag equipment for maintenance if required.',
          responsibleRole: 'operations_supervisor',
          warehouseId: eq.warehouse_id,
          warehouseCode: eq.warehouse_code,
          requiredPermissions: WH05_MANAGE_ROLES,
          whatHappensNext: 'Equipment is cleared for floor use or moved to maintenance.',
          intelligenceReason: 'Safety & floor-capacity risk from unreviewed failed MHE inspection.',
          impactScore: 78,
          deepLink: '/equipment',
          createdAt: eq.created_at,
          updatedAt: eq.created_at,
        }),
      );
    }

    // 3. Workforce Coverage Gap (active pick tasks with 0 clocked-in workers)
    const covConds: string[] = [`pt.status IN ('pending', 'assigned', 'in_progress')`];
    const covParams: unknown[] = [];
    appendScope(covConds, covParams, 'pt.warehouse_id', null, scope);
    const covRes = await pool
      .query<{
        warehouse_id: string;
        warehouse_code: string;
        open_picks: string;
        clocked_in_workers: string;
      }>(
        `SELECT pt.warehouse_id, w.code AS warehouse_code,
                COUNT(DISTINCT pt.id)::text AS open_picks,
                (SELECT COUNT(*)::text FROM attendance_records ar
                 WHERE ar.warehouse_id = pt.warehouse_id
                   AND ar.status = 'clocked_in'
                   AND ar.clock_out_at IS NULL) AS clocked_in_workers
         FROM pick_tasks pt
         JOIN warehouses w ON w.id = pt.warehouse_id
         WHERE ${covConds.join(' AND ')}
         GROUP BY pt.warehouse_id, w.code
         HAVING (SELECT COUNT(*) FROM attendance_records ar
                 WHERE ar.warehouse_id = pt.warehouse_id
                   AND ar.status = 'clocked_in'
                   AND ar.clock_out_at IS NULL) = 0
         LIMIT 2`,
        covParams,
      )
      .catch(() => ({ rows: [] }));

    for (const cov of covRes.rows) {
      const openPicks = Number(cov.open_picks);
      if (openPicks <= 0) continue;
      items.push(
        buildItem(scope, {
          sourceModule: 'LABOUR',
          sourceEntityType: 'workforce_coverage',
          sourceEntityId: cov.warehouse_id,
          category: 'ACTION_REQUIRED',
          priority: openPicks >= 5 ? 'critical' : 'high',
          actionTitle: `Staffing gap in ${cov.warehouse_code}: ${openPicks} open pick(s), 0 clocked-in`,
          actionDescription: `${openPicks} pick task(s) are waiting in ${cov.warehouse_code} with no operators clocked into the active shift.`,
          businessReason: 'Unstaffed pick queues directly delay outbound dispatch cutoffs.',
          currentWorkflowState: 'unstaffed_queue',
          requiredNextAction: 'Clock in available operators or reassign shift coverage in Labour & Shifts.',
          responsibleRole: 'operations_supervisor',
          warehouseId: cov.warehouse_id,
          warehouseCode: cov.warehouse_code,
          requiredPermissions: WH09_MANAGE_ROLES,
          whatHappensNext: 'Clocked-in operators can immediately claim and execute the pick queue.',
          intelligenceReason: `Workforce bottleneck: ${openPicks} active pick(s) have 0 clocked-in operators.`,
          impactScore: 82 + Math.min(18, openPicks * 2),
          deepLink: '/labour',
        }),
      );
    }
  }

  // 4. Intelligent Replenishment Recommendations blocking pick faces
  const repConds: string[] = [`rr.status IN ('suggested', 'approved')`];
  const repParams: unknown[] = [];
  appendScope(repConds, repParams, 'rr.warehouse_id', 'rr.client_id', scope);
  const repRes = await pool
    .query<{
      id: string;
      recommendation_number: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      client_name: string;
      sku: string;
      outstanding_demand_qty_base: string;
      status: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT rr.id, rr.recommendation_number, rr.warehouse_id, w.code AS warehouse_code,
              rr.client_id, c.display_name AS client_name, p.sku,
              rr.outstanding_demand_qty_base::text, rr.status, rr.created_at, rr.updated_at
       FROM replenishment_recommendations rr
       JOIN warehouses w ON w.id = rr.warehouse_id
       JOIN clients c ON c.id = rr.client_id
       JOIN products p ON p.id = rr.product_id
       WHERE ${repConds.join(' AND ')}
       ORDER BY rr.outstanding_demand_qty_base DESC, rr.created_at ASC
       LIMIT 3`,
      repParams,
    )
    .catch(() => ({ rows: [] }));

  for (const rr of repRes.rows) {
    const demand = Number(rr.outstanding_demand_qty_base);
    items.push(
      buildItem(scope, {
        sourceModule: 'REPLENISH',
        sourceEntityType: 'replenishment_recommendation',
        sourceEntityId: rr.id,
        category: 'ACTION_REQUIRED',
        priority: demand > 0 ? 'high' : 'medium',
        actionTitle: `Replenish pick face for ${rr.sku} (${rr.recommendation_number})`,
        actionDescription:
          demand > 0
            ? `Pick face for ${rr.sku} (${rr.client_name}) has ${demand} base unit(s) of outstanding outbound demand.`
            : `Suggested forward-pick replenishment for ${rr.sku} (${rr.client_name}).`,
        businessReason: 'Replenishing forward pick locations prevents pickers from stalling on empty pick faces.',
        currentWorkflowState: rr.status,
        requiredNextAction: rr.status === 'suggested' ? 'Approve and execute replenishment move.' : 'Execute replenishment transfer to pick face.',
        responsibleRole: rr.status === 'suggested' ? 'inventory_controller' : 'receiving_operator',
        warehouseId: rr.warehouse_id,
        warehouseCode: rr.warehouse_code,
        clientId: rr.client_id,
        clientName: rr.client_name,
        requiredPermissions: rr.status === 'suggested' ? WH06_MANAGE_ROLES : WH05_EXECUTE_ROLES,
        whatHappensNext: 'Forward pick bin is stocked so outbound picking can proceed without interruption.',
        intelligenceReason: demand > 0 ? `Demand-driven replenishment (${demand} units needed for outbound).` : null,
        impactScore: demand > 0 ? 80 : 55,
        deepLink: '/replenishment',
        createdAt: rr.created_at,
        updatedAt: rr.updated_at,
      }),
    );
  }

  // 5. Cross-Dock Opportunities (fast-track inbound directly to outbound)
  const cdConds: string[] = [
    `cd.status IN ('proposed_match', 'approved')`,
    `cd.eligibility_status IN ('eligible', 'partially_eligible')`,
  ];
  const cdParams: unknown[] = [];
  appendScope(cdConds, cdParams, 'cd.warehouse_id', 'cd.client_id', scope);
  const cdRes = await pool
    .query<{
      id: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      client_name: string;
      status: string;
      eligibility_status: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT cd.id, cd.warehouse_id, w.code AS warehouse_code, cd.client_id,
              c.display_name AS client_name, cd.status, cd.eligibility_status,
              cd.created_at, cd.updated_at
       FROM cross_dock_plans cd
       JOIN warehouses w ON w.id = cd.warehouse_id
       JOIN clients c ON c.id = cd.client_id
       WHERE ${cdConds.join(' AND ')}
       ORDER BY cd.created_at ASC
       LIMIT 3`,
      cdParams,
    )
    .catch(() => ({ rows: [] }));

  for (const cd of cdRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'CROSSDOCK',
        sourceEntityType: 'cross_dock_plan',
        sourceEntityId: cd.id,
        category: 'ACTION_REQUIRED',
        priority: 'high',
        actionTitle: `Execute cross-dock match (${cd.client_name} · ${cd.warehouse_code})`,
        actionDescription: `Incoming stock matches open outbound demand (${cd.eligibility_status.replace(/_/g, ' ')}). Bypass reserve putaway.`,
        businessReason: 'Cross-docking eliminates double handling and accelerates outbound order fulfillment.',
        currentWorkflowState: cd.status,
        requiredNextAction: cd.status === 'proposed_match' ? 'Approve and stage cross-dock transfer.' : 'Stage received stock directly to outbound dispatch.',
        responsibleRole: 'operations_supervisor',
        warehouseId: cd.warehouse_id,
        warehouseCode: cd.warehouse_code,
        clientId: cd.client_id,
        clientName: cd.client_name,
        requiredPermissions: WH05_MANAGE_ROLES,
        whatHappensNext: 'Stock moves straight to staging/dispatch without reserve bin putaway.',
        intelligenceReason: 'Cross-dock shortcut detected: unblocks outbound faster than standard putaway.',
        impactScore: 76,
        deepLink: '/cross-dock',
        createdAt: cd.created_at,
        updatedAt: cd.updated_at,
      }),
    );
  }

  // 6. Cross-Module Root-Cause Correlation: Outbound Orders waiting on SKUs in active Putaway
  const corrConds: string[] = [
    `oo.status IN ('draft', 'pending_allocation', 'deferred')`,
    `pt.status IN ('pending', 'assigned', 'in_progress')`,
  ];
  const corrParams: unknown[] = [];
  appendScope(corrConds, corrParams, 'oo.warehouse_id', 'oo.client_id', scope);
  const corrRes = await pool
    .query<{
      order_id: string;
      order_number: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      client_name: string;
      sku: string;
      putaway_task_id: string;
      putaway_task_number: string;
      created_at: Date;
    }>(
      `SELECT DISTINCT ON (pt.id)
              oo.id AS order_id, oo.order_number, oo.warehouse_id, w.code AS warehouse_code,
              oo.client_id, c.display_name AS client_name, p.sku,
              pt.id AS putaway_task_id, pt.task_number AS putaway_task_number, pt.created_at
       FROM outbound_orders oo
       JOIN outbound_order_lines ool ON ool.order_id = oo.id
       JOIN putaway_tasks pt ON pt.warehouse_id = oo.warehouse_id AND pt.client_id = oo.client_id AND pt.product_id = ool.product_id
       JOIN warehouses w ON w.id = oo.warehouse_id
       JOIN clients c ON c.id = oo.client_id
       JOIN products p ON p.id = ool.product_id
       WHERE ${corrConds.join(' AND ')}
       ORDER BY pt.id, oo.created_at ASC
       LIMIT 3`,
      corrParams,
    )
    .catch(() => ({ rows: [] }));

  for (const corr of corrRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'WH-05',
        sourceEntityType: 'putaway_outbound_correlation',
        sourceEntityId: `${corr.putaway_task_id}:${corr.order_id}`,
        category: 'ACTION_REQUIRED',
        priority: 'critical',
        actionTitle: `Complete putaway ${corr.putaway_task_number} to unblock ${corr.order_number}`,
        actionDescription: `Outbound order ${corr.order_number} needs SKU ${corr.sku}, which is currently sitting in open putaway ${corr.putaway_task_number}.`,
        businessReason: 'Stock in staging/putaway cannot be allocated to outbound orders until placed into storable bins.',
        currentWorkflowState: 'putaway_blocking_outbound',
        requiredNextAction: `Complete putaway ${corr.putaway_task_number} into an active pick/reserve bin, then allocate ${corr.order_number}.`,
        responsibleRole: 'receiving_operator',
        warehouseId: corr.warehouse_id,
        warehouseCode: corr.warehouse_code,
        clientId: corr.client_id,
        clientName: corr.client_name,
        requiredPermissions: WH05_EXECUTE_ROLES,
        whatHappensNext: `Inventory for ${corr.sku} becomes allocatable for outbound order ${corr.order_number}.`,
        nextExpectedRole: 'warehouse_manager',
        intelligenceReason: `Cross-module root cause: completing ${corr.putaway_task_number} directly unblocks ${corr.order_number}.`,
        impactScore: 92,
        deepLink: '/putaway',
        createdAt: corr.created_at,
        updatedAt: corr.created_at,
      }),
    );
  }

  // 7. Pick Waves approaching cutoff
  if (!scope.clientId && scope.clientIds === null) {
    const waveConds: string[] = [`pw.status IN ('draft', 'released')`];
    const waveParams: unknown[] = [];
    appendScope(waveConds, waveParams, 'pw.warehouse_id', null, scope);
    const waveRes = await pool
      .query<{
        id: string;
        wave_number: string;
        warehouse_id: string;
        warehouse_code: string;
        status: string;
        cutoff_at: Date | null;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT pw.id, pw.wave_number, pw.warehouse_id, w.code AS warehouse_code,
                pw.status, pw.cutoff_at, pw.created_at, pw.updated_at
         FROM pick_waves pw
         JOIN warehouses w ON w.id = pw.warehouse_id
         WHERE ${waveConds.join(' AND ')}
         ORDER BY pw.cutoff_at ASC NULLS LAST, pw.created_at ASC
         LIMIT 3`,
        waveParams,
      )
      .catch(() => ({ rows: [] }));

    for (const pw of waveRes.rows) {
      const isOverdue = pw.cutoff_at ? new Date(pw.cutoff_at).getTime() < Date.now() : false;
      items.push(
        buildItem(scope, {
          sourceModule: 'WAVE',
          sourceEntityType: 'pick_wave',
          sourceEntityId: pw.id,
          category: isOverdue ? 'OVERDUE' : 'ACTION_REQUIRED',
          priority: isOverdue ? 'critical' : 'high',
          actionTitle: `${pw.status === 'draft' ? 'Release' : 'Monitor'} pick wave ${pw.wave_number}`,
          actionDescription: `Wave ${pw.wave_number} in ${pw.warehouse_code} is ${pw.status}${pw.cutoff_at ? ` with cutoff ${iso(pw.cutoff_at)}` : ''}.`,
          businessReason: 'Waves group outbound orders for coordinated floor picking ahead of carrier cutoffs.',
          currentWorkflowState: pw.status,
          requiredNextAction: pw.status === 'draft' ? 'Release wave to generate floor pick tasks.' : 'Track wave pick completion before carrier cutoff.',
          responsibleRole: 'operations_supervisor',
          warehouseId: pw.warehouse_id,
          warehouseCode: pw.warehouse_code,
          requiredPermissions: WH09_MANAGE_ROLES,
          whatHappensNext: 'Wave picks complete and orders move to packing & dispatch.',
          dueAt: pw.cutoff_at,
          intelligenceReason: isOverdue ? 'Pick wave cutoff has passed.' : pw.cutoff_at ? 'Wave has an active dispatch cutoff.' : null,
          impactScore: isOverdue ? 90 : 70,
          deepLink: '/waves',
          createdAt: pw.created_at,
          updatedAt: pw.updated_at,
        }),
      );
    }
  }

  // 8. VAS / Kitting Work Orders
  const vasConds: string[] = [`vo.status IN ('draft', 'in_progress')`];
  const vasParams: unknown[] = [];
  appendScope(vasConds, vasParams, 'vo.warehouse_id', 'vo.client_id', scope);
  const vasRes = await pool
    .query<{
      id: string;
      work_order_number: string;
      work_type: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      client_name: string;
      status: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT vo.id, vo.work_order_number, vo.work_type, vo.warehouse_id, w.code AS warehouse_code,
              vo.client_id, c.display_name AS client_name, vo.status, vo.created_at, vo.updated_at
       FROM vas_work_orders vo
       JOIN warehouses w ON w.id = vo.warehouse_id
       JOIN clients c ON c.id = vo.client_id
       WHERE ${vasConds.join(' AND ')}
       ORDER BY vo.created_at ASC
       LIMIT 2`,
      vasParams,
    )
    .catch(() => ({ rows: [] }));

  for (const vo of vasRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'VAS',
        sourceEntityType: 'vas_work_order',
        sourceEntityId: vo.id,
        category: 'ACTION_REQUIRED',
        priority: 'medium',
        actionTitle: `Complete VAS ${vo.work_type.replace(/_/g, ' ')} ${vo.work_order_number}`,
        actionDescription: `Value-added work order ${vo.work_order_number} for ${vo.client_name} is ${vo.status.replace(/_/g, ' ')}.`,
        businessReason: 'Kitting/relabeling must complete before finished kits are available for outbound allocation or billing.',
        currentWorkflowState: vo.status,
        requiredNextAction: vo.status === 'draft' ? 'Start VAS kitting execution.' : 'Complete VAS work order and post finished stock.',
        responsibleRole: 'inventory_controller',
        warehouseId: vo.warehouse_id,
        warehouseCode: vo.warehouse_code,
        clientId: vo.client_id,
        clientName: vo.client_name,
        requiredPermissions: WH06_MANAGE_ROLES,
        whatHappensNext: 'Component stock converts to finished parent SKU and triggers VAS billing event.',
        deepLink: '/vas',
        createdAt: vo.created_at,
        updatedAt: vo.updated_at,
      }),
    );
  }

  // 9. Supplier Returns (RTV)
  const rtvConds: string[] = [`sr.status IN ('draft', 'approved', 'shipped')`];
  const rtvParams: unknown[] = [];
  appendScope(rtvConds, rtvParams, 'sr.warehouse_id', 'sr.client_id', scope);
  const rtvRes = await pool
    .query<{
      id: string;
      return_number: string;
      supplier_name: string;
      warehouse_id: string;
      warehouse_code: string;
      client_id: string;
      client_name: string;
      status: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT sr.id, sr.return_number, sr.supplier_name, sr.warehouse_id, w.code AS warehouse_code,
              sr.client_id, c.display_name AS client_name, sr.status, sr.created_at, sr.updated_at
       FROM supplier_return_orders sr
       JOIN warehouses w ON w.id = sr.warehouse_id
       JOIN clients c ON c.id = sr.client_id
       WHERE ${rtvConds.join(' AND ')}
       ORDER BY sr.created_at ASC
       LIMIT 2`,
      rtvParams,
    )
    .catch(() => ({ rows: [] }));

  for (const sr of rtvRes.rows) {
    items.push(
      buildItem(scope, {
        sourceModule: 'RTV',
        sourceEntityType: 'supplier_return_order',
        sourceEntityId: sr.id,
        category: sr.status === 'draft' ? 'APPROVAL_REQUIRED' : 'ACTION_REQUIRED',
        priority: 'medium',
        actionTitle: `Process supplier return ${sr.return_number} (${sr.supplier_name})`,
        actionDescription: `RTV ${sr.return_number} for ${sr.client_name} is in ${sr.status} status.`,
        businessReason: 'Timely supplier return processing recovers vendor debit credits and frees quarantine space.',
        currentWorkflowState: sr.status,
        requiredNextAction:
          sr.status === 'draft'
            ? 'Approve supplier return order.'
            : sr.status === 'approved'
              ? 'Dispatch RTV shipment to supplier.'
              : 'Issue vendor debit note and settle RTV.',
        responsibleRole: sr.status === 'shipped' ? 'finance_manager' : 'warehouse_manager',
        warehouseId: sr.warehouse_id,
        warehouseCode: sr.warehouse_code,
        clientId: sr.client_id,
        clientName: sr.client_name,
        requiredPermissions: sr.status === 'shipped' ? WH13_PREPARE_ROLES : WH12_MANAGE_ROLES,
        whatHappensNext: 'Quarantined stock leaves the warehouse and vendor debit/settlement is recorded.',
        deepLink: '/supplier-returns',
        createdAt: sr.created_at,
        updatedAt: sr.updated_at,
      }),
    );
  }

  return items;
}
