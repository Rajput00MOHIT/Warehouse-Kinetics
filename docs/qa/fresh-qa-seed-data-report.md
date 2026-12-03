# Fresh QA Seed Data Report (Phase 2)

**Date:** 2026-12-01  
**Target Database:** `warehouse_ops_qa`  
**Seed Scripts:** `backend/src/db/seed.ts` + [seed-qa.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/db/seed-qa.ts) (`npm run seed:qa --workspace=@ops/api`)

---

## 1. Deterministic Seed Dataset Summary
- **Warehouses:** `QA-WH-01` (Fulfillment) and `QA-WH-02` (Distribution).
- **Clients:** `QA-CLIENT-A` (QA Alpha Retail LLC) and `QA-CLIENT-B` (QA Beta Foods Inc) with `client_warehouse_allocations`.
- **Users & Roles:** Canonical `@ops.local` users (`warehouse_admin`, `warehouse_owner`, `finance_manager`, `warehouse_manager`, `receiving_operator`, etc.) seeded via `seed.ts`.
- **Zones & Locations:** `QA-AMB`, `QA-CHL` (2–8°C food-grade), `QA-W2-AMB`, and 7 locations (`QA-RCV-01`, `QA-PCK-01`, `QA-CHL-01`, `QA-STG-01`, `QA-QRN-01`, `QA-DSP-01`, `QA-W2-01`) with `usable_capacity_pct`, `max_volume`, `max_weight`, `max_units`, and `capacity_enforcement`.
- **Products & Packaging:** `QA-STD-001` (standard + `case` packaging level), `QA-FRG-002` (fragile, `keep_upright`, `do_not_stack`), `QA-CHL-003` (2–8°C chilled food-grade), `QA-SER-004` (serial-tracked), `QA-NODIM-005` (draft/unmeasured for data quality testing).
- **Ledger-Backed Inventory:** `80` total base units across `inventory_balances` (`75` available, `5` quarantined), matched `1:1` by `inventory_ledger_entries` (`SUM(qty_delta_base) = 80`).
- **Operational Seeds:** `INB-QA-001` (`expected`, 24 units), `OUT-QA-001` (`confirmed`, 6 units), `QA-BOX-M` carton type, and `FLT-QA-01` forklift.

## 2. Idempotency Verification
Executed `seed-qa.ts` twice consecutively against `warehouse_ops_qa`; both runs exited with code 0 with zero duplicate records.
