# WH14-A01 — Domain Research & Existing-State Audit

**Module:** WH-14 — Operational Reporting & Analytics  
**Checkpoint:** WH14-A01 — Domain Research & Existing-State Audit  
**Execution Type:** Read-only research and evidence-based audit  
**Status:** Complete  
**Readiness Verdict:** `READY WITH BLOCKING DECISIONS`

---

## 1. Canonical Roadmap & Checkpoint Confirmation

- **Roadmap Source:** `docs/roadmap/phase-status-and-roadmap.md`
- **Prior Module Closure:** `WH-13 — Billing & Financial Reconciliation` is formally closed at `WH13-G01` (`CLOSED WITH DOCUMENTED LIMITATIONS`, documented in `docs/research/wh-13/wh13-g01-formal-module-closure-report.md`).
- **Authorized Next Checkpoint:** `WH14-A01` is the exact next authorized checkpoint for `WH-14 — Operational Reporting & Analytics`.
- **Governance Alignment:** Conducted under `docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md` and `docs/governance/RBAC_MATRIX.md`. No implementation, schema changes, or Product Owner decision locks are executed in this checkpoint.

---

## 2. Repository Baseline & Files Inspected

### Governance & Research Artifacts Inspected
- `docs/roadmap/phase-status-and-roadmap.md`
- `docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md`
- `docs/governance/RBAC_MATRIX.md`
- `docs/research/wms-rd-01-operational-research-discovery.md`
- `docs/research/wh-13/wh13-g01-formal-module-closure-report.md`

### Contracts & Schema Baseline Inspected
- `packages/contracts/src/common/roles.ts` (9 canonical roles: `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer`)
- `backend/src/db/migrations/0001` through `0017` (covering `WH-01` through `WH-13`)
  - Specifically verified for SLA/cost/valuation & snapshot gaps: `0006_wh03_product_master.sql`, `0010_wh06_inventory_control.sql`, `0012_wh08_order_fulfillment.sql`, and `0017_wh13_billing_reconciliation.sql`

### Backend & Frontend Module Inventory Inspected
- `backend/src/modules/`: Contains `auth`, `health`, and `wh01` through `wh13`. **No `wh14` module exists.**
- `frontend/src/features/`: Contains `auth`, `billing`, `clients`, `design-system`, `dispatch`, `foundation`, `inbound`, `inventory`, `movements`, `orders`, `packing`, `picking`, `products`, `putaway`, `returns`, `system`, `warehouses`. **No reporting/analytics feature directory exists.**
- `docs/research/`: Contains `wh-01` through `wh-13`. No prior `wh-14` research existed before this audit.

---

## 3. Existing Reporting Functionality Inventory

1. **Dedicated Reporting / Analytics Suite:** **None.** `wms-rd-01-operational-research-discovery.md` explicitly classifies `Operational Reporting & Client Portal (WH-14)` as a `Missing core capability`.
2. **CSV / PDF Export Engine:** **None.** Existing CSV handling in `wh03.csv.ts` / `wh03.import.ts` is strictly CSV *import* for product master onboarding, not reporting or data export.
3. **Operational Summaries in Existing Modules:**
   - `WH-11` (`dispatch`) provides a single-shipment internal dispatch summary.
   - `WH-13` (`billing`) provides statement-level billing previews, statement line breakdowns, and storage snapshot records, but no cross-client/cross-period executive analytics or scheduled reporting exports.
4. **Client-Facing Portal:** **None.** Authentication and RBAC are scoped to internal warehouse users (`warehouse_id` memberships), with no external `client_id`-scoped self-service portal.

---

## 4. Operational Data-Source Map (WH-01 through WH-13)

