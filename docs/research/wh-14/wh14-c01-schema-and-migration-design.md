# WH14-C01 — Schema & Migration Design

**Module:** WH-14 — Operational Reporting & Analytics  
**Checkpoint:** `WH14-C01` — Schema & Migration Design  
**Execution Mode:** Design and documentation only (zero SQL, contract, backend, RBAC, or frontend implementation)  
**Current Baseline:** `WH14-B02` complete (`10 LOCKED`, `0 UNRESOLVED`, `0 CONFLICT`, all Option A)  
**Target Outcome / Verdict:** `DESIGN COMPLETE — READY FOR WH14-D01`

---

## 1. Checkpoint Metadata & Status

- **Module:** `WH-14 — Operational Reporting & Analytics`
- **Checkpoint:** `WH14-C01`
- **Status:** Complete (Design Only)
- **Proposed Migration:** `backend/src/db/migrations/0018_wh14_reporting_indexes.sql` *(proposed only; not created or executed)*
- **Proposed New Tables:** `0` *(per `OQ-WH14-03`, `OQ-WH14-09`, `OQ-WH14-01`)*
- **Proposed New Indexes:** `9` additive read-only analytical indexes on existing `WH-04`, `WH-05`, `WH-07`, `WH-08`, `WH-10`, `WH-11`, `WH-12`, and `WH-13` tables

---

## 2. Preflight Evidence & Exact Source Files Inspected

- **Governance & Roadmap:**
  - `docs/roadmap/phase-status-and-roadmap.md` (`WH14-B02` confirmed `Complete — Decisions Locked`; next checkpoint `WH14-C01`)
  - `docs/governance/RBAC_MATRIX.md` (canonical 9-role permissions & warehouse-scope model)
- **WH-14 Research & Locked Decisions:**
  - `docs/research/wh-14/wh14-a01-domain-research-and-existing-state-audit.md`
  - `docs/research/wh-14/wh14-b01-workflows-kpi-definitions-and-reporting-architecture-proposal.md`
  - `docs/research/wh-14/wh14-b02-product-owner-decision-lock.md` (`10 LOCKED`, all Option A)
- **Contracts, Auth, Migration Runner & Schemas:**
  - `packages/contracts/src/common/roles.ts` (9 canonical roles)
  - `backend/src/db/migrator.ts` (sequential `.sql` execution via `withTransaction` and SHA-256 `schema_migrations` checksums)
  - `backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql` through `0017_wh13_billing_reconciliation.sql` (`0017` confirmed latest; `0018` confirmed next)
  - `backend/src/middleware/auth.ts` (`hasGlobalWarehouseAccess`, `warehouseIds`)
  - `backend/src/modules/wh13/wh13.routes.ts` and `backend/src/modules/wh13/wh13.service.ts` (`getEffectiveWarehouseIds`, `requireRole`)

---

## 3. Locked-Decision Traceability Matrix

| OQ ID | Locked Option | Design Constraint Enforced in `WH14-C01` |
| --- | --- | --- |
| `OQ-WH14-01` | **Option A** | Internal 9 canonical roles only; no `client_viewer` role, no `user_client_scopes` table, no client portal. |
| `OQ-WH14-02` | **Option A** | On-screen reports + synchronous streamed CSV only; no PDF or scheduled report tables. |
| `OQ-WH14-03` | **Option A** | Dedicated read-only `wh14` repository/service + targeted analytical indexes only; no rollup tables or materialized views. |
| `OQ-WH14-04` | **Option A** | Historical inventory occupancy reads `WH-13` `billing_storage_snapshots` from activation date forward; no ledger replay/backfill. |
| `OQ-WH14-05` | **Option A** | True SLA % deferred; Cycle Time by `priority` used instead; zero changes to `WH-08` `outbound_orders` or `WH-02` `client_contracts`. |
| `OQ-WH14-06` | **Option A** | Inventory valuation / COGS deferred; zero changes to `WH-03` `products`. |
| `OQ-WH14-07` | **Option A** | `WH-13` financial analytics restricted strictly to `finance_manager`, `warehouse_owner`, `warehouse_admin`. |
| `OQ-WH14-08` | **Option A** | All daily/period buckets standardized on UTC; zero changes to `WH-01` `warehouses`. |
| `OQ-WH14-09` | **Option A** | Max 365-day screen query window; max 90-day & 10,000-row synchronous CSV cap; no async export job tables. |
| `OQ-WH14-10` | **Option A** | On-demand live read-only queries; no scheduled 15-minute or EOD rollup jobs. |

