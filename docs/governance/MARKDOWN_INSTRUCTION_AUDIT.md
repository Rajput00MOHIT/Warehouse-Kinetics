# Markdown Instruction Audit

**Date:** 2026-11-26  
**Scope:** All 22 Markdown files discovered across the repository (`README.md` + `docs/**/*.md`).

---

## 1. Repeated Instructions Found
1. **Quality, Verification & Stop Conditions:** Repeated verbatim in every `M04`–`M06` checkpoint prompt (build/typecheck/lint/test rules, non-fabrication, stop-after-checkpoint). → **Centralized** in `ANTIGRAVITY_MASTER_EXECUTION.md`.
2. **API Envelopes & Error Codes:** Documented in both `docs/architecture/overview.md` (Section 3) and `docs/architecture/api-conventions.md` (Sections 1–4). → **Designate `api-conventions.md` as authoritative.**
3. **Design Principles:** Documented in both `docs/design/ux-master-instructions.md` and `docs/design/design-system.md`. → **Designate `ux-master-instructions.md` (UX rules) + `component-inventory.md` (`@ops/ui` APIs) as authoritative.**

## 2. Conflicting or Outdated Information Found (Preserved Without Overwriting History)
1. **Legacy Module Numbering:** `docs/research/warehouse-operations-deep-dive-workbook.md` uses early discovery IDs (`WH-06 Receiving`, `WH-08 Put-away`, `WH-12 Inventory control`, `WH-20 Billing`) that conflict with the active roadmap (`WH-04 Inbound`, `WH-05 Putaway`, `WH-06 Inventory Control`, `WH-07 Replenishment`, `WH-08 Order & Fulfillment`, `WH-12 Billing`). Marked as historical discovery in `DOCUMENTATION_INDEX.md`.
2. **Stale Phase 0 Status Headers:** `README.md` (`"No operational warehouse modules implemented yet"`) and `docs/architecture/overview.md` (`"DATABASE_URL is optional... until Phase 1"`) reflect Phase 0 state; `phase-status-and-roadmap.md` Section 1 is the live source of truth.
3. **Stale Component List in `design-system.md`:** Lists `Tooltip`, `DropdownMenu`, `Toast`, `TableToolbar` as `"Planned for Future Phases"`, whereas `component-inventory.md` and `packages/ui/src/index.ts` show they are implemented.
4. **Stale Footer in `phase-status-and-roadmap.md`:** Section 3 (`Next Steps`) still references early WH-02 steps, while Section 1 tracks current module closures accurately.

## 3. Global vs. Module-Specific Rule Split
- **Global (belongs in `ANTIGRAVITY_MASTER_EXECUTION.md`):** Instruction precedence, RBAC/warehouse-scope enforcement, migration immutability, non-self approval pattern, `@ops/ui` prop conventions, `pg-mem` vs live PostgreSQL testing rules, completion-report template, stop-at-checkpoint rule.
- **Module-Specific (stays in `docs/research/wh-XX/`):** Domain entities, `OQ-*` Product Owner decisions, state machines, module-specific constraints/indexes, and acceptance criteria.

## 4. Easy-to-Overlook Constraints Surfaced
- `tsconfig.base.json` sets `exactOptionalPropertyTypes: true` (`undefined` cannot be passed to optional props like `FormField.helperText`).
- `@ops/ui` exact prop names (`StatusBadge` uses `children`, `FormField` uses `id`/`helperText`, `ErrorState` uses `onAction`, `LoadingState` uses `message`).
- `pg-mem` unit test fixtures require excluding migrations with PL/pgSQL `$$` triggers or PG16 expression indexes (`excludeFiles`), while `*.postgres.test.ts` runs full migrations on live PostgreSQL 16+.
- No automated browser E2E framework (Playwright/Cypress) is installed in the repository.
