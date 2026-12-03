# M05-B02 — Putaway Product-Owner Decision Lock Reconciliation Report

**Task ID:** `M05-B02`  
**Task Name:** Putaway Product-Owner Decision Lock  
**Module:** `WH-05` — Putaway & Storage  
**Execution Date:** 2026-11-26  
**Execution Mode:** Read-only repository investigation and decision reconciliation (zero source code, schema/migration, permission, or canonical roadmap edits)

---

## 1. Pre-Execution Documents & Evidence Reviewed
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md) (lines 159–184)
- [wh-05-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-05/wh-05-domain-research.md) (lines 1–65, 79–115, 455–493)
- [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md) (lines 18–35)
- [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts) (lines 112–128, 217–226)
- [0009_wh05_putaway_storage.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0009_wh05_putaway_storage.sql)
- [wh05.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh05/wh05.routes.ts)

---

## 2. Current WH-05 Status Found in Canonical Records
- **`M05-B02` is ALREADY COMPLETED**, and **`WH-05` is ALREADY FORMALLY CLOSED (`M05-G01`)**:
  - [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md#L159-L165): `WH-05 — Putaway & Storage (Phase G, Step 01 · M05-G01): Module Acceptance & Closure Complete (Approved / Closed)` — explicitly lists `M05-A01`, `M05-B01`/`B02`, `M05-C01`–`C03`, `M05-D01`, `M05-E01`, `M05-F01`, `M05-G01` as complete and verified against approved `OQ-WH05-01`–`07`.
  - [wh-05-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-05/wh-05-domain-research.md#L455-L476): Records `OQ-WH05-01`–`07` as `approved` on `2026-11-25`.
  - Therefore, **no new pending `M05-B02` decision lock should be manufactured**.

---

## 3. Existing `OQ-WH05` Decisions & Reconciliation Table

| Decision ID / Topic | Canonical Decision | Evidence | Current Status | Gap / Conflict | Action Required |
|---|---|---|---|---|---|
| **`OQ-WH05-01`** Task Creation / Queue | Controlled `awaiting_putaway` queue authoritative; auto-enqueue deferred | `wh-05-domain-research.md:469`; `wh05.routes.ts:54,123`; `phase-status-and-roadmap.md:160` | **Implemented and verified** (Locked `2026-11-25`) | None | None |
| **`OQ-WH05-02`** Task & Multi-Bin Placement Granularity | 1 `putaway_task` per `receipt_line` with 1:N `putaway_placements` | `wh-05-domain-research.md:470`; `0009_wh05_putaway_storage.sql:4,59,100` | **Implemented and verified** (Locked `2026-11-25`) | None | None |
| **`OQ-WH05-03`** Assignment Model | Hybrid supervisor assign + operator self-claim + start; `FOR UPDATE` + `version` concurrency | `wh-05-domain-research.md:471`; `wh05.routes.ts:135,147,159`; `0009:48` | **Implemented and verified** (Locked `2026-11-25`) | None | None |
| **`OQ-WH05-04`** Operator Execution Roles | `receiving_operator` + `picking_operator` execute (plus manage roles); no new `putaway_operator` role | `wh-05-domain-research.md:472`; `roles.ts:114-121` (`WH05_EXECUTE_ROLES`) | **Implemented and verified** (Locked `2026-11-25`) | None | None |
| **`OQ-WH05-05`** Destination Compatibility & Capacity | Environment/hazard/client-ownership hard-blocked (zero override); WH-01 `capacity_enforcement` honored | `wh-05-domain-research.md:473`; `0009` FKs & `wh05.service.ts` | **Implemented and verified** (Locked `2026-11-25`) | None | None |
| **`OQ-WH05-06`** Shortfall & Exception Lifecycle | Shortfalls use `exception_hold` + `putaway_exceptions` + `WH-06` escalation; WH-04 GRN remains immutable | `wh-05-domain-research.md:474`; `0009:112-138`; `wh05.routes.ts:171,183` | **Implemented and verified** (Locked `2026-11-25`) | None | None |
| **`OQ-WH05-07`** Inventory Posting & Handoff Boundary | Strict 3-way separation: `putaway_placements` → `putaway_completed` → `WH-06` ledger/balance posting | `wh-05-domain-research.md:475`; `0009:92-95`; `wh06.service.ts` auto-posting | **Implemented and verified** (Locked `2026-11-25`) | None | None |

---

## 4. Role and Permission Findings
- **Backend API (`wh05.routes.ts` & `roles.ts:112-128`):**
  - `WH05_READ_ROLES`: Currently `RoleSchema.options` (all 9 roles, including `finance_manager`).
  - `WH05_EXECUTE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`.
  - `WH05_MANAGE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller` (create task, assign, resolve exception, cancel, list awaiting putaway).
- **Frontend Navigation (`roles.ts:217-226` & `RBAC_MATRIX.md:23`):**
  - `WH05_NAV_ROLES` excludes `finance_manager`, so `finance_manager` does not see Putaway in the sidebar/routes.
- **Preserved Ambiguity (`RBAC_MATRIX.md:34`):** Keeping `WH05_READ_ROLES` as `RoleSchema.options` at the API layer is explicitly documented in `RBAC_MATRIX.md` as a preserved closed-module ambiguity pending explicit PO decision (not altered without PO sign-off).

---

## 5. Exception Lifecycle Findings
- Enforced via `putaway_exceptions` (`0009_wh05_putaway_storage.sql:112-138`) and `wh05.routes.ts:171,183`:
  - Floor operators (`WH05_EXECUTE_ROLES`) report exceptions, placing the task in `exception_hold`.
  - Resolution requires `WH05_MANAGE_ROLES` and database-enforced non-self control (`chk_putaway_exception_non_self`: `resolved_by <> reported_by`).
  - Placements, tracking, and terminal tasks are protected by immutability triggers (`trg_putaway_placements_immutable`, `trg_putaway_tracking_immutable`, `trg_putaway_tasks_terminal_immutable`).
  - `WH-06` reconciles `damaged_writeoff` / hold exceptions into `inventory_balances` & `inventory_ledger_entries`.

---

## 6. Cross-Module Ownership Findings
- **`WH-04`:** Owns `receipt_lines.accepted_base_qty` and `awaiting_putaway` → `putaway_completed` handoff status.
- **`WH-05`:** Owns `putaway_tasks`, `putaway_placements`, `putaway_placement_tracking`, `putaway_exceptions`, and physical bin placement execution.
- **`WH-06`:** Authoritative owner of `inventory_balances`, `inventory_ledger_entries`, and `wh06_reconciliations` (posts stock upon `WH-05` placement / exception reconciliation).
- **`WH-07`:** Consumes posted `inventory_balances` for replenishment & internal movement; does not mutate `WH-05` placements.

---

## 7. Conflicts or Missing Evidence
1. **Stale Checklist Line (`wh-05-domain-research.md:492`):** Line 492 still shows `- [ ] Blocking Migration 0009: Explicit Product-Owner sign-off on OQ-WH05-01–07`, which is a stale pre-approval checklist artifact superseded by lines 6, 457, 469–475 and `phase-status-and-roadmap.md:159-182`.
2. **Preserved `WH05_READ_ROLES` API Breadth (`RBAC_MATRIX.md:34`):** `finance_manager` is excluded in `WH05_NAV_ROLES` but included in `WH05_READ_ROLES` API `GET` endpoints (preserved pending PO decision).
3. **Browser E2E:** Not run for `WH-05` (no Playwright/Cypress configured; `M05-G01` noted this as a non-blocking limitation).

---

## 8. Decisions Genuinely Requiring Product-Owner Input
- **WH-05-specific (`OQ-WH05-01`–`07`):** **None** — all 7 decisions are already locked (`approved` `2026-11-25`) and `WH-05` is formally closed (`M05-G01`).
- **Cross-module pending register (`RBAC_MATRIX.md:34`):** Whether to restrict `WH05_READ_ROLES` (alongside `WH03/06/07_READ_ROLES`) at the API layer.

---

## 9. Scope Compliance & Recommended Next Task
- **Scope Compliance:** Read-only reconciliation completed; zero source code, migration, permission, or canonical roadmap changes were made.
- **Recommended Next Task (per Canonical Roadmap):** **`M08-G01` — WH-08 Module Acceptance & Closure Review** (the active next checkpoint in [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md#L26)).
