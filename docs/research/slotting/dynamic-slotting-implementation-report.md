# Task #36 (`WMS-SLOT01`) — Dynamic Slotting & Intelligent Re-slotting Implementation Report

**Task:** Task #36 (`WMS-SLOT01`)  
**Date:** 2026-12-01  
**Status:** Complete (`DEVELOPMENT COMPLETE`)

---

## 1. Existing-State Findings
- `WH-01` (`locations`, `zones`) already models `environment_type`, `hazard_class`, `is_leaf_storable`, `is_putaway_eligible`, `is_picking_eligible`, `max_units`, `max_weight`, `client_allocation_override`, and `status`.
- `WH-03` (`products`) models `environment_type`, `hazard_class`, `weight_kg`, and dimensions.
- `WH-06` (`inventory_balances`, `inventory_ledger_entries`) provides authoritative balances and 30-day `pick_out` movement history.
- `WH-07` (`replenishment_slotting_rules` and `Wh07Service.executeAdHocTransfer`) provides min/max replenishment rules and atomic, idempotent bin-to-bin relocations.
- Missing: automated warehouse-wide slotting analysis (`slotting_analysis_runs`), explainable re-slotting recommendations (`slotting_recommendations`), approval/rejection lifecycle, stale revalidation, and a dedicated Dynamic Slotting workspace.

---

## 2. Implemented Capabilities & Architecture
- **Migration [0031_dynamic_slotting.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0031_dynamic_slotting.sql):** Added `slotting_analysis_runs` and `slotting_recommendations` (`uq_slotting_active_rec`).
- **Contracts [slotting.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/slotting/slotting.contract.ts)** & **[index.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts):** Exported `SlottingAnalysisRun`, `SlottingRecommendation`, `SlottingSummary`, and validation schemas.
- **Backend ([slotting.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/slotting/slotting.repository.ts), [slotting.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/slotting/slotting.service.ts), [slotting.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/slotting/slotting.routes.ts), [app.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts)):**
  - Deterministic, explainable analysis engine using 30-day `WH-06` `pick_out` velocity (`A` >= 5 picks, `B` >= 2 picks, `C` < 2 picks), `zone_mismatch`, `over_capacity`, and `velocity_mismatch` detection.
  - Lifecycle: `draft` -> `approved` / `rejected` -> `executed` / `stale` / `failed`.
  - Pre-execution stale revalidation checks current available balance, destination status, and unit capacity before delegating to `Wh07Service.executeAdHocTransfer` (`WH-06` `internal_transfer_out` + `internal_transfer_in`).
- **Frontend ([slottingClient.ts](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/slottingClient.ts), [SlottingWorkspacePage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/slotting/SlottingWorkspacePage.tsx), [App.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/app/App.tsx), [AppShell.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/layouts/AppShell.tsx)):**
  - Added `/slotting` (`WH-SLOT`) workspace with KPI cards, `Run Slotting Analysis`, `Recommendations` and `Analysis Runs` tabs, multi-facet filters, and Review/Approve/Reject/Execute Drawer.

---

## 3. Verification & Limitations
- **Backend Live PostgreSQL Tests** ([slotting.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/slotting.postgres.test.ts)): `4/4` passed.
- **Frontend UI Tests** ([SlottingPage.test.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/test/SlottingPage.test.tsx)): `1/1` passed (`jsdom`, mocked `fetch`).
- **Workspace Typecheck & Build** (`npm run typecheck && npm run build`): Passed (`exit 0`) across all 5 workspaces.
- **Limitations:** Physical travel-distance coordinates (X/Y/Z bin coordinates) are not modeled on `locations`, so velocity recommendations rely on `is_picking_eligible` forward-location placement and 30-day `pick_out` counts rather than fabricated travel-time savings.
