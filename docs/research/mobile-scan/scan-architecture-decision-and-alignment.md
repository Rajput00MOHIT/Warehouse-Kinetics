# Mobile-First Operator Scan UI — Architecture Decision & Implementation Alignment

**Initiative:** Mobile-First Operator Scan UI (`SCAN`)  
**Document Type:** Architecture Review & Amendment to `SCAN-B01 / SCAN-B02`  
**Audit Date:** `2026-11-27`  
**Execution Mode:** Architecture Review & Decision Documentation Only (No Implementation, Routes, Packages, Auth, Schema, or Deployment Changes Made)

---

## 1. Repository Findings (Verified File Paths)

1. **Monorepo Workspaces (`package.json`):**
   - Root `package.json` defines `"workspaces": ["frontend", "backend", "packages/*"]`, building `@ops/contracts`, `@ops/ui`, `@ops/api`, and `@ops/web`.
   - `dev` runs `@ops/api` (`:4000`) and `@ops/web` (`:5173`) via `concurrently`.
2. **Existing Frontend (`frontend/`, `@ops/web`):**
   - `frontend/vite.config.ts`: Runs on port `5173` and proxies `/api` → `http://localhost:4000` (`changeOrigin: true`).
   - `frontend/index.html`: Standard SPA shell with `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`; **no PWA manifest, service worker, or mobile app icons exist**.
   - `frontend/src/app/App.tsx`: Desktop-first router with `RoleLandingRedirect` and 25+ operational routes (`/warehouses` through `/integrations`, plus `/dev/*`).
   - `frontend/src/layouts/AppShell.tsx`: Desktop sidebar shell (`mobileOpen` slide-over drawer for narrow screens) listing all 15 operational modules.
   - `frontend/src/app/ProtectedRoute.tsx` & `AuthContext.tsx`: Cookie/CSRF session hydration via `/api/v1/auth/me` and `/login` redirect.
   - `frontend/src/services/apiClient.ts`: Uses `VITE_API_BASE_URL ?? ''`, `credentials: 'include'`, and in-memory `x-csrf-token` on mutating requests.
3. **Authentication, Cookies & CORS (`backend/src/`):**
   - `backend/src/modules/auth/auth.routes.ts` (lines 23–29, 80–85): Sets host-only `ops_session` cookie (`httpOnly: true`, `sameSite: 'lax'`, `path: '/'`, `secure: config.NODE_ENV === 'production'`, no `domain` attribute) and also returns `bearerToken` in `POST /api/v1/auth/login`.
   - `backend/src/middleware/auth.ts`: Accepts either `ops_session` cookie (+ `x-csrf-token` on mutations) or `Authorization: Bearer <token>`.
   - `backend/src/config/env.ts` & `backend/src/app.ts` (lines 59–63): `CORS_ORIGIN` defaults to single string `'http://localhost:5173'` and passes `origin: config.CORS_ORIGIN, credentials: true` to `@fastify/cors`. Multi-origin comma-separated parsing is **not** yet implemented.
4. **Hosting & Domain Configuration:**
   - **No production domain, Dockerfile, Nginx config, or hosting manifest exists in the repository.** Production domain naming (`scan.<existing-wms-domain>`) is therefore an external deployment parameter.
5. **Prior SCAN Reports & Roadmap:**
   - `docs/research/mobile-scan/scan-a01-domain-research-and-existing-state-audit.md` (`SCAN-A01` complete).
   - `docs/research/mobile-scan/scan-b01-b02-proposal-and-decision-lock.md` (`SCAN-B01/B02` complete with `OQ-SCAN-01`–`06`).
   - `docs/roadmap/phase-status-and-roadmap.md`: `WH-01`–`WH-15` implemented; `SCAN-E01` not started.

---

## 2. Option Comparison

| Criterion | Option A — `/scan` Route in `@ops/web` | Option B — Separate Operator Frontend (`@ops/scan-web`) | Option C — Separate Operator Subdomain (`scan.<domain>`) |
|---|---|---|---|
| **Operator Usability & Isolation** | **Weak:** Shares desktop bundle, `AppShell` mental model, and `/login` redirect flow. | **Strong:** Dedicated mobile-first shell, `/` scan hub, zero desktop clutter. | **Strongest:** Dedicated URL (`scan.<domain>`) + dedicated mobile-first app identity. |
| **Frontend Separation & Maintainability** | Coupled to `@ops/web` router/build. | **Clean:** Separate workspace (`scan-web/`), shares `@ops/contracts` & `@ops/ui`. | Same clean code separation as Option B, plus independent CDN/static deploy. |
| **Auth & Session Compatibility** | Native same-origin. | Native same-origin via Vite `/api` proxy in dev (`:5174`). | Same-origin if `/api` is reverse-proxied on `scan.<domain>`; or same-site `sameSite: 'lax'` with multi-origin `CORS_ORIGIN` if calling `api.<domain>`. |
| **API & RBAC Reuse** | 100% reuse. | 100% reuse of existing `@ops/api` & `@ops/contracts` roles. | 100% reuse of existing `@ops/api` & `@ops/contracts` roles. |
| **Deployment Complexity** | Lowest (single bundle). | Low–Medium (second Vite build, can deploy on same or separate host). | Medium (DNS `scan.<domain>`, TLS cert, static host + `/api` proxy or CORS allowlist). |
| **Hosting & Operational Cost** | $0 incremental. | Negligible (static SPA bundle). | Minimal (DNS subdomain + static hosting; shared `@ops/api` backend). |
| **Future Handheld & PWA Expansion** | Risky (desktop + handheld share manifest/SW). | **Ideal:** Independent `manifest.webmanifest`, SW, Zebra/Honeywell kiosk mode, camera scanner. | **Ideal:** Dedicated origin (`scan.<domain>`) for PWA install scope & MDM/kiosk lockdown. |
| **Desktop WMS Regression Risk** | Medium (`App.tsx`/`AppShell.tsx` edits). | **Near Zero:** `@ops/web` remains 100% untouched. | **Near Zero:** `@ops/web` remains 100% untouched and independently deployed. |

