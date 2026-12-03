# Task #37 (`WMS-ROUTE01`) — Warehouse Spatial Mapping & Optimized Pick-Path Routing Implementation Report

**Task:** Task #37 (`WMS-ROUTE01`)  
**Date:** 2026-12-01  
**Status:** Complete (`DEVELOPMENT COMPLETE`)

---

## 1. Existing-State Findings
- `WH-01` (`locations`, `zones`) modeled hierarchical codes (`aisle -> rack -> shelf -> bin`) without warehouse-local coordinates (`coord_x`, `coord_y`, `coord_z`), facing direction, or traversable pathway graphs.
- `WMS-WAVE01` (`WaveService`) ordered consolidated pick stops alphabetically by `location_code`.
- `WMS-SLOT01` (`SlottingService`) evaluated velocity and compatibility without pick travel-distance comparisons.

---

## 2. Spatial Data Model & Coordinate Convention
- **Coordinate Convention:** Warehouse-local Cartesian coordinates in **meters (`m`)**, origin `(0, 0)`, `coord_x >= 0`, `coord_y >= 0`, optional `coord_z >= 0` (vertical level), `facing_direction` (`N`, `S`, `E`, `W`).
- **Migration [0032_warehouse_spatial_routing.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0032_warehouse_spatial_routing.sql):**
  - `warehouse_pathway_nodes` & `warehouse_pathway_edges` (composite FKs `(warehouse_id, from_node_id)` / `(warehouse_id, to_node_id)` prevent cross-warehouse edges at DB level; `chk_edge_not_self` prevents self-loops).
  - Additive spatial columns on `locations` (`aisle_code`, `coord_x`, `coord_y`, `coord_z`, `coord_unit`, `facing_direction`, `spatial_node_id`).
  - Additive `route_mode`, `route_distance_m`, `route_snapshot` on `pick_waves` (freezes route at wave release so active tasks are never silently mutated by layout edits).
  - Additive `current_distance_m`, `proposed_distance_m`, `distance_reduction_m` on `slotting_recommendations`.

---

## 3. Routing Algorithms & Integrations
- **Pure Graph Engine ([routing.engine.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/routing/routing.engine.ts)):**
  - **Shortest Path:** Deterministic Dijkstra (`computeShortestPath`) over active nodes and unblocked edges (`distance_m * penalty_factor`), respecting `is_bidirectional`.
  - **Multi-Stop Visit Order:** Exact Held-Karp DP (`dijkstra_exact_tsp`) for `<= 8` unique stop nodes; deterministic Nearest-Neighbor + 2-Opt (`dijkstra_nn_2opt`) for `> 8` stops.
  - **Explicit Fallback:** Returns `routeMode: 'fallback_code_order'` with `missingLocationCodes` / `unreachableLocationCodes` whenever spatial data is incomplete or disconnected.
- **Wave Picking ([wave.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wave/wave.service.ts)):** Freezes spatial route snapshot on `releaseWave` and orders `consolidatedLines` accordingly.
- **Dynamic Slotting ([slotting.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/slotting/slotting.service.ts)):** Computes round-trip travel distance (`2 * shortestPath`) for current vs proposed bins only when both are mapped and reachable.

---

## 4. API & Frontend Changes
- **Contracts:** [routing.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/routing/routing.contract.ts), [wave.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wave/wave.contract.ts), [slotting.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/slotting/slotting.contract.ts).
- **Backend:** [routing.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/routing/routing.repository.ts), [routing.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/routing/routing.service.ts), [routing.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/routing/routing.routes.ts), [app.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts).
- **Frontend:** [routingClient.ts](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/routingClient.ts), [SpatialRoutingPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/routing/SpatialRoutingPage.tsx) (`/routing`), [App.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/app/App.tsx), [AppShell.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/layouts/AppShell.tsx), [WaveDetailPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/picking/WaveDetailPage.tsx), [SlottingWorkspacePage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/slotting/SlottingWorkspacePage.tsx).

---

## 5. Verification & Limitations
- **Backend Tests** ([routing.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/routing.postgres.test.ts)): Pure graph unit test + live PostgreSQL integration tests (`4/4` passed).
- **Frontend UI Tests** ([SpatialRouting.test.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/test/SpatialRouting.test.tsx)): `1/1` passed (`jsdom`, mocked `fetch`).
- **Workspace Typecheck & Build:** Passed (`exit 0`) across all 5 workspaces.
- **Limitations:** Exact TSP (`dijkstra_exact_tsp`) is capped at `<= 8` unique stop nodes (larger routes use `dijkstra_nn_2opt`); vertical `coord_z` elevation penalty is stored on locations but 2D floor pathway distance is used for travel calculations.
