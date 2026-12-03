# WH14-B01 — Workflows, KPI Definitions & Reporting Architecture Proposal

**Module:** WH-14 — Operational Reporting & Analytics  
**Checkpoint:** WH14-B01 — Workflows, KPI Definitions & Reporting Architecture Proposal  
**Execution Type:** Research, workflow definition, KPI specification, and architecture proposal  
**Implementation Status:** Not authorized (proposal-only; no schema, contract, backend, frontend, or RBAC changes)  
**Readiness Verdict:** `READY FOR WH14-B02`

---

## 1. Preflight Evidence & Canonical Checkpoint Confirmation

- **Canonical Roadmap Confirmation:** `docs/roadmap/phase-status-and-roadmap.md` confirms `WH-13 — Billing & Financial Reconciliation` is formally closed at `WH13-G01` (`CLOSED WITH DOCUMENTED LIMITATIONS`, `2026-11-27`) and `WH-14` is the next authorized module. `WH14-A01` established `READY WITH BLOCKING DECISIONS` and recommended `WH14-B01` as the next checkpoint.
- **Exact Source Files Inspected:**
  - `docs/roadmap/phase-status-and-roadmap.md`
  - `docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md`
  - `docs/governance/RBAC_MATRIX.md`
  - `docs/research/wms-rd-01-operational-research-discovery.md`
  - `docs/research/wh-13/wh13-g01-formal-module-closure-report.md`
  - `docs/research/wh-14/wh14-a01-domain-research-and-existing-state-audit.md`
  - `packages/contracts/src/common/roles.ts`
  - `backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql` through `0017_wh13_billing_reconciliation.sql` (verified table names, column names, status enums, check constraints, and timestamp fields across `WH-01`–`WH-13`).

---

## 2. A01 Findings Traceability

All `WH14-A01` findings are preserved as baseline constraints for this proposal:

| A01 Finding | Preserved Constraint in WH14-B01 |
| --- | --- |
| No `wh14` backend module, frontend feature directory, CSV/PDF export engine, or client portal exists | `WH-14` is designed greenfield as a read-only analytical layer; `wh03.csv.ts` / `wh03.import.ts` (import-only) and `wh11` single-shipment dispatch summary are not treated as reporting engines. |
| `WH-13` owns billing statements & daily `billing_storage_snapshots` | `WH-14` consumes `WH-13` outputs read-only and never recalculates charges, rates, or taxes. |
| Throughput, cycle-time, stock-state, ageing, cycle-count, exception, and `WH-13` billing KPIs are available | Grounded directly in verified columns (`completed_at`, `placed_at`, `picked_at`, `sealed_at`, `dispatched_at`, `received_at`, `approved_at`, `first_received_at`, `expiry_date`, `variance_qty_base`). |
| Historical inventory occupancy (`billing_storage_snapshots`) begins at `WH-13` activation | Pre-WH13 daily occupancy is not natively stored and would require `inventory_ledger_entries` replay (explicitly flagged in `OQ-WH14-04`). |
| Location `max_weight`/`max_volume`/dims & product/package `weight_kg`/dims are nullable | Physical utilization KPIs are classified `Available with limitation` and must exclude or flag unconfigured SKUs/locations. |
| `outbound_orders` has `priority` (`normal`, `high`, `urgent`) but no `promised_ship_at` / `sla_due_at` | True Order SLA On-Time % is classified `Requires instrumentation` (`OQ-WH14-05`) and is excluded from v1 unless instrumented. |
| `products` has no unit cost / valuation column | Inventory financial valuation / COGS is classified `Not currently feasible` (`OQ-WH14-06`). |
| Auth/RBAC is `warehouse_id`-scoped with 9 canonical roles; no `client_id` user scope exists | External client self-service is classified `Requires instrumentation` (`OQ-WH14-01`) and cannot be enabled without a concrete client-isolation model. |

---

## 3. Reporting Audience & Workflow Matrix

### A. Warehouse Operator / Supervisor (`receiving_operator`, `picking_operator`, `operations_supervisor`, `inventory_controller`)

| Workflow | User & Role | Business Question | Report / View | Required Filters | Freshness | Available Action | Permission Boundary | Known Limitation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **WF-OP-01: Shift Throughput & Task Backlog** | `operations_supervisor`, `inventory_controller` | How many receipts, putaways, picks, packs, and dispatches completed this shift/day vs. still open? | Operational Shift Summary & Backlog View | `warehouse_id`, `date_range` (UTC/local per `OQ-WH14-08`), `client_id` (opt), `stage` | Near real-time (on-demand query) | Drill-down link to existing `WH-04`–`WH-11` task queues | Scoped to assigned `warehouse_id`; no `WH-13` financial rates/totals | No `shift_id` table exists; shift windows must be filtered by timestamp range. |
| **WF-OP-02: Exception & Ageing Queue** | `operations_supervisor`, `inventory_controller`, `receiving_operator` (inbound/returns), `picking_operator` (pick/putaway) | Which open exceptions (`receipt_discrepancies`, `putaway_exceptions`, `pick_exceptions`, `pack_exceptions`, `dispatch_exceptions`, `return_exceptions`) are ageing? | Cross-Stage Exception & Ageing Report | `warehouse_id`, `module_stage`, `resolution_status`, `age_bucket`, `client_id` (opt) | Near real-time | Deep-link to owning module exception screen to resolve | Scoped to `warehouse_id`; floor operators see only stages they can access in `RBAC_MATRIX.md` | Some exceptions lack dedicated `resolved_at`; ageing uses `created_at` to `NOW()`. |
| **WF-OP-03: Inventory Ageing & Expiry Watchlist** | `inventory_controller`, `operations_supervisor` | Which on-hand stock is approaching `expiry_date` or sitting oldest since `first_received_at`? | Stock Ageing & Expiry Exposure View | `warehouse_id`, `client_id`, `stock_state`, `expiry_window_days`, `zone_id` | Near real-time | Deep-link to `WH-06` / `WH-07` for cycle count or movement | Scoped to `warehouse_id`; read-only | `expiry_date` is populated only for expiry-tracked SKUs (`track_expiry = true`). |

