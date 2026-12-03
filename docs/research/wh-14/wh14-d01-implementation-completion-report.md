# WH14-D01 — Reporting Schema & Core Backend Implementation Completion Report

**Module:** WH-14 — Operational Reporting & Analytics  
**Checkpoint:** `WH14-D01`  
**Status:** `COMPLETE`  
**Next Checkpoint:** `WH14-E01` — Frontend Reporting & Analytics Workspace *(not started; awaiting explicit Product Owner authorization)*

---

## 1. Scope & Locked-Decision Compliance (`10/10`)

Implemented strictly within the canonical `WH14-D01` scope and `WH14-C01` design, preserving all ten Option A decisions (`OQ-WH14-01` through `OQ-WH14-10`):
- **OQ-WH14-01:** Internal canonical 9-role warehouse-scoped reporting only; no `client_viewer`, no `user_client_scopes`, no client portal.
- **OQ-WH14-02:** On-screen JSON report endpoints + synchronous streamed CSV export only; no PDF or scheduled delivery.
- **OQ-WH14-03:** Dedicated read-only `wh14` repository/service + 9 additive analytical indexes (`0018_wh14_reporting_indexes.sql`); zero rollup tables or materialized views.
- **OQ-WH14-04:** Historical inventory occupancy reads `WH-13` `billing_storage_snapshots` from activation date forward (`sourceNotice: 'WH13_SNAPSHOT_ACTIVATION_FORWARD_ONLY'`); no ledger replay.
- **OQ-WH14-05:** True Order SLA On-Time % deferred (`trueSlaOnTimeAvailable: false`); Order-to-Ship Cycle Time reported by `priority`.
- **OQ-WH14-06:** Inventory valuation / COGS deferred (`inventoryValuationAvailable: false`); `WH-03` `products` untouched.
- **OQ-WH14-07:** Financial analytics (`GET /api/v1/reports/financial/summary` and `export.csv?reportType=financial_statements`) strictly restricted to `WH14_FIN_READ_ROLES` (`warehouse_admin`, `warehouse_owner`, `finance_manager`), excluding `warehouse_manager` and `viewer`.
- **OQ-WH14-08:** All date parsing and `DATE_TRUNC` grouping standardized on UTC.
- **OQ-WH14-09:** Server-side Zod enforcement of 365-day screen window and 90-day CSV window; `10,000`-row synchronous CSV cap (`422 VALIDATION_ERROR` when exceeded); no async export queue.
- **OQ-WH14-10:** On-demand live read-only SQL queries; no scheduled rollup jobs.

---

## 2. Files Changed

- **Created:**
  - `backend/src/db/migrations/0018_wh14_reporting_indexes.sql` (`9` additive read-only indexes; preserves `idx_pick_exec_wh_picked`)
  - `packages/contracts/src/wh14/reporting.contract.ts` (`WH14_OP_READ_ROLES`, `WH14_FIN_READ_ROLES`, Zod date/CSV guardrails, typed KPI response schemas)
  - `backend/src/modules/wh14/wh14.repository.ts` (strictly read-only `SELECT` queries)
  - `backend/src/modules/wh14/wh14.service.ts` (warehouse-scope enforcement, financial RBAC gate, streamed CSV with RFC-4180 escaping & formula-injection neutralization, `10,000`-row cap)
  - `backend/src/modules/wh14/wh14.routes.ts` (7 `/api/v1/reports/*` endpoints)
  - `packages/contracts/test/reporting.contract.test.ts`
  - `backend/test/wh14.postgres.test.ts`
  - `docs/research/wh-14/wh14-d01-implementation-completion-report.md`
- **Updated:**
  - `packages/contracts/src/index.ts` (exported `./wh14/reporting.contract.js`)
  - `backend/src/app.ts` (registered `registerWh14Routes(app, pool)`)
  - `backend/test/auth.test.ts`, `wh01.test.ts`, `wh02.test.ts`, `wh03.test.ts`, `wh03.import.test.ts`, `wh04.test.ts`, `wh05.test.ts` (added `'0018_wh14_reporting_indexes.sql'` to `pg-mem` `excludeFiles`, matching the `0011`–`0017` test convention)
  - `docs/roadmap/phase-status-and-roadmap.md`

### Confirmed Untouched
- `packages/contracts/src/common/roles.ts`, `docs/governance/RBAC_MATRIX.md`
- Migrations `0001`–`0017` and `migrator.ts`
- All `WH-01`–`WH-13` backend modules and all frontend files under `frontend/`

---

## 3. Verification Evidence

- **Migration & Live PostgreSQL Verification:**
  - `0018_wh14_reporting_indexes.sql` executed and idempotently replayed (`replay.applied` empty) via `runMigrations(pool)` against live PostgreSQL (`127.0.0.1:5432/warehouse_ops`).
  - `pg_indexes` query confirmed all 9 `idx_wh14_*` indexes exist (`idx_wh14_bill_stmt_wh_period`, `idx_wh14_int_move_tasks_wh_completed`, `idx_wh14_outbound_orders_wh_created`, `idx_wh14_pack_pkg_wh_sealed`, `idx_wh14_putaway_placements_wh_placed`, `idx_wh14_putaway_tasks_wh_completed`, `idx_wh14_receipts_wh_completed`, `idx_wh14_return_receipts_wh_received`, `idx_wh14_shipments_wh_dispatched`).
- **Workspace Checks:**
  - `npm run lint`: Passed
  - `npm run typecheck`: Passed (`@ops/web`, `@ops/api`, `@ops/contracts`, `@ops/ui`)
  - `npm run build`: Passed (`@ops/contracts`, `@ops/ui`, `@ops/api`, `@ops/web`)
  - `@ops/contracts` (`vitest run`): `10/10` files, `41/41` tests passed
  - `@ops/api` (`vitest run --no-file-parallelism` with `DATABASE_URL`): `30/30` files, `89/89` tests passed (including `6/6` in `wh14.postgres.test.ts`: 2 CSV unit tests + 4 live PostgreSQL integration/RBAC/isolation tests)
- **Browser E2E:** Not run (backend-only checkpoint; frontend workspace is scheduled for `WH14-E01`).

---

## 4. Known Limitations

- `KPI-INV-04` occupancy history begins from `WH-13` `billing_storage_snapshots` activation.
- `KPI-ORD-03` true SLA On-Time % and `KPI-INV-05` inventory valuation / COGS are unavailable in v1.
- `KPI-STR-01` physical weight utilization depends on nullable `locations.max_weight` and `products.weight_kg` fields.
- No frontend reporting UI or browser E2E exists yet (deferred to `WH14-E01` / `WH14-F01`).