| Module | Migration(s) | Primary Tables / Sources | Analytical Signal Available |
| --- | --- | --- | --- |
| `WH-01` | `0001` | `warehouses`, `zones`, `locations` | Warehouse/zone hierarchy, `is_leaf_storable`, `status`, nullable `max_weight` / `max_volume` / dimensions |
| `WH-02` | `0003` | `clients`, `client_warehouse_allocations`, `client_contracts`, `rate_card_rules` | Client master, warehouse allocations, contract terms, rate-card pricing rules |
| `WH-03` | `0006` | `products` | `base_uom`, `track_batch`, `track_serial`, `track_expiry`, `hazard_class`, nullable `weight_kg` / dimensions (no unit cost) |
| `WH-04` | `0007`, `0008` | `inbound_orders`, `inbound_lines`, `receipts`, `receipt_lines`, `receipt_discrepancies` | Inbound volume, `completed_at`, `accepted_qty_base`, `damaged_qty_base`, discrepancy counts/types |
| `WH-05` | `0009` | `putaway_tasks`, `putaway_placements`, `putaway_exceptions` | Putaway throughput, `placed_qty_base`, `placed_at`, putaway exception rate |
| `WH-06` | `0010`, `0013`, `0016` | `inventory_balances`, `inventory_ledger_entries`, `cycle_count_sessions`, `cycle_count_lines`, `inventory_adjustments` | Mutable current stock snapshot (`stock_state`, `on_hand_qty_base`, `reserved_qty_base`, `first_received_at`, `expiry_date`), append-only ledger (17 movement types, `created_at`), cycle-count variance & adjustments |
| `WH-07` | `0011` | `movement_tasks`, `replenishment_rules` | Internal transfer & replenishment task volume/completion |
| `WH-08` | `0012` | `outbound_orders`, `outbound_order_lines`, `order_allocations` | Order demand, `priority` (`normal`, `high`, `urgent`), `created_at`, `updated_at`, allocation fill |
| `WH-09` | `0013` | `pick_tasks`, `pick_executions`, `pick_exceptions` | Pick throughput, `picked_qty_base`, `picked_at`, short-pick/exception volume |
| `WH-10` | `0014` | `pack_tasks`, `pack_packages` | Pack throughput, `sealed_at`, nullable package `weight_kg` / dimensions |
| `WH-11` | `0015` | `shipments`, `dispatch_loads`, `dispatch_exceptions` | Dispatch throughput, `dispatched_at`, `status`, dispatch exceptions |
| `WH-12` | `0016` | `rma_requests`, `rma_lines`, `return_receipts`, `return_inspections`, `return_exceptions` | Return volume, `received_at`, `grade`, `disposition_action`, `approved_at`, return exceptions |
| `WH-13` | `0017` | `billing_activity_catalog`, `billing_storage_snapshots`, `billable_events`, `billing_runs`, `billing_statements`, `billing_statement_lines`, `billing_adjustments` | Daily storage snapshots (`snapshot_date_utc`, `billable_units`, `billable_bin_days`), billable event stream, invoiced/draft statement totals & adjustments |

---

## 5. Reporting Audience & Business-Question Matrix

| Audience / Role | Primary Business Questions | Primary Data Sources |
| --- | --- | --- |
| **Warehouse Owner / Admin** (`warehouse_owner`, `warehouse_admin`) | Multi-warehouse throughput trends, space/bin utilization, revenue vs. exception volume, client profitability signals | `WH-01`, `WH-02`, `WH-06`, `WH-11`, `WH-13` |
| **Warehouse Manager** (`warehouse_manager`) | Daily inbound/outbound throughput, backlog aging, dock-to-stock & order-to-ship cycle times, exception hotspots | `WH-04`, `WH-05`, `WH-08`, `WH-09`, `WH-10`, `WH-11`, `WH-12` |
| **Operations Supervisor** (`operations_supervisor`) | Shift/task execution rates (putaway, pick, pack, dispatch), open exceptions, replenishment & movement bottlenecks | `WH-04`, `WH-05`, `WH-07`, `WH-09`, `WH-10`, `WH-11` |
| **Inventory Controller** (`inventory_controller`) | Stock-state distribution, ageing (`first_received_at`), near-expiry risk (`expiry_date`), cycle-count accuracy & adjustment reasons | `WH-01`, `WH-03`, `WH-06`, `WH-12` |
| **Finance Manager** (`finance_manager`) | Billed vs. unbilled activity, revenue by client/charge category, credit/debit adjustment trends, storage occupancy trends | `WH-02`, `WH-13` |
| **Viewer** (`viewer`) | Read-only operational KPIs and pre-aggregated summaries without PII/commercial rate exposure (subject to PO scope) | `WH-01`, `WH-04`–`WH-12` |
| **External Client (Future / Portal)** | Current inventory by SKU/state, inbound receipts, order fulfillment status, returns disposition, billing statement history | `WH-02`, `WH-04`, `WH-06`, `WH-08`, `WH-11`, `WH-12`, `WH-13` |

---

## 6. KPI Feasibility Matrix