### B. Warehouse Manager / Owner (`warehouse_manager`, `warehouse_owner`, `warehouse_admin`)

| Workflow | User & Role | Business Question | Report / View | Required Filters | Freshness | Available Action | Permission Boundary | Known Limitation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **WF-MGR-01: Warehouse Performance & Cycle-Time Trends** | `warehouse_manager`, `warehouse_owner`, `warehouse_admin` | How are inbound-to-stock and order-to-ship cycle times and daily throughput trending across periods? | Executive Operational Trends Dashboard | `warehouse_id` (multi-warehouse for `owner`/`admin`), `date_range`, `granularity` (`day`/`week`/`month`), `client_id` (opt) | Periodic/on-demand (≤15 min or live) | Export CSV (if approved in `OQ-WH14-02`) | `warehouse_manager` scoped to `user_warehouse_scopes`; `owner`/`admin` global | True SLA On-Time % unavailable without `promised_ship_at` (`OQ-WH14-05`). |
| **WF-MGR-02: Stock-State & Cycle-Count Accuracy Review** | `warehouse_manager`, `warehouse_owner`, `warehouse_admin`, `inventory_controller` | What % of stock is `available` vs. `damaged`/`quarantined`/`blocked`, and what is our cycle-count variance rate? | Inventory Health & Accuracy Report | `warehouse_id`, `client_id`, `date_range`, `stock_state` | Near real-time | Drill-down to `WH-06` adjustments/cycle counts | Warehouse-scoped (or global for `owner`/`admin`) | Historical daily stock-state trends exist only from `WH-13` snapshot activation or ledger replay. |
| **WF-MGR-03: Capacity & Physical Utilization Review** | `warehouse_manager`, `warehouse_owner`, `warehouse_admin` | Which zones/locations are most utilized by bin occupancy, weight, or volume? | Space & Bin Utilization Report | `warehouse_id`, `zone_id`, `date_range` | Daily EOD (`billing_storage_snapshots`) + live `inventory_balances` | None (advisory) | Warehouse-scoped (or global for `owner`/`admin`) | `max_weight`, `max_volume`, and SKU `weight_kg`/dims are nullable; shows coverage % alongside utilization. |

### C. Finance Manager (`finance_manager`, `warehouse_owner`, `warehouse_admin`)

| Workflow | User & Role | Business Question | Report / View | Required Filters | Freshness | Available Action | Permission Boundary | Known Limitation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **WF-FIN-01: Revenue & Charge-Category Summary** | `finance_manager`, `warehouse_owner`, `warehouse_admin` | What is our billed revenue by client, warehouse, period, and charge category (`billing_activity_catalog`)? | Billing & Revenue Analytics View | `warehouse_id`, `client_id`, `period_start`–`period_end`, `statement_status` | Live / post-billing-run | Deep-link to `WH-13` `/billing/statements/:statementId` | Restricted to financial roles (`finance_manager`, `warehouse_owner`, `warehouse_admin`) | Reads `WH-13` `billing_statements` / `billing_statement_lines` / `billing_adjustments` directly; never recalculates. |
| **WF-FIN-02: Operational-to-Billing Reconciliation View** | `finance_manager`, `warehouse_owner`, `warehouse_admin` | Do operational activity counts (receipts, picks, packs, dispatches, bin-days) match `billable_events` & `held_missing_rate` holds? | Activity-to-Billing Reconciliation Report | `warehouse_id`, `client_id`, `date_range`, `billing_status` | Live / post-ingestion | Deep-link to `WH-13` Rate Holds (`Re-rate`) | Financial roles only; global warehouse access for `finance_manager`/`owner`/`admin` | Does not recompute `WH-13` pricing; surfaces event counts vs. `billable_events` status counts. |

### D. Client-Facing Reporting (Internal Account View Now vs. External Client Self-Service)

- **Minimum Useful Read-Only Operational Report Set:**
  1. **Client Inventory Snapshot & Ageing** (SKU, `stock_state`, `on_hand_qty_base`, `reserved_qty_base`, `expiry_date`, `first_received_at`)
  2. **Client Inbound & Receipt Status** (`inbound_orders`, `receipts`, accepted vs. damaged qty)
  3. **Client Order Fulfillment & Dispatch Status** (`outbound_orders`, `shipments.status`, `dispatched_at`)
  4. **Client Returns & Disposition Summary** (`rma_requests`, `return_inspections.grade`, `disposition_action`)
  5. **Client Billing Statement Summary** (`WH-13` finalized `billing_statements` only—never draft/internal rate holds)