---

## 4. Existing Schema & Source Audit

- **Migration Sequence:** `0001` through `0017` exist in `backend/src/db/migrations/`. `migrator.ts` wraps each `.sql` file in `withTransaction`, meaning `CREATE INDEX CONCURRENTLY` cannot be used inside a migration file; standard `CREATE INDEX IF NOT EXISTS` is used.
- **Tenant & Warehouse Isolation:** All operational and billing tables carry `warehouse_id UUID NOT NULL` (and `client_id UUID NOT NULL` on client-owned tables). `auth.ts` populates `request.principal` with `hasGlobalWarehouseAccess` and `warehouseIds[]`.
- **Source Column Verification:** All table and column names referenced in Section 5 and Section 8 were verified directly against `0006`–`0017` (including `billable_events.event_timestamp`, `billing_statements.period_start_utc` / `period_end_utc` / `statement_total`, `internal_movement_tasks`, `outbound_orders.priority`, `pick_executions.picked_at`, `pack_packages.sealed_at`, `shipments.dispatched_at`, and `return_receipts.received_at`).

---

## 5. KPI-to-Source Traceability Matrix

| KPI ID & Name | Formula / Aggregation | Exact Source Tables & Columns | Join Path & Cardinality | Warehouse Scope | Timestamp & UTC Bucketing | Status & Limitations |
| --- | --- | --- | --- | --- | --- | --- |
| `KPI-REC-01` Inbound Units Received | `SUM(rl.accepted_qty_base + rl.damaged_qty_base)` | `receipts` (`id`, `warehouse_id`, `client_id`, `status`, `completed_at`), `receipt_lines` (`receipt_id`, `accepted_qty_base`, `damaged_qty_base`) | `receipts 1:N receipt_lines` on `rl.receipt_id = r.id` | `r.warehouse_id` | `r.completed_at` (`status = 'completed'`); `DATE_TRUNC('day', r.completed_at AT TIME ZONE 'UTC')` | **Supported.** Base UOM only. |
| `KPI-REC-02` Inbound Damage Rate % | `(SUM(rl.damaged_qty_base) / NULLIF(SUM(rl.accepted_qty_base + rl.damaged_qty_base), 0)) * 100` | `receipts`, `receipt_lines` | `receipts 1:N receipt_lines` | `r.warehouse_id` | `r.completed_at` (`status = 'completed'`); UTC `DATE_TRUNC` | **Supported.** Excludes draft/cancelled receipts. |
| `KPI-PUT-01` Putaway Units Placed | `SUM(pp.placed_qty_base)` | `putaway_placements` (`warehouse_id`, `client_id`, `task_id`, `placed_qty_base`, `placed_at`), `putaway_tasks` (`id`, `status`) | `putaway_tasks 1:N putaway_placements` | `pp.warehouse_id` | `pp.placed_at` (`pt.status <> 'cancelled'`); UTC `DATE_TRUNC` | **Supported.** |
| `KPI-PUT-02` Dock-to-Stock Cycle Time | `AVG(EXTRACT(EPOCH FROM (pt.completed_at - r.completed_at)) / 3600.0)` | `putaway_tasks` (`warehouse_id`, `client_id`, `receipt_id`, `status`, `completed_at`), `receipts` (`id`, `status`, `completed_at`) | `putaway_tasks N:1 receipts` on `pt.receipt_id = r.id` | `pt.warehouse_id` | `pt.completed_at` (`pt.status = 'completed' AND r.status = 'completed'`); UTC `DATE_TRUNC` | **Supported.** Continuous clock (no shift calendar). |
| `KPI-STR-01` Physical Weight/Volume Utilization % | `(SUM(ib.on_hand_qty_base * p.weight_kg) / NULLIF(SUM(l.max_weight), 0)) * 100` (and volume) | `inventory_balances` (`warehouse_id`, `location_id`, `product_id`, `on_hand_qty_base`), `locations` (`id`, `max_weight`, `max_volume`, `is_leaf_storable`, `status`), `products` (`id`, `weight_kg`, dims) | `ib N:1 locations`, `ib N:1 products` | `ib.warehouse_id` | Live snapshot (`NOW()` UTC) | **Partially supported.** `max_weight`, `max_volume`, and `weight_kg`/dims are nullable; must report coverage %. |
| `KPI-INV-01` Stock-State Distribution | `SUM(on_hand_qty_base)`, `SUM(reserved_qty_base)` by `stock_state` | `inventory_balances` (`warehouse_id`, `client_id`, `product_id`, `stock_state`, `on_hand_qty_base`, `reserved_qty_base`) | Single-table aggregate | `warehouse_id` | Live snapshot (`NOW()` UTC) | **Supported.** Current state only. |
| `KPI-INV-02` Ageing & Expiry Exposure | `SUM(on_hand_qty_base)` by `(CURRENT_DATE - first_received_at::date)` & `(expiry_date - CURRENT_DATE)` | `inventory_balances` (`warehouse_id`, `client_id`, `product_id`, `first_received_at`, `expiry_date`, `on_hand_qty_base`) | Single-table aggregate | `warehouse_id` | Live UTC date comparison | **Supported.** `expiry_date` null for non-expiry SKUs. |
| `KPI-INV-03` Cycle-Count Accuracy % | Line: `COUNT(*) FILTER (WHERE COALESCE(variance_qty_base, 0) = 0) / COUNT(*)` | `cycle_count_sessions` (`id`, `warehouse_id`, `status`, `updated_at`), `cycle_count_lines` (`session_id`, `system_qty_snapshot`, `variance_qty_base`, `line_status`) | `sessions 1:N lines` | `ccs.warehouse_id` | `ccs.updated_at` (`ccs.status = 'completed' AND ccl.line_status = 'approved'`); UTC `DATE_TRUNC` | **Supported.** Covers counted bins only. |
| `KPI-INV-04` Historical Daily Occupancy | `SUM(billable_units)`, `SUM(billable_bin_days)` | `billing_storage_snapshots` (`warehouse_id`, `client_id`, `snapshot_date_utc`, `stock_state`, `billable_units`, `billable_bin_days`) | Single-table aggregate | `warehouse_id` | `snapshot_date_utc` (UTC `DATE`) | **Partially supported (`OQ-WH14-04`).** Starts from `WH-13` activation; excludes `quarantined` by default. |
| `KPI-INV-05` Inventory Valuation / COGS | N/A | `products` lacks `unit_cost` | N/A | N/A | N/A | **Unavailable (`OQ-WH14-06`).** Deferred in v1. |
| `KPI-MOV-01` Internal Movement Volume | `SUM(moved_qty_base)`, `COUNT(*)` | `internal_movement_tasks` (`warehouse_id`, `client_id`, `moved_qty_base`, `status`, `completed_at`) | Single-table aggregate | `warehouse_id` | `completed_at` (`status = 'completed'`); UTC `DATE_TRUNC` | **Supported.** |
| `KPI-ORD-01` Order Allocation Fill Rate % | `(SUM(ool.allocated_base_qty) / NULLIF(SUM(ool.ordered_base_qty), 0)) * 100` | `outbound_orders` (`id`, `warehouse_id`, `client_id`, `status`, `created_at`), `outbound_order_lines` (`order_id`, `ordered_base_qty`, `allocated_base_qty`, `line_status`) | `orders 1:N lines` | `oo.warehouse_id` | `oo.created_at` (`oo.status <> 'cancelled' AND ool.line_status <> 'cancelled'`); UTC `DATE_TRUNC` | **Supported.** |
| `KPI-ORD-02` Order-to-Ship Cycle Time | `AVG(EXTRACT(EPOCH FROM (s.dispatched_at - oo.created_at)) / 3600.0)` | `outbound_orders` (`id`, `warehouse_id`, `client_id`, `priority`, `created_at`), `shipments` (`order_id`, `status`, `dispatched_at`) | `orders 1:1 active shipment` | `s.warehouse_id` | `s.dispatched_at` (`s.status = 'dispatched'`); UTC `DATE_TRUNC` | **Supported.** Grouped by `priority` per `OQ-WH14-05`. |
| `KPI-ORD-03` Order SLA On-Time % | N/A | `outbound_orders` lacks `promised_ship_at` / `sla_due_at` | N/A | N/A | N/A | **Unavailable (`OQ-WH14-05`).** Deferred in v1. |
| `KPI-PCK-01` Picked Units & Short-Close % | `SUM(pe.picked_qty_base)`; Short-Close % from `pick_tasks.status` | `pick_executions` (`warehouse_id`, `client_id`, `picked_qty_base`, `picked_at`), `pick_tasks` (`warehouse_id`, `client_id`, `status`, `updated_at`) | Independent single-table aggregates | `warehouse_id` | `pe.picked_at` / `pt.updated_at`; UTC `DATE_TRUNC` | **Supported.** |
| `KPI-PAK-01` Sealed Packages & Packed Units | `COUNT(pp.id)`, `SUM(ppi.packed_qty_base)` | `pack_packages` (`id`, `warehouse_id`, `task_id`, `status`, `sealed_at`), `pack_package_items` (`package_id`, `packed_qty_base`), `pack_tasks` (`id`, `client_id`) | `pack_packages 1:N items`, `N:1 pack_tasks` | `pp.warehouse_id` | `pp.sealed_at` (`pp.status = 'sealed'`); UTC `DATE_TRUNC` | **Supported.** Excludes `open`/`voided`. |
| `KPI-DSP-01` Dispatched Shipments & Packages | `COUNT(DISTINCT s.id)`, `COUNT(sp.id)` | `shipments` (`id`, `warehouse_id`, `client_id`, `status`, `dispatched_at`), `shipment_packages` (`id`, `shipment_id`) | `shipments 1:N shipment_packages` | `s.warehouse_id` | `s.dispatched_at` (`s.status = 'dispatched'`); UTC `DATE_TRUNC` | **Supported.** |
| `KPI-RET-01` Return Intake & Disposition | `COUNT(*)` by `grade` & `disposition_action` | `return_receipts` (`warehouse_id`, `rma_id`, `received_at`), `return_inspections` (`warehouse_id`, `rma_id`, `grade`, `disposition_action`, `approved_at`, `created_at`), `rma_requests` (`id`, `client_id`, `return_type`) | `rma_requests 1:N receipts/inspections` | `warehouse_id` | `received_at` / `COALESCE(approved_at, created_at)`; UTC `DATE_TRUNC` | **Supported.** |
| `KPI-FIN-01` Billed Revenue by Client/Category | `SUM(bs.statement_total)`, `SUM(bsl.line_amount)` | `billing_statements` (`id`, `warehouse_id`, `client_id`, `period_start_utc`, `period_end_utc`, `statement_total`, `pre_tax_total`, `tax_amount`, `status`), `billing_statement_lines` (`statement_id`, `charge_category`, `line_amount`) | `statements 1:N lines` | `bs.warehouse_id` | `bs.period_start_utc` (UTC) | **Supported (`WH-13` authority).** Restricted to `WH14_FIN_READ_ROLES`. |
| `KPI-FIN-02` Unbilled / Held Event Exposure | `COUNT(*)`, `SUM(quantity)` by `status` | `billable_events` (`warehouse_id`, `client_id`, `activity_type`, `status`, `event_timestamp`, `quantity`) | Single-table aggregate | `warehouse_id` | `event_timestamp` (UTC) | **Supported (`WH-13` authority).** Restricted to `WH14_FIN_READ_ROLES`. |
| `KPI-EXC-01` Open Exceptions & Age Profile | `COUNT(*)` by stage & `NOW() - created_at` bucket | `receipt_discrepancies`, `putaway_exceptions`, `pick_exceptions`, `pack_exceptions`, `dispatch_exceptions`, `return_exceptions` | `UNION ALL` across 6 stage tables | `warehouse_id` | Live `NOW() - created_at` UTC | **Supported.** Historical MTTR limited where `resolved_at` is absent. |

