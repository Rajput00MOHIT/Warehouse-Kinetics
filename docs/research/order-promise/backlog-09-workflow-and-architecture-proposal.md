# Backlog 09 — Workflow & Architecture Proposal (`R05` / `DM-08`)

**Task:** Task #48 (Backlog 09) — Order Promise & Release Optimization  
**Source References:** `R05`, `DM-08`  
**Design Date:** 2026-12-02

---

## 1. Architectural Principle

Extend `WH-08` Order & Fulfillment with an additive **Order Promise & Release Optimization** module (`orderPromise`) that evaluates shelf-life eligibility, delivery/cutoff priority, and warehouse execution capacity **before** delegating actual order release to `Wh08Service.releaseToPicking`. Promise evaluation never reserves or mutates `inventory_balances`.

---

## 2. Additive Schema (`0041_order_promise_release.sql`)

1. **`outbound_orders` Extensions:**
   - `requested_delivery_date DATE`
   - `promised_delivery_date DATE`
   - `cutoff_at TIMESTAMPTZ`
   - `promise_status VARCHAR(32)` (`not_evaluated`, `eligible`, `partial_eligible`, `blocked_inventory`, `blocked_shelf_life`, `blocked_hold`, `deferred_capacity`)
   - `last_promise_evaluated_at TIMESTAMPTZ`
2. **`client_shelf_life_rules`:**
   - Warehouse + client (+ optional product) MRSL rules (`min_remaining_shelf_life_days`, `min_remaining_shelf_life_pct`, `allow_missing_expiry`, `allow_override`, `is_active`).
3. **`order_release_policies`:**
   - Warehouse (+ optional client) cutoff & capacity limits (`cutoff_time_local`, `approach_window_minutes`, `max_active_pick_tasks`, `max_active_pack_tasks`, `max_pending_release_orders`, `allow_urgent_bypass_capacity`, `is_active`).
4. **`order_promise_evaluations`:**
   - Immutable evaluation snapshot per order evaluation (`promise_status`, `priority_tier`, `priority_reason`, `cutoff_status`, `total_ordered_qty`, `total_eligible_qty`, `total_shortfall_qty`, `shelf_life_passed`, `capacity_passed`, `blocking_reasons`, `line_evaluations`).
5. **`order_release_decisions`:**
   - Immutable release/deferral audit log (`released`, `deferred_capacity`, `blocked_inventory`, `blocked_shelf_life`, `blocked_cutoff`, `blocked_hold`, `re_evaluated_ready`) with live `workload_snapshot`.

---

## 3. Core Workflows

### 3.1 Customer Shelf-Life Eligibility Evaluation
- **Rule Resolution:** Product-specific client rule overrides client-wide rule, which overrides `products.min_remaining_shelf_life_days`.
- **Lot Classification:** Each `inventory_balances` row for the SKU in the warehouse is classified against the target reference date (`promised_delivery_date` or `requested_delivery_date` or `CURRENT_DATE`) as:
  - `eligible`
  - `below_shelf_life`
  - `expired`
  - `missing_expiry` (when `track_expiry = true` and `expiry_date IS NULL`, unless `allow_missing_expiry = true`)
  - `non_available_state` (`quarantined`, `blocked`, `damaged`)
  - `fully_reserved` (`on_hand - reserved <= 0`)
- **Exception & Override:** If `outbound_order_lines.shelf_life_override_approved_by` is present (non-self approved in `WH-08`) and rule `allow_override = true`, non-expired lots below MRSL may be counted as eligible; expired stock (`remainingDays < 0`) is never eligible.

### 3.2 Delivery & Cutoff Prioritization
- Uses `warehouses.timezone`, `order_release_policies.cutoff_time_local`, `order.cutoff_at`, `order.requested_delivery_date`, `order.promised_delivery_date`, and `order.priority`.
- Computes `cutoffStatus`: `missed`, `approaching`, `on_track`, or `not_configured`.
- Computes `priorityTier`: `blocked` (if inventory/shelf-life/hold fails), `urgent` (if `order.priority === 'urgent'` or missed/imminent cutoff), `due_today`, `approaching_cutoff`, or `standard`, always with an explainable `priorityReason`.

### 3.3 Capacity-Based Release Throttling
- Queries live workload counts (`activePickTasks`, `activePackTasks`, `activeWaves`, `pendingReplenishments`, `activeWorkItems`, `checkedInWorkers`, `pendingReleaseOrders`).
- Compares against configured `order_release_policies` thresholds (`max_active_pick_tasks`, `max_active_pack_tasks`, `max_pending_release_orders`).
- When capacity is exhausted (and not `allow_urgent_bypass_capacity` for an `urgent` order), `evaluateAndReleaseOrder` records `deferred_capacity` in `order_release_decisions`, updates `outbound_orders.promise_status = 'deferred_capacity'`, and does **not** release to `WH-09`.
- When eligible and capacity permits, it delegates to `Wh08Service.releaseToPicking` inside/after validation and records `released` in `order_release_decisions`, preventing duplicate release on already-released orders (`409 CONFLICT`).

### 3.4 Deferred Order Re-Evaluation
- `reEvaluateDeferredOrders(warehouseId)` scans orders in `promise_status = 'deferred_capacity'` (not yet `released_to_picking` or `cancelled`), re-runs promise & capacity checks, and records `re_evaluated_ready` when unblocked (without auto-releasing unless explicitly requested).

---

## 4. Authorization & Isolation

- `GET /api/v1/order-promise/overview` & `GET /api/v1/order-promise/orders/:orderId`: `WH08_READ_ROLES` + `requireWarehouseAccess` / `assertWarehouseScope`.
- `POST /api/v1/order-promise/shelf-life-rules`, `POST /api/v1/order-promise/release-policies`, `POST /api/v1/order-promise/orders/:orderId/evaluate`, `POST /api/v1/order-promise/orders/:orderId/release`, `POST /api/v1/order-promise/re-evaluate`: `WH08_MANAGE_ROLES` (viewers strictly forbidden `403`).
