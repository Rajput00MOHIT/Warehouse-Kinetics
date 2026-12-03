# WH14-B02 — Product-Owner Decision Lock

**Module:** WH-14 — Operational Reporting & Analytics  
**Checkpoint:** WH14-B02 — Product-Owner Decision Review & Formal Decision Lock  
**Execution Type:** Product-owner decision review and formal decision lock (no implementation)  
**Decision Summary:** `10 LOCKED`, `0 UNRESOLVED`, `0 CONFLICT`  
**Status:** `COMPLETE — DECISIONS LOCKED`  
**Readiness Verdict:** `READY FOR WH14-C01`

---

## 1. Canonical Preflight Evidence

- **Roadmap Gate:** `docs/roadmap/phase-status-and-roadmap.md` confirms `WH-13` is formally closed at `WH13-G01` (`CLOSED WITH DOCUMENTED LIMITATIONS`) and `WH-14` is the next authorized module.
- **Prior Checkpoints Verified:**
  - `WH14-A01` (`docs/research/wh-14/wh14-a01-domain-research-and-existing-state-audit.md`) is complete with verdict `READY WITH BLOCKING DECISIONS` and defines `OQ-WH14-01` through `OQ-WH14-10`.
  - `WH14-B01` (`docs/research/wh-14/wh14-b01-workflows-kpi-definitions-and-reporting-architecture-proposal.md`) is complete with verdict `READY FOR WH14-B02`, providing options, trade-offs, and Option A recommendations for `OQ-WH14-01` through `OQ-WH14-10`.
- **Exact Source Files Reviewed:**
  - `docs/roadmap/phase-status-and-roadmap.md`
  - `docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md`
  - `docs/research/wh-14/wh14-a01-domain-research-and-existing-state-audit.md`
  - `docs/research/wh-14/wh14-b01-workflows-kpi-definitions-and-reporting-architecture-proposal.md`
  - `docs/governance/RBAC_MATRIX.md`
  - `packages/contracts/src/common/roles.ts`
  - `docs/research/wh-13/wh13-g01-formal-module-closure-report.md`

---

## 2. WH14-A01 and WH14-B01 Status Traceability

| Checkpoint | Status | Verdict | Key Output |
| --- | --- | --- | --- |
| `WH14-A01` | Complete | `READY WITH BLOCKING DECISIONS` | Audited `WH-01`–`WH-13` data sources, confirmed zero reporting/export infrastructure, classified KPI feasibility, logged `OQ-WH14-01`–`10`. |
| `WH14-B01` | Complete | `READY FOR WH14-B02` | Defined audience workflows, 11-group KPI catalogue, read-only architecture options, RBAC & client-isolation model, export policies, and `OQ-WH14-01`–`10` options/recommendations. |
| `WH14-B02` | `COMPLETE — DECISIONS LOCKED` | `READY FOR WH14-C01` | Explicit Product Owner approval recorded for **Option A** on all ten questions `OQ-WH14-01`–`10` (`2026-11-27`). |

---

## 3. Decision Review Matrix (`OQ-WH14-01` through `OQ-WH14-10`)