---

## 6. Proposed Read-Only Architecture

- **Module Structure:** `backend/src/modules/wh14/` (`wh14.repository.ts`, `wh14.service.ts`, `wh14.routes.ts`) consuming `DbPool` (`pg`) strictly with `SELECT` queries.
- **Ownership Boundaries:**
  - `WH-06` remains the sole authority for `inventory_balances` and `inventory_ledger_entries`.
  - `WH-13` remains the sole authority for `billing_statements`, `billing_statement_lines`, `billable_events`, and `billing_storage_snapshots`.
  - `WH-04`–`WH-12` remain the sole owners of their operational records.
  - `WH-14` executes **zero** `INSERT`, `UPDATE`, or `DELETE` statements against operational or billing tables (only standard `audit_logs` entry on CSV export via existing audit helper).
- **Warehouse Scope Enforcement:** Every `wh14.service.ts` method resolves `effectiveWarehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId)` (matching `wh13.service.ts`), binding `warehouse_id = ANY($1::uuid[])` in SQL when `hasGlobalWarehouseAccess` is `false`.

---

## 7. Proposed Operational & Financial Role Sets

Using strictly the 9 canonical roles from `packages/contracts/src/common/roles.ts`:

- **`WH14_OP_READ_ROLES`:**
  `['warehouse_admin', 'warehouse_owner', 'warehouse_manager', 'operations_supervisor', 'inventory_controller', 'viewer']`
  *(Excludes `receiving_operator`, `picking_operator`, and `finance_manager` from broad operational analytics; `finance_manager` accesses financial analytics via `WH14_FIN_READ_ROLES`.)*
