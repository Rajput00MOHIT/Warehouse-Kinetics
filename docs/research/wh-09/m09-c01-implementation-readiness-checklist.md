# WH-09 · M09-C01 — Implementation Readiness Checklist

**Module:** `WH-09` — Picking & Wave Execution  
**Phase / Task:** Phase C · `M09-C01` (Implementation Readiness Checklist)  
**Date:** 2026-11-26  
**Design Reference:** [m09-c01-schema-and-migration-design.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-09/m09-c01-schema-and-migration-design.md)  
**Execution Status:** Steps 1–7 (`M09-D01-A` through `M09-E01`, `M09-F01`, `M09-G01`) **COMPLETE** (`2026-11-26`). **WH-09 Accepted with Documented Limitation** (Browser E2E unverified).

---

## 1. Pre-Implementation Dependencies & Prerequisites

1. **PO Decisions Locked (`M09-B02`):** `OQ-WH09-01`–`06` all `PO_APPROVED` (`2026-11-26`).
2. **Schema Design Approved (`M09-C01`):** `m09-c01-schema-and-migration-design.md` reviewed by Product Owner.
3. **Database Baseline:** Migrations `0001`–`0012` applied on local PostgreSQL 16+ (`warehouse_ops`).
4. **Closed Module Stability:** `WH-06`, `WH-07`, `WH-08` test suites passing before any `WH-09` code changes.
5. **Explicit Authorization:** Implementation (`M09-D01`) must be explicitly authorized as a separate bounded task.

---

## 2. Sequenced Implementation Steps

### Step 1 (`M09-D01-A`): Migration `0013_wh09_picking_execution.sql` — **COMPLETE (`2026-11-26`)**
- **Files Created / Updated:**
  - `backend/src/db/migrations/0013_wh09_picking_execution.sql` (new)
  - `backend/test/{wh01,wh02,wh03,wh03.import,wh04,wh05,auth}.test.ts` (added `'0013_wh09_picking_execution.sql'` to `pg-mem` `excludeFiles`, matching `0010`–`0012`)
- **Scope:**
  - Additive `ALTER TABLE inventory_ledger_entries` (`chk_inv_ledger_type` adds `'pick_out'`)
  - Create `pick_tasks`, `pick_task_lines`, `pick_executions`, `pick_exceptions`
  - Create all 13 indexes and 2 immutability triggers (`trg_pick_executions_immutable`, `trg_pick_tasks_terminal_immutable`)
- **Acceptance Criteria:**
  - Migration applied cleanly on live PostgreSQL 16+ after `0012` (`"applied":["0013_wh09_picking_execution.sql"]`)
  - Re-running migration was idempotent (`"applied":[]`, `"0013_wh09_picking_execution.sql"` in `"skipped"`)
  - All existing `@ops/api` tests passed (`17/17` files, `58/58` tests including live PostgreSQL `WH-03`–`WH-08` suites)
- **Verification:** `npm run migrate --workspace=@ops/api` (2x) + `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/warehouse_ops npm test --workspace=@ops/api` (**PASSED**)

---

### Step 2 (`M09-D01-B`): Shared Zod Contracts & Role Sets (`@ops/contracts`) — **COMPLETE (`2026-11-26`)**
- **Files Created / Updated:**
  - `packages/contracts/src/common/roles.ts` (added `WH09_READ_ROLES`, `WH09_MANAGE_ROLES`, `WH09_EXECUTE_ROLES`, `WH09_NAV_ROLES`)
  - `packages/contracts/src/wh09/picking.contract.ts` (new)
  - `packages/contracts/src/index.ts` (exported `./wh09/picking.contract.js`)
  - `packages/contracts/test/picking.contract.test.ts` (new)
- **Acceptance Criteria:**
  - All request/response/query schemas match `m09-c01-schema-and-migration-design.md` Section 12A
  - `picking_operator` included in `WH09_READ_ROLES`, `WH09_EXECUTE_ROLES`, `WH09_NAV_ROLES`
  - `receiving_operator` and `finance_manager` excluded from all `WH09_*_ROLES`
- **Verification:** `npm run build --workspace=@ops/contracts && npm run typecheck --workspace=@ops/contracts && npm test --workspace=@ops/contracts` (**PASSED**)

---

### Step 3 (`M09-D01-C`): Backend Repository & Service (`wh09.repository.ts`, `wh09.service.ts`) — **COMPLETE (`2026-11-26`)**
- **Files Created / Updated:**
  - `packages/contracts/src/wh06/inventory.contract.ts` (added `'pick_out'` to `InventoryMovementTypeSchema` to align with `0013` `chk_inv_ledger_type`)
  - `backend/src/modules/wh09/wh09.repository.ts` (new)
  - `backend/src/modules/wh09/wh09.service.ts` (new)
  - `backend/test/wh09.service.postgres.test.ts` (new)
- **Scope:**
  - Task materialization from `outbound_orders.status = 'released_to_picking'` ordered by `locations.location_code ASC` (`OQ-WH09-03`)
  - Hybrid assign (`WH09_MANAGE_ROLES`) / self-claim (`WH09_EXECUTE_ROLES`) / start / cancel (`SUM(picked_base_qty) = 0`)
  - 5-way atomic pick commit inside `withTransaction(...)` with `FOR UPDATE` locking (`inventory_balances`, `order_allocations`, `pick_task_lines`, `pick_tasks`)
  - Idempotency replay & `409 CONFLICT` fingerprint mismatch handling
  - Exception reporting & non-self resolution (`short_close` releasing remaining `reserved_qty_base`, `reopen`, `cancel`)
