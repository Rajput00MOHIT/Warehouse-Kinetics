# WMS Role-Permission Matrix (`RBAC-01`)

**Date:** 2026-11-26  
**Scope:** Canonical 9-role matrix across `WH-01`–`WH-09`, `/dev/*`, and frontend workspace navigation (`AppShell.tsx` / `App.tsx`).

---

## 1. Root Causes of Role Leakage Found

1. **Workspace Navigation & Route Guards Bound to Broad API Read Roles:** `AppShell.tsx` and `App.tsx` previously used `WH01_READ_ROLES`..`WH06_READ_ROLES` (where `WH03_READ_ROLES`, `WH05_READ_ROLES`, and `WH06_READ_ROLES` included all 9 roles). Consequently, `picking_operator` and `receiving_operator` saw Warehouse Setup, Product Master, and Inventory Control in the sidebar, and `finance_manager` saw Inbound and Putaway.
2. **Coarse Landing Redirect (`RoleLandingRedirect` in `App.tsx`):** Any user with `WH01_READ_ROLES` (8 of 9 roles) landed on `/warehouses` instead of their operational workspace (`/inbound`, `/putaway`, `/inventory`, `/clients`).
3. **Unrestricted `/dev/*` Routes:** `/dev`, `/dev/design-system`, and `/dev/health` used `<ProtectedRoute>` without `allowedRoles`, allowing any authenticated operator to access developer pages.

---

## 2. Authoritative Role-Permission Matrix

| Role | Default Landing | Sidebar Workspaces (`*_NAV_ROLES`) | `WH-01` Warehouses | `WH-02` Clients & Contracts | `WH-03` Products | `WH-04` Inbound | `WH-05` Putaway | `WH-06` Inventory | `WH-07` Movements & Replen | `WH-09` Picking | `/dev/*` | Warehouse Scope |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `warehouse_admin` | `/warehouses` | All | R / W / Status | R / W | R / W / Status / Import | R / Plan / Receive / Blind / Approve | R / Execute / Manage | R / Post / Manage | R / Execute / Manage | R / Execute / Manage | Yes | Global (`true`) |
| `warehouse_owner` | `/warehouses` | All | R | R / Approve | R | R | R | R | R | R | No | Global (`true`) |
| `warehouse_manager` | `/warehouses` | All | R / W / Status | R / W | R / W / Status / Import | R / Plan / Receive / Blind / Approve | R / Execute / Manage | R / Post / Manage | R / Execute / Manage | R / Execute / Manage | No | Scoped (`user_warehouse_scopes`) |
| `finance_manager` | `/clients` | Clients, Inventory | — | R / W / Approve | — (API R) | — (API R) | — (API R) | R | R | — | No | Global (`true`) |
| `operations_supervisor` | `/warehouses` | All | R / Status | R | R | R / Plan / Receive / Blind / Approve | R / Execute / Manage | R / Post / Manage | R / Execute / Manage | R / Execute / Manage | No | Scoped |
| `inventory_controller` | `/inventory` | Products, Inbound, Putaway, Inventory | — (API R) | — | R / W / Status / Import | R / Plan / Receive / Blind / Approve | R / Execute / Manage | R / Post / Manage | R / Execute / Manage | R / Execute / Manage | No | Scoped |
| `receiving_operator` | `/inbound` | Inbound, Putaway, Movements & Replenishment | — (API R) | — | — (API R) | R / Receive | R / Execute | — (API R) | R / Execute | — | No | Scoped |
| `picking_operator` | `/putaway` | Putaway, Movements & Replenishment, Picking | — (API R) | — | — (API R) | — | R / Execute | — (API R) | R / Execute | R / Execute | No | Scoped |
| `viewer` | `/warehouses` | All (Read-Only) | R | R | R | R | R | R | R | R | No | Scoped |

---

## 3. Preserved Closed-Module Ambiguities (Not Altered Without PO Approval)

1. **API Read Roles (`WH03_READ_ROLES`, `WH05_READ_ROLES`, `WH06_READ_ROLES`, `WH07_READ_ROLES`):** Kept as `RoleSchema.options` in `@ops/contracts` so closed `WH-03`–`WH-06` lookup flows and tests remain intact; workspace access is restricted via `WH0*_NAV_ROLES`. Tightening backend `GET` endpoints (e.g., hiding `GET /api/v1/inventory/ledger` from floor operators) requires explicit PO sign-off to avoid breaking closed module tests.
2. **Manager/Admin Floor Execution (`WH05_EXECUTE_ROLES`, `WH06_POST_ROLES`, `WH07_EXECUTE_ROLES`) & Cycle-Count Capture (`wh06.routes.ts:219`):** Preserved per approved `M05-B02`, `M06-B02`, and `M07-B02` decisions.

---

## 4. `WH-09` Picking Route-Group Permission Summary (`OQ-WH09-06` Approved `2026-11-26`)

| Route Group | Endpoints | Required Role Set | Classification | Warehouse Scope | Decision Source |
|---|---|---|---|---|---|
| **Picking Read** | `GET /api/v1/picking/tasks`, `GET /api/v1/picking/tasks/:taskId`, `GET /api/v1/picking/executions`, `GET /api/v1/picking/exceptions` | `WH09_READ_ROLES` (`warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `picking_operator`, `viewer`) | Read (`R`) | Scoped unless `hasGlobalWarehouseAccess = true` | `OQ-WH09-06` (`M09-B02`) |
| **Picking Manage** | `POST /api/v1/picking/tasks/materialize`, `POST /api/v1/picking/tasks/:taskId/assign`, `POST /api/v1/picking/exceptions/:exceptionId/resolve`, `POST /api/v1/picking/tasks/:taskId/cancel`, `GET /api/v1/picking/operators` | `WH09_MANAGE_ROLES` (`warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`) | Manage (`M`) | Scoped unless `hasGlobalWarehouseAccess = true` | `OQ-WH09-06` (`M09-B02`) |
| **Picking Execute** | `POST /api/v1/picking/tasks/:taskId/claim`, `POST /api/v1/picking/tasks/:taskId/start`, `POST /api/v1/picking/tasks/:taskId/confirm-pick`, `POST /api/v1/picking/tasks/:taskId/report-exception` | `WH09_EXECUTE_ROLES` (`warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `picking_operator`) | Execute (`E`) | Scoped unless `hasGlobalWarehouseAccess = true` | `OQ-WH09-06` (`M09-B02`) |
| **Excluded Roles** | All `/api/v1/picking/*` endpoints | `receiving_operator`, `finance_manager` | Denied (`403`) | N/A | `OQ-WH09-06` (`M09-B02`) |