- **`WH14_FIN_READ_ROLES` (`OQ-WH14-07` Locked):**
  `['warehouse_admin', 'warehouse_owner', 'finance_manager']`
  *(Strictly excludes `warehouse_manager`, `viewer`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, and `picking_operator` from `WH-13`-derived revenue/billing analytics.)*
- **Dual-Permission Handling & Enforcement:** Roles present in both sets (`warehouse_admin`, `warehouse_owner`) can access both `/api/v1/reports/operational/*` and `/api/v1/reports/financial/*` routes. Authorization is enforced server-side on every Fastify route via `requireRole(...)` plus `getEffectiveWarehouseIds(...)` in `wh14.service.ts`.

---

## 8. Targeted Index Analysis

All candidate date-range analytical queries were checked against existing indexes in `0007`–`0017`:

| # | Table | Exact Index Name & Definition | Query Pattern & Necessity | Existing Coverage Check | Selectivity & Overhead | Verification Method |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `receipts` | `idx_wh14_receipts_wh_completed ON receipts(warehouse_id, completed_at) WHERE status = 'completed'` | `KPI-REC-01/02`, `KPI-PUT-02`: filter `warehouse_id` + `status = 'completed'` + `completed_at` range. | `idx_receipts_wh_status` indexes `(warehouse_id, status, created_at DESC)`, not `completed_at`. | Partial index excludes drafts/cancelled; low write overhead (1 update on completion). | `EXPLAIN ANALYZE` Index Scan on `completed_at` range |
| 2 | `putaway_placements` | `idx_wh14_putaway_placements_wh_placed ON putaway_placements(warehouse_id, placed_at)` | `KPI-PUT-01`: filter `warehouse_id` + `placed_at` range. | Existing indexes cover `(task_id, placed_at)` and `wh06_reconciliation_status` only. | High selectivity by warehouse + date range; append-only rows. | `EXPLAIN ANALYZE` Index Scan on `(warehouse_id, placed_at)` |
| 3 | `putaway_tasks` | `idx_wh14_putaway_tasks_wh_completed ON putaway_tasks(warehouse_id, completed_at) WHERE status = 'completed'` | `KPI-PUT-02`: filter `warehouse_id` + `status = 'completed'` + `completed_at` range. | `idx_putaway_tasks_wh_queue` explicitly excludes `completed` tasks (`WHERE status NOT IN ('completed', 'cancelled')`). | Partial index; updated once when task completes. | `EXPLAIN ANALYZE` Index Scan on `completed_at` range |
| 4 | `internal_movement_tasks` | `idx_wh14_int_move_tasks_wh_completed ON internal_movement_tasks(warehouse_id, completed_at) WHERE status = 'completed'` | `KPI-MOV-01`: filter `warehouse_id` + `status = 'completed'` + `completed_at` range. | `idx_int_move_tasks_wh_status` leads with `(warehouse_id, status, priority, created_at)`. | Partial index on completed tasks only; minimal write overhead. | `EXPLAIN ANALYZE` Index Scan on `completed_at` range |
| 5 | `outbound_orders` | `idx_wh14_outbound_orders_wh_created ON outbound_orders(warehouse_id, created_at) WHERE status <> 'cancelled'` | `KPI-ORD-01`: filter `warehouse_id` + `status <> 'cancelled'` + `created_at` range. | `idx_outbound_orders_wh_status` has `status, priority` before `created_at`. | Partial index excludes cancelled orders; high date-range selectivity. | `EXPLAIN ANALYZE` Index Scan on `(warehouse_id, created_at)` |
| — | `pick_executions` | **No new index needed** | `KPI-PCK-01`: filter `warehouse_id` + `picked_at` range. | **Already covered** by `idx_pick_exec_wh_picked ON pick_executions(warehouse_id, picked_at DESC)` in `0013`. | N/A | N/A |
| 6 | `pack_packages` | `idx_wh14_pack_pkg_wh_sealed ON pack_packages(warehouse_id, sealed_at) WHERE status = 'sealed'` | `KPI-PAK-01`: filter `warehouse_id` + `status = 'sealed'` + `sealed_at` range. | `idx_pack_pkg_wh_dispatch` indexes `(warehouse_id, status, order_id)` without `sealed_at`. | Partial index on sealed cartons only; minimal overhead. | `EXPLAIN ANALYZE` Index Scan on `(warehouse_id, sealed_at)` |
| 7 | `shipments` | `idx_wh14_shipments_wh_dispatched ON shipments(warehouse_id, dispatched_at) WHERE status = 'dispatched'` | `KPI-DSP-01`, `KPI-ORD-02`: filter `warehouse_id` + `status = 'dispatched'` + `dispatched_at` range. | `idx_shipments_wh_status` indexes `(warehouse_id, status, created_at)` without `dispatched_at`. | Partial index on dispatched shipments only; updated once at dispatch. | `EXPLAIN ANALYZE` Index Scan on `(warehouse_id, dispatched_at)` |
| 8 | `return_receipts` | `idx_wh14_return_receipts_wh_received ON return_receipts(warehouse_id, received_at)` | `KPI-RET-01`: filter `warehouse_id` + `received_at` range. | `idx_return_receipts_rma` indexes `(rma_id, received_at)` only. | High selectivity by warehouse + date range; append-only rows. | `EXPLAIN ANALYZE` Index Scan on `(warehouse_id, received_at)` |
| 9 | `billing_statements` | `idx_wh14_bill_stmt_wh_period ON billing_statements(warehouse_id, period_start_utc, period_end_utc)` | `KPI-FIN-01`: filter `warehouse_id` + `period_start_utc` / `period_end_utc` range. | Only `uq_bill_stmt_wh_num` and `billing_run_id` unique constraint exist. | Very low write volume (1 row per billing run). | `EXPLAIN ANALYZE` Index Scan on `(warehouse_id, period_start_utc, period_end_utc)` |