- **What Can Be Safely Exposed Today (Warehouse-Scoped):** Internal roles (`warehouse_manager`, `warehouse_owner`, `finance_manager`, `viewer`) can filter the above views by a single `client_id` within an authorized `warehouse_id` and export a client-filtered report for manual distribution.
- **Required Model for True External Client Self-Service (`OQ-WH14-01`):** Requires: (a) a new `client_viewer` role (or external portal user type), (b) a `user_client_scopes` join table binding `user_id` → `(warehouse_id, client_id)` with `hasGlobalClientAccess = false`, (c) mandatory server-side `client_id = ANY(user.clientIds)` enforcement on every `WH-14` query, and (d) exclusion of internal-only fields (other clients' data, internal bin topology if restricted, draft billing runs, operator PII).

---

## 4. KPI Definition Catalogue

> **Integrity Rules Enforced:** All timestamps are stored in `TIMESTAMPTZ` (UTC); period-bucketing timezone is governed by `OQ-WH14-08`. Throughput counts are never labeled "productivity" (no labour-hours denominator exists). `WH-13` totals are never recalculated.

### Group 1: Receiving & Inbound
- **KPI-REC-01: Inbound Units Received (Throughput)**
  - *Purpose:* Measure accepted and damaged inbound unit volume. *Audience:* Ops Supervisor, Warehouse Manager, Client.
  - *Numerator / Denominator:* `SUM(receipt_lines.accepted_qty_base + receipt_lines.damaged_qty_base)` / N/A (throughput count).
  - *Formula:* `SUM(accepted_qty_base + damaged_qty_base)` for completed receipts.
  - *Sources:* `receipts` (`status`, `completed_at`, `warehouse_id`, `client_id`), `receipt_lines` (`accepted_qty_base`, `damaged_qty_base`).
  - *Inclusion/Exclusion:* Include `receipts.status = 'completed'`; exclude `draft`/`in_progress`/`cancelled`.
  - *Timestamp:* `receipts.completed_at`. *Period/TZ:* UTC stored; bucketed per `OQ-WH14-08`. *Grain:* Warehouse, Client, SKU, Day/Period.
  - *Retries/Duplicates/Late Events:* Idempotent by `receipt_id`; late-completed receipts appear in their `completed_at` bucket.
  - *Historical Availability:* Full since `WH-04` launch. *Limitations:* Reflects base UOM only. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.
- **KPI-REC-02: Inbound Damage Rate (%)**
  - *Purpose:* Track supplier/carrier damage at receiving dock. *Audience:* Ops Supervisor, Inventory Controller, Warehouse Manager.
  - *Numerator / Denominator:* `SUM(receipt_lines.damaged_qty_base)` / `SUM(receipt_lines.accepted_qty_base + receipt_lines.damaged_qty_base)`.
  - *Formula:* `(Numerator / NULLIF(Denominator, 0)) * 100`.
  - *Sources:* `receipts`, `receipt_lines`. *Inclusion:* `receipts.status = 'completed'`. *Timestamp:* `receipts.completed_at`. *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, SKU, Period.
  - *Retries/Cancellations:* Cancelled receipts excluded. *Historical:* Full. *Limitations:* Excludes unapproved draft counts. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.

### Group 2: Putaway & Storage
- **KPI-PUT-01: Putaway Units Placed (Throughput)**
  - *Purpose:* Measure completed dock-to-bin placement volume. *Audience:* Ops Supervisor, Warehouse Manager.
  - *Numerator / Denominator:* `SUM(putaway_placements.placed_qty_base)` / N/A.
  - *Formula:* `SUM(placed_qty_base)`.
  - *Sources:* `putaway_placements` (`placed_qty_base`, `placed_at`, `warehouse_id`, `client_id`), `putaway_tasks` (`status`).
  - *Inclusion:* All posted placements (exclude cancelled tasks). *Timestamp:* `putaway_placements.placed_at`. *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Zone, Period.
  - *Retries/Late Events:* Immutable placement rows; late placements reflect `placed_at`. *Historical:* Full. *Limitations:* None. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.
- **KPI-PUT-02: Dock-to-Stock Cycle Time (Hours)**
  - *Purpose:* Measure elapsed time from receipt completion to final putaway placement. *Audience:* Warehouse Manager, Ops Supervisor.
  - *Numerator / Denominator:* `AVG(EXTRACT(EPOCH FROM (putaway_tasks.completed_at - receipts.completed_at)) / 3600.0)` / N/A (mean/p90 hours).
  - *Formula:* Mean & P90 of `(putaway_tasks.completed_at - receipts.completed_at)` in hours.
  - *Sources:* `putaway_tasks` (`receipt_id`, `completed_at`, `status`), `receipts` (`id`, `completed_at`).
  - *Inclusion:* `putaway_tasks.status = 'completed'` AND `receipts.status = 'completed'`; exclude `cancelled`/`exception_hold`.
  - *Timestamp:* `putaway_tasks.completed_at`. *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Period.
  - *Retries/Late Events:* Task-level completion timestamp is non-null when `status = 'completed'`. *Historical:* Full. *Limitations:* Clock runs continuously (no shift-calendar exclusion). *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.
- **KPI-STR-01: Physical Weight / Volume Utilization (%)**
  - *Purpose:* Estimate warehouse capacity usage against configured location limits. *Audience:* Warehouse Manager, Owner.
  - *Numerator / Denominator:* `SUM(inventory_balances.on_hand_qty_base * products.weight_kg)` / `SUM(locations.max_weight)` (and analogously for volume).
  - *Formula:* `(Occupied Weight or Volume / Configured Max Capacity) * 100`.
  - *Sources:* `inventory_balances`, `products` (`weight_kg`, dimensions), `locations` (`max_weight`, `max_volume`, `is_leaf_storable`, `status`).
  - *Inclusion:* Active storable leaf locations with non-null capacity and SKUs with non-null weight/dims.
  - *Timestamp:* Current snapshot (`NOW()`). *Period/TZ:* Point-in-time UTC. *Grain:* Warehouse, Zone.
  - *Retries/Duplicates:* Snapshot table. *Historical:* Current only. *Limitations:* `max_weight`, `max_volume`, and `weight_kg`/dims are **nullable**; must display `% of SKUs/locations with configured dimensions`. *Feasibility:* **Available with limitation**. *Decision:* None.

### Group 3: Inventory Control
- **KPI-INV-01: Current Stock-State Distribution**
  - *Purpose:* Visibility into `available`, `quarantined`, `blocked`, and `damaged` stock. *Audience:* Inventory Controller, Warehouse Manager, Client.
  - *Numerator / Denominator:* `SUM(on_hand_qty_base)` by `stock_state` / `SUM(on_hand_qty_base)` total.
  - *Formula:* Qty and % share per `stock_state` (`available`, `quarantined`, `blocked`, `damaged`), plus `reserved_qty_base`.
  - *Sources:* `inventory_balances` (`warehouse_id`, `client_id`, `product_id`, `stock_state`, `on_hand_qty_base`, `reserved_qty_base`).
  - *Inclusion:* `on_hand_qty_base > 0`. *Timestamp:* Live snapshot (`NOW()`). *Period/TZ:* Current state. *Grain:* Warehouse, Client, SKU, Stock State.
  - *Retries/Late Events:* `WH-06` transactional balance authority. *Historical:* Current only (see `KPI-INV-04` for history). *Limitations:* Not a historical time series. *Feasibility:* **Available**. *Decision:* None.
- **KPI-INV-02: Inventory Ageing & Expiry Exposure**
  - *Purpose:* Flag slow-moving stock (`first_received_at`) and near-expiry/expired stock (`expiry_date`). *Audience:* Inventory Controller, Client.
  - *Numerator / Denominator:* `SUM(on_hand_qty_base)` grouped by age bucket (`0-30`, `31-60`, `61-90`, `90+` days) and expiry window (`expired`, `<=30d`, `31-90d`, `>90d`).
  - *Formula:* Bucketed `SUM(on_hand_qty_base)` using `(CURRENT_DATE - first_received_at::date)` and `(expiry_date - CURRENT_DATE)`.
  - *Sources:* `inventory_balances` (`first_received_at`, `expiry_date`, `on_hand_qty_base`), `products` (`track_expiry`).
  - *Inclusion:* `on_hand_qty_base > 0` (expiry buckets apply where `expiry_date IS NOT NULL`).
  - *Timestamp:* Live snapshot (`NOW()`). *Period/TZ:* UTC date comparison. *Grain:* Warehouse, Client, SKU, Bucket.
  - *Retries/Cancellations:* N/A (snapshot). *Historical:* Current only. *Limitations:* `expiry_date` null for non-expiry SKUs. *Feasibility:* **Available**. *Decision:* None.
- **KPI-INV-03: Cycle-Count Inventory Accuracy (%)**
  - *Purpose:* Measure physical-to-system inventory accuracy from blind cycle counts. *Audience:* Inventory Controller, Warehouse Manager.
  - *Numerator / Denominator:* `COUNT(*) FILTER (WHERE COALESCE(variance_qty_base, 0) = 0)` / `COUNT(*)` (line-level) and `1 - (SUM(ABS(variance_qty_base)) / NULLIF(SUM(system_qty_snapshot), 0))` (unit-level).
  - *Formula:* Line Accuracy % and Unit Accuracy %.
  - *Sources:* `cycle_count_sessions` (`status`, `warehouse_id`), `cycle_count_lines` (`system_qty_snapshot`, `variance_qty_base`, `line_status`, `updated_at`).
  - *Inclusion:* `cycle_count_sessions.status = 'completed'` AND `cycle_count_lines.line_status = 'approved'`.
  - *Timestamp:* `cycle_count_sessions.updated_at` (or line approval). *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Session, Period.
  - *Retries/Cancellations:* Exclude `cancelled`/`rejected` lines. *Historical:* Full since `WH-06`. *Limitations:* Only measures counted locations, not uncounted bins. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.
- **KPI-INV-04: Historical Daily Inventory Occupancy (Units & Bin-Days)**
  - *Purpose:* Track daily storage occupancy trends over time. *Audience:* Warehouse Manager, Finance Manager, Client.
  - *Numerator / Denominator:* `SUM(billable_units)` and `SUM(billable_bin_days)` / N/A.
  - *Formula:* Daily sum from `billing_storage_snapshots` per `snapshot_date_utc`.
  - *Sources:* `billing_storage_snapshots` (`warehouse_id`, `client_id`, `snapshot_date_utc`, `stock_state`, `billable_units`, `billable_bin_days`).
  - *Inclusion:* All captured snapshot rows (note: `WH-13` snapshots exclude `quarantined` by default unless configured).
  - *Timestamp:* `snapshot_date_utc`. *Period/TZ:* UTC Date (`WH-13` standard). *Grain:* Warehouse, Client, Day.
  - *Retries/Duplicates:* Unique per `(warehouse_id, client_id, snapshot_date_utc, location_id, product_id, stock_state)`. *Historical:* **Only from WH-13 activation onward** unless ledger replay is approved. *Limitations:* Excludes `quarantined` in `WH-13` default capture; gaps exist if daily capture job was not run. *Feasibility:* **Available with limitation**. *Decision:* `OQ-WH14-04`.
- **KPI-INV-05: Inventory Financial Valuation (COGS / Stock Value)**
  - *Purpose:* Value on-hand stock in currency. *Audience:* Finance Manager, Owner.
  - *Formula:* `SUM(on_hand_qty_base * unit_cost)` — **Not currently computable**.
  - *Sources:* `inventory_balances` (qty exists); `products` (**unit cost absent**).
  - *Feasibility:* **Not currently feasible**. *Decision:* `OQ-WH14-06` (defer in v1 unless `products` cost instrumentation is added).

### Group 4: Replenishment & Movement
- **KPI-MOV-01: Internal Movement & Replenishment Completion Volume**
  - *Purpose:* Track completed bin-to-bin transfers and forward-pick replenishments. *Audience:* Ops Supervisor, Inventory Controller.
  - *Numerator / Denominator:* `SUM(moved_qty_base)` and `COUNT(*)` of completed tasks / N/A.
  - *Formula:* `SUM(moved_qty_base)` where `status = 'completed'`.
  - *Sources:* `internal_movement_tasks` (`warehouse_id`, `client_id`, `moved_qty_base`, `shortage_qty_base`, `status`, `completed_at`).
  - *Inclusion:* `status = 'completed'`; exclude `cancelled`. *Timestamp:* `completed_at`. *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Period.
  - *Retries/Late Events:* Task-level `completed_at` enforced by check constraint. *Historical:* Full since `WH-07`. *Limitations:* None. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.

### Group 5: Order Fulfillment
- **KPI-ORD-01: Order Allocation Fill Rate (%)**
  - *Purpose:* Measure % of ordered base quantity successfully allocated. *Audience:* Warehouse Manager, Inventory Controller, Client.
  - *Numerator / Denominator:* `SUM(outbound_order_lines.allocated_base_qty)` / `SUM(outbound_order_lines.ordered_base_qty)`.
  - *Formula:* `(Numerator / NULLIF(Denominator, 0)) * 100`.
  - *Sources:* `outbound_orders` (`status`, `created_at`, `warehouse_id`, `client_id`), `outbound_order_lines` (`ordered_base_qty`, `allocated_base_qty`, `line_status`).
  - *Inclusion:* `outbound_orders.status <> 'cancelled'` AND `line_status <> 'cancelled'`.
  - *Timestamp:* `outbound_orders.created_at`. *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Period.
  - *Retries/Cancellations:* Cancelled orders/lines excluded. *Historical:* Full since `WH-08`. *Limitations:* Reflects allocation, not physical pick/ship. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.
- **KPI-ORD-02: Order-to-Ship Cycle Time (Hours)**
  - *Purpose:* Measure end-to-end fulfillment lead time from order creation to carrier dispatch. *Audience:* Warehouse Manager, Owner, Client.
  - *Numerator / Denominator:* `AVG(EXTRACT(EPOCH FROM (shipments.dispatched_at - outbound_orders.created_at)) / 3600.0)` / N/A.
  - *Formula:* Mean & P90 of `(shipments.dispatched_at - outbound_orders.created_at)` in hours.
  - *Sources:* `outbound_orders` (`id`, `created_at`), `shipments` (`order_id`, `status`, `dispatched_at`).
  - *Inclusion:* `shipments.status = 'dispatched'`. *Timestamp:* `shipments.dispatched_at`. *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Priority, Period.
  - *Retries/Cancellations:* Active `1:1` non-cancelled shipment per order. *Historical:* Full since `WH-11`. *Limitations:* Includes non-working hours. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.
- **KPI-ORD-03: Order SLA On-Time Fulfillment (%)**
  - *Purpose:* Measure % of orders dispatched before contractual/promised cutoff. *Audience:* Warehouse Manager, Owner, Client.
  - *Formula:* `COUNT(dispatched_at <= promised_ship_at) / COUNT(*)` — **Not currently computable**.
  - *Sources:* `outbound_orders` lacks `promised_ship_at` / `sla_due_at` (only `priority` exists).
  - *Feasibility:* **Requires instrumentation**. *Decision:* `OQ-WH14-05`.

### Group 6: Picking & Wave Execution
- **KPI-PCK-01: Picked Units & Pick Task Completion (Throughput)**
  - *Purpose:* Track physical units picked and short-close rate. *Audience:* Ops Supervisor, Warehouse Manager.
  - *Numerator / Denominator:* `SUM(pick_executions.picked_qty_base)` (throughput); Short-Close Rate = `COUNT(*) FILTER (WHERE pick_tasks.status = 'short_closed') / COUNT(*) FILTER (WHERE pick_tasks.status IN ('completed', 'short_closed'))`.
  - *Formula:* Sum of `picked_qty_base`; % short-closed tasks.
  - *Sources:* `pick_executions` (`picked_qty_base`, `picked_at`), `pick_tasks` (`status`, `completed_at`, `updated_at`, `warehouse_id`, `client_id`).
  - *Inclusion:* Exclude `cancelled` tasks. *Timestamp:* `pick_executions.picked_at` (throughput), `pick_tasks.updated_at` (short-close). *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Period.
  - *Retries/Duplicates:* Append-only `pick_executions`. *Historical:* Full since `WH-09`. *Limitations:* Note: `pick_tasks.completed_at` is required for `completed`, while `short_closed` uses `updated_at`. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.

### Group 7: Packing & Parcel Handling
- **KPI-PAK-01: Sealed Packages & Packed Units (Throughput)**
  - *Purpose:* Measure packing station output. *Audience:* Ops Supervisor, Warehouse Manager.
  - *Numerator / Denominator:* `COUNT(pack_packages.id)` where `status = 'sealed'` and `SUM(pack_package_items.packed_qty_base)` / N/A.
  - *Formula:* Count of sealed cartons and sum of packed units.
  - *Sources:* `pack_packages` (`status`, `sealed_at`, `warehouse_id`), `pack_package_items` (`packed_qty_base`), `pack_tasks` (`client_id`).
  - *Inclusion:* `pack_packages.status = 'sealed'`; exclude `open` and `voided`. *Timestamp:* `pack_packages.sealed_at`. *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Period.
  - *Retries/Cancellations:* Voided packages excluded. *Historical:* Full since `WH-10`. *Limitations:* None. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.

### Group 8: Dispatch & Shipping
- **KPI-DSP-01: Dispatched Shipments & Packages (Throughput)**
  - *Purpose:* Measure outbound shipping volume. *Audience:* Ops Supervisor, Warehouse Manager, Client.
  - *Numerator / Denominator:* `COUNT(shipments.id)` and `COUNT(shipment_packages.id)` / N/A.
  - *Formula:* Count of dispatched shipments and linked packages.
  - *Sources:* `shipments` (`status`, `dispatched_at`, `warehouse_id`, `client_id`), `shipment_packages` (`shipment_id`).
  - *Inclusion:* `shipments.status = 'dispatched'`; exclude `cancelled`/`staged`/`exception_hold`. *Timestamp:* `shipments.dispatched_at`. *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Period.
  - *Retries/Duplicates:* Immutability trigger prevents re-dispatch. *Historical:* Full since `WH-11`. *Limitations:* Carrier delivery (`delivered`) is not tracked post-dispatch. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.

### Group 9: Returns & Reverse Logistics
- **KPI-RET-01: Return Intake & Disposition Breakdown**
  - *Purpose:* Track RMA volume, inspection grades (`A/B/C/D`), and restock vs. scrap/RTV rates. *Audience:* Inventory Controller, Warehouse Manager, Client.
  - *Numerator / Denominator:* `COUNT(return_inspections.id)` or `SUM(qty)` per `grade` / `disposition_action` over total inspected.
  - *Formula:* Volume and % share by `grade` (`grade_a_sellable`..`grade_d_scrap`) and `disposition_action` (`restock_available`, `keep_quarantined`, `mark_damaged`, `rework`, `rtv`, `scrap`).
  - *Sources:* `rma_requests` (`return_type`, `warehouse_id`, `client_id`), `return_receipts` (`received_at`), `return_inspections` (`grade`, `disposition_action`, `approved_at`, `created_at`).
  - *Inclusion:* Completed receipts and non-null dispositions. *Timestamp:* `return_receipts.received_at` (intake) / `COALESCE(approved_at, created_at)` (disposition). *Period/TZ:* Per `OQ-WH14-08`. *Grain:* Warehouse, Client, Return Type, Grade, Disposition.
  - *Retries/Cancellations:* Exclude cancelled RMAs. *Historical:* Full since `WH-12`. *Limitations:* None. *Feasibility:* **Available**. *Decision:* `OQ-WH14-08`.

### Group 10: Billing & Financial Reconciliation
- **KPI-FIN-01: Billed Revenue by Client & Charge Category**
  - *Purpose:* Summarize finalized and draft billing amounts directly from `WH-13`. *Audience:* Finance Manager, Warehouse Owner.
  - *Numerator / Denominator:* `SUM(billing_statements.total_amount)` (and `billing_statement_lines.line_amount` + `billing_adjustments.amount`) / N/A.
  - *Formula:* Authoritative sum of `WH-13` `billing_statements` (`total_amount`, `subtotal_amount`, `tax_amount`) and `billing_adjustments` (`approved` only).
  - *Sources:* `billing_statements`, `billing_statement_lines`, `billing_activity_catalog`, `billing_adjustments`.
  - *Inclusion:* Separate `finalized` from `draft`; exclude `void`/`cancelled`; include only `approved` adjustments.
  - *Timestamp:* `billing_statements.period_start` / `period_end` (UTC). *Period/TZ:* UTC (`WH-13` locked `OQ-WH13-07`). *Grain:* Warehouse, Client, Activity Category, Period.
  - *Retries/Duplicates:* `WH-13` immutability triggers guarantee finalized statement integrity. *Historical:* Full since `WH-13`. *Limitations:* Never recalculated by `WH-14`. *Feasibility:* **Available**. *Decision:* `OQ-WH14-07`.
- **KPI-FIN-02: Unbilled / Held Event Exposure**
  - *Purpose:* Surface `billable_events` in `pending` or `held_missing_rate` status. *Audience:* Finance Manager.
  - *Numerator / Denominator:* `COUNT(*)` and `SUM(quantity)` of `billable_events` by `status` / N/A.
  - *Formula:* Count & qty where `status IN ('pending', 'held_missing_rate')`.
  - *Sources:* `billable_events` (`warehouse_id`, `client_id`, `status`, `event_time`, `quantity`).
  - *Inclusion:* Exclude `voided`/`billed`. *Timestamp:* `event_time`. *Period/TZ:* UTC. *Grain:* Warehouse, Client, Activity Type.
  - *Historical:* Full since `WH-13`. *Limitations:* Does not estimate missing rate amounts. *Feasibility:* **Available**. *Decision:* `OQ-WH14-07`.

### Group 11: Exceptions & Operational Ageing
- **KPI-EXC-01: Open Exceptions Count & Age Profile**
  - *Purpose:* Surface unresolved operational blockers across `WH-04`–`WH-12`. *Audience:* Ops Supervisor, Warehouse Manager.
  - *Numerator / Denominator:* `COUNT(*)` where `resolution_status = 'open'` (or `status = 'open'` in `WH-04`/`WH-05`), bucketed by `NOW() - created_at`.
  - *Formula:* Count per module stage and age bucket (`<4h`, `4-24h`, `1-3d`, `>3d`).
  - *Sources:* `receipt_discrepancies`, `putaway_exceptions`, `pick_exceptions`, `pack_exceptions`, `dispatch_exceptions`, `return_exceptions`.
  - *Inclusion:* Unresolved/open exceptions only. *Timestamp:* `created_at` vs. `NOW()`. *Period/TZ:* Live UTC age. *Grain:* Warehouse, Client, Module Stage, Age Bucket.
  - *Historical:* Current open queue. *Limitations:* Historical MTTR (Mean Time to Resolve) is limited where exception tables lack a dedicated `resolved_at` timestamp. *Feasibility:* **Available**. *Decision:* None.

---

## 5. Data-Source & Module-Ownership Map

| Owning Module | Authoritative Tables | WH-14 Boundary Rule |
| --- | --- | --- |
| `WH-01` | `warehouses`, `zones`, `locations` | Read-only topology & nullable capacity denominators |
| `WH-02` | `clients`, `client_warehouse_allocations`, `client_contracts`, `rate_card_rules` | Read-only client dimension; `WH-14` does not evaluate rate cards |
| `WH-03` | `products`, `product_uoms`, `product_barcodes` | Read-only SKU attributes; no unit cost exists |
| `WH-04`–`WH-12` | Operational orders, tasks, executions, placements, shipments, RMAs, exceptions | Read-only operational event & status sources; `WH-14` never mutates tasks/orders |
| `WH-06` | `inventory_balances`, `inventory_ledger_entries`, `cycle_count_*`, `inventory_adjustments` | **Sole authority** for stock balances & ledger; `WH-14` never writes balances or ledger |
| `WH-13` | `billing_storage_snapshots`, `billable_events`, `billing_runs`, `billing_statements`, `billing_statement_lines`, `billing_adjustments` | **Sole authority** for billing, storage snapshot charges, and financial totals |
| `WH-14` *(proposed)* | Read-only analytical queries / optional summary/export job tables (if approved) | Analytical consumer only; zero operational mutations |

---

## 6. Historical Data & Refresh Policy Proposal

1. **Current-State Reports** (`KPI-INV-01`, `KPI-INV-02`, `KPI-STR-01`, `KPI-EXC-01`): Query live `inventory_balances` and open exception tables on demand. No historical backfill applies.
2. **Event-Based Historical Reports** (`KPI-REC-*`, `KPI-PUT-*`, `KPI-MOV-01`, `KPI-ORD-*`, `KPI-PCK-*`, `KPI-PAK-*`, `KPI-DSP-01`, `KPI-RET-*`): Query immutable/completed operational timestamps (`completed_at`, `placed_at`, `picked_at`, `sealed_at`, `dispatched_at`, `received_at`). Available for the full operational history of each module.
3. **Inventory Occupancy Snapshots & Ledger Replay (`OQ-WH14-04`):** `billing_storage_snapshots` provides daily occupancy from `WH-13` activation onward. Pre-WH13 daily occupancy is **not** natively available and should either be marked "Available from WH-13 activation" (recommended v1) or backfilled via an offline `inventory_ledger_entries` replay job.
4. **Late-Arriving Events & Source Corrections:** Event-based reports query by operational event timestamp, so late-completed records or approved `WH-06` adjustments / `WH-13` credit-debit adjustments automatically reflect in subsequent queries (or trigger rollup refresh if pre-aggregation is chosen).
5. **Refresh Cadence (`OQ-WH14-10`):** On-demand live SQL for operational/current-state views; optional 15-minute or EOD refresh if materialized views/rollups are introduced later.
6. **Data Retention:** `WH-14` retains no independent operational history beyond source tables; any future async export artifacts should expire after a bounded TTL (e.g., 7 days).
7. **Reporting Cutoffs & Timezone (`OQ-WH14-08`):** Preserve UTC storage in PostgreSQL (`TIMESTAMPTZ` / `DATE`). Recommend UTC cutoffs in v1 to align with `WH-13` `billing_storage_snapshots.snapshot_date_utc`, or add a `warehouse.timezone` column if warehouse-local daily buckets are required by the Product Owner.

---

## 7. Reporting Architecture Options & Trade-Offs

| Option | Benefits | Operational Risks | Data Consistency | Query Performance | Historical Accuracy | Complexity | Maintenance | Suitability for Current Stage |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **1. Read-Only Analytical Queries + Dedicated `wh14` Repository/Service** | Zero data duplication; always consistent with OLTP; fast to build; fits existing Fastify + `pg` pattern | Heavy multi-month scans could contend with OLTP under high load | Strongest (live transactional truth) | Good with targeted read-only indexes & date-range caps | Exact for event tables | Low | Low | **Recommended for v1** (with date-range & pagination guardrails) |
| **2. Pre-Aggregated Daily Summary Tables** | Fast multi-year trend queries; isolates dashboard reads | Needs ETL/trigger/cron sync; risk of drift after late events or adjustments | Eventual | Excellent for trends | Requires backfill | High | High | Premature for v1; defer until query latency warrants it |
| **3. Periodic Snapshots (beyond `WH-13`)** | Captures point-in-time state not in event logs | Extra scheduler & storage overhead | Point-in-time | Fast | Forward-only from activation | Medium | Medium | Reuse `WH-13` `billing_storage_snapshots` rather than duplicating |
| **4. PostgreSQL Materialized Views** | Native DB pre-aggregation without custom ETL | `REFRESH MATERIALIZED VIEW CONCURRENTLY` locks/CPU spikes; `pg-mem` test compatibility issues | Stale between refreshes | Very fast | Same as base tables | Medium | Medium | Poor fit for `pg-mem` unit tests; defer to v2 if needed |
| **5. Ledger Replay for Historical Inventory** | Reconstructs pre-WH13 daily stock balances | `O(N)` scan over `inventory_ledger_entries`; slow synchronously | High if deterministic | Very slow on-demand | High | High | Medium | Offline/backfill only; never run synchronously in HTTP requests |
| **6. Async Export Job Queue** | Prevents HTTP timeouts & Node memory spikes on large CSV/PDFs | Requires job table, worker/polling, and artifact cleanup | Snapshot at job time | Protects API | Exact | Medium-High | Medium | Defer unless large (>10k-row) exports are required in v1 |

---

## 8. Client Isolation & RBAC Proposal

1. **Internal 9-Role RBAC (`OQ-WH14-07`):**
   - **Operational Reporting Read (`WH14_OP_READ_ROLES`):** `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `viewer` (scoped to `user_warehouse_scopes` unless `hasGlobalWarehouseAccess = true`).
   - **Floor Operators (`receiving_operator`, `picking_operator`):** Excluded from broad executive/cross-module analytics in v1 (or restricted to own-stage exception/task queues), consistent with `RBAC_MATRIX.md`.
   - **Financial & Billing Reporting (`WH14_FIN_READ_ROLES`):** Strictly `warehouse_admin`, `warehouse_owner`, `finance_manager` (excludes `viewer`, `operations_supervisor`, `inventory_controller`, and floor operators from `WH-13` revenue/rate-hold analytics unless PO explicitly expands).
2. **External Client Self-Service Isolation (`OQ-WH14-01`):**
   - Currently **blocked by missing instrumentation**: `users` and `user_warehouse_scopes` have no `client_id` binding.
   - If approved, requires: `client_viewer` role, `user_client_scopes(user_id, warehouse_id, client_id)`, mandatory `client_id` predicate in every `wh14` SQL query, and strict exclusion of internal-only data (draft billing runs, operator IDs, other clients' SKUs/locations).

---

## 9. Export & Report Delivery Proposal

| Format | Intended Use | Volume Assumptions | Permission Checks | Export Limits | Pagination / Streaming | Sensitive-Field Handling | Audit Requirements | Failure / Retry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **On-Screen Report Views** | Interactive KPI cards, trend charts, drill-downs | ≤100 rows per page; 90-day default window | Role + `warehouse_id` (+ `client_id` if portal) | Max 365-day query window | Server-side cursor/limit-offset pagination | Mask/omit financial fields for non-financial roles | Standard API access logs | Standard HTTP error + retry |
| **CSV Export (Streamed)** | Ad-hoc operational & financial analysis in Excel | 1k–10k rows synchronous stream | Same as view + export permission | Max 10,000 rows / 90-day cap (sync) | Node `Readable` / Fastify stream (`text/csv`) | Neutralize CSV formula injection (`=`, `+`, `-`, `@`); omit internal IDs for clients | Log `audit_logs` entry (`report_exported`, user, filters, row count) | Fail-fast stream abort; user re-triggers |
| **PDF Reports** | Executive/client statement & KPI summaries | Summary tables only (1–10 pages) | Financial/managerial roles | Summary-only (no raw ledger dumps) | Server-side template render | No internal notes or draft holds | Log `audit_logs` export event | Defer to v2 unless PO requires in v1 |
| **Scheduled Reports** | Automated daily/weekly email digests | Pre-bounded summary payloads | Explicit subscription + role check | Summary-only | Background scheduler | Enforce recipient role/client scope at send time | Delivery log + failure alert | Requires PO approval (`OQ-WH14-02`); defer to v2 |
| **Async Large Exports** | >10k-row historical dumps | >10,000 rows | Same as CSV | Max 100k rows; 7-day TTL | Background worker + download endpoint | Same as CSV | Audit job creation & download | Idempotent job retry (defer to v2) |

---

## 10. `OQ-WH14-01` through `OQ-WH14-10` Decision Options & Recommendations

> **Status:** All 10 questions remain **UNRESOLVED / NOT LOCKED**. Product Owner selection is required in `WH14-B02`.

1. **`OQ-WH14-01` — Audience & Client-Portal Scope:**
   - *Option A (Recommended Default):* **Internal 9-role warehouse reporting only in v1** (with `client_id` filter for internal account/warehouse managers); defer external `client_viewer` auth & `user_client_scopes` to v2. *Trade-off:* Faster, zero auth-schema risk; external clients receive exported reports manually.
   - *Option B:* Build external `client_viewer` role + `user_client_scopes` + client portal in `WH-14` v1. *Trade-off:* Significant auth/security scope expansion.
2. **`OQ-WH14-02` — Delivery Channels & Export Formats:**
   - *Option A (Recommended Default):* **On-screen dashboards/tables + synchronous streamed CSV export** (with formula-injection protection). Defer PDF and scheduled email digests to v2.
   - *Option B:* Include PDF generation and scheduled email digests in v1.
3. **`OQ-WH14-03` — Read / Rollup Architecture:**
   - *Option A (Recommended Default):* **Dedicated read-only `wh14` repository/service querying operational tables** with targeted read-only indexes and bounded date windows.
   - *Option B:* Pre-aggregated summary tables or PostgreSQL materialized views in v1.
4. **`OQ-WH14-04` — Historical Inventory Occupancy Reconstruction:**
   - *Option A (Recommended Default):* **Read `WH-13` `billing_storage_snapshots` from activation date forward**; label pre-WH13 dates as unavailable.
   - *Option B:* Build an offline `inventory_ledger_entries` replay backfill script to populate historical daily occupancy.
5. **`OQ-WH14-05` — Order SLA On-Time Instrumentation:**
   - *Option A (Recommended Default):* **Defer true SLA On-Time %** from `WH-14` v1 (report Order-to-Ship Cycle Time by `priority` instead, avoiding `WH-08`/`WH-02` schema changes).
   - *Option B:* Add `promised_ship_at` / `sla_due_at` to `outbound_orders` (or SLA hours to `client_contracts`) in `WH-14`.
6. **`OQ-WH14-06` — Inventory Financial Valuation / COGS:**
   - *Option A (Recommended Default):* **Out of scope for `WH-14` v1** (`products` has no unit cost; avoid `WH-03` schema changes).
   - *Option B:* Add optional `unit_cost` to `products` (`WH-03`) for basic stock valuation.
7. **`OQ-WH14-07` — Financial Reporting RBAC Boundary:**
   - *Option A (Recommended Default):* **Restrict `WH-13` revenue/billing analytics to `finance_manager`, `warehouse_owner`, and `warehouse_admin`**; keep `viewer`, `operations_supervisor`, and `inventory_controller` on operational KPIs only.
   - *Option B:* Allow `warehouse_manager` and/or `viewer` read-only access to `WH-14` billing summaries.
8. **`OQ-WH14-08` — Reporting Timezone & Daily Cutoffs:**
   - *Option A (Recommended Default):* **Standardize daily/weekly/monthly buckets on UTC** (matching `WH-13` `snapshot_date_utc`).
   - *Option B:* Add `timezone` to `warehouses` (`WH-01`) and convert daily buckets to warehouse-local time.
9. **`OQ-WH14-09` — Date-Range & Export Limits:**
   - *Option A (Recommended Default):* **Max 365-day query window for on-screen aggregates; max 90-day window & 10,000-row cap for synchronous CSV exports.**
   - *Option B:* Unrestricted date ranges with async export job queue in v1.
10. **`OQ-WH14-10` — Refresh & Caching Cadence:**
    - *Option A (Recommended Default):* **On-demand live read-only queries** (no stale cache layer in v1).
    - *Option B:* Scheduled 15-minute or EOD rollup refresh.

---

## 11. Dependencies, Risks & Unresolved Issues

- **Module Dependencies:** `WH-01`–`WH-13` schemas, `Auth/RBAC` (`roles.ts`, `user_warehouse_scopes`), and `WH-13` `billing_storage_snapshots` / `billing_statements`.
- **Technical Risks:** OLTP query contention on unindexed multi-month joins; CSV formula injection; cross-client leakage if `client_id` filters are optional or misapplied; `pg-mem` compatibility if advanced PostgreSQL-only analytical syntax (e.g., materialized views or complex `FILTER` clauses) is used without live-PG test coverage.
- **Unresolved Issues:** Missing `promised_ship_at` (`WH-08`), missing `unit_cost` (`WH-03`), missing `resolved_at` on some exception tables (`WH-04`–`WH-12`), and missing `client_id` user scoping (`Auth`).

---

## 12. Recommended Next Checkpoint

- **Next Checkpoint:** `WH14-B02 — Product-Owner Decision Lock` (to review and lock `OQ-WH14-01` through `OQ-WH14-10` before `WH14-C01` schema/index design).

---

## 13. Readiness Verdict

**`READY FOR WH14-B02`**
