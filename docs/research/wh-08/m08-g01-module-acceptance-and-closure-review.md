# WH-08 · M08-G01 — Module Acceptance & Closure Review

**Task ID:** `M08-G01`  
**Module:** `WH-08` — Order & Fulfillment  
**Review Date:** 2026-11-26  
**Execution Mode:** Read-only acceptance review and evidence audit (zero source code, migration, permission, or canonical roadmap edits)

---

## 1. Executive Acceptance Verdict
**ACCEPTED WITH EXPLICIT DEFERRED RISKS — CLOSURE REQUIRES PRODUCT-OWNER APPROVAL**

WH-08 satisfies all approved functional, database, API, RBAC, transaction-integrity, and boundary requirements (`OQ-WH08-01`–`08`, `M08-C03-R01`, `M08-C03-R02`) across live PostgreSQL 16+ (`0012`), Fastify APIs, and React/Vite frontend components. Formal closure requires explicit Product-Owner acceptance of two explicit deferred risks: (1) automated browser E2E is blocked by environment (`DevToolsActivePort` missing / no Playwright or Cypress), and (2) `released_to_picking` allocations remain reserved until future `WH-09` Picking is implemented.

---

## 2. Canonical WH-08 Status Before Review
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md#L23-L45):
  - `M08-A01`, `M08-B01`, `M08-B02` (`OQ-WH08-01`–`08` approved `2026-11-26`), `M08-C01`–`C03`, `M08-C03-R01`, `M08-C03-R02`, `M08-D01`, `M08-D02`, `M08-E01`, and `M08-F01` are recorded **Complete**.
  - Next checkpoint listed: **`M08-G01` — WH-08 Module Acceptance & Closure Review**.

---

## 3. Scope & Documents Inspected
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md) (lines 1–45)
- [wh-08-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/wh-08-domain-research.md)
- [wh-08-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/wh-08-schema-and-migration-plan.md)
- [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md)
- [0012_wh08_order_fulfillment.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0012_wh08_order_fulfillment.sql)
- [order.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh08/order.contract.ts) & [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts)
- [wh08.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh08/wh08.repository.ts), [wh08.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh08/wh08.service.ts), [wh08.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh08/wh08.routes.ts)
- [wh08Client.ts](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/wh08Client.ts), [OrdersWorkspacePage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/orders/OrdersWorkspacePage.tsx), [OrderDetailPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/orders/OrderDetailPage.tsx)
- [wh08.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh08.postgres.test.ts), [wh08.rbac.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh08.rbac.postgres.test.ts), [OrdersPage.test.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/test/OrdersPage.test.tsx), [RbacNavigation.test.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/test/RbacNavigation.test.tsx)

---

## 4. Acceptance Matrix (Sections A–G)

| Area | Requirement | Evidence Inspected / Executed | Result | Limitation / Notes |
|---|---|---|---|---|
| **A. Order Lifecycle & Intake** | `draft`→`confirmed`→`allocated`/`partially_allocated`/`backordered`→`released_to_picking`\|`cancelled`; idempotency + fingerprint; client/warehouse scope; SKU/UOM validation | `wh08.service.ts`, `wh08.postgres.test.ts` (`6/6` pass), `M08-F01` live `:4000` cookie+CSRF (`201`/`200`/`409`) | **PASS** | None |
| **B. Allocation & Reservation Engine** | `FIFO`/`FEFO`/`LIFO`; `is_picking_eligible` + `available`; partial/backorder; non-self shelf-life override; unallocate/cancel release; deterministic `FOR UPDATE` concurrency | `wh08.repository.ts`, `wh08.service.ts`, `wh08.postgres.test.ts` (concurrent race + `WH-07` block pass) | **PASS** | None |
| **C. Database & Migration Integrity** | `0012` idempotent replay, composite tenant FKs, `picked_base_qty`, `uq_order_alloc_active_serial`, `uq_res_events_wh_idempotency`, 3 immutability triggers, `reserved_qty_base <= on_hand_qty_base` | `0012_wh08_order_fulfillment.sql`, `wh08.postgres.test.ts` (replay + trigger SQL rejection tests pass) | **PASS** | None |
| **D. API, Contracts & RBAC** | 12 endpoints under `/api/v1/orders`; Zod validation; `WH08_READ_ROLES` / `WH08_MANAGE_ROLES` / `WH08_APPROVE_ROLES`; server-side warehouse scope; cookie+CSRF | `wh08.routes.ts`, `order.contract.ts`, `wh08.rbac.postgres.test.ts` (`3/3` pass across all 9 roles) | **PASS** | Preserved cross-module `RBAC_MATRIX.md` ambiguities (`WH03/05/06/07_READ_ROLES`) left untouched |
| **E. Frontend & Operational Usability** | `/orders` & `/orders/:orderId`; loading/empty/error/retry; role-gated actions & nav (`WH08_NAV_ROLES`); post-mutation refresh | `OrdersWorkspacePage.tsx`, `OrderDetailPage.tsx`, `OrdersPage.test.tsx` (`4/4` pass), `RbacNavigation.test.tsx` (`5/5` pass) | **PASS (Mocked)** | Create-order form uses UUID inputs; component tests use mocked `fetch`/`AuthContext` |
| **F. WH-06 / WH-09 Integration Boundary** | WH-08 updates `reserved_qty_base` & emits `reservation_events` without deducting `on_hand_qty_base`; `order_allocations` ready for `WH-09` (`released_to_picking`\|`partially_picked`) | `wh08.service.ts`, `wh08.rbac.postgres.test.ts` (`WH-06` balance check), `M08-F01` live `:4000` | **PASS** | Physical picking deferred to `WH-09` |
| **G. Verification Evidence** | Live PG tests, contracts tests, frontend tests, live HTTP cookie+CSRF, browser E2E | Executed in `M08-G01`: `wh08.postgres` (`6/6`), `wh08.rbac.postgres` (`3/3`), `OrdersPage` (`4/4`), `RbacNavigation` (`5/5`), `@ops/contracts` (`15/15`) | **PASS (with Browser E2E BLOCKED)** | Browser E2E **BLOCKED** (`DevToolsActivePort` missing / no Playwright/Cypress) |