*(Note: `billable_events` already has `idx_bill_evt_run_status ON billable_events(warehouse_id, client_id, status, event_timestamp)` in `0017`, and `billing_storage_snapshots` has `uq_bill_stor_daily` starting with `(warehouse_id, client_id, snapshot_date_utc, ...)`, which suffices for client/warehouse-scoped v1 queries.)*

---

## 9. Proposed Migration Plan

- **Next Migration Sequence:** `0018` (confirmed after `0017_wh13_billing_reconciliation.sql`)
- **Proposed Filename:** `backend/src/db/migrations/0018_wh14_reporting_indexes.sql` *(design only — not created or executed in `WH14-C01`)*
- **Proposed SQL Statements (9 Additive Indexes):**
```sql
CREATE INDEX IF NOT EXISTS idx_wh14_receipts_wh_completed
  ON receipts(warehouse_id, completed_at) WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_wh14_putaway_placements_wh_placed
  ON putaway_placements(warehouse_id, placed_at);

CREATE INDEX IF NOT EXISTS idx_wh14_putaway_tasks_wh_completed
  ON putaway_tasks(warehouse_id, completed_at) WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_wh14_int_move_tasks_wh_completed
  ON internal_movement_tasks(warehouse_id, completed_at) WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_wh14_outbound_orders_wh_created
  ON outbound_orders(warehouse_id, created_at) WHERE status <> 'cancelled';

CREATE INDEX IF NOT EXISTS idx_wh14_pack_pkg_wh_sealed
  ON pack_packages(warehouse_id, sealed_at) WHERE status = 'sealed';

CREATE INDEX IF NOT EXISTS idx_wh14_shipments_wh_dispatched
  ON shipments(warehouse_id, dispatched_at) WHERE status = 'dispatched';

CREATE INDEX IF NOT EXISTS idx_wh14_return_receipts_wh_received
  ON return_receipts(warehouse_id, received_at);

CREATE INDEX IF NOT EXISTS idx_wh14_bill_stmt_wh_period
  ON billing_statements(warehouse_id, period_start_utc, period_end_utc);
```
- **Idempotency & Safety:** Every statement uses `CREATE INDEX IF NOT EXISTS`, executes cleanly inside `migrator.ts`'s `withTransaction`, and is compatible with both PostgreSQL 16+ and `pg-mem` test harnesses.

