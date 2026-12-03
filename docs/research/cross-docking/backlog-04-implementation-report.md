# Backlog 04 (Task #43 · DM04-02): Opportunistic & Planned Cross-Docking — Implementation Report

**Status:** Complete  
**Canonical Task Number:** Task #43 (following Task #42 `WMS-WORK01` Phase 2)  
**Source Reference:** `DM04-02` (Backlog 04)

---

## 1. Summary of Implemented Capabilities

1. **Database Schema (`0036_cross_docking.sql`):**
   - `cross_dock_plans`: Tracks `planned` and `opportunistic` cross-dock plans linking `inbound_orders` / `inbound_lines` (and `receipts` / `receipt_lines` for opportunistic) to `outbound_orders` / `outbound_order_lines`, with `planned_qty_base`, `received_qty_base`, `staged_qty_base`, `dispatched_qty_base`, `eligibility_status`, `explanation`, `status`, `movement_execution_id`, and optimistic `version` locking.
   - `cross_dock_events`: Append-only audit timeline for `proposed`, `confirmed`, `staged`, `partially_fulfilled`, `ready_for_dispatch`, `completed`, `cancelled`, and `exception_hold` transitions.

2. **Contracts (`@ops/contracts`):**
   - Added [crossdock.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/crossdock/crossdock.contract.ts) with Zod schemas and TypeScript types (`CrossDockMode`, `CrossDockStatus`, `CrossDockPlan`, `CrossDockSummary`, `MatchCrossDockRequest`, `MatchCrossDockResponse`, `ExecuteCrossDockStageRequest`, `CancelCrossDockRequest`), exported from [index.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts).

3. **Backend API & Domain Services (`@ops/api`):**
   - [crossdock.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/crossdock/crossdock.repository.ts), [crossdock.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/crossdock/crossdock.service.ts), and [crossdock.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/crossdock/crossdock.routes.ts), registered in [app.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts).
   - **Planned Cross-Docking (`mode: 'planned'`):** Matches open `inbound_lines` (`expected_base_qty`) against open `outbound_order_lines` (`confirmed` / `partially_allocated` / `backordered`) for the same warehouse, client, and product, ordered by priority (`urgent`, `high`, `normal`).
   - **Opportunistic Cross-Docking (`mode: 'opportunistic'`):** Matches completed `receipt_lines` (`accepted_base_qty > 0`) backed by unreserved `available` `inventory_balances` (`on_hand_qty_base - reserved_qty_base > 0`) at `receiving_location_id`, returning explicit `ineligibleReasons` when stock is quarantined, already reserved, or lacks compatible outbound demand.
   - **Authoritative Execution Delegation:**
     - Physical staging movement delegates to `Wh07Service.executeAdHocTransfer` (updating `WH-06` `inventory_balances` and ledger without creating a parallel inventory ledger).
     - Outbound stock reservation delegates to `Wh08Service.allocateOrder`.
     - Supports partial fulfillment (`partially_fulfilled` -> `ready_for_dispatch`), idempotency keys, optimistic version locking (`409 Conflict`), and warehouse-scoping enforcement (`403 Forbidden`).

4. **Frontend Web Workspace (`@ops/web`):**
   - [crossdockClient.ts](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/crossdockClient.ts) and [CrossDockWorkspacePage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/crossdock/CrossDockWorkspacePage.tsx).
   - Wired at `/cross-docking` (`WH-CROSSDOCK`) in [App.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/app/App.tsx) and [AppShell.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/layouts/AppShell.tsx) under `Outbound & Fulfillment`.

---

## 2. Verification Results

- **Migration:** `0036_cross_docking.sql` applied cleanly to PostgreSQL (`warehouse_ops`).
- **Backend Live PostgreSQL Integration Tests:** `backend/test/crossdock.postgres.test.ts` — **4/4 passing** (planned matching, opportunistic matching & quarantine rejection explainability, confirm + partial/full stage via WH-07 + WH-08 + idempotency + 409 version conflict, cancellation & 403 warehouse isolation).
- **Frontend UI Tests:** `frontend/test/CrossDockPage.test.tsx` — **1/1 passing**.
- **Monorepo Typecheck & Build:** `npm run typecheck && npm run build` across all workspaces.