---

## 3. Recommended Architecture

**Recommendation: Adopt Option B (Separate Operator Frontend Workspace `@ops/scan-web`) deployed under Option C (Separate Operator Subdomain `scan.<existing-wms-domain>`).**

Distinguishing the four architectural layers explicitly:
1. **Separate URL (`scan.<existing-wms-domain>` in prod; `http://localhost:5174` in dev):** Operators bookmark/install a dedicated floor URL without ever seeing the desktop admin dashboard URL.
2. **Separate Frontend Application (`scan-web/` → `@ops/scan-web`):** A lightweight React + Vite SPA inside the existing npm monorepo, consuming `@ops/contracts` and `@ops/ui`, with its own `index.html`, `vite.config.ts`, `AuthContext`, `LoginPage`, and mobile-first `ScanShell`.
3. **Separate Deployment (Static SPA Bundle):** `@ops/scan-web` builds to its own `dist/` artifact and can be deployed independently to `scan.<existing-wms-domain>` (with `/api` reverse-proxied to `@ops/api`, or pointing `VITE_API_BASE_URL` to `api.<existing-wms-domain>`).
4. **Single Shared Backend (`@ops/api` — NO separate backend):** All authentication, RBAC, warehouse scoping, and `WH-04`/`WH-05`/`WH-09`/`WH-10` business logic remain in the existing Fastify + PostgreSQL backend (`backend/`).

---

## 4. Proposed Application & Frontend Boundaries

- **Monorepo Layout:**
  - `frontend/` (`@ops/web`): Desktop WMS management & operations app — **completely untouched**.
  - `scan-web/` (`@ops/scan-web`, added to root `package.json` `workspaces`): Dedicated mobile-first operator scan SPA.
  - `packages/contracts/` (`@ops/contracts`): Single source of truth for Zod schemas and role constants (`WH04_RECEIVE_ROLES`, `WH05_EXECUTE_ROLES`, `WH09_EXECUTE_ROLES`, `WH10_EXECUTE_ROLES`, `WH04_BLIND_ROLES`).
  - `packages/ui/` (`@ops/ui`): Shared design tokens and base primitives.
  - `backend/` (`@ops/api`): Single source of truth for auth, RBAC, and all `WH-01`–`WH-15` APIs.
- **API Client Reuse:** `@ops/scan-web` uses a lightweight copy/adapter of `apiClient.ts` (`VITE_API_BASE_URL`, `credentials: 'include'`, `x-csrf-token`) and thin typed client calls for `WH-01` (location lookup), `WH-03` (`lookupBarcode`), `WH-04` (receiving), `WH-05` (putaway), `WH-09` (picking), and `WH-10` (packing).

---

## 5. URL & Routing Strategy

- **Production URL:** `https://scan.<existing-wms-domain>` (exact base domain to be supplied at deployment, as none is configured in the repo).
- **Local Development URL:** `http://localhost:5174` (proxying `/api` → `http://localhost:4000`, matching `frontend/vite.config.ts` on `5173`).
- **In-App Routes (`@ops/scan-web`):**
  - `/login` — Mobile-first operator sign-in
  - `/` — Operator Scan Hub (role-filtered cards for Receiving, Putaway, Picking, Packing)
  - `/receiving` & `/receiving/:receiptId` — `WH-04` scan receiving
  - `/putaway` & `/putaway/:taskId` — `WH-05` scan putaway
  - `/picking` & `/picking/:taskId` — `WH-09` scan picking
  - `/packing` & `/packing/:taskId` — `WH-10` scan packing

---

## 6. Authentication & Session Integration

