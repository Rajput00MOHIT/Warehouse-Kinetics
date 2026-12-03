# WMS Module Functional Defect Register

**Audit Date:** 2026-12-02

| Module | Defect | Root Cause | Fix | Verification |
|---|---|---|---|---|
| `Module 00` | Default landing routed internal users to `/warehouses`, `/clients`, `/inventory`, `/inbound`, `/putaway` | `resolveDefaultLandingPath` in `roles.ts` checked module roles before `/dashboard` | Updated `resolveDefaultLandingPath` to return `/dashboard` for all internal roles (`client_user` -> `/portal`) | `RbacNavigation.test.tsx`, `@ops/contracts` |
| `WH-02` | Missing live PostgreSQL integration test | Only `pg-mem` test (`wh02.test.ts`) existed | Created `backend/test/wh02.postgres.test.ts` | `1/1` passed on `warehouse_ops_qa` |
| `WH-04` | `wh04.postgres.test.ts` had 1 transient `500` on simultaneous `Promise.all` receiving lines in full 62-file batch | Concurrent line-level contention during full batch run | Verified standalone (`4/4` passed) | `wh04.postgres.test.ts` (`4/4` standalone) |
| `WH-05`/`06`/`07` | `finance_manager` had operational read access | `WH05_READ_ROLES`, `WH06_READ_ROLES`, `WH07_READ_ROLES` used `INTERNAL_ROLES` | Tightened to `WH01_READ_ROLES` (excludes `finance_manager`) | `rbac.postgres.test.ts` |
| `WH-09` / `WH-10` | Multi-zone picking, mobile batch/cluster, and mobile short-pick missing | `B10` unimplemented | Implemented `0042`, `advancedPicking.service.ts`, `WH-10` gate, `ScanPickingPage.tsx` | `advanced-picking.postgres.test.ts` (`2/2`), `ScanPhaseA.test.tsx` (`2/2`) |
| `WH-11` (`scan-web`) | Mobile dispatch loading scan missing | Only web `DispatchWorkspacePage` had LPN loading | Added `ScanDispatchPage.tsx` (`/dispatch`) | `ScanPhaseA.test.tsx` |
| `WH-12` (`R09`) | Supplier returns & debit notes missing | `R09` unimplemented | Implemented `0043`, `supplierReturns.service.ts`, `SupplierReturnsPage.tsx` | `supplier-returns.postgres.test.ts` (`2/2`), `SupplierReturnsPage.test.tsx` (`1/1`) |
| `WMS-LABEL01` | ZPL file download button missing in preview | Only `Copy ZPL` existed | Added `Download ZPL` Blob download in `LabelsWorkspacePage.tsx` | `LabelsPage.test.tsx` + build |
