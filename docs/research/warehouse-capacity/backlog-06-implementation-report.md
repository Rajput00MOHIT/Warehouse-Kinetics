# Backlog 06 (Task #45 · `R02`, `DM-01`, `DM-05`, `DM-17`) — Warehouse Capacity & Environmental Rules Implementation Report

**Canonical Task Number:** Task #45  
**Source References:** `R02`, `DM-01`, `DM-05`, `DM-17`  
**Status:** Complete  
**Date:** 2026-12-01

---

## 1. Existing-State Findings & Ownership Preservation
- `WH-01` (`locations`, `zones`, `warehouses`) already owned location master and basic `max_weight`, `max_volume`, `max_units`, `capacity_enforcement`, `environment_type`, and `hazard_class`.
- `Task #44` (`products`) already owned product storage temperature, humidity, food-grade, secure storage, segregation group, and dimensions/weight.
- Task #45 added usable capacity, separate-measure occupancy/utilization, zone/location environmental thresholds, deterministic compatibility evaluation, environmental readings/violations, and operational enforcement in `WH-07` (and `Task #43` cross-dock staging) without duplicating `WH-01`, `WH-06`, or `Task #44`.

---

## 2. Database Migrations & Execution Evidence
- **Migration:** [0038_warehouse_capacity_environmental.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0038_warehouse_capacity_environmental.sql)
  - Extended `zones` with `env_temp_min_c`, `env_temp_max_c`, `env_target_temp_c`, `env_humidity_min_pct`, `env_humidity_max_pct`, `is_food_grade`, `is_secure_storage`, `allowed_segregation_groups` and range constraints.
  - Extended `locations` with `usable_capacity_pct`, `max_pallets`, `max_cases`, `max_stack_height_cm`, `max_stack_layers`, `is_mixed_sku_allowed`, and location-level environmental overrides.
  - Created `environmental_readings` and `environmental_violations` (`open`, `acknowledged`, `investigating`, `resolved`, `closed`, optimistic `version`, `affected_sku_count`, `affected_qty_base`).
- **Execution Evidence:** `npm run migrate --workspace=@ops/api` applied `0038_warehouse_capacity_environmental.sql` cleanly.

---

## 3. Contracts, Backend, Web & Mobile Implementation
- **Contracts (`@ops/contracts`):** [capacity.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/capacity/capacity.contract.ts) exported from [index.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts).
- **Backend (`@ops/api`):**
  - [capacity.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/capacity/capacity.service.ts) and [capacity.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/capacity/capacity.routes.ts) registered in [app.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts):
    - `GET /api/v1/capacity/overview`
    - `GET /api/v1/capacity/locations` (computes separate `volumeUtilizationPct`, `weightUtilizationPct`, `unitUtilizationPct` from `inventory_balances` + pending `internal_movement_tasks`, adjusted by `usableCapacityPct`)
    - `PATCH /api/v1/capacity/locations/:locationId` & `PATCH /api/v1/capacity/zones/:zoneId`
    - `POST /api/v1/capacity/compatibility-check`
    - `POST /api/v1/capacity/environmental-readings`, `GET /api/v1/capacity/environmental-violations`, `PATCH /api/v1/capacity/environmental-violations/:violationId` (never mutates `inventory_balances`)
  - Integrated into `Wh07Service.postMovementExecution` in [wh07.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh07/wh07.service.ts), protecting both internal movements and `Task #43` cross-dock staging.
- **Web Workspace (`@ops/web`):**
  - [capacityClient.ts](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/capacityClient.ts) and [CapacityEnvironmentalPage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/capacity/CapacityEnvironmentalPage.tsx), wired at `/capacity-environment` (`WH-CAPACITY`) in [App.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/app/App.tsx) and [AppShell.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/layouts/AppShell.tsx).
- **Mobile Scan (`@ops/scan-web`):**
  - Added read-only [ScanLocationCheckPage.tsx](file:///Users/webkorps/Desktop/new%20product/scan-web/src/features/capacity/ScanLocationCheckPage.tsx) at `/location-check` (`WH05_EXECUTE_ROLES`) in [App.tsx](file:///Users/webkorps/Desktop/new%20product/scan-web/src/app/App.tsx) and [ScanHubPage.tsx](file:///Users/webkorps/Desktop/new%20product/scan-web/src/features/hub/ScanHubPage.tsx).

---

## 4. Verification Results
- **Backend Live PostgreSQL Integration Tests:** [capacity.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/capacity.postgres.test.ts) (**3/3 passed**) and regression [crossdock.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/crossdock.postgres.test.ts) (**4/4 passed**).
- **Frontend UI Test:** [CapacityEnvironmentalPage.test.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/test/CapacityEnvironmentalPage.test.tsx) — **1/1 passed**.
- **Monorepo Typecheck & Build:** `npm run typecheck && npm run build` across all 5 workspaces (`@ops/contracts`, `@ops/ui`, `@ops/api`, `@ops/web`, `@ops/scan-web`).

---

## 5. Known Limitations & Deferred Capabilities
- Physical IoT sensor gateway polling/telemetry ingestion is deferred; `environmental_readings` provides the manual/API foundation.
- Automatic inventory quarantine/disposal on environmental breaches is intentionally excluded (`WH-06` / `WMS-DAMAGE01` retain ownership).
