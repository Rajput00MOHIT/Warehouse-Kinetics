# WH14-E01 — Frontend Reporting Workspace Completion Report

**Module:** WH-14 — Operational Reporting & Analytics  
**Checkpoint:** `WH14-E01`  
**Status:** `COMPLETE WITH DOCUMENTED LIMITATIONS`  
**Next Checkpoint:** `WH14-F01` — Live Integration & Workflow Acceptance *(not started; awaiting explicit Product Owner authorization)*

---

## 1. Scope & Locked-Decision Compliance

Implemented strictly within the canonical `WH14-E01` frontend scope using the existing `WH14-D01` `/api/v1/reports/*` endpoints and `@ops/contracts` schemas without modifying any backend, migration, contract, RBAC, or `WH-01`–`WH-13` files:
- **Reports & Views Implemented:**
  - `/reports` (`ReportsWorkspacePage.tsx`) + sidebar navigation item (`Reporting & Analytics` in `AppShell.tsx`)
  - **Operational Summary** (`GET /api/v1/reports/operational/summary`): End-to-end `WH-04`–`WH-12` KPIs + Order-to-Ship Cycle Time by `priority` + explicit v1 limitation notice (`KPI-ORD-03` SLA % and `KPI-INV-05` valuation/COGS unavailable)
  - **Daily Throughput Trend** (`GET /api/v1/reports/operational/daily-trend`): UTC daily throughput table with empty state
  - **Inventory Health & Occupancy** (`GET /api/v1/reports/inventory/health` + `GET /api/v1/reports/inventory/occupancy`): Live stock-state distribution, physical weight utilization + location coverage %, and `WH-13` storage snapshot occupancy with `WH-13` activation-forward notice
  - **Open Exceptions** (`GET /api/v1/reports/exceptions/open`): Cross-stage exception count & age buckets (`<4h`, `4-24h`, `1-3d`, `>3d`)
  - **Financial Analytics** (`GET /api/v1/reports/financial/summary`): `WH-13` billing statement totals, charge-category breakdown, and held-missing-rate event counts
  - **Streamed CSV Export** (`GET /api/v1/reports/export.csv`): `wh14Client.downloadReportCsv` with `credentials: 'include'`
- **Role-Based Visibility:**
  - Operational tabs gated by `WH14_OP_READ_ROLES`.
  - Financial Analytics tab and `financial_statements` CSV option strictly gated by `WH14_FIN_READ_ROLES` (`warehouse_admin`, `warehouse_owner`, `finance_manager`), hidden from `warehouse_manager`, `viewer`, `operations_supervisor`, and `inventory_controller`.
- **Date-Range Guardrails:**
  - UI validates `Wh14DateRangeQuerySchema` (365-day max for screen) and `Wh14CsvExportQuerySchema` (90-day max / `10,000`-row backend cap for sync CSV) in UTC without silently altering user-selected dates.

---

## 2. Files Changed

- **Created:**
  - `frontend/src/services/wh14Client.ts`
  - `frontend/src/features/reports/ReportsWorkspacePage.tsx`
  - `frontend/test/ReportsPage.test.tsx`
  - `docs/research/wh-14/wh14-e01-frontend-workspace-completion-report.md`
- **Updated:**
  - `frontend/src/app/App.tsx` (registered `/reports` route)
  - `frontend/src/layouts/AppShell.tsx` (registered `Reporting & Analytics` navigation item)
  - `docs/roadmap/phase-status-and-roadmap.md`

### Protected Files Confirmed Untouched
- All `backend/` files, migrations (`0001`–`0018`), `packages/contracts/` (including `roles.ts` and `reporting.contract.ts`), `docs/governance/RBAC_MATRIX.md`, and `WH-01`–`WH-13` frontend features.

---

## 3. Verification Evidence

- `npm run typecheck --workspace=@ops/web`: Passed
- `npm run build --workspace=@ops/web`: Passed (`1710 modules transformed`)
- `npm test --workspace=@ops/web -- --no-file-parallelism`: `17/17` test files, `59/59` tests passed (including `7/7` in `frontend/test/ReportsPage.test.tsx` covering `warehouse_admin`, `warehouse_owner`, `finance_manager`, `warehouse_manager`, `viewer`, 365d/90d date-range limits, CSV export call, empty state, and error+retry state using mocked `fetch` under `jsdom`)
- `npm run lint`: Passed
- **Browser E2E:** Not run under `WH14-E01` (live API + browser workflow acceptance is scheduled for `WH14-F01`).

---

## 4. Known Limitations

- Frontend tests in `WH14-E01` used mocked `fetch` and mocked `AuthContext` under `jsdom`; live browser E2E against running backend + PostgreSQL is deferred to `WH14-F01`.
- Preserved v1 KPI boundaries: `KPI-INV-04` starts at `WH-13` snapshot activation; `KPI-ORD-03` SLA % and `KPI-INV-05` valuation/COGS are unavailable; `KPI-STR-01` depends on nullable location/product weight fields.