---

## 5. Verification Executed During `M08-G01`
- `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/warehouse_ops npx vitest run --dir backend test/wh08.postgres.test.ts test/wh08.rbac.postgres.test.ts`: **Passed** (`2` files, `9/9` tests — live PostgreSQL 16+).
- `npx vitest run --dir frontend test/OrdersPage.test.tsx test/RbacNavigation.test.tsx`: **Passed** (`2` files, `9/9` tests — mocked `fetch` & `AuthContext`).
- `npm test --workspace=@ops/contracts`: **Passed** (`4` files, `15/15` tests).
- **Previously Observed in `M08-F01` (not re-run in `M08-G01`):** `npm run build`, `npm run typecheck`, `npm run lint`, full `@ops/api` (`58/58`), full `@ops/web` (`34/34`), and live `:4000` cookie+CSRF `WH-04→WH-08` acceptance.
- **Browser E2E:** **BLOCKED** by environment (`Could not find DevToolsActivePort for chrome at /Users/webkorps/Library/Application Support/Google/Chrome/DevToolsActivePort (ENOENT)`).

---

## 6. Defects, Deferred Risks & Dependencies
- **Defects:** None blocking in WH-08 scope.
- **Deferred Risks / Dependencies:**
  1. **Browser E2E Unverified:** Live browser click-through on `/orders` and `/orders/:orderId` awaits Chrome remote debugging or Playwright/Cypress setup.
  2. **WH-09 Picking Dependency:** Orders released to `released_to_picking` hold `reserved_qty_base` until `WH-09` consumes `order_allocations`.
  3. **UX Enhancement Opportunity (Non-Blocking):** `OrdersWorkspacePage.tsx` create-order drawer uses raw UUID inputs for Client ID and Product IDs.
  4. **Cross-Module RBAC Register (`RBAC_MATRIX.md`):** Open API read-role tightening for `WH-03`/`05`/`06`/`07` remains preserved pending PO sign-off.

---

## 7. WH-06 / WH-09 Integration-Boundary Assessment
- **WH-06 Boundary:** Confirmed compliant. WH-08 only adjusts `inventory_balances.reserved_qty_base` under deterministic `FOR UPDATE` locks and writes immutable `reservation_events`; physical `on_hand_qty_base` and `inventory_ledger_entries` remain strictly owned by `WH-06` (`WH-09` at pick time).
- **WH-09 Boundary (`M08-C03-R01` & `M08-C03-R02`):** Confirmed compliant. `release-to-picking` transitions `order_allocations` to `released_to_picking`, enforces post-release immutability on `outbound_orders`, and preserves `picked_base_qty`, `partially_picked`, `picked`, and `short_closed` states for future `WH-09`.

---

## 8. Closure Recommendation & Product-Owner Approval
- **PO Decision (`2026-11-26`):** **APPROVED — FORMALLY CLOSED** (`WH-08 — Order & Fulfillment` closed under `M08-G01` with explicit deferred risks).
- **Approved Conditions:**
  1. Browser E2E remains unverified and must not be represented as passed.
  2. `WH-09` will own physical picking, allocation consumption, and short-pick recovery.
  3. Cross-module RBAC ambiguities remain open in `RBAC_MATRIX.md`.
  4. The raw UUID inputs in the order-creation drawer remain a documented usability limitation.
- **Next Task (per Canonical Roadmap):** **`WH-09` — Picking & Wave Execution (Phase A — Domain Research & Existing-State Audit)** *(not started; awaiting explicit authorization)*.
- **Execution Boundary:** Documentation-only closure update completed; zero code, schema, API, or permission changes were made.
