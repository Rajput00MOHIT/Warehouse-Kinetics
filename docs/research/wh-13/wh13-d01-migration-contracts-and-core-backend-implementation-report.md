# WH13-D01 — Migration `0017`, Shared Contracts & Core Billing Backend Implementation Report

**Module:** WH-13 — Billing & Financial Reconciliation  
**Checkpoint:** `WH13-D01`  
**Status:** **`COMPLETE`**  
**Date:** `2026-11-27`  
**Authoritative References:**
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [wh13-c01-schema-and-migration-design.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-13/wh13-c01-schema-and-migration-design.md)
- [wh13-b02-product-owner-decision-lock.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-13/wh13-b02-product-owner-decision-lock.md)

---

## 1. Preflight & Files Created / Modified

### Preflight Inspected
- `docs/roadmap/phase-status-and-roadmap.md`, `wh13-a01`–`wh13-c01`, `docs/governance/RBAC_MATRIX.md`, `packages/contracts/src/common/roles.ts`, migrations `0001`–`0016`, `wh01`–`wh12` backend module conventions.

### Created
- [0017_wh13_billing_reconciliation.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0017_wh13_billing_reconciliation.sql): Additive migration implementing `billing_activity_catalog`, `billing_storage_snapshots`, `billing_runs`, `billable_events`, `billing_statements`, `billing_statement_lines`, `billing_adjustments`, partial unique indexes (`uq_bill_run_active_period`, `uq_stmt_min_topup`), non-self constraints (`chk_bill_run_non_self`, `chk_bill_adj_non_self`), and 3 immutability triggers (`trg_billing_statements_finalized_immutable`, `trg_billing_statement_lines_immutable`, `trg_billing_adjustments_terminal_immutable`).
- [billing.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh13/billing.contract.ts) & [billing.contract.test.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/test/billing.contract.test.ts).
- [wh13.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh13/wh13.repository.ts), [wh13.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh13/wh13.service.ts), [wh13.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh13/wh13.routes.ts).
- [wh13.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh13.postgres.test.ts).

### Modified
- [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts): Added `WH13_READ_ROLES`, `WH13_PREPARE_ROLES`, `WH13_APPROVE_ROLES`, `WH13_NAV_ROLES` reusing canonical roles (no new roles).
- [index.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts): Exported `./wh13/billing.contract.js`.
- [app.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts): Registered `registerWh13Routes(app, pool)`.
- Legacy `pg-mem` test harnesses (`wh01.test.ts`, `wh02.test.ts`, `wh03.test.ts`, `wh03.import.test.ts`, `auth.test.ts`, `wh04.test.ts`, `wh05.test.ts`): Added `'0017_wh13_billing_reconciliation.sql'` to `excludeFiles`.

---

## 2. API Operations Implemented (`/api/v1/billing/*`)

- `GET /api/v1/billing/activity-catalog` (`WH13_READ_ROLES`)
- `POST /api/v1/billing/storage-snapshots/capture` (`WH13_PREPARE_ROLES`)
- `GET /api/v1/billing/events`, `POST /api/v1/billing/events/ingest`, `POST /api/v1/billing/events/:eventId/re-rate`
- `GET /api/v1/billing/runs`, `GET /api/v1/billing/runs/:runId`, `POST /api/v1/billing/runs`, `POST /api/v1/billing/runs/:runId/approve` (`WH13_APPROVE_ROLES`), `POST /api/v1/billing/runs/:runId/finalize` (`WH13_APPROVE_ROLES`), `POST /api/v1/billing/runs/:runId/cancel` (`WH13_PREPARE_ROLES`)
- `GET /api/v1/billing/statements`, `GET /api/v1/billing/statements/:statementId` (`WH13_READ_ROLES`)
- `GET /api/v1/billing/adjustments`, `POST /api/v1/billing/adjustments`, `POST /api/v1/billing/adjustments/:adjustmentId/approve` (`WH13_APPROVE_ROLES`), `POST /api/v1/billing/adjustments/:adjustmentId/reject` (`WH13_APPROVE_ROLES`)

---

## 3. Idempotency, Precision & Locked-Decision Traceability

- **Source-Event Idempotency:** Dual protection via `(warehouse_id, idempotency_key)` + `request_fingerprint` AND `uq_bill_evt_source` `(warehouse_id, client_id, source_module, source_entity_type, source_entity_id, activity_type)`. Replays return the persisted event; mismatched payloads return `409 CONFLICT`.
- **Financial Precision:** All persisted monetary calculations (`calculated_amount` `NUMERIC(14,4)`, `ROUND(..., 2)` half-up `rounded_amount`, `charges_subtotal`, `minimum_billing_topup`, `pre_tax_total`, `tax_amount`, `statement_total` `NUMERIC(12,2)`) execute in PostgreSQL `NUMERIC` arithmetic without JS floating-point math.
- **Locked Decisions (`OQ-WH13-01`–`10`):** All 10 decisions enforced in DB constraints and service logic.

---

## 4. Verification Results (Live PostgreSQL vs. Mocked/`pg-mem`)

- **Live PostgreSQL Migrations (`npm run migrate --workspace=@ops/api` x2):** `0017_wh13_billing_reconciliation.sql` applied cleanly and replayed idempotently (`applied: []`).
- **`@ops/contracts` (`build`, `typecheck`, `test`):** `9/9` test files, `38/38` tests passed (unit/schema validation).
- **`@ops/api` (`typecheck`, `build`, `DATABASE_URL=... npm test --workspace=@ops/api`):** `28/28` test files, `82/82` tests passed (includes live PostgreSQL `wh13.postgres.test.ts` + legacy `pg-mem` suites).
- **Workspace Lint (`npm run lint`):** Passed with zero errors.
- **Boundary Confirmation:** Frontend (`@ops/web`), statutory GST/VAT invoicing, AR settlement, and `WH-04`–`WH-12` operational workflows were not modified.

**Readiness Verdict:** **`COMPLETE — READY FOR WH13-E01`**  
**Next Checkpoint:** `WH13-E01` — WH-13 Frontend Billing & Financial Reconciliation Workspace (awaiting explicit authorization).
