# WMS RBAC, Security & Integration Audit

**Audit Date:** 2026-12-02

---

## 1. RBAC & Isolation Audit

- **Canonical Roles (`RoleSchema`):** 10 roles (`warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer`, `client_user`).
- **Server-Side Enforcement:**
  - `requireRole(...)` + `assertWarehouseScope(...)` enforced across all 36 backend modules.
  - `client_user` strictly isolated via `user_client_scopes` in `portal.service.ts` (`403` on cross-client access) and excluded from internal operational role arrays.
  - Non-self approval enforced at both DB (`CHECK`) and service layers for `WH-04` discrepancies, `WH-06` adjustments/cycle counts, `WH-08` shelf-life overrides, `WH-12` returns, `WMS-DAMAGE01` dispositions, and `Task #47` dual-blind counts (`counter_two_id <> counter_one_id`).
- **Known RBAC / Security Gaps:**
  1. `RBAC_MATRIX.md` preserves broader read roles (`WH03_READ_ROLES`, `WH05_READ_ROLES`, `WH06_READ_ROLES`, `WH07_READ_ROLES`) pending PO tightening sign-off (`P2`).
  2. External IDP integration required before production (`EXTERNAL DEPENDENCY`).

---

## 2. Internal & External Integration Audit

| Integration | Status | Evidence |
|---|---|---|
| `WMS-WORK01` Phase 1 & 2 (13 work categories) | **Implemented and verified** | `work.postgres.test.ts`, `work-phase2.postgres.test.ts` |
| `WH-15` Outbound Webhooks & DLQ | **Implemented (stubbed HTTP in tests)** | `wh15.postgres.test.ts` (uses stubbed `fetch`) |
| `WMS-CARRIER01` / `WMS-REVERSE01` (`shiprocket.adapter.ts`) | **Implemented (`sandbox_fixture`)** | Live credentials unavailable (`EXTERNAL DEPENDENCY`) |
| `WMS-LABEL01` ZPL/PDF Printing | **Implemented (preview/ZPL payload)** | Physical thermal printer spooling external (`EXTERNAL DEPENDENCY`) |
| `EDI` (X12 850/856/940/945) & ERP/Shopify | **Deferred** | Generic `WH-15` webhook connectors exist; vertical EDI adapters deferred |
| `WH-13` Payment Gateway / AR / Statutory GST | **Deferred (PO excluded)** | Client Portal Closure excluded AR/payment & statutory tax |