- **100% Reuse of `Module 00` Auth:** `@ops/scan-web` authenticates via `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, and `POST /api/v1/auth/logout`.
- **Cookie + CSRF Compatibility:**
  - **Recommended Deployment (Same-Origin `/api` Proxy on `scan.<domain>`):** `ops_session` (`httpOnly`, `sameSite: 'lax'`, host-only) is strictly first-party on `scan.<domain>`, requiring **zero** backend cookie or CORS changes and isolating operator sessions from desktop admin sessions.
  - **Alternative Deployment (Cross-Origin `scan.<domain>` → `api.<domain>`):** Since both share the same eTLD+1 site, `sameSite: 'lax'` still sends `ops_session`, **provided** `CORS_ORIGIN` in `backend/src/app.ts` is updated to allow both origins (comma-separated) with `credentials: true`.
- **Role Gate at Login / Hub:** Authenticated users lacking any of `WH04_RECEIVE_ROLES`, `WH05_EXECUTE_ROLES`, `WH09_EXECUTE_ROLES`, or `WH10_EXECUTE_ROLES` (e.g., `viewer`, `finance_manager`) see an explicit "No operator scan workflows assigned to your role" screen.

---

## 7. API & RBAC Integration

- Zero changes to `WH-01`–`WH-15` backend routes, services, or database schemas.
- All 4 approved Phase 1 workflows (`WH-04`, `WH-05`, `WH-09`, `WH-10`) call existing `/api/v1/*` endpoints.
- **Amendment to `SCAN-B01 / SCAN-B02` (`OQ-SCAN-03`):** `OQ-SCAN-03` is amended from *"dedicated `/scan` route inside `@ops/web`"* to *"dedicated `@ops/scan-web` application at `/` (`scan.<domain>` in prod, `:5174` in dev)"*. All other locked decisions (`OQ-SCAN-01`, `02`, `04`, `05`, `06`) remain **fully compatible and unchanged**.

---

## 8. Deployment Implications

- **Same-Origin Proxy Pattern (Recommended):** Serve `@ops/scan-web` static assets on `scan.<domain>` and route `scan.<domain>/api/*` → `@ops/api`. No backend CORS change needed.
- **Cross-Origin API Pattern (Optional):** If `scan.<domain>` calls `api.<domain>` directly, `backend/src/config/env.ts` / `app.ts` must parse comma-separated `CORS_ORIGIN` values.

---

## 9. Migration or Setup Requirements

1. **Database Migrations:** **None (`0` migrations).**
2. **Monorepo Setup (at `SCAN-E01` start):** Add `scan-web/` directory and register `"scan-web"` in root `package.json` `"workspaces"` + dev/build/typecheck scripts.
3. **Optional Backend Config:** Only if cross-origin API deployment is chosen instead of `/api` reverse proxy, support multi-origin `CORS_ORIGIN` in `backend/src/app.ts`.

---

## 10. Acceptance Criteria for the Architecture

1. Operators access the scanning app via a dedicated URL (`:5174` in dev / `scan.<domain>` in prod) with `/` as the mobile scan hub.
2. `@ops/web` (`frontend/`) routes, sidebar, and desktop behavior remain 100% unchanged.
3. Existing `@ops/api` auth (`ops_session` + CSRF), RBAC, warehouse scope, and `WH-04`/`WH-05`/`WH-09`/`WH-10` endpoints are reused without duplication.
4. `SCAN-B01/B02` locked decisions (`OQ-SCAN-01`, `02`, `04`, `05`, `06`) work seamlessly without backend business-logic edits.

---

## 11. Risks, Dependencies & Unresolved Product Owner Decisions

- **Risk 1 (CORS in Multi-Origin Hosting):** Mitigated by `/api` reverse proxy on `scan.<domain>` or comma-separated `CORS_ORIGIN`.
- **Risk 2 (Shared UI/Client Duplication):** Mitigated by importing `@ops/contracts` and `@ops/ui` directly from workspace packages.
- **Unknown (External Production Domain):** No production domain is defined in the repo; `scan.<existing-wms-domain>` is a deployment-time configuration.
- **Unresolved PO Approval Required:** Explicit Product Owner approval of **Option B + Option C (`@ops/scan-web` at `scan.<domain>` / `:5174`)** as an amendment to `OQ-SCAN-03`, plus confirmation of whether `CORS_ORIGIN` multi-origin support should be included or deferred to deployment proxy.

---

## 12. Recommended Implementation Sequence for `SCAN-E01`

1. **Step 1 — Workspace Scaffold:** Create `scan-web/` (`@ops/scan-web`) with `package.json`, `tsconfig.json`, `vite.config.ts` (`port: 5174`, `/api` proxy), `index.html`, and root `package.json` workspace registration.
2. **Step 2 — Auth & Mobile Shell:** Implement `apiClient.ts`, `AuthContext.tsx`, `LoginPage.tsx`, `ProtectedRoute.tsx`, and mobile-first `ScanShell.tsx` + `ScanHubPage.tsx` (`/`).
3. **Step 3 — Shared Scan Primitives:** Implement `scanParsers.ts` (`LOC:` QR parser + `WH-03` barcode lookup) and `ScanInputBar.tsx` (keyboard-wedge `Enter` submit + auto-focus).
4. **Step 4 — 4 Guided Workflows:** Implement Receiving (`WH-04`), Putaway (`WH-05`), Picking (`WH-09`), and Packing (`WH-10`) mobile scan flows with `idempotencyKey`.
5. **Step 5 — Verification:** Run `@ops/scan-web` Vitest (`jsdom`), `typecheck`, `vite build`, `eslint .`, and verify `@ops/web` tests remain 100% passing.