---

## 10. Guardrail Enforcement Design

All guardrails must be enforced server-side in `@ops/contracts` (Zod) and `wh14.service.ts` / `wh14.routes.ts`:
1. **365-Day Screen Window:** Zod `.superRefine` on screen report query schemas rejects `dateTo - dateFrom > 365 days` with HTTP `400`.
2. **90-Day & 10,000-Row Sync CSV Cap:** CSV export query schema rejects `dateTo - dateFrom > 90 days` with HTTP `400`; `wh14.repository.ts` queries `LIMIT 10001` and aborts/rejects with `422` (or truncates with explicit policy) before streaming if >10,000 rows, plus CSV formula-injection neutralization (`'`, `=`, `+`, `-`, `@`, `\t`, `\r`) and `audit_logs` export event recording.
3. **UTC Period Boundaries:** Input `dateFrom` / `dateTo` parsed as UTC ISO dates (`00:00:00Z` to `< nextDay 00:00:00Z`); SQL grouping uses `AT TIME ZONE 'UTC'`.
4. **On-Demand Read-Only & Financial RBAC:** No caching/rollup tables; `requireRole(WH14_FIN_READ_ROLES)` strictly guards all `WH-13` financial endpoints.

---

## 11. UTC & Historical-Data Handling

- **Preserved Limitations (Non-Negotiable):**
  1. Inventory occupancy history (`KPI-INV-04`) begins at `WH-13` `billing_storage_snapshots` activation; no ledger replay/backfill in v1.
  2. True Order SLA On-Time % (`KPI-ORD-03`) is unavailable in v1 (`outbound_orders` lacks `promised_ship_at` / `sla_due_at`).
  3. Inventory financial valuation / COGS (`KPI-INV-05`) is unavailable in v1 (`products` lacks `unit_cost`).
  4. Physical utilization (`KPI-STR-01`) is partial due to nullable `locations.max_weight`/`max_volume` and `products.weight_kg`/dimensions.
  5. No external client portal in v1 (`OQ-WH14-01`).