- **Acceptance Criteria:**
  - Reuses `Wh06Repository` (`insertLedgerEntry` `'pick_out'`, `updateBalanceAfterMovement`, `insertAuditLog`) and `Wh08Repository` (`adjustBalanceReservedQty`, `insertReservationEvent`)
  - Preserves `WH-08` `order_allocations` lifecycle (`released_to_picking` → `partially_picked` → `picked` | `short_closed`) and `reservation_events` (`release`)
  - Zero cross-module writes to `WH-06` `cycle_count_sessions` (`OQ-WH09-04`)
- **Verification:** `@ops/contracts` build/typecheck/test + `@ops/api` typecheck/build + live PostgreSQL `@ops/api` tests including `wh09.service.postgres.test.ts` (**PASSED**)

---

### Step 4 (`M09-D01-D`): Backend Routes & Server Registration (`wh09.routes.ts`) — **COMPLETE (`2026-11-26`)**
- **Files Created / Updated:**
  - `backend/src/modules/wh09/wh09.routes.ts` (new)
  - `backend/src/app.ts` (registered `registerWh09Routes(app, pool)`)
  - `backend/test/wh09.routes.test.ts` (new — route-level auth, RBAC, Zod validation, warehouse scope, and error hygiene tests)
- **Scope:**
  - Wired all 13 endpoints under `/api/v1/picking/*` with `requireRole(...)` (`WH09_READ_ROLES`, `WH09_MANAGE_ROLES`, `WH09_EXECUTE_ROLES`) and server-side warehouse scope enforcement
- **Verification:** `npm run typecheck --workspace=@ops/api && npm run build --workspace=@ops/api && DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/warehouse_ops npm test --workspace=@ops/api` (**PASSED**)

---

### Step 5 (`M09-D01-E` & `M09-D02`): Live PostgreSQL & RBAC Integration Tests — **COMPLETE (`2026-11-26`)**
- **Files Created / Updated:**
  - `backend/test/wh09.postgres.test.ts` (new — full WH-08→WH-09 HTTP-to-PostgreSQL lifecycle, 5-way commit, idempotency, immutability triggers, exception/short-close, cancel, and real cookie+CSRF session enforcement)
  - `backend/test/wh09.rbac.postgres.test.ts` (new — all 9 canonical roles across read/manage/execute endpoints + cross-warehouse isolation)
  - `docs/governance/RBAC_MATRIX.md` (updated with `WH-09 Picking` column and Section 4 route-group permission summary)
- **Verification:** `npm run typecheck --workspace=@ops/api && npm run build --workspace=@ops/api && DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/warehouse_ops npm test --workspace=@ops/api` (**PASSED**)

---

### Step 6 (`M09-E01`): Frontend Picking Workspace — **COMPLETE (`2026-11-26`)**
- **Files Created / Updated:**
  - `frontend/src/services/wh09Client.ts` (new — 13 WH-09 API client functions)
  - `frontend/src/features/picking/PickingWorkspacePage.tsx` (new — Pick Tasks, Exceptions, Execution History tabs, filters, pagination, Materialize & Resolve drawers, Claim)
  - `frontend/src/features/picking/PickTaskDetailPage.tsx` (new — `location_code ASC` lines, Assign/Claim/Start/Cancel, Confirm Pick, Report & Resolve Exception, advisory WH-06 notice)
  - `frontend/src/app/App.tsx` & `frontend/src/layouts/AppShell.tsx` (wired `/picking` and `/picking/tasks/:taskId` with `WH09_NAV_ROLES`)
  - `frontend/test/PickingPage.test.tsx` (new)
  - `frontend/test/RbacNavigation.test.tsx` (updated for `WH09_NAV_ROLES`)
- **Verification:** `npm run typecheck --workspace=@ops/web && npm run build --workspace=@ops/web && (cd frontend && npx vitest run --no-file-parallelism)` (**PASSED**)

---

### Step 7 (`M09-F01` & `M09-G01`): Live Integration Acceptance & Closure Review — **COMPLETE (`2026-11-26`)**
- **`M09-F01` Acceptance Status:** **ACCEPTED** — verified `@ops/contracts` (`5/5` files, `21/21` tests), `@ops/api` (`21/21` files, `71/71` tests against live PostgreSQL 16+ including `wh09.postgres.test.ts` `3/3`, `wh09.rbac.postgres.test.ts` `2/2`, `wh09.service.postgres.test.ts` `4/4`, `wh09.routes.test.ts` `4/4`), `@ops/web` (`12/12` files, `37/37` mocked tests), `typecheck`, `build`, and `npm run lint`.
- **`M09-G01` Closure Status:** **ACCEPTED WITH DOCUMENTED LIMITATION** — Browser E2E remains **unverified** (`DevToolsActivePort` missing / no Playwright or Cypress configured). Cross-module `RBAC_MATRIX.md` ambiguities (`WH03/05/06/07_READ_ROLES`) remain open.

---

## 3. Explicit Stop Conditions

1. **Stop after `M09-C01`:** Do not start `M09-D01` without explicit Product-Owner authorization.
2. **Stop on Invariant Conflict:** If implementation uncovers any unexpected conflict with `0010`/`0011`/`0012` constraints or triggers, halt and escalate to Product Owner before altering closed module migrations.
3. **Stop on Scope Creep:** Do not implement `pick_waves` (`OQ-WH09-02`), batch/cluster picking (`OQ-WH09-01`), `WH-10` packing/cartonization, or `WH-11` dispatch inside `WH-09`.
