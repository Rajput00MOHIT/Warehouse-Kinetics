# WH-10 · `WH10-B02` — Product-Owner Decision Lock (`OQ-WH10-01` to `OQ-WH10-12`)

**Module:** `WH-10` — Packing & Cartonization  
**Phase / Task:** Phase B · `WH10-B02` (Product-Owner Decision Lock)  
**Date:** 2026-11-27  
**Status:** **LOCKED (`APPROVED`)** — All 12 decisions (`OQ-WH10-01`–`12`) explicitly **`APPROVED`** by Product Owner on `2026-11-27`. Phase C (`WH10-C01`) is **UNBLOCKED** (awaiting explicit authorization).  
**Approval Source:** Explicit Product-Owner instruction in the project conversation (`2026-11-27`).

---

## 1. Sources Reviewed
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [wh-10-phase-a-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh-10-phase-a-domain-research-and-existing-state-audit.md)
- [wh10-b01-workflows-and-business-rules.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh10-b01-workflows-and-business-rules.md)

---

## 2. Product-Owner Decision Records (`OQ-WH10-01` to `OQ-WH10-12`)

### `OQ-WH10-01` — Mandatory or Optional Packing
- **Question:** Is packing mandatory for every picked order, or optional/configurable?
- **Options:** (A) Mandatory for all `WH-09` picked orders before `WH-11` Dispatch; (B) Optional/bypassable per order or client.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — Mandatory for all `WH-09` picked orders before `WH-11` Dispatch** *(Option B rejected for Phase 1)*.
- **Rationale & Scope Constraint:** Establishes a single uniform `WH-09 → WH-10 → WH-11` handoff gate without bypass flags.

### `OQ-WH10-02` — Single-Order or Multi-Order Packing
- **Question:** Single-order packing (`1 pack_task : 1 order`) vs. multi-order consolidated packing?
- **Options:** (A) Single-order (`1 pack_task : 1 outbound_order`); (B) Multi-order consolidated packing.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — Single-order packing (`1 pack_task : 1 outbound_order`)** *(Option B deferred/rejected for Phase 1)*.
- **Rationale & Scope Constraint:** Mirrors `OQ-WH09-01` discrete picking and enforces a 1:1 active `pack_task` per `outbound_order`.

### `OQ-WH10-03` — Packing Start and Partial-Package Behavior
- **Question:** When does packing start, and are partial packages allowed?
- **Options:** (A) Start only after `WH-09` pick task is `completed` or `short_closed`; partial cartons allowed while `in_progress`; (B) Start while `WH-09` is `in_progress`.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — Start after `WH-09` `completed`/`short_closed`; partial cartons allowed** *(Option B rejected for Phase 1)*.
- **Rationale & Scope Constraint:** Prevents pick/pack concurrency races and fixes `picked_base_qty` before packing begins.

### `OQ-WH10-04` — One-to-Many Cartons, Voiding, and Repacking
- **Question:** Can one order have multiple cartons (`1:N`), and can a carton be voided/repacked before dispatch?
- **Options:** (A) `1:N` cartons (`open` → `sealed` | `voided`) with void & repack before `WH-11`; (B) `1:1` single carton only.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — `1:N` cartons with void & repack before dispatch** *(Option B rejected)*.
- **Rationale & Scope Constraint:** Supports multi-box orders and mis-pack recovery without cancelling the entire pack task.

### `OQ-WH10-05` — Cartonization Approach
- **Question:** Carton selection: manual free-form vs. carton-type catalog vs. automated 3D cartonization?
- **Options:** (A) Manual carton creation (optional preset catalog); (B) Automated 3D bin-packing cartonization engine.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — Manual carton creation (optional preset catalog)** *(Option B deferred)*.
- **Rationale & Scope Constraint:** `WH-03` product dimensions/weights are nullable (`0006`); automated 3D cartonization is out of scope for Phase 1.

### `OQ-WH10-06` — Weight and Dimension Requirements
- **Question:** Are package weight and dimensions mandatory before sealing a carton?
- **Options:** (A) Optional (`nullable`) in Phase 1; (B) Mandatory before `seal`.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — Optional (`nullable`) in Phase 1** *(Option B rejected for Phase 1)*.
- **Rationale & Scope Constraint:** Allows packing operations without integrated scale/dimensioner hardware.

### `OQ-WH10-07` — Packing Stations
- **Question:** Are packing stations (`pack_stations`) required in Phase 1?
- **Options:** (A) No (no dedicated station table in Phase 1); (B) Required `pack_stations` table.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — No dedicated `pack_stations` table in Phase 1** *(Option B deferred)*.
- **Rationale & Scope Constraint:** Avoids workstation setup overhead and extra `WH-01` coupling in Phase 1.

### `OQ-WH10-08` — Barcode Verification
- **Question:** Is barcode scan verification mandatory at the pack bench?
- **Options:** (A) SKU/product verification required (supports `WH-03` barcode scan or SKU selection; serial exact match); (B) Strict scanner-only input.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — SKU/product verification (barcode scan or SKU selection; serial exact match)** *(Option B rejected)*.
- **Rationale & Scope Constraint:** Supports both handheld barcode scanners and desktop QA fallback.

