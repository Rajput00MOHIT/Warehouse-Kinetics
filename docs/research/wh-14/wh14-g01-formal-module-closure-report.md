# WH14-G01 — Formal Module Closure Report

**Module:** WH-14 — Operational Reporting & Analytics  
**Checkpoint:** `WH14-G01` — Formal Module Closure  
**Closure Date:** `2026-11-27`  
**Formal Closure Verdict:** `FORMALLY CLOSED — ACCEPTED WITH DOCUMENTED LIMITATIONS`

---

## 1. Exact Checkpoint Executed

Executed **WH14-G01 — Formal Module Closure** as a read-only evidence reconciliation, governance audit, and formal closure record for `WH-14 — Operational Reporting & Analytics`.

---

## 2. Roadmap & Source Files Inspected

- `docs/roadmap/phase-status-and-roadmap.md`
- `docs/research/wh-14/wh14-a01-domain-research-and-existing-state-audit.md`
- `docs/research/wh-14/wh14-b01-workflows-kpi-definitions-and-reporting-architecture-proposal.md`
- `docs/research/wh-14/wh14-b02-product-owner-decision-lock.md`
- `docs/research/wh-14/wh14-c01-schema-and-migration-design.md`
- `docs/research/wh-14/wh14-d01-implementation-completion-report.md`
- `docs/research/wh-14/wh14-e01-frontend-workspace-completion-report.md`
- `docs/research/wh-14/wh14-f01-live-integration-and-workflow-acceptance-report.md`
- `docs/governance/RBAC_MATRIX.md`
- `packages/contracts/src/wh14/reporting.contract.ts`, `packages/contracts/src/common/roles.ts`, `packages/contracts/src/index.ts`
- `backend/src/db/migrations/0018_wh14_reporting_indexes.sql`
- `backend/src/modules/wh14/wh14.repository.ts`, `wh14.service.ts`, `wh14.routes.ts`, `backend/src/app.ts`
- `backend/test/wh14.postgres.test.ts`, `backend/test/wh14.acceptance.postgres.test.ts`
- `frontend/src/services/wh14Client.ts`, `frontend/src/features/reports/ReportsWorkspacePage.tsx`, `frontend/src/app/App.tsx`, `frontend/src/layouts/AppShell.tsx`, `frontend/test/ReportsPage.test.tsx`

---

## 3. Scope Completion Matrix

| Capability | Status | Evidence |
| --- | --- | --- |
| Operational Summary (`WH-04`–`WH-12` + `priority` cycle time) | Complete | `wh14.routes.ts` (`/operational/summary`), `ReportsWorkspacePage.tsx` |
| Daily Throughput Trend (UTC) | Complete | `wh14.routes.ts` (`/operational/daily-trend`), `ReportsWorkspacePage.tsx` |
| Inventory Health & Physical Utilization | Complete | `wh14.routes.ts` (`/inventory/health`), `ReportsWorkspacePage.tsx` |
| Historical Storage Occupancy (`WH-13` snapshots) | Complete | `wh14.routes.ts` (`/inventory/occupancy`), `ReportsWorkspacePage.tsx` |
| Open Exceptions & Ageing Profile | Complete | `wh14.routes.ts` (`/exceptions/open`), `ReportsWorkspacePage.tsx` |
| Financial Analytics (Restricted `WH-13` summary) | Complete | `wh14.routes.ts` (`/financial/summary`), `ReportsWorkspacePage.tsx` |
| On-Screen Reporting & Sidebar Navigation | Complete | `/reports` in `App.tsx`, `Reporting & Analytics` in `AppShell.tsx` |
| Streamed CSV Export | Complete | `wh14.routes.ts` (`/export.csv`), `wh14Client.ts` (`downloadReportCsv`) |

---

## 4. B02 Decision Compliance Matrix (`10/10`)

| OQ ID | Locked Option | Compliance Evidence |
| --- | --- | --- |
| `OQ-WH14-01` | Option A (Internal 9-role v1; no client portal) | `roles.ts` unchanged; no `client_viewer` or `user_client_scopes`. |
| `OQ-WH14-02` | Option A (On-screen + streamed CSV only) | No PDF generator or scheduled report delivery. |
| `OQ-WH14-03` | Option A (Read-only `wh14` service + targeted indexes) | `ZERO MUTATIONS IN WH14`; `0018` adds 9 indexes only; no rollup tables/MVs. |
| `OQ-WH14-04` | Option A (Occupancy from `WH-13` activation forward) | `sourceNotice: 'WH13_SNAPSHOT_ACTIVATION_FORWARD_ONLY'`; no ledger replay. |
| `OQ-WH14-05` | Option A (Defer true SLA %; cycle time by `priority`) | `trueSlaOnTimeAvailable: false`; `WH-08` untouched. |
| `OQ-WH14-06` | Option A (Defer inventory valuation / COGS) | `inventoryValuationAvailable: false`; `WH-03` untouched. |
| `OQ-WH14-07` | Option A (Financial analytics restricted to `finance_manager`, `warehouse_owner`, `warehouse_admin`) | `WH14_FIN_READ_ROLES` enforced in backend routes/service and UI tabs/CSV options. |
| `OQ-WH14-08` | Option A (UTC daily and period buckets) | `AT TIME ZONE 'UTC'` and `timezone: 'UTC'` across API & UI. |
| `OQ-WH14-09` | Option A (365d screen / 90d & 10,000-row sync CSV) | Enforced in `reporting.contract.ts`, `wh14.service.ts`, and `ReportsWorkspacePage.tsx`. |
| `OQ-WH14-10` | Option A (On-demand live read-only queries) | Live `SELECT` queries only; no scheduled rollups. |

