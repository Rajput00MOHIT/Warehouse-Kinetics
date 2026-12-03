# Backlog 08 — Workflow & Architecture Proposal (R04 / DM-06)

**Task:** Task #47 (Backlog 08)  
**Source References:** `R04`, `DM-06`  
**Design Date:** 2026-12-02

---

## 1. Architectural Principle

Extend `WH-06` Inventory Control with a dedicated **Count Governance** module (`countGovernance`) that orchestrates **when**, **where**, and **with what verification rigor** counts occur, while delegating actual count execution, variance review, and immutable ledger posting to existing `WH-06` tables (`cycle_count_sessions`, `cycle_count_lines`, `inventory_ledger_entries`).

---

## 2. Data Model (`0040_count_governance.sql`)

Four new warehouse-scoped tables:

1. **`count_policies`**:
   - Defines ABC class (`A`, `B`, `C`, `all`), `count_frequency_days`, `tolerance_pct`, `tolerance_qty`, `require_blind_count`, `require_dual_count`, `is_active`, `zone_id` / `product_id` scoping.
2. **`count_freezes`**:
   - Tracks wall-to-wall or scoped stock-take freezes (`scope_type`: `warehouse`, `zone`, `location`, `product`), `status` (`active`, `released`, `cancelled`), reason, `activated_by`, `released_by`, and timestamps.
3. **`count_trigger_events`**:
   - Records perpetual inventory triggers (`short_pick`, `zero_balance`, `negative_balance`, `damage_recorded`, `high_variance`, `manual_policy`), links to the generated `WH-06` `cycle_count_session_id`, and stores `status` (`triggered`, `session_created`, `completed`, `dismissed`).
4. **`count_dual_verifications`**:
   - Records independent second-counter blind counts against a `cycle_count_line_id`.
   - Enforces `counter_two_id <> counter_one_id` at both service and database constraint levels.
   - Computes `status`: `matched` when `counter_one_qty === counter_two_qty`, otherwise `discrepancy`.

---

## 3. Core Workflows

### 3.1 Policy Governance
- Operators/supervisors (`WH06_MANAGE_ROLES`) create and toggle ABC/periodic count policies per warehouse.

### 3.2 Stock-Take Freeze Lifecycle
- `WH06_MANAGE_ROLES` activates a freeze (`active`) on a warehouse, zone, location, or product before wall-to-wall counting, and releases (`released`) it once reconciliation completes.

### 3.3 Perpetual Event Trigger -> Blind `WH-06` Session
- Firing a trigger (`POST /api/v1/count-governance/triggers/fire`) validates warehouse scope and inserts a `count_trigger_events` record.
- When `createSession` is enabled (default), it creates a standard blind `WH-06` `cycle_count_sessions` row (`status = 'in_progress'`, `blind_count = true`) and populates `cycle_count_lines` from `inventory_balances` (or a zero-balance fallback line for the target location/product) so existing `@ops/web` and `@ops/scan-web` workflows execute the count without rebuilding counting UIs.

### 3.4 Dual-Blind Verification
- Counter 1 records a count via `WH-06` (or supplies `counterOneId` / `counterOneQty`), and an independent Counter 2 (`counterTwoId !== counterOneId`) submits a blind second count (`POST /api/v1/count-governance/dual-verifications`).
- The service evaluates equality and persists `matched` or `discrepancy` without mutating `inventory_balances`.

---

## 4. API & UI Integration

- **Contracts:** `@ops/contracts` (`countGovernance.contract.ts`) defines Zod schemas and TypeScript types.
- **Backend API:** `/api/v1/count-governance/*` (`policies`, `freezes`, `freezes/:id/release`, `triggers`, `triggers/fire`, `dual-verifications`, `summary`) guarded by `requireWarehouseAccess` and `WH06_READ_ROLES` / `WH06_MANAGE_ROLES` / `WH06_COUNT_ROLES`.
- **Web UI (`@ops/web`):** `CountGovernancePage.tsx` at `/count-governance` (`WH-COUNT-GOV`, `WH06_NAV_ROLES`) provides unified management tabs for Policies, Freezes, Perpetual Triggers, and Dual-Blind Verifications.
