# WH11-F01 — Live Integration & Workflow Acceptance Report

**Module:** WH-11 — Dispatch / Shipping  
**Checkpoint:** `WH11-F01` — Live Integration & Workflow Acceptance  
**Date:** `2026-11-27`  
**Final Acceptance Status:** **`ACCEPTED WITH DOCUMENTED LIMITATIONS`**

---

## 1. Environment & Database Target Used
- **Database:** Local PostgreSQL at `postgresql://postgres:postgres@127.0.0.1:5432/warehouse_ops`.
- **Isolation:** Integration and acceptance suites ([wh11.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh11.postgres.test.ts), [wh11.acceptance.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh11.acceptance.postgres.test.ts)) create isolated UUID-keyed warehouses, zones, locations, clients, products, users, and orders without resetting or altering existing data.

---

## 2. Migration Status
- `npm run migrate --workspace=@ops/api`: **exit 0** (`0001` through `0015_wh11_dispatch_shipping.sql` applied and idempotently skipped on replay).

---

## 3. Test Accounts & Roles Used (No Credentials Exposed)
- `warehouse_manager` (warehouse-scoped to primary test warehouse)
- `picking_operator` (reused per `OQ-WH11-10`, warehouse-scoped to primary test warehouse)
- `receiving_operator` and `finance_manager` (negative RBAC verification — `403` on WH-11 endpoints)
- Unauthenticated session client (`401 AUTHENTICATION_REQUIRED`)
- Cross-warehouse scope header (`403 PERMISSION_DENIED` on out-of-scope warehouse)

---

## 4. Workflow-by-Workflow Results (A–J)
- **A. Navigation, Auth & Warehouse Scope:** `/dispatch` and `/dispatch/shipments/:shipmentId` registered under `WH11_NAV_ROLES` (`picking_operator` reused; `receiving_operator` and `finance_manager` hidden/denied); `401` unauthenticated and `403` role/warehouse-scope checks verified.
- **B. Shipment Creation & Queue:** Premature creation before `pack_tasks.status = 'packed'` rejected (`409`); creation (`201`) and duplicate `orderId` idempotent replay (`200`) verified; short-closed packed order eligibility verified.
- **C. Package Assignment & LPN Verification:** `1:N` sealed packages assigned; invalid package assignment rejected (`400`); unverified dispatch rejected (`409`); wrong LPN rejected (`400`); valid LPN verification persists `verified_by` and `verified_at`; package reassignment after pre-dispatch cancel verified.
- **D. Loading & Dispatch Location:** `staged -> loading` transition works; optional `dispatch_location_id` validates `is_dispatch_eligible = true` (`bin` rejected `400`, `dock` accepted `201`).
- **E. Carrier & Consignee Data:** Nullable consignee, delivery address, and manual carrier/tracking fields saved and retrieved; zero external carrier APIs.
- **F. Optional Dispatch Loads:** `dispatch_loads` creation, shipment association, standalone shipment dispatch, and `POST /loads/:loadId/confirm` verified.
- **G. Exceptions:** Exception reporting places shipment in `exception_hold`; self-resolution blocked (`403`); different `warehouse_manager` resolves (`200`).
- **H. Cancellation & Dispatch Confirmation:** Pre-dispatch cancel (`200`) releases packages (`is_active = false`); dispatch confirmation (`200`), idempotent replay (`200`), and payload-mismatch conflict (`409`) verified; `shipments`, `shipment_packages`, and `dispatch_loads` immutability triggers verified via direct SQL `UPDATE`.
- **I. Internal Dispatch Summary:** `GET /api/v1/dispatch/shipments/:shipmentId/summary` returns `packageCount`, `verifiedPackageCount`, `totalWeightKg`, and package verification statuses; UI drawer renders summary without PDF/ZPL.
- **J. Inventory & Upstream Boundaries:** Before/after PostgreSQL snapshots confirm zero mutations to `outbound_orders`, `pack_tasks`, `pack_packages`, `inventory_balances`, and `inventory_ledger_entries`; `audit_logs` (`source_system = 'wh11'`) persisted.

---

## 5. Commands Executed & Exit Codes
1. `npm run migrate --workspace=@ops/api` — **exit 0** (`0001`–`0015` applied/idempotent).
2. `npm run typecheck` — **exit 0** (`@ops/web`, `@ops/api`, `@ops/contracts`, `@ops/ui`).
3. `npm run build` — **exit 0** (`@ops/contracts`, `@ops/ui`, `@ops/api`, `@ops/web`).
4. `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/warehouse_ops npm test --workspace=@ops/api && npm run lint` — **exit 0** (**25 test files passed, 77 tests passed**; `eslint .` exit 0).
5. `npm test --workspace=@ops/web` — **exit 0** (**14 test files passed, 44 tests passed**, Vitest/jsdom with mocked `fetch`).
6. `npm test --workspace=@ops/contracts` — **exit 0** (**7 test files passed, 30 tests passed**).
7. `npm test --workspace=@ops/ui` — **exit 0** (**1 test file passed, 7 tests passed**).

---

## 6. PostgreSQL Evidence
- [wh11.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh11.postgres.test.ts) (2/2 passed) and [wh11.acceptance.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh11.acceptance.postgres.test.ts) (1/1 passed) verified partial unique indexes (`uq_shipments_active_order`, `uq_shipment_pkg_active`), `chk_dispatch_exc_non_self`, all 3 immutability triggers, `audit_logs` (`source_system = 'wh11'`), and unchanged upstream tables.

---

## 7. Browser Automation & Manual Walkthrough Status
- **Automated Browser E2E:** **Unverified** — no Playwright, Cypress, or equivalent browser E2E harness is configured in the repository.
- **Manual Browser Walkthrough:** Not performed during F01.

---

## 8. Defects Found & Fixes Made
- No functional or invariant defects were found in the WH-11 migration, contracts, backend API, or frontend workspace.
- Added [wh11.acceptance.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh11.acceptance.postgres.test.ts) to capture explicit short-closed packed order eligibility, invalid package assignment rejection, and 5-table upstream immutability/inventory snapshots.

---

## 9. Unverified Items & Limitations
- Automated browser E2E testing was not executed because no Playwright or Cypress harness is configured in the repository; frontend component tests used mocked `fetch` under Vitest/jsdom.

---

## 10. Final Acceptance Status
**`ACCEPTED WITH DOCUMENTED LIMITATIONS`**  
**Next Checkpoint:** **`WH11-G01` — Formal Module Closure** *(not started; awaiting explicit authorization)*.
