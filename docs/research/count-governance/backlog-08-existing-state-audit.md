# Backlog 08 — Existing State Audit (R04 / DM-06)

**Task:** Task #47 (Backlog 08)  
**Source References:** `R04`, `DM-06`  
**Audit Date:** 2026-12-02  
**Execution Mode:** Development Only (QA Deferred)

---

## 1. Canonical Registration & Dependency Check

- **Task Number:** Task #47 is the canonical task number in `docs/roadmap/phase-status-and-roadmap.md` for Backlog 08 (`R04` / `DM-06` — Advanced Inventory Count Governance).
- **Preceding Tasks:** Tasks #40–#46 (Backlogs 01–07) are recorded in the roadmap.
- **Backlog 06 Dependency Assessment:** Backlog 06 (Task #45 — Warehouse Capacity & Environmental Rules) is marked **DEVELOPMENT COMPLETE — QA DEFERRED** and introduces zone/location capacity and environmental rule metadata. Backlog 08 does not depend on capacity enforcement to govern inventory counting; it only reads existing `warehouses`, `locations`, `products`, `inventory_balances`, and `cycle_count_sessions` / `cycle_count_lines`.
- **Backlog 07 Dependency Assessment:** Backlog 07 (Task #46 — Inbound Palletization, Container Unloading & QC) is independent of inventory count governance.

---

## 2. Existing `WH-06` Inventory Control & Cycle Count Capabilities

1. **Database Schema (`backend/src/db/migrations/`):**
   - `cycle_count_sessions`: `scope_type IN ('location','product','mixed')`, `status IN ('draft','in_progress','pending_review','completed','cancelled')`, `blind_count` boolean, `warehouse_id`.
   - `cycle_count_lines`: `stock_state IN ('available','quarantined','blocked','damaged')`, `line_status IN ('pending','counted','recount_requested','approved','rejected')`, `system_qty`, `counted_qty`, `variance_qty`.
   - `inventory_balances`: authoritative on-hand / allocated / available quantities per `(warehouse_id, location_id, product_id, lot_id, stock_state)`.
   - `inventory_ledger_entries`: immutable append-only ledger recording all inventory mutations.
2. **Backend (`WH-06`):**
   - Supports targeted blind cycle count session creation, line quantity entry, recount requests, non-self variance approval, and immutable ledger adjustments on approval.
3. **Mobile Scan Web (`@ops/scan-web`):**
   - `ScanCycleCountPage.tsx` (Task #41 / Backlog 02) already supports barcode-driven cycle count execution against `WH-06` `cycle_count_sessions` and `cycle_count_lines` without exposing `system_qty` on blind counts.
4. **RBAC (`packages/contracts/src/common/roles.ts`):**
   - Uses `WH06_READ_ROLES`, `WH06_POST_ROLES`, `WH06_MANAGE_ROLES`, `WH06_COUNT_ROLES`, and `WH06_NAV_ROLES`.

---

## 3. Identified Functional Gaps (`R04` / `DM-06`)

| Gap Area | Current State | Required by `R04` / `DM-06` |
|---|---|---|
| **ABC / Periodic Count Policies** | Ad-hoc manual session creation only | Configurable count policies by ABC class, frequency days, blind/dual-count flags, and variance tolerances |
| **Wall-to-Wall Stock-Take Freezes** | No freeze governance record or release lifecycle | Explicit warehouse/zone/location freeze records (`active`, `released`, `cancelled`) blocking/gating count windows |
| **Perpetual Event-Triggered Counts** | No automated event-to-count trigger log | Event triggers (`short_pick`, `zero_balance`, `negative_balance`, `damage_recorded`, `high_variance`) that create blind `WH-06` sessions |
| **Dual-Blind Counter Verification** | Single counter per line with optional recount | Independent second-counter blind verification (`counter_two_id <> counter_one_id`) computing `matched` vs `discrepancy` |

---

## 4. Boundary Rules Preserved

- No direct mutations to `inventory_balances` outside `WH-06` variance approval and `inventory_ledger_entries`.
- No duplication of `cycle_count_sessions`, `cycle_count_lines`, or `@ops/scan-web` cycle-count scanning flows.
- Strict multi-tenant `warehouse_id` isolation and existing `WH06_*` RBAC enforcement.
