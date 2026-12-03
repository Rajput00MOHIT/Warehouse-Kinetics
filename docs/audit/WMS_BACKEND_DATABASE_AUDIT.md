# WMS Backend & Database Audit

**Audit Date:** 2026-12-02  
**Scope:** 36 Backend Modules (`backend/src/modules/`), 458 Routes, 41 Migrations (`0001`–`0041`), 131 Tables (`warehouse_ops_qa`)

---

## 1. Backend Module & Endpoint Inventory (36 Modules, 458 Routes)

| Module | Routes | Live PG Test | Status & Notes |
|---|---:|---|---|
| `auth` / `health` | 3 / 1 | `auth.postgres.test.ts` | Verified; external IDP deferred for prod |
| `wh01`–`wh03` | 16 / 17 / 29 | `wh01.postgres.test.ts`, `wh03.postgres.test.ts` | `wh02` has `pg-mem` test (`wh02.test.ts`) only — needs live PG test |
| `wh04`–`wh15` | 12–21 each (183 total) | `wh04`–`wh15.postgres.test.ts` | All core operational modules verified; `wh15` outbound HTTP uses stubbed `fetch` in tests |
| `gate`, `labour`, `equipment`, `label`, `damage` | 11 / 16 / 13 / 9 / 9 | Dedicated `.postgres.test.ts` | `label` generates ZPL/preview; physical thermal printer spooling external |
| `portal` | 39 | `portal.postgres.test.ts` | Verified (order cancel post-submit, AR/payment excluded by PO) |
| `carrier`, `reverse` | 11 / 9 | `carrier.postgres.test.ts`, `reverse.postgres.test.ts` | `shiprocket.adapter.ts` runs in `sandbox_fixture` without live credentials (`R08`) |
| `wave`, `slotting`, `routing`, `replenishment`, `work` | 7 / 8 / 6 / 12 / 15 | Dedicated `.postgres.test.ts` | Verified; `work` Phase 2 (`work-phase2.postgres.test.ts`) covers all 13 categories |
| `consolidation`, `crossdock`, `capacity`, `inboundOps` | 9 / 6 / 8 / 12 | Dedicated `.postgres.test.ts` | Verified (`0035`, `0036`, `0038`, `0039`) |
| `countGovernance`, `orderPromise` | 10 / 7 | `count-governance.postgres.test.ts`, `order-promise.postgres.test.ts` | Verified in unit/PG suites (`0040`, `0041`); broad QA deferred |

---

## 2. Database Schema & Ledger Reconciliation (`warehouse_ops_qa`)

- **Migrations:** All **41** migrations (`0001`–`0041`) are applied cleanly (`schema_migrations` count = `41`, `0` missing, `0` duplicates).
- **Tables:** `131` tables in `public` schema with enforced FK, CHECK, and unique constraints (including non-self-approval checks on `wh04`, `wh06`, `wh08`, `wh12`, `damage`, and `count_dual_verifications`).
- **Ledger vs. Balance Observation (`warehouse_ops_qa`):**
  - `SUM(inventory_balances.on_hand_qty_base)` = `1193.0000`
  - `SUM(inventory_ledger_entries.qty_delta_base)` = `137.0000`
  - **Root Cause:** Post-QA integration tests (`inbound-ops.postgres.test.ts`, `count-governance.postgres.test.ts`, `order-promise.postgres.test.ts`) ran directly against `warehouse_ops_qa` and inserted fixture rows into `inventory_balances` without matching `inventory_ledger_entries`. Prior to post-0038 tests, `qa-e2e-integrity.postgres.test.ts` verified `1:1` reconciliation (`80.0000`). **Recommendation:** Re-run a clean QA DB reset + seed when scheduling the post-Backlog 08/09 QA campaign.
