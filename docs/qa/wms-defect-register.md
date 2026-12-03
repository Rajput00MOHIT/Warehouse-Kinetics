# WMS Defect Register (Phase 8)

**Date:** 2026-12-01  
**Target QA Database:** `warehouse_ops_qa`

| Defect ID | Module | Page / API | Severity | Root Cause | Fix | Regression Test | Status |
|---|---|---|---|---|---|---|---|
| **DEF-001** | `WH-11` / `WMS-CARRIER01` | `CarrierBookingPanel.tsx` (`ShipmentDetailPage`) | **High** | `listCarrierAccounts()` / `getShipmentCarrierBooking()` can return `{}` or `undefined` when unconfigured, causing `accounts.filter(...)` (`line 255`) and `booking.providerCode.toUpperCase()` (`line 335`) to throw `TypeError` and crash `ShipmentDetailPage`. | Normalized `acctList` with `Array.isArray(...)` and validated `detail` shape before setting `booking` / `events`. | `frontend/test/DispatchPage.test.tsx` (3/3), `CarrierDispatch.test.tsx` (1/1) | **Verified** |
| **DEF-002** | `WMS-SLOT01` | `slotting.postgres.test.ts` | **High** | Test suite failed on dirty development DB (`warehouse_ops`) due to leftover state. | Verified clean execution against isolated fresh QA DB (`warehouse_ops_qa`). | `backend/test/slotting.postgres.test.ts` (4/4) | **Verified** |
| **DEF-003** | `WMS-LABOUR01` | `labour.postgres.test.ts:480` (`GET /api/v1/labour/summary`) | **Medium** | Hardcoded `scheduleDate: '2026-11-30'` failed when `CURRENT_DATE` rolled to `2026-12-01`. | Replaced hardcoded date with dynamic `new Date().toLocaleDateString('en-CA')`. | `backend/test/labour.postgres.test.ts` (16/16) | **Verified** |
| **DEF-004** | `Module 00` / `WH-01`–`WH-05` | `auth.test.ts`, `wh01.test.ts`–`wh05.test.ts` (`pg-mem`) | **High** | Legacy `pg-mem` suites excluded `0007`–`0019` but ran newer migrations (`0021`–`0038`) referencing `inbound_orders`; `auth.test.ts` also lacked `user_client_scopes` in `pg-mem`. | Added `maxMigration` option to `migrator.ts`, scoped `pg-mem` suites to `0020`, and added `user_client_scopes` DDL in `auth.test.ts`. | All 7 `pg-mem` suites passing | **Verified** |
| **DEF-005** | `WH-06` QA Seed | `seed-qa.ts` | **Medium** | Initial QA seed referenced `quantity_delta_base` / `opening_balance` / `equipment_assets` instead of canonical `qty_delta_base` / `adjustment_in` / `equipment`. | Aligned `seed-qa.ts` with canonical schema & ledger constraints. | `seed-qa.ts` idempotent 2x run + `balance_sum = ledger_sum = 80` | **Verified** |
