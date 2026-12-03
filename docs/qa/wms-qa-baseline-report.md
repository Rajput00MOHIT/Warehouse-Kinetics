# WMS QA Baseline Report (Phase 0)

**Date:** 2026-12-01  
**Baseline Scope:** Complete monorepo (`@ops/contracts`, `@ops/ui`, `@ops/api`, `@ops/web`, `@ops/scan-web`), PostgreSQL (`warehouse_ops`), 38 canonical migrations (`0001`–`0038`), and all registered routes/APIs.

---

## 1. Build & Typecheck Baseline
- `npm run typecheck`: **PASS** (exit code 0 across all 5 workspaces).
- `npm run build`: **PASS** (exit code 0 across all 5 workspaces).

---

## 2. Test Suite Baseline (Before QA Fixes)

| Workspace | Test Files | Tests | Status | Failures |
|---|---|---|---|---|
| `@ops/contracts` | 11 / 11 passed | 43 / 43 passed | **PASS** | None |
| `@ops/ui` | 1 / 1 passed | 7 / 7 passed | **PASS** | None |
| `@ops/scan-web` | 3 / 3 passed | 14 / 14 passed | **PASS** | None |
| `@ops/web` | 34 passed, **2 failed** (36) | 104 passed, **3 failed** (107) | **FAIL** | `CarrierDispatch.test.tsx` (1), `DispatchPage.test.tsx` (2); `InventoryPage.test.tsx` intermittent 5s timeout under parallel CPU load |
| `@ops/api` | 45 passed, **9 failed** (54) | 198 passed, **1 failed**, 34 skipped (233) | **FAIL** | 7 `pg-mem` suite failures (`auth.test.ts`, `wh01.test.ts`, `wh02.test.ts`, `wh03.import.test.ts`, `wh03.test.ts`, `wh04.test.ts`, `wh05.test.ts`), 1 `slotting.postgres.test.ts` suite failure, 1 `labour.postgres.test.ts` test failure (`totalScheduledWorkers >= 1` -> `0`) |

---

## 3. Initial Broken / Risk Areas Identified
1. **`pg-mem` Compatibility Drift (`@ops/api`):** Newer migrations (`0031`–`0038`) contain PostgreSQL syntax/constraints that `pg-mem` fails to parse during `runMigrations`, breaking 7 legacy `pg-mem` test suites.
2. **`slotting.postgres.test.ts` Suite Failure:** `beforeAll` setup failure leaving all 4 tests skipped.
3. **`labour.postgres.test.ts` KPI Failure:** `queries labour summary KPIs` returns `totalScheduledWorkers = 0` (likely date/timezone boundary or query filter mismatch).
4. **Dispatch / Carrier UI Failures (`@ops/web`):** `CarrierDispatch.test.tsx` and `DispatchPage.test.tsx` have 3 failing assertions indicating UI/contract or component drift in `WH-11` / `WMS-CARRIER01`.
5. **Database Isolation Needed:** `warehouse_ops` currently holds mixed development and test-run records; an isolated fresh QA database (`warehouse_ops_qa`) with deterministic seed data is required for clean E2E validation.