---

## 5. Backend, Database, Frontend & Security Evidence

- **Database & Read-Only Architecture:** `0018_wh14_reporting_indexes.sql` applied and idempotently replayed on live PostgreSQL (`pg_indexes` verified all 9 `idx_wh14_*` indexes; `idx_pick_exec_wh_picked` preserved). `grep` across `backend/src/modules/wh14/` confirmed zero `INSERT`, `UPDATE`, `DELETE`, `ALTER`, or `DROP` statements. `WH-06` and `WH-13` remain sole authorities for inventory/ledger and billing/statements.
- **Security & Warehouse-Scope Evidence (`WH14-F01`):** Real cookie login (`POST /api/v1/auth/login`) + live PostgreSQL tests verified `401` on unauthenticated calls, `403` for `warehouse_manager` & `viewer` on `/financial/summary` and `financial_statements` CSV, `200` for `finance_manager` / `warehouse_owner` / `warehouse_admin`, `403` for `picking_operator` on operational reports, `403` on unassigned `warehouseId`, CSV formula-injection neutralization (`'=InjectedFormula`), empty-result CSV, `365d`/`90d`/reversed date rejections (`400`), and `>10,000`-row CSV rejection (`422` unit).

---

## 6. F01 Test Results & Exact Commands

- `DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/warehouse_ops" npx vitest run --dir backend test/wh14.acceptance.postgres.test.ts` → **Passed** (`1/1` file, `2/2` live PostgreSQL cookie acceptance tests)
- `npx eslint backend/test/wh14.acceptance.postgres.test.ts` → **Passed** (`0` errors)
- Prior `WH14-D01`/`E01` verified suite on unchanged production code:
  - `@ops/contracts`: `10/10` files, `41/41` tests passed
  - `@ops/api`: `30/30` files, `89/89` tests passed (including `6/6` in `wh14.postgres.test.ts`)
  - `@ops/web`: `17/17` files, `59/59` tests passed (including `7/7` in `ReportsPage.test.tsx` with mocked `fetch` under `jsdom`)
  - `npm run lint`, `npm run typecheck`, `npm run build`: Passed

---

## 7. Browser E2E Status & Known Limitations

- **Browser E2E Status:** **Blocked** — Chrome DevTools MCP (`list_pages`) could not connect (`DevToolsActivePort` missing at `/Users/webkorps/Library/Application Support/Google/Chrome/DevToolsActivePort`). Frontend tests (`59/59`) used mocked `fetch` under `jsdom` and do not establish live browser behavior.
- **Preserved Product Limitations:**
  - `KPI-INV-04` occupancy history starts from `WH-13` snapshot activation (no ledger replay).
  - `KPI-ORD-03` true SLA On-Time % is unavailable in v1.
  - `KPI-INV-05` inventory valuation / COGS is deferred in v1.
  - `KPI-STR-01` physical weight utilization depends on nullable `locations.max_weight` and `products.weight_kg` fields.

---

## 8. Discrepancies, Files Changed & Verdict

- **Discrepancies Found:** Minor filename note — the canonical D01 report is named `wh14-d01-implementation-completion-report.md` (whereas the G01 prompt listed `wh14-d01-reporting-schema-and-core-backend-implementation.md`); contents and checkpoint ID match completely. Zero implementation or governance discrepancies found.
- **Files Changed in `WH14-G01`:**
  - Created: `docs/research/wh-14/wh14-g01-formal-module-closure-report.md`
  - Updated: `docs/roadmap/phase-status-and-roadmap.md`
- **Formal Closure Verdict:** **`FORMALLY CLOSED — ACCEPTED WITH DOCUMENTED LIMITATIONS`**
- **Product Owner Follow-Up (Optional / Future):** Enable Chrome remote debugging (or Playwright) when live browser E2E execution is desired; future `WH-14` v2 enhancements (`client_viewer` portal, PDF/scheduled digests, `promised_ship_at` SLA, `unit_cost` valuation) remain out of v1 scope unless separately authorized.
