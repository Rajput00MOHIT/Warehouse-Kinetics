# WMS End-to-End Workflow Audit

**Audit Date:** 2026-12-02  
**Baseline Verified:** `qa-e2e-integrity.postgres.test.ts` (migrations `0001`–`0038`) + post-0038 module PG suites (`0039`–`0041`)

---

## 1. End-to-End Lifecycle Verification Matrix

| Stage | Owner Module | Backend API / PG Verification | Web / Mobile Status | Notes |
|---|---|---|---|---|
| 1. Supplier -> Inbound -> Receiving -> GRN | `WH-04` | Verified (`wh04.postgres.test.ts`, `qa-e2e-integrity`) | Web + `@ops/scan-web` `/receiving` | Non-self discrepancy approval enforced |
| 2. Container Unload -> Palletize -> QC | `R03` (`inboundOps`) | Verified (`inbound-ops.postgres.test.ts`, `0039`) | Web + `@ops/scan-web` `/inbound-palletize` | Post-0038; excluded from earlier 406-test E2E |
| 3. Putaway -> Inventory Ledger | `WH-05` -> `WH-06` | Verified (`wh05.postgres.test.ts`, `wh06.postgres.test.ts`, `qa-e2e-integrity`) | Web + `@ops/scan-web` `/putaway` | Immutable `inventory_ledger_entries` |
| 4. Replenishment & Internal Movement | `WH-07` / `WMS-REPLENISH01` | Verified (`wh07.postgres.test.ts`, `replenishment.postgres.test.ts`) | Web + `@ops/scan-web` `/movements` | `WMS-ROUTE01` shortest-path reserve selection |
| 5. Order Intake -> Promise -> Allocation -> Release | `WH-08` + `orderPromise` (`0041`) | Verified (`wh08.postgres.test.ts`, `order-promise.postgres.test.ts`) | Web (`/orders`, `/order-promise`) | `0041` post-0038; QA deferred |
| 6. Picking -> Consolidation -> Packing | `WH-09` / `WMS-WAVE01` / `Task #40` / `WH-10` | Verified (`wh09`, `wave`, `consolidation`, `wh10.postgres.test.ts`) | Web + `@ops/scan-web` `/picking`, `/packing` | Mobile batch/cluster & zone picking missing (`B10`) |
| 7. Dispatch -> Carrier Delivery Status | `WH-11` / `WMS-CARRIER01` | Verified (`wh11`, `carrier.postgres.test.ts`) | Web (`/dispatch`) | Live carrier APIs in `sandbox_fixture` |
| 8. Returns / RMA -> Billing -> Reporting | `WH-12` / `WH-13` / `WH-14` | Verified (`wh12`, `wh13`, `wh14`, `qa-e2e-integrity`) | Web + `@ops/scan-web` `/returns` | `KPI-ORD-03` & `KPI-INV-05` deferred |
