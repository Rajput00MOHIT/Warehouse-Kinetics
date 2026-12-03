# WH12-D01 — Migration `0016`, Shared Zod Contracts & Core WH-12 Backend API Completion Report

**Module:** WH-12 — Returns & Reverse Logistics (RMA)  
**Checkpoint:** `WH12-D01`  
**Status:** Complete  
**Date:** 2026-11-27  
**Authoritative References:**
- [wh12-b02-product-owner-decision-lock.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-12/wh12-b02-product-owner-decision-lock.md) (`OQ-WH12-01`–`10` Option A)
- [wh12-c01-schema-and-migration-design.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-12/wh12-c01-schema-and-migration-design.md)
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)

---

## 1. Summary of Implemented Artifacts

### 1.1 Database Migration
- [0016_wh12_returns_rma.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0016_wh12_returns_rma.sql):
  - Additive `chk_inv_ledger_type` on `inventory_ledger_entries` preserving all 14 `0013` movement types plus `return_receipt`, `return_rtv_out`, and `return_scrap_out`.
  - Created `rma_requests`, `rma_lines`, `return_receipts`, `return_inspections`, and `return_exceptions` with composite tenant/product/location foreign keys, non-self approval (`chk_return_insp_non_self`, `chk_return_insp_high_risk_approval`), non-self exception resolution (`chk_return_exc_non_self`), and idempotency unique indexes.
  - Added 3 immutability triggers: `trg_rma_requests_terminal_immutable`, `trg_return_receipts_immutable`, and `trg_return_inspections_terminal_immutable`.
  - Applied and replayed idempotently against live PostgreSQL (`warehouse_ops`).
  - Added `'0016_wh12_returns_rma.sql'` to `excludeFiles` in legacy `pg-mem` test harnesses (`wh01.test.ts`, `wh02.test.ts`, `wh03.test.ts`, `wh03.import.test.ts`, `auth.test.ts`, `wh04.test.ts`, `wh05.test.ts`).

### 1.2 Shared Contracts (`@ops/contracts`)
- [inventory.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh06/inventory.contract.ts): Added `'return_receipt'`, `'return_rtv_out'`, and `'return_scrap_out'` to `InventoryMovementTypeSchema`.
- [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts): Added `WH12_EXECUTE_ROLES`, `WH12_MANAGE_ROLES`, `WH12_READ_ROLES`, and `WH12_NAV_ROLES` reusing `receiving_operator` (no new `returns_operator` role).
- [returns.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh12/returns.contract.ts) & [index.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts): Added Zod schemas and TypeScript types for RMAs, lines, receipts, 4-grade inspections, 6-action dispositions, exceptions, and API request/response payloads.
- [returns.contract.test.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/test/returns.contract.test.ts): Added 5 contract unit tests.

### 1.3 Backend Module (`@ops/api`)
- [wh12.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh12/wh12.repository.ts), [wh12.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh12/wh12.service.ts), [wh12.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh12/wh12.routes.ts), registered in [app.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts):
  - `GET /api/v1/returns/rmas`, `GET /api/v1/returns/rmas/:rmaId`, `POST /api/v1/returns/rmas`, `POST /api/v1/returns/rmas/:rmaId/cancel`
  - `POST /api/v1/returns/rmas/:rmaId/receive` (idempotent physical receipt into WH-06 `quarantined` via `Wh06Repository`, unknown-SKU hold guard, over-return `exception_hold` without polluting `inventory_balances`)
  - `POST /api/v1/returns/rmas/:rmaId/inspect` (4-grade inspection with expired `grade_a_sellable` rejection)
  - `POST /api/v1/returns/inspections/:inspectionId/disposition` (6 disposition paths with non-self approval for `restock_available`/`rtv`/`scrap`, WH-06 state transfers & deductions, and automatic closure to `dispositioned`)
  - `GET /api/v1/returns/exceptions`, `POST /api/v1/returns/rmas/:rmaId/report-exception`, `POST /api/v1/returns/exceptions/:exceptionId/resolve` (non-self resolution including `map_sku` & `accept_overage`), `GET /api/v1/returns/operators`
- [wh12.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh12.postgres.test.ts): Live PostgreSQL HTTP, RBAC, warehouse isolation, idempotency, unknown-SKU/over-return `exception_hold`, non-self approval/resolution, and immutability-trigger integration tests.

---

## 2. Verification Results

- `@ops/contracts`: `npm run build --workspace=@ops/contracts`, `npm run typecheck --workspace=@ops/contracts`, and `npm test --workspace=@ops/contracts` passed (`8/8` test files, `35/35` tests).
- Database migration: `npm run migrate --workspace=@ops/api` applied `0016_wh12_returns_rma.sql` and replayed idempotently (`applied: []`).
- `@ops/api`: `npm run typecheck --workspace=@ops/api`, `npm run build --workspace=@ops/api`, and `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/warehouse_ops npm test --workspace=@ops/api` passed (`26/26` test files, `80/80` tests).
- Workspace lint: `npm run lint` passed with zero errors.

---

## 3. Scope & Boundary Confirmation

- No frontend UI changes (`@ops/web` untouched).
- No `returns_operator` role added; `receiving_operator` reused per `OQ-WH12-09`.
- WH-06 (`Wh06Repository`) remained sole authority for `inventory_balances` and `inventory_ledger_entries`.
- No `WH-08`–`WH-11` historical records were mutated.
- **Next Checkpoint:** `WH12-E01` — WH-12 Frontend Returns & RMA Workspace.
