# Backlog 09 — Existing State Audit (`R05` / `DM-08`)

**Task:** Task #48 (Backlog 09) — Order Promise & Release Optimization  
**Source References:** `R05`, `DM-08`  
**Audit Date:** 2026-12-02  
**Execution Mode:** Development Only (Broad QA Deferred, Formal Closure Deferred)

---

## 1. Canonical Registration & Dependency Check

- **Task Number:** Task #48 is the next available canonical task number in `docs/roadmap/phase-status-and-roadmap.md` following Task #47 (Backlog 08 · `R04`, `DM-06`).
- **Preceding Tasks Verified:** Tasks #35–#47 are recorded in `docs/roadmap/phase-status-and-roadmap.md`.
- **Backlog 06 (`Task #45`, `R02`) Dependency Assessment:** Backlog 06 (`capacity.service.ts`, `0038_warehouse_capacity_environmental.sql`) owns **physical storage location/zone capacity** (volume/weight/unit utilization and environmental compatibility) rather than outbound order-release throughput capacity. Backlog 09 does not duplicate physical storage capacity; instead it reads authoritative operational execution queues (`pick_tasks`, `pack_tasks`, `pick_waves`, `replenishment_recommendations`, `work_items`, `shift_assignments`).
- **Backlog 08 (`Task #47`, `R04`) Dependency Assessment:** Backlog 08 (`countGovernance`) governs inventory counting without mutating `inventory_balances`; any count-approved adjustments continue to flow through `WH-06` `inventory_ledger_entries`, which Backlog 09's live availability evaluation respects.

---

## 2. Existing Capabilities by Workstream

### 2.1 Order Management (`WH-02`, `WH-08`)
- **Already Implemented:**
  - `clients`, `client_warehouse_allocations`, `client_contracts` (`0003_wh02_client_contract_setup.sql`).
  - `outbound_orders` (`status`, `priority` in `normal | high | urgent`, `allow_partial_allocation`, `released_by`, `released_at`, `version`, `idempotency_key`) and `outbound_order_lines` (`ordered_base_qty`, `allocated_base_qty`, `shelf_life_override_requested_by`, `shelf_life_override_approved_by` with non-self approval constraint) in `0012_wh08_order_fulfillment.sql`.
  - `Wh08Service` manages order creation, confirmation, FIFO/FEFO/LIFO allocation, unallocation, and `releaseToPicking`.
- **Missing (`DM-08`):**
  - Order delivery commitment fields (`requested_delivery_date`, `promised_delivery_date`, `cutoff_at`, `promise_status`, `last_promise_evaluated_at`).
  - Pre-allocation promise evaluation workflow that explains eligibility without reserving stock.

### 2.2 Inventory & Shelf-Life (`WH-03`, `WH-06`, `WH-08`)
- **Already Implemented:**
  - `products` (`0006_wh03_product_master.sql`) has `track_expiry`, `shelf_life_days`, `min_remaining_shelf_life_days`, and `picking_rule` (`FIFO`, `FEFO`, `LIFO`).
  - `inventory_balances` tracks `stock_state` (`available`, `quarantined`, `blocked`, `damaged`), `on_hand_qty_base`, `reserved_qty_base`, `batch_number`, `serial_number`, `expiry_date`.
  - `Wh08Service.allocateOrder` checks `prod.min_remaining_shelf_life_days` unless a non-self `shelf_life_override_approved_by` exists.
- **Missing (`DM-08`):**
  - Client-specific (and client+SKU-specific) Minimum Remaining Shelf Life (MRSL) rules supporting both days and percentage of `shelf_life_days`.
  - Lot-level eligibility classification distinguishing: `eligible`, `below_shelf_life`, `expired`, `missing_expiry`, `quarantined_or_blocked`, and `already_reserved`.

### 2.3 Delivery & Cutoff Prioritization (`WH-01`, `WMS-WAVE01`)
- **Already Implemented:**
  - `warehouses` (`0001_wh01_warehouse_location_setup.sql`) stores `timezone`, `working_days`, and `shifts` JSONB.
  - `pick_waves` (`0030_wave_management.sql`) stores `cutoff_at` and `priority`.
- **Missing (`DM-08`):**
  - Warehouse/client order cutoff time-of-day (`HH:MM` in warehouse timezone) and approach window configuration.
  - Explainable priority tiering (`urgent`, `due_today`, `approaching_cutoff`, `standard`, `blocked`) and cutoff proximity/missed-cutoff detection.

### 2.4 Capacity-Based Release Throttling (`WMS-WORK01`, `WMS-WAVE01`, `WH-09`, `WH-10`, `WMS-LABOUR01`)
- **Authoritative Live Signals Available:**
  - `pick_tasks` (`status IN ('open','assigned','in_progress')`) — `WH-09`
  - `pack_tasks` (`status IN ('open','in_progress')`) — `WH-10`
  - `pick_waves` (`status IN ('released','in_progress')`) — `WMS-WAVE01`
  - `replenishment_recommendations` (`status IN ('suggested','planned','assigned','in_progress')`) — `WMS-REPLENISH01`
  - `work_items` (`status IN ('queued','assigned','in_progress')`) — `WMS-WORK01`
  - `shift_assignments` (`attendance_status = 'checked_in'`) — `WMS-LABOUR01`
- **Missing (`DM-08`):**
  - Configurable warehouse release capacity limits (`order_release_policies`) without arbitrary hardcoded defaults.
  - Controlled release throttling (`evaluateAndReleaseOrder`) that defers orders with `deferred_capacity` when limits are reached and delegates eligible releases to `Wh08Service.releaseToPicking`.
  - Auditable `order_promise_evaluations` and `order_release_decisions` history, plus `reEvaluateDeferredOrders`.

---

## 3. Data Quality Limitations & PO Decisions

- **No arbitrary defaults:** If a warehouse has not configured `max_active_pick_tasks`, `max_active_pack_tasks`, or `max_pending_release_orders`, capacity checks treat unconfigured dimensions as unconstrained (no invented limits) while still displaying live workload counts.
- **Shelf-life percentage rule:** Requires `products.shelf_life_days` to convert `min_remaining_shelf_life_pct` into days; if `shelf_life_days` is null when a percentage rule applies, the line records an explainable configuration/expiry limitation rather than silently passing.