---

## 12. Migration Safety & Rollback Strategy

- **Safety:** Additive `CREATE INDEX IF NOT EXISTS` only; zero table locks altering columns, constraints, or triggers on `WH-01`–`WH-13`.
- **Rollback:** Drop the 9 `idx_wh14_*` indexes via `DROP INDEX IF EXISTS ...` without any data loss or operational downtime.

---

## 13. Verification Plan *(Planned — Not Executed in `WH14-C01`)*

1. **Migration Verification:** Run `0018_wh14_reporting_indexes.sql` on live PostgreSQL 16+ and verify idempotent replay via `migrator.ts` (`schema_migrations` checksum match).
2. **Query Plan Verification:** Run `EXPLAIN ANALYZE` against seeded data for each of the 9 indexed query patterns to confirm index usage.
3. **Contract & Backend Tests:** Add `@ops/contracts` Zod guardrail tests (365d / 90d / role constants) and `@ops/api` `wh14` live-PostgreSQL integration tests covering RBAC (`WH14_OP_READ_ROLES` vs. `WH14_FIN_READ_ROLES`), warehouse isolation, UTC bucketing, 10,000-row CSV cap, and zero operational mutation.

---

## 14. Risks, Limitations & Dependencies

- **Dependencies:** `WH-01`–`WH-13` schemas, `Auth/RBAC` (`auth.ts`, `roles.ts`), and `WH-13` `billing_storage_snapshots` capture cadence.
- **Risks:** `migrator.ts` runs inside a transaction (`withTransaction`), so `CREATE INDEX` acquires `SHARE` lock during index creation (safe on dev/staging/low-traffic windows; if large production tables ever exist, an out-of-band `CONCURRENTLY` runbook can be used).

---

## 15. Final Readiness Verdict & Next Checkpoint

- **Readiness Verdict:** `DESIGN COMPLETE — READY FOR WH14-D01`
- **Next Checkpoint:** `WH14-D01 — Migration 0018, Shared Contracts & Read-Only Reporting Backend` *(not started; awaiting explicit Product Owner authorization)*.