### `OQ-WH10-09` — Exception and Recovery Behavior
- **Question:** How are pack-bench exceptions handled given `WH-09` `pick_out` already decremented `inventory_balances`?
- **Options:** (A) Non-self exception (`resolved_by <> reported_by`) + advisory `WH-06` reconciliation; (B) Auto-adjust `WH-06` `inventory_balances`.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — Non-self exception + advisory `WH-06` reconciliation** *(Option B rejected)*.
- **Rationale & Scope Constraint:** Preserves `WH-06` as sole ledger authority and prevents silent `inventory_balances` mutation (`WH-10` never posts `pick_out` or touches `inventory_balances`).

### `OQ-WH10-10` — `WH-11` Dispatch Readiness Requirements
- **Question:** What defines a completed (`packed`) packing task for `WH-11` Dispatch?
- **Options:** (A) All `picked_base_qty` packed (`remaining = 0`) and all non-voided cartons `sealed` (`status = 'packed'`); (B) Allow short-pack close without full `picked_base_qty`.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — All `picked_base_qty` packed & all non-voided cartons `sealed`** *(Option B rejected)*.
- **Rationale & Scope Constraint:** Guarantees `packed == picked` for `WH-11` Dispatch unless resolved via explicit exception.

### `OQ-WH10-11` — Internal LPN vs. ZPL/Carrier-Label Scope
- **Question:** Package labels in Phase 1: internal package/LPN number vs. ZPL/PDF thermal carrier label engine?
- **Options:** (A) Internal package/LPN number + printable summary only; (B) ZPL/PDF thermal label engine.
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — Internal package/LPN number + summary only** *(Option B deferred to `WH-11`/later)*.
- **Rationale & Scope Constraint:** Carrier labels and thermal printer integration remain out of scope for `WH-10` Phase 1.

### `OQ-WH10-12` — Operator Role Choice (`picking_operator` vs. `packing_operator`)
- **Question:** Reuse `picking_operator` for packing execution, or add a dedicated `packing_operator` canonical role?
- **Options:** (A) Reuse `picking_operator` in `WH10_EXECUTE_ROLES`, `WH10_READ_ROLES`, and `WH10_NAV_ROLES`; (B) Add a new 10th canonical role (`packing_operator`).
- **Decision Status:** `APPROVED` (`2026-11-27`)
- **Product-Owner Selection:** **Option A — Reuse existing `picking_operator` role for packing operations in Phase 1** *(Option B deferred/rejected for Phase 1)*.
- **Rationale & Scope Constraint:** Zero `0005` / `RoleSchema` auth migration impact; `receiving_operator` and `finance_manager` remain excluded from `WH-10`.

---

## 3. Consolidated Summary & Resulting Phase 1 Scope Constraints

| OQ ID | Topic | Approved Decision (`2026-11-27`) | Status | Blocks Phase C? |
|---|---|---|---|---|
| `OQ-WH10-01` | Mandatory vs. Optional Packing | Option A: Mandatory for all `WH-09` picked orders | `APPROVED` | Unblocked |
| `OQ-WH10-02` | Single vs. Multi-Order Packing | Option A: Single-order (`1 pack_task : 1 order`) | `APPROVED` | Unblocked |
| `OQ-WH10-03` | Packing Start & Partial Packages | Option A: Start after `WH-09` terminal; partial allowed | `APPROVED` | Unblocked |
| `OQ-WH10-04` | `1:N` Cartons & Void/Repack | Option A: `1:N` cartons + void/repack before dispatch | `APPROVED` | Unblocked |
| `OQ-WH10-05` | Cartonization Approach | Option A: Manual carton (optional preset catalog) | `APPROVED` | Unblocked |
| `OQ-WH10-06` | Weight & Dimensions | Option A: Optional (`nullable`) in Phase 1 | `APPROVED` | Unblocked |
| `OQ-WH10-07` | Packing Stations | Option A: No dedicated `pack_stations` table | `APPROVED` | Unblocked |
| `OQ-WH10-08` | Barcode Verification | Option A: SKU/barcode verification (scan or select) | `APPROVED` | Unblocked |
| `OQ-WH10-09` | Exception & Recovery | Option A: Non-self exception + advisory `WH-06` | `APPROVED` | Unblocked |
| `OQ-WH10-10` | `WH-11` Dispatch Readiness | Option A: All `picked` packed & all cartons `sealed` | `APPROVED` | Unblocked |
| `OQ-WH10-11` | Labels Scope | Option A: Internal LPN/number + summary | `APPROVED` | Unblocked |
| `OQ-WH10-12` | Operator Role Choice | Option A: Reuse `picking_operator` in Phase 1 | `APPROVED` | Unblocked |

**Phase C Entry Status:** All 12 decisions (`OQ-WH10-01`–`12`) are **`APPROVED`** (`2026-11-27`). `WH10-C01` (Schema & Migration Design) is **UNBLOCKED** and awaiting explicit authorization to start.
