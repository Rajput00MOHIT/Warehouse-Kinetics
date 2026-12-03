# WMS Web Application Functional Audit (`@ops/web`)

**Audit Date:** 2026-12-02  
**Scope:** 51 Routes (`frontend/src/app/App.tsx`), 664 `<Button>` elements, 142 forms, 169 drawers/modals

---

## 1. Route & Feature Coverage

- **Total Routes:** 51 (`48` operational/admin routes + `/login` + `/dev/design-system`, `/dev/health`, `/dev`).
- **Automated Vitest Coverage:** **39/39 test files (110/110 tests passed)** using mocked `fetch` and `AuthContext`.
- **UI-to-Backend Connectivity:** Zero dead/mock-only operational pages found; every operational route calls live `/api/v1/*` endpoints via `apiClient.ts` and validates against `@ops/contracts`.

## 2. Interactive Element & UX Findings

| Area | Finding | Classification |
|---|---|---|
| **Browser E2E Verification** | No Playwright/Cypress runner configured; live Chrome DevTools E2E blocked on `DevToolsActivePort` | `VERIFICATION REQUIRED` |
| **Raw UUID Inputs (`WH-08`, `WH-09`, `CrossDock`)** | `OrdersWorkspacePage` create-order drawer, `Materialize Pick Task`, and `CrossDockWorkspacePage` filters accept raw UUIDs instead of searchable entity pickers | `P3 — Low` |
| **`CarrierBookingPanel.tsx`** | Live UI works against `/api/v1/carrier/*`, but carrier booking/tracking defaults to `sandbox_fixture` without live carrier credentials | `EXTERNAL DEPENDENCY` |
| **`ReportsWorkspacePage.tsx`** | `KPI-ORD-03` (SLA %) and `KPI-INV-05` (Valuation/COGS) are deferred (`WH-14`) | `DEFERRED` |
| **Missing Screens (`R06` / `R09`)** | No UI yet for Backlog 10 (`B10-A01` proposal: zone picking / strategy rules) or `R09` (supplier returns & financial debit notes) | `P2 — Medium` |
