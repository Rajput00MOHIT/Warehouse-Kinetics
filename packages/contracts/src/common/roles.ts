import { z } from 'zod';

export const RoleSchema = z.enum([
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
  'viewer',
  'client_user',
]);
export type Role = z.infer<typeof RoleSchema>;

export const INTERNAL_ROLES: readonly Role[] = RoleSchema.options.filter(
  (r) => r !== 'client_user',
);

export const WH01_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
  'viewer',
];

export const WH01_WRITE_ROLES: readonly Role[] = ['warehouse_admin', 'warehouse_manager'];

export const WH01_STATUS_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
];

export const WH02_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'finance_manager',
  'warehouse_owner',
  'operations_supervisor',
  'inventory_controller',
  'viewer',
];

export const WH02_WRITE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'finance_manager',
];

export const WH02_APPROVE_ROLES: readonly Role[] = ['finance_manager', 'warehouse_owner'];

export const WH03_READ_ROLES: readonly Role[] = INTERNAL_ROLES;

export const WH03_WRITE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'inventory_controller',
];

export const WH03_STATUS_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'inventory_controller',
];

export const WH03_IMPORT_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'inventory_controller',
];

export const WH03_GLOBAL_TEMPLATE_WRITE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
];

export const WH04_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'viewer',
];

export const WH04_PLAN_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH04_RECEIVE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
];

export const WH04_BLIND_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH04_APPROVE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH05_READ_ROLES: readonly Role[] = WH01_READ_ROLES;

export const WH05_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
];

export const WH05_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH06_READ_ROLES: readonly Role[] = WH01_READ_ROLES;

export const WH06_POST_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH06_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH06_COUNT_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
];

export const WH07_READ_ROLES: readonly Role[] = WH01_READ_ROLES;

export const WH07_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH07_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'picking_operator',
  'receiving_operator',
];

export const WH08_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
  'operations_supervisor',
  'inventory_controller',
  'viewer',
];

export const WH08_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH08_APPROVE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
];

export const WH09_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'picking_operator',
  'viewer',
];

export const WH09_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH09_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'picking_operator',
];

export const WH10_READ_ROLES: readonly Role[] = WH09_READ_ROLES;

export const WH10_MANAGE_ROLES: readonly Role[] = WH09_MANAGE_ROLES;

export const WH10_EXECUTE_ROLES: readonly Role[] = WH09_EXECUTE_ROLES;

export const WH11_READ_ROLES: readonly Role[] = WH10_READ_ROLES;

export const WH11_MANAGE_ROLES: readonly Role[] = WH10_MANAGE_ROLES;

export const WH11_EXECUTE_ROLES: readonly Role[] = WH10_EXECUTE_ROLES;

export const WH12_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
];

export const WH12_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
];

export const WH12_READ_ROLES: readonly Role[] = [...WH12_EXECUTE_ROLES, 'warehouse_owner', 'viewer'];

export const WH13_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
  'viewer',
];

export const WH13_PREPARE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'finance_manager',
];

export const WH13_APPROVE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'finance_manager',
];

// Workspace navigation & page-guard role sets (separates primary UI workspaces from API lookup reads)
export const WH01_NAV_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'viewer',
];

export const WH02_NAV_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'finance_manager',
  'warehouse_owner',
  'operations_supervisor',
  'viewer',
];

export const WH03_NAV_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'viewer',
];

export const WH04_NAV_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'viewer',
];

export const WH05_NAV_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
  'viewer',
];

export const WH06_NAV_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
  'operations_supervisor',
  'inventory_controller',
  'viewer',
];

export const WH07_NAV_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'picking_operator',
  'receiving_operator',
  'viewer',
];

export const WH08_NAV_ROLES: readonly Role[] = WH08_READ_ROLES;

export const WH09_NAV_ROLES: readonly Role[] = WH09_READ_ROLES;

export const WH10_NAV_ROLES: readonly Role[] = WH10_READ_ROLES;

export const WH11_NAV_ROLES: readonly Role[] = WH11_READ_ROLES;

export const WH12_NAV_ROLES: readonly Role[] = WH12_READ_ROLES;

export const WH13_NAV_ROLES: readonly Role[] = WH13_READ_ROLES;

export const GATE_READ_ROLES: readonly Role[] = INTERNAL_ROLES;

export const GATE_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
];

export const GATE_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'receiving_operator',
  'picking_operator',
];

export const GATE_NAV_ROLES: readonly Role[] = INTERNAL_ROLES;

export const LABOUR_READ_ROLES: readonly Role[] = INTERNAL_ROLES;

export const LABOUR_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
];

export const LABOUR_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'receiving_operator',
  'picking_operator',
  'inventory_controller',
];

export const LABOUR_NAV_ROLES: readonly Role[] = INTERNAL_ROLES;

export const EQUIPMENT_READ_ROLES: readonly Role[] = INTERNAL_ROLES;

export const EQUIPMENT_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'warehouse_owner',
  'operations_supervisor',
];

export const EQUIPMENT_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
];

export const EQUIPMENT_NAV_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'warehouse_owner',
  'operations_supervisor',
  'inventory_controller',
  'viewer',
];

export const LABEL_READ_ROLES: readonly Role[] = INTERNAL_ROLES;

export const LABEL_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'warehouse_owner',
  'operations_supervisor',
];

export const LABEL_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'warehouse_owner',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
];

export const LABEL_NAV_ROLES: readonly Role[] = INTERNAL_ROLES;

export const DAMAGE_READ_ROLES: readonly Role[] = INTERNAL_ROLES;

export const DAMAGE_REPORT_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'warehouse_owner',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
];

export const DAMAGE_INSPECT_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'warehouse_owner',
  'operations_supervisor',
  'inventory_controller',
];

export const DAMAGE_APPROVE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'warehouse_owner',
  'operations_supervisor',
];

export const DAMAGE_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'warehouse_owner',
  'operations_supervisor',
  'inventory_controller',
];

export const DAMAGE_NAV_ROLES: readonly Role[] = INTERNAL_ROLES.filter(
  (r) => r !== 'client_user',
);

export const PORTAL_READ_ROLES: readonly Role[] = [
  'client_user',
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
];

export const PORTAL_ORDER_CREATE_ROLES: readonly Role[] = [
  'client_user',
  'warehouse_admin',
  'warehouse_manager',
];

export const PORTAL_ASN_CREATE_ROLES: readonly Role[] = [
  'client_user',
  'warehouse_admin',
  'warehouse_manager',
];

export const PORTAL_RMA_CREATE_ROLES: readonly Role[] = [
  'client_user',
  'warehouse_admin',
  'warehouse_manager',
];

export const PORTAL_ADMIN_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
];

export const PORTAL_NAV_ROLES: readonly Role[] = [
  'client_user',
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
];

export const CARRIER_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'operations_supervisor',
  'picking_operator',
  'viewer',
];

export const CARRIER_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
];

export const CARRIER_EXECUTE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
  'operations_supervisor',
  'picking_operator',
];

export const DEV_TOOL_ROLES: readonly Role[] = ['warehouse_admin'];

export const USER_READ_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
];

export const USER_MANAGE_ROLES: readonly Role[] = [
  'warehouse_admin',
  'warehouse_manager',
];

export const USER_NAV_ROLES: readonly Role[] = USER_READ_ROLES;

/**
 * Resolves the authoritative default workspace landing route based on user roles,
 * matching the canonical RBAC_MATRIX.md specification.
 */
export function resolveDefaultLandingPath(hasRole: (roles: readonly Role[]) => boolean): string {
  if (hasRole(['client_user'])) {
    return '/portal';
  }
  return '/dashboard';
}
