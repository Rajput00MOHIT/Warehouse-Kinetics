# Reusable Checkpoint Prompt Template & WH-07 Validation Example

## 1. Concise Checkpoint Prompt Template

Use this template for future WH-07+ checkpoints. All global rules, precedence, verification, and reporting standards are inherited from [ANTIGRAVITY_MASTER_EXECUTION.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md).

```markdown
# Antigravity Task — <MODULE_ID> · <CHECKPOINT_ID>: <TITLE>

**Master Protocol:** Follow `docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md` and `docs/governance/DOCUMENTATION_INDEX.md`.
**Current Checkpoint:** `<CHECKPOINT_ID>` (Previous: `<PREV_ID>` approved; Next: `<NEXT_ID>` — do not start).

## Objective
<1–3 sentences describing the exact goal of this checkpoint.>

## Required Inspection
- <Module-specific files, upstream migrations, or contracts to inspect>

## Checkpoint Scope & Deliverables
- <Bullet list of exact deliverables for this checkpoint only>

## Module-Specific Constraints / Decisions
- <Any locked OQs or module-specific guardrails>

## Acceptance Criteria & Verification
- <Required tests/checks for this checkpoint>
- Return the standard 10-point Completion Report from `ANTIGRAVITY_MASTER_EXECUTION.md` and stop for review.
```

---

## 2. Validation Example: WH-07 Phase A (`M07-A01`) — *Template Only, Not Executed*

> **Note:** This example validates that the template captures all required scope, deliverables, guardrails, and stop conditions concisely. **WH-07 Phase A is NOT started.**

```markdown
# Antigravity Task — WH-07 · M07-A01: Replenishment & Internal Movement — Domain Research & Existing-State Audit

**Master Protocol:** Follow `docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md` and `docs/governance/DOCUMENTATION_INDEX.md`.
**Current Checkpoint:** `M07-A01` (WH-06 Closed; Next: `M07-B01` — do not start).

## Objective
Conduct a repository-grounded domain research and existing-state audit for **WH-07 — Replenishment & Internal Movement**, establishing how bin-to-bin transfers and forward-pick replenishment integrate with WH-01 locations, WH-05 putaway, and the WH-06 inventory ledger/balances.

## Required Inspection
- `docs/roadmap/phase-status-and-roadmap.md`
- `backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql` (`is_picking_eligible`, `is_replenishment_eligible`, capacity)
- `backend/src/db/migrations/0010_wh06_inventory_control.sql` (`inventory_balances`, `inventory_ledger_entries`, `uq_inv_balance_active_serial`)
- `backend/src/modules/wh06/wh06.service.ts` (ledger/balance locking & serial transfer rules)

## Checkpoint Scope & Deliverables
1. Create `docs/research/wh-07/wh-07-domain-research.md` covering:
   - Existing-state audit of location eligibility, stock states, and ledger primitives
   - Internal bin-to-bin transfer vs. replenishment triggers (min/max, wave/demand)
   - Serial/batch/expiry transfer safety (`uq_inv_balance_active_serial`)
   - Boundary map (`WH-01`, `WH-05`, `WH-06`, `WH-07`, `WH-08`, `WH-09`)
   - Open questions (`OQ-WH07-*`) requiring Product Owner decisions
2. Update `docs/roadmap/phase-status-and-roadmap.md` with `M07-A01` status.

## Guardrails
- Documentation only: no migrations, contracts, backend code, or frontend screens.
- Do not modify WH-01 through WH-06 or add WH-08 reservation workflows.

## Acceptance Criteria & Verification
- All findings reference verified repository paths and constraints.
- Return the standard 10-point Completion Report from `ANTIGRAVITY_MASTER_EXECUTION.md` and stop for review.
```
