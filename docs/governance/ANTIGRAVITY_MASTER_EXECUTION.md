# Antigravity Master Execution Protocol (`ANTIGRAVITY_MASTER_EXECUTION.md`)

This is the canonical execution protocol for all Antigravity tasks in the **OpsPlatform WMS** repository. Future checkpoint prompts reference this protocol instead of repeating project-wide engineering, security, testing, and reporting rules.

---

## 1. Instruction Precedence Hierarchy

When instructions conflict, resolve them strictly in this order (highest to lowest):

1. **Explicit current Product Owner decisions** (e.g., locked `OQ-*` decisions in the current prompt or decision-lock checkpoint)
2. **Approved module-specific decisions & acceptance criteria** (in `docs/research/wh-XX/wh-XX-domain-research.md`)
3. **Current roadmap & authorized checkpoint** (in `docs/roadmap/phase-status-and-roadmap.md`)
4. **This Master Execution Protocol** (`docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md`)
5. **Technical reference documents** (`api-conventions.md`, `ux-master-instructions.md`, `identity-and-access-schema-plan.md`, `development-setup.md`)
6. **General implementation judgment**

**Conflict Rule:** A lower-priority document must never silently override a higher-priority decision. If a genuine conflict blocks execution, stop the affected work and report it with exact file paths.

---

## 2. Project-Wide Engineering Rules

### A. Architecture & Module Boundaries
- **Monorepo Workspaces:** `frontend/` (`@ops/web`), `backend/` (`@ops/api`), `packages/contracts/` (`@ops/contracts`), `packages/ui/` (`@ops/ui`), `docs/`.
- **Strict Separation:** Frontend never imports backend/DB code; all HTTP calls go through `frontend/src/services/apiClient.ts` and validate against `@ops/contracts`.
- **Module Ownership:** Respect closed-module boundaries (`WH-01`–`WH-06`). Never mutate upstream closed records (`receipts`, terminal `putaway_tasks`, `inventory_ledger_entries`, terminal `inventory_adjustments`).
- **No Speculative Scope:** Never implement features, tables, or APIs belonging to future modules (e.g., WH-07+ or WH-08 reservations) unless explicitly authorized.

### B. Code Quality & Maintainability
- Keep route handlers thin; place business logic in `*.service.ts` and SQL in `*.repository.ts`.
- Avoid duplicating logic; reuse existing helpers, error classes (`AppError`), and `@ops/ui` primitives.
- Keep `exactOptionalPropertyTypes: true` clean (omit `undefined` props rather than passing `prop={undefined}`).

### C. Security & Authorization
- **Default-Deny RBAC:** Every route uses `requireRole(...)` with canonical role arrays from `packages/contracts/src/common/roles.ts`.
- **Server-Authoritative Scope:** Enforce `assertWarehouseScope` / `getEffectiveWarehouseIds` server-side on every query and mutation. Frontend hiding is UX only, never security.
- **Non-Self Approval:** Enforce `approved_by <> requested_by` (and equivalent non-self rules) in both DB `CHECK` constraints and service logic.
- **Blind-Count / Blind-Receiving Protection:** Redact restricted quantities server-side before returning responses to unauthorized roles.

### D. Database & Migration Integrity
- **Additive Only:** Never rewrite, reorder, or delete applied migrations (`0001`–`0010`+).
- **No Destructive Resets:** Never drop/truncate databases containing user or seeded data.
- **Immutability & Concurrency:** Use `withTransaction(...)`, `FOR UPDATE` row locking in deterministic order, `idempotencyKey` uniqueness, optimistic `version` checks, and PostgreSQL triggers where immutability is required.
- **`pg-mem` vs. PostgreSQL 16+:** Exclude migrations with PL/pgSQL `$$` triggers or PG16-only expression indexes from `pg-mem` `excludeFiles` in unit tests, and verify triggers/concurrency against live PostgreSQL (`*.postgres.test.ts`).

### E. API & Shared-Contract Discipline
- Follow `docs/architecture/api-conventions.md`: `/api/v1/` prefix, `{ success, data, meta }` / `{ success: false, error }` envelopes, Zod validation in `@ops/contracts`.
- Never fabricate API fields or leave inert buttons/endpoints. Report contract gaps explicitly.

### F. Frontend Design System & UI Rules
- Follow `docs/design/ux-master-instructions.md` and `docs/design/component-inventory.md` (`@ops/ui`).
- Exact `@ops/ui` prop conventions: `StatusBadge` uses `children` (not `label`); `FormField` uses `id` and `helperText` (not `htmlFor`/`hint`); `LoadingState` uses `message`; `ErrorState` uses `onAction`; `CardHeader` uses `description`.
- Every operational screen must provide loading, empty, error/retry, validation, and confirmation (for destructive/inventory-changing actions) states.
- Do not redesign `AppShell` or unrelated modules.

---

## 3. Checkpoint Operating Protocol

Every checkpoint task must follow these 10 steps:
1. Inspect current repository state (do not rely on memory).
2. Read this protocol and relevant technical references (`DOCUMENTATION_INDEX.md`).
3. Read `docs/roadmap/phase-status-and-roadmap.md` and latest module docs.
4. Confirm the exact authorized checkpoint (`MXX-A01`..`MXX-G01`).
5. Define bounded scope and acceptance criteria.
6. Execute **only** the authorized checkpoint.
7. Run applicable verification (`build`, `typecheck`, `lint`, `test` with live PostgreSQL when DB/API code changes).
8. Update `phase-status-and-roadmap.md` and module documentation.
9. Report exact observed results and limitations.
10. **Stop and wait for review/authorization** before starting the next phase or module.

---

## 4. Quality & Verification Standards

- Never claim tests passed without running them after the final edit and observing 0 failures.
- Clearly distinguish:
  - `@ops/web` Vitest tests (mocked `fetch`/`useAuth`)
  - `@ops/api` `pg-mem` integration tests
  - `@ops/api` live PostgreSQL 16+ tests (`DATABASE_URL=...`)
  - `@ops/contracts` & `@ops/ui` tests
  - Browser E2E (currently **not configured** — no Playwright/Cypress in repo; never claim browser E2E passed).
- Never weaken security or integrity constraints to make tests pass.

---

## 5. Standard Completion Report Format

Every checkpoint completion report must include:
1. Checkpoint ID & objective
2. Files created/modified
3. Implementation or research completed
4. Security, RBAC, and integrity checks
5. Tests added & exact results (distinguishing mocked vs. live PostgreSQL)
6. Build / typecheck / lint status
7. Known limitations, blockers, or contract gaps
8. Roadmap status updated
9. Acceptance recommendation
10. Exact next checkpoint
