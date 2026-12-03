# WMS-REPLENISH01: Intelligent Replenishment & Forward-Pick Optimization — Implementation Report

## 1. Summary

Implemented end-to-end **Intelligent Replenishment & Forward-Pick Optimization (`WMS-REPLENISH01`)** on top of the existing `WH-06` inventory ledger, `WH-07` internal stock movement engine, `WMS-WAVE01` wave picking, and `WMS-ROUTE01` spatial pathway graph.

## 2. Database & Contracts

- **Migration:** [`0033_intelligent_replenishment.sql`](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0033_intelligent_replenishment.sql)
  - `replenishment_policies`: supports `min_max`, `fixed_qty`, `demand_triggered`, `wave_triggered`, `priority`, and `emergency` policies per `(warehouse_id, client_id, product_id, pick_location_id, policy_type)`.
  - `replenishment_recommendations`: tracks calculation snapshots (`current_pick_qty_base`, `reserved_pick_qty_base`, `outstanding_demand_qty_base`, `pick_count_30d`, `abc_class`, `source_distance_m`, `calculation_summary`, `explanation`), priority (`low`, `normal`, `high`, `urgent`, `emergency`), and full operational lifecycle (`suggested`, `planned`, `assigned`, `in_progress`, `completed`, `partially_completed`, `cancelled`, `failed`).
- **Shared Contracts:** [`replenishment.contract.ts`](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/replenishment/replenishment.contract.ts) exported from [`packages/contracts/src/index.ts`](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts).

## 3. Backend Implementation & Module Integration

- **Repository & Service:** [`replenishment.repository.ts`](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/replenishment/replenishment.repository.ts), [`replenishment.service.ts`](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/replenishment/replenishment.service.ts), [`replenishment.routes.ts`](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/replenishment/replenishment.routes.ts).
- **Deterministic Calculation & Source Selection:**
  - Evaluates forward-pick available/reserved stock (`WH-06`), outstanding order demand (`WH-08`), 30-day `pick_out` velocity / ABC classification, and destination `max_units` capacity.
  - Selects the best compatible reserve source bin (`environment_type`, `hazard_class`, client allocation, FEFO/FIFO ordering) and ranks candidates by shortest pathway distance using `RoutingService.computeRouteForWarehouseLocations` (`WMS-ROUTE01`) when spatial mapping is configured.
- **Authoritative Execution:**
  - Revalidates real-time source stock availability prior to movement, routes physical transfers through `Wh07Service.executeAdHocTransfer` (`reasonCode: 'replenishment'`), supports partial fulfillment (`partially_completed`) and completion (`completed`), and prevents duplicate execution (`409 CONFLICT`) on terminal recommendations.
- **Wave Picking Integration:**
  - Added `GET /api/v1/replenishment/waves/:waveId/check` and integrated `checkWaveReplenishment` into [`WaveService.releaseWave`](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wave/wave.service.ts) so waves with forward-pick stock shortfalls return `409 CONFLICT` instead of silently releasing unpickable work.

## 4. Frontend Workspace

- **Client & Page:** [`replenishmentClient.ts`](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/replenishmentClient.ts) and [`ReplenishmentWorkspacePage.tsx`](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/replenishment/ReplenishmentWorkspacePage.tsx).
- **Routing & Navigation:** Wired `/replenishment` (`WH-REPLENISH`) in [`App.tsx`](file:///Users/webkorps/Desktop/new%20product/frontend/src/app/App.tsx) and [`AppShell.tsx`](file:///Users/webkorps/Desktop/new%20product/frontend/src/layouts/AppShell.tsx) under `Inbound & Inventory` (`WH07_NAV_ROLES`).

## 5. Verification

- **Backend Live PostgreSQL Tests:** `replenishment.postgres.test.ts` (4/4 passed), `routing.postgres.test.ts` (4/4 passed), `wave.postgres.test.ts` (4/4 passed).
- **Frontend UI Tests:** `ReplenishmentPage.test.tsx` (1/1 passed).
- **Typecheck & Build:** `npm run typecheck && npm run build` verified across all workspaces.