| KPI / Metric | Feasibility | Evidence & Basis |
| --- | --- | --- |
| Inbound receiving throughput & damage/discrepancy rate | **Available** | `receipts.completed_at`, `receipt_lines.accepted_qty_base`, `damaged_qty_base`, `receipt_discrepancies` |
| Putaway throughput & exception rate | **Available** | `putaway_placements.placed_qty_base`, `placed_at`, `putaway_exceptions` |
| Dock-to-stock cycle time | **Available** | Delta between `receipts.completed_at` and `putaway_placements.placed_at` |
| Current stock-state distribution (`available`, `damaged`, `quarantine`, etc.) | **Available** | `inventory_balances.stock_state`, `on_hand_qty_base`, `reserved_qty_base` |
| Inventory ageing & near-expiry exposure | **Available** | `inventory_balances.first_received_at`, `inventory_balances.expiry_date` |
| Cycle-count accuracy & inventory adjustment volume | **Available** | `cycle_count_sessions`, `cycle_count_lines`, `inventory_adjustments` |
| Pick / pack / dispatch throughput & exception rates | **Available** | `pick_executions.picked_at`, `pack_packages.sealed_at`, `shipments.dispatched_at`, respective exception tables |
| Order-to-ship cycle time | **Available** | Delta between `outbound_orders.created_at` and `shipments.dispatched_at` |
| Returns volume, inspection grade & disposition breakdown | **Available** | `rma_requests`, `return_receipts.received_at`, `return_inspections.grade`, `disposition_action` |
| Billed revenue by client, activity category & period | **Available** | `billing_statements`, `billing_statement_lines`, `billing_adjustments`, `billing_activity_catalog` |
| Historical daily inventory occupancy / bin-days | **Available with limitation** | Directly available going forward via `WH-13` `billing_storage_snapshots` (`snapshot_date_utc`, `billable_units`, `billable_bin_days`) only for dates where snapshot capture ran; pre-WH13 history requires replaying `inventory_ledger_entries` |
| Warehouse space / volume / weight utilization | **Available with limitation** | `locations.max_weight`, `max_volume`, dimensions, and `products.weight_kg` / dimensions are **nullable**; utilization % is only accurate where master data is populated |
| Order SLA on-time fulfillment % | **Requires instrumentation** | `outbound_orders` has `priority` (`normal`, `high`, `urgent`) and timestamps, but **no** `promised_ship_at` or `sla_due_at` column |
| Intermediate workflow stage dwell times (where no transition log exists) | **Requires instrumentation** | Several operational tables store current `status` and `updated_at` rather than immutable per-status transition timestamps |
| Client-scoped self-service portal views | **Requires instrumentation** | Current auth/RBAC scopes users to `warehouse_id`; no `client_id` user-binding or external client role exists |
| Inventory financial valuation (COGS / stock value at cost) | **Not currently feasible** | `products` (`0006_wh03_product_master.sql`) has **no** unit cost or valuation column (only `hazard_class = 'high_value'`) |

---

## 7. Data-Quality & Historical-Data Limitations

1. **Mutable Balance Snapshots:** `inventory_balances` represents current state only; historical point-in-time stock levels are not stored natively outside `WH-13` `billing_storage_snapshots` (which only exist for dates after `WH-13` snapshot capture is triggered) or full `inventory_ledger_entries` replay.
2. **Nullable Master Dimensions:** Location capacities (`max_weight`, `max_volume`, dimensions) and product/package physical attributes (`weight_kg`, dimensions) are nullable, meaning physical capacity utilization reports will show partial coverage or require explicit "unconfigured" exclusions.
3. **Missing SLA Targets:** `outbound_orders` tracks `priority` (`normal`, `high`, `urgent`) without a concrete `promised_ship_at` / `sla_due_at` timestamp, preventing true SLA compliance measurement without schema or contract-rule instrumentation.
4. **No Cost / Valuation Data:** `products` has no unit cost, standard cost, or declared value column, blocking financial inventory valuation KPIs.
5. **Timezone & Period Alignment:** `WH-13` standardizes storage snapshots on `snapshot_date_utc`; operational reporting must decide whether daily buckets use UTC or warehouse-local timezones consistently.

---

## 8. Architecture & Performance Risks

1. **OLTP Contention from Analytical Queries:** Running multi-module `GROUP BY` / time-series aggregations directly against live `inventory_ledger_entries`, `billable_events`, and `outbound_orders` tables could degrade transactional pick/pack/dispatch latency under load.
2. **Ledger Replay Cost:** Reconstructing historical daily inventory balances from `inventory_ledger_entries` on demand is O(N) over ledger history and unsuitable for synchronous API requests without pre-aggregation or materialized/daily summary tables.
3. **Cross-Tenant / Cross-Client Data Leakage:** Multi-client warehouses share operational tables (`inventory_balances`, `outbound_orders`, `shipments`). Any reporting endpoint or export must strictly enforce `warehouse_id` isolation and, if client-scoped views are introduced, strict `client_id` filtering.
4. **Large Export Memory & Timeout Risk:** Synchronous CSV/PDF generation for high-volume ledger or event-level exports can exhaust Node.js memory or exceed HTTP request timeouts if not streamed or executed asynchronously.

---

## 9. Commercial Opportunity Findings

> *Note: The items below are **research findings** derived from repository capabilities, not locked Product Owner decisions.*

