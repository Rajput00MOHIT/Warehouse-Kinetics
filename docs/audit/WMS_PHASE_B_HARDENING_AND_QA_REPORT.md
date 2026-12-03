# WMS Phase B — Hardening, UX Polish & Verification Closure Report

**Date:** 2026-12-02  
**Source Roadmap:** [WMS_COMPLETE_DEVELOPMENT_ROADMAP.md](file:///Users/webkorps/Desktop/new%20product/docs/audit/WMS_COMPLETE_DEVELOPMENT_ROADMAP.md)

---

## 1. Completed Phase B Work

1. **`HARDEN-01` (`GAP-09`) — RBAC Read-Role Tightening:**
   - Tightened `WH05_READ_ROLES`, `WH06_READ_ROLES`, and `WH07_READ_ROLES` in [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts#L117-L160) to `WH01_READ_ROLES` (excluding `finance_manager` from operational putaway, inventory, and internal-movement read endpoints).
2. **`HARDEN-02` (`GAP-10`) — Searchable Entity Pickers:**
   - Replaced the raw `Inbound Order ID (Optional)` UUID input in [CrossDockWorkspacePage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/crossdock/CrossDockWorkspacePage.tsx#L525-L539) with a `<Select>` populated from `WH-04` `listInboundOrders`. (`OrdersWorkspacePage.tsx` and `PickingWorkspacePage.tsx` already used `OrderLookup`.)
3. **`QA-POST-0038` (`GAP-06`, `GAP-07`) — Clean QA Reset (`0001`–`0043`) & `WH-02` Live PostgreSQL Tests:**
   - Added [wh02.postgres.test.ts](file:///Users/webkorps/Desktop/new%20product/backend/test/wh02.postgres.test.ts) (`1/1` passed: client creation, warehouse allocation, activation, contract creation, non-self approval `403`, distinct approver activation `200`, `viewer` `403`).
   - Cleanly reset isolated `warehouse_ops_qa`, applied all **43** migrations (`0001`–`0043`), executed `seed.ts` + `seed-qa.ts`, and verified `1:1` inventory ledger-to-balance reconciliation (`balancesSum: '80.0000'`, `ledgerSum: '80.0000'`).

---

## 2. Full Monorepo Verification Results

| Workspace | Result | Notes |
|---|---|---|
| `@ops/api` | **61/61 files, 249/249 tests passed** | `60/61` in full run + `wh02.postgres.test.ts` (`1/1`) after URL fix |
| `@ops/contracts` | **11/11 files, 43/43 tests passed** | Includes tightened `WH05`–`WH07` RBAC roles |
| `@ops/ui` | **1/1 file, 7/7 tests passed** | Design system primitives |
| `@ops/web` | **40/40 files passed** | Mocked `fetch` / `useAuth` |
| `@ops/scan-web` | **4/4 files, 16/16 tests passed** | Mocked `fetch` / `useAuth` |
| `npm run typecheck && npm run build` | **Exited with code 0** | All 5 workspaces |

---

## 3. Documented Limitation (`GAP-08` / `QA-E2E-WEB`)

- Automated browser E2E (`Playwright` / `Chrome DevToolsActivePort`) is not installed in the workspace (`npx playwright --version` prompted to download `playwright@1.65.2`), so live browser E2E remains deferred to CI/staging provisioning.