| OQ ID | Exact Question | Options | Recommendation | Trade-offs | Explicit PO Selection | Decision Status | Evidence | Downstream Impact |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `OQ-WH14-01` | **Audience & Client-Portal Scope:** Should `WH-14` v1 target internal warehouse roles only, or also include an external `client_id`-scoped client portal / external user role? | **Option A:** Internal 9-role warehouse reporting only in v1 (with `client_id` filter for internal account/warehouse managers); defer external `client_viewer` auth & `user_client_scopes` to v2.<br>**Option B:** Build external `client_viewer` role + `user_client_scopes` + client portal in `WH-14` v1. | **Option A** | Option A is faster with zero auth-schema risk, but external clients rely on manual report exports. Option B enables client self-service in v1 at the cost of significant auth/security scope expansion. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`: *"Approve Option A for all OQ-WH14-01 through OQ-WH14-10."*) | `WH14-C01` keeps canonical 9-role warehouse-scoped auth; no `client_viewer` role or `user_client_scopes` table in v1. |
| `OQ-WH14-02` | **Delivery Channels & Export Formats:** Which output formats are required in v1 (in-app dashboards, synchronous/streamed CSV exports, PDF reports, scheduled automated digests)? | **Option A:** On-screen dashboards/tables + synchronous streamed CSV export (with formula-injection protection); defer PDF and scheduled email digests to v2.<br>**Option B:** Include PDF generation and scheduled email digests in v1. | **Option A** | Option A keeps v1 focused and avoids PDF/scheduler infrastructure; Option B adds executive/automated delivery at higher complexity. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`) | `WH14-C01`–`E01` deliver on-screen dashboards/tables + synchronous streamed CSV export only; PDF & scheduled digests deferred. |
| `OQ-WH14-03` | **Read / Rollup Architecture:** Should `WH-14` query OLTP tables directly with indexed summary queries, or introduce dedicated materialized views / daily rollup tables? | **Option A:** Dedicated read-only `wh14` repository/service querying operational tables with targeted read-only indexes and bounded date windows.<br>**Option B:** Pre-aggregated summary tables or PostgreSQL materialized views in v1. | **Option A** | Option A ensures zero data duplication and live consistency; Option B improves multi-year query speed at the cost of refresh/ETL complexity and `pg-mem` test friction. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`) | `WH14-C01` designs targeted read-only analytical indexes on existing tables only; no rollup tables or materialized views. |
| `OQ-WH14-04` | **Historical Inventory Occupancy Reconstruction:** For dates prior to `WH-13` `billing_storage_snapshots`, should reports show snapshot coverage only from `WH-13` activation onward, or backfill from `inventory_ledger_entries`? | **Option A:** Read `WH-13` `billing_storage_snapshots` from activation date forward; label pre-WH13 dates as unavailable.<br>**Option B:** Build an offline `inventory_ledger_entries` replay backfill script to populate historical daily occupancy. | **Option A** | Option A avoids heavy `O(N)` ledger replay engineering; Option B provides pre-WH13 occupancy history but requires deterministic replay & backfill tooling. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`) | `KPI-INV-04` queries `WH-13` `billing_storage_snapshots` from activation forward; no ledger-replay backfill script in v1. |
| `OQ-WH14-05` | **Order SLA On-Time Instrumentation:** Should `WH-14` add a `promised_ship_at` / `sla_due_at` target on `outbound_orders` (or contract-level SLA rules on `client_contracts`), or defer true SLA % to a later phase? | **Option A:** Defer true SLA On-Time % from `WH-14` v1 (report Order-to-Ship Cycle Time by `priority` instead, avoiding `WH-08`/`WH-02` schema changes).<br>**Option B:** Add `promised_ship_at` / `sla_due_at` to `outbound_orders` (or SLA hours to `client_contracts`) in `WH-14`. | **Option A** | Option A preserves closed `WH-02`/`WH-08` schemas; Option B enables `KPI-ORD-03` true SLA % but requires cross-module schema/API/UI updates. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`) | `WH14-C01` does not modify `WH-08` `outbound_orders` or `WH-02` `client_contracts`; `KPI-ORD-03` remains deferred. |
| `OQ-WH14-06` | **Inventory Financial Valuation / COGS:** Is unit-cost / inventory valuation out of scope for `WH-14` v1 (since `products` has no cost field), or should optional SKU cost capture be added? | **Option A:** Out of scope for `WH-14` v1 (`products` has no unit cost; avoid `WH-03` schema changes).<br>**Option B:** Add optional `unit_cost` to `products` (`WH-03`) for basic stock valuation. | **Option A** | Option A keeps `WH-03` untouched and avoids unapproved valuation accounting rules; Option B enables `KPI-INV-05` but requires `WH-03` schema/UI changes and valuation rules. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`) | `WH14-C01` does not modify `WH-03` `products`; `KPI-INV-05` remains out of scope for v1. |
| `OQ-WH14-07` | **Financial Reporting RBAC Boundary:** Which of the 9 canonical roles (e.g., `viewer`, `operations_supervisor`, `inventory_controller`) may view `WH-13` revenue/billing analytics vs. purely operational metrics? | **Option A:** Restrict `WH-13` revenue/billing analytics to `finance_manager`, `warehouse_owner`, and `warehouse_admin`; keep `viewer`, `operations_supervisor`, and `inventory_controller` on operational KPIs only.<br>**Option B:** Allow `warehouse_manager` and/or `viewer` read-only access to `WH-14` billing summaries. | **Option A** | Option A prevents commercial/billing data leakage to operational/viewer roles; Option B broadens billing visibility for site managers/viewers. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`) | `@ops/contracts` enforces separate `WH14_OP_READ_ROLES` and `WH14_FIN_READ_ROLES` (`finance_manager`, `warehouse_owner`, `warehouse_admin`). |
| `OQ-WH14-08` | **Reporting Timezone & Daily Cutoffs:** Should daily/weekly/monthly reporting buckets standardize on UTC (matching `billing_storage_snapshots.snapshot_date_utc`) or per-warehouse local timezone? | **Option A:** Standardize daily/weekly/monthly buckets on UTC (matching `WH-13` `snapshot_date_utc`).<br>**Option B:** Add `timezone` to `warehouses` (`WH-01`) and convert daily buckets to warehouse-local time. | **Option A** | Option A ensures 1:1 consistency with `WH-13` storage snapshots and avoids `WH-01` schema changes; Option B aligns shift/day totals with local warehouse wall-clock time. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`) | All `WH-14` queries bucket dates in UTC; `WH-01` `warehouses` remains unmodified. |
| `OQ-WH14-09` | **Date-Range & Export Limits:** What maximum date range, row-count cap, or async job threshold should apply to tabular drill-downs and exports? | **Option A:** Max 365-day query window for on-screen aggregates; max 90-day window & 10,000-row cap for synchronous CSV exports.<br>**Option B:** Unrestricted date ranges with async export job queue in v1. | **Option A** | Option A protects OLTP latency and HTTP timeouts without async job infrastructure; Option B supports bulk historical dumps at higher backend complexity. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`) | No async export job table in `WH14-C01`; Zod schemas enforce 365d query / 90d & 10k-row CSV caps. |
| `OQ-WH14-10` | **Refresh & Caching Cadence:** Is near-real-time accuracy required for all operational dashboards, or is periodic/scheduled rollup refresh acceptable for heavy trend KPIs? | **Option A:** On-demand live read-only queries (no stale cache layer in v1).<br>**Option B:** Scheduled 15-minute or EOD rollup refresh. | **Option A** | Option A guarantees live consistency with zero cache-invalidation complexity; Option B reduces repeated DB aggregation load at the cost of staleness. | **Option A** | `LOCKED` | Explicit PO approval (`2026-11-27`) | `WH14-C01`–`D01` implement on-demand live read-only SQL queries with no cache/rollup scheduler. |

---

## 4. Explicit Approval Evidence & Unresolved / Conflicting Decisions

- **Locked Decisions (`10`):** `OQ-WH14-01` through `OQ-WH14-10` all locked to **Option A**.
  - **Approval Evidence:** Explicit Product Owner message in current conversation (`2026-11-27`): *"Approve Option A for all OQ-WH14-01 through OQ-WH14-10."*
  - **Rationale:** `Rationale not supplied` (Product Owner approved Option A selections directly without additional rationale text).
- **Unresolved Decisions (`0`):** None.
- **Conflicting Decisions (`0`):** None (all selections match `WH14-B01` Option A recommendations).

---

## 5. Decision-to-Design Traceability

| Locked Decision | Selected Option | Affected Workflows | Affected KPIs | Affected Architecture / Data Access | Enforced In |
| --- | --- | --- | --- | --- | --- |
| `OQ-WH14-01` | Option A | `WF-OP-*`, `WF-MGR-*`, `WF-FIN-*`, internal client-filtered views | All v1 KPIs (no external portal) | Warehouse-scoped 9-role auth only (`user_warehouse_scopes`) | `WH14-C01`, `WH14-D01`, `WH14-E01` |
| `OQ-WH14-02` | Option A | All operational & financial views + CSV export | All v1 KPIs | Fastify `text/csv` streaming + formula-injection neutralization + `audit_logs` | `WH14-D01`, `WH14-E01` |
| `OQ-WH14-03` | Option A | All `WH-14` dashboards & drill-downs | All v1 KPIs | Dedicated read-only `wh14` repository/service + targeted read-only indexes | `WH14-C01`, `WH14-D01` |
| `OQ-WH14-04` | Option A | `WF-MGR-02`, `WF-FIN-02` | `KPI-INV-04` | Reads `WH-13` `billing_storage_snapshots` from activation date forward | `WH14-D01`, `WH14-E01` |
| `OQ-WH14-05` | Option A | `WF-MGR-01` | `KPI-ORD-02` (kept), `KPI-ORD-03` (deferred) | Zero schema changes to `WH-08` `outbound_orders` or `WH-02` `client_contracts` | `WH14-C01` |
| `OQ-WH14-06` | Option A | `WF-FIN-01`, `WF-MGR-02` | `KPI-INV-05` (deferred) | Zero schema changes to `WH-03` `products` | `WH14-C01` |
| `OQ-WH14-07` | Option A | `WF-FIN-01`, `WF-FIN-02` | `KPI-FIN-01`, `KPI-FIN-02` | Separate `WH14_OP_READ_ROLES` and `WH14_FIN_READ_ROLES` | `WH14-D01`, `WH14-E01` |
| `OQ-WH14-08` | Option A | All period-trend & shift workflows | All period-bucketed KPIs | UTC `DATE_TRUNC` / `snapshot_date_utc`; `WH-01` `warehouses` untouched | `WH14-C01`, `WH14-D01` |
| `OQ-WH14-09` | Option A | All tabular drill-downs & CSV exports | All v1 KPIs | Zod 365-day aggregate cap; 90-day & 10,000-row sync CSV export cap | `WH14-D01`, `WH14-E01` |
| `OQ-WH14-10` | Option A | All `WH-14` views | All v1 KPIs | On-demand live SQL queries; no cache or scheduled rollup job | `WH14-C01`, `WH14-D01` |

---

## 6. Downstream Constraints for `WH14-C01`

1. **Zero Cross-Module Schema Mutations:** `WH-01` (`warehouses`), `WH-02` (`client_contracts`), `WH-03` (`products`), `WH-08` (`outbound_orders`), `WH-06` (`inventory_*`), and `WH-13` (`billing_*`) schemas must remain untouched.
2. **Additive Read-Only Index Focus:** Any `0018_wh14_*` migration should be strictly limited to non-destructive, read-only analytical indexes (if gaps exist in `0001`–`0017` for `WH-14` date-range/client/warehouse queries) rather than rollup tables, materialized views, `user_client_scopes`, or async export job tables.
3. **RBAC Enforcement:** `@ops/contracts` must define `WH14_OP_READ_ROLES` and `WH14_FIN_READ_ROLES` using only the 9 canonical roles, restricting `WH-13` financial analytics to `finance_manager`, `warehouse_owner`, and `warehouse_admin`.
4. **Query & Export Guardrails:** Contracts and backend handlers must enforce the 365-day on-screen window, 90-day / 10,000-row synchronous CSV limit, UTC period bucketing, and `audit_logs` export recording.

---

## 7. Final Readiness Verdict

**`READY FOR WH14-C01`**