1. **Client Reporting & SLA Portal Tier:** Exposing curated operational KPIs (inventory ageing, order fill/cycle times, returns disposition, and `WH-13` statement visibility) as a client-facing portal or scheduled email/CSV digest could differentiate 3PL service tiers.
2. **SLA & Exception Analytics Add-on:** Adding `promised_ship_at` / SLA target instrumentation enables contractual SLA compliance scorecards tied directly to `WH-02` `client_contracts` and `WH-13` billing reviews.
3. **Capacity & Storage Optimization Insights:** Combining `WH-01` location attributes with `WH-06` ageing and `WH-13` `billing_storage_snapshots` (`billable_bin_days`) enables dead-stock and bin-utilization advisories for clients and warehouse owners.

---

## 10. Dependencies on WH-01 through WH-13

- **WH-01 (`warehouses`, `zones`, `locations`):** Warehouse scoping, timezone/topology context, and nullable capacity denominators.
- **WH-02 (`clients`, `client_contracts`, `rate_card_rules`):** Client dimension, warehouse allocation boundaries, and commercial SLA/contract context.
- **WH-03 (`products`):** SKU metadata, tracking flags, hazard class, and nullable physical dimensions.
- **WH-04 through WH-12:** Source operational events, timestamps, quantities, and exception records across inbound, putaway, inventory/cycle counts, movements, outbound orders, picking, packing, dispatch, and returns.
- **WH-13 (`billing_storage_snapshots`, `billable_events`, `billing_statements`, `billing_adjustments`):** Authoritative financial/billing metrics and daily storage snapshot history.
- **Auth & RBAC (`packages/contracts/src/common/roles.ts`, `docs/governance/RBAC_MATRIX.md`):** Existing 9-role warehouse-scoped authorization model that `WH-14` must extend or respect.

---

## 11. Unresolved Product Owner Questions

| ID | Question | Impacted Scope |
| --- | --- | --- |
| `OQ-WH14-01` | **Scope & Audience:** Should `WH-14` v1 target internal warehouse roles only, or also include an external `client_id`-scoped client portal / external user role? | Auth, RBAC, UI routes, tenant isolation |
| `OQ-WH14-02` | **Delivery Channels:** Which output formats are required in v1 (in-app dashboards, synchronous/streamed CSV exports, PDF reports, scheduled automated digests)? | Backend export architecture & UI |
| `OQ-WH14-03` | **Read Architecture:** Should `WH-14` query OLTP tables directly with indexed summary queries, or introduce dedicated materialized views / daily rollup tables? | Migration design, query latency, freshness |
| `OQ-WH14-04` | **Historical Inventory Reconstruction:** For dates prior to `WH-13` `billing_storage_snapshots`, should reports show snapshot coverage only from `WH-13` activation onward, or backfill from `inventory_ledger_entries`? | Data accuracy & migration/backfill complexity |
| `OQ-WH14-05` | **Order SLA Instrumentation:** Should `WH-14` add a `promised_ship_at` / `sla_due_at` target on `outbound_orders` (or contract-level SLA rules on `client_contracts`), or defer true SLA % to a later phase? | `WH-08`/`WH-02` schema touch vs. v1 KPI scope |
| `OQ-WH14-06` | **Inventory Financial Valuation:** Is unit-cost / inventory valuation out of scope for `WH-14` v1 (since `products` has no cost field), or should optional SKU cost capture be added? | `WH-03` schema touch vs. v1 KPI scope |
| `OQ-WH14-07` | **RBAC & Financial Visibility:** Which of the 9 canonical roles (e.g., `viewer`, `operations_supervisor`, `inventory_controller`) may view `WH-13` revenue/billing analytics vs. purely operational metrics? | `RBAC_MATRIX.md` & endpoint guards |
| `OQ-WH14-08` | **Timezone & Reporting Cutoff:** Should daily/weekly/monthly reporting buckets standardize on UTC (matching `billing_storage_snapshots.snapshot_date_utc`) or per-warehouse local timezone? | Query grouping & user expectations |
| `OQ-WH14-09` | **Data Retention & Export Limits:** What maximum date range, row-count cap, or async job threshold should apply to tabular drill-downs and exports? | API pagination, memory, and timeout safety |
| `OQ-WH14-10` | **Refresh & Caching SLA:** Is near-real-time accuracy required for all operational dashboards, or is periodic/scheduled rollup refresh acceptable for heavy trend KPIs? | Caching / rollup strategy |

---

## 12. Recommended Next Checkpoint & Readiness Verdict

- **Readiness Verdict:** `READY WITH BLOCKING DECISIONS`
- **Recommended Next Checkpoint:** `WH14-B01` — Workflows, KPI Definitions & Reporting Architecture Proposal (to propose concrete options for `OQ-WH14-01` through `OQ-WH14-10` prior to `WH14-B02` Product-Owner Decision Lock).
