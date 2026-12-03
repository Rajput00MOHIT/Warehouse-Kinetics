# WMS Complete Development & Stabilization Roadmap

**Audit Date:** 2026-12-02  
**Source:** [WMS_MASTER_GAP_REGISTER.md](file:///Users/webkorps/Desktop/new%20product/docs/audit/WMS_MASTER_GAP_REGISTER.md)

---

## Phase A — Remaining Feature Development (Backlog 10 & R09)

| Task ID | Scope | Affected Modules & Platforms | Dependencies | Complexity |
|---|---|---|---|---|
| **B10-B01..E01 (Task #49)** | **Advanced Picking Extensions (`R06` / `DM-09`):** `pick_strategy_rules`, `pick_task_zone_segments`, sequential/parallel zone pick-and-pass + `WH-10` multi-zone gate, dynamic `WMS-ROUTE01` resequencing, `@ops/scan-web` batch/cluster/zone/short-pick execution, and productivity telemetry | `WH-09`, `WMS-WAVE01`, `WMS-ROUTE01`, `WH-10`, `@ops/contracts`, `@ops/web`, `@ops/scan-web` | `B10-A01` PO approval | High |
| **DEV-R09** | **Supplier Returns & Financial Debit (`R09`):** Vendor return authorization, debit-note generation, and `WH-04`/`WH-13`/`WMS-DAMAGE01` reconciliation | `WH-04`, `WH-13`, `WMS-DAMAGE01`, `@ops/contracts`, `@ops/web` | PO scope lock | Medium |
| **DEV-SCAN-DISP** | **Mobile Dispatch Loading (`GAP-11`):** Port `WH-11` LPN load-verification scan workflow to `@ops/scan-web` | `WH-11`, `@ops/scan-web` | `WH-11` | Low-Medium |

---

## Phase B — Hardening, UX Polish & Verification Closure

| Task ID | Scope | Affected Modules & Platforms | Dependencies | Complexity |
|---|---|---|---|---|
| **HARDEN-01** | **RBAC Read-Role Tightening (`GAP-09`):** Apply PO-approved tightening to `WH03`/`WH05`/`WH06`/`WH07` read roles | `packages/contracts/src/common/roles.ts`, `backend/test/rbac.postgres.test.ts` | PO sign-off | Low |
| **HARDEN-02** | **Searchable Pickers (`GAP-10`):** Replace raw UUID inputs in `OrdersWorkspacePage`, `Materialize Pick Task`, and `CrossDockWorkspacePage` | `@ops/web` | None | Low |
| **QA-POST-0038** | **Clean QA Reset, `wh02.postgres.test.ts` & Extended E2E (`GAP-06`, `GAP-07`):** Reset `warehouse_ops_qa`, verify `0001`–`0042+` ledger `1:1` integrity, add `wh02.postgres.test.ts` | `backend/`, `warehouse_ops_qa` | Phase A completion | Medium |
| **QA-E2E-WEB** | **Playwright Browser E2E (`GAP-08`):** Provision Playwright runner covering login, core inbound-to-dispatch, portal, and `@ops/scan-web` flows | `@ops/web`, `@ops/scan-web` | Phase A completion | Medium |

---

## Phase C — External Infrastructure & Enterprise Deferred

- **EXT-01:** Production External IDP (OIDC/SAML) (`GAP-13`)
- **EXT-02:** Live Carrier API Credentials (`Shiprocket` / FedEx / UPS) (`GAP-12`)
- **DEFER-01:** Thermal ZPL printer spooling, offline IndexedDB mobile sync (`DM16-03`), native apps, MHE Light/Voice (`DM09-06`), `WH-14` COGS/SLA/Scheduled BI, and X12 EDI (`GAP-14`, `GAP-15`).
