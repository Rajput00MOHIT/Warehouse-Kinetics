# Mobile-First Operator Scan UI — `SCAN-F01` Live Integration, Workflow Acceptance & Mobile-Reuse Boundary Review

**Initiative:** Mobile-First Operator Scan UI (`SCAN`)  
**Checkpoint:** `SCAN-F01` — Live Integration & Workflow Acceptance for `@ops/scan-web`  
**Audit Date:** `2026-11-27`  
**Verdict:** `SCAN-F01 COMPLETE WITH DOCUMENTED LIMITATIONS`

---

## 1. Live Server & Environment Verification

All three development servers were verified running concurrently during `SCAN-F01`:
- **`@ops/api` (Backend):** `http://localhost:4000` (backed by live `PostgreSQL 19.0`, `19` migrations applied)
- **`@ops/web` (Desktop WMS):** `http://localhost:5173`
- **`@ops/scan-web` (Operator Scan App):** `http://localhost:5174` (Vite `7.3.8`, same-origin `/api` proxy → `http://localhost:4000`)

---

## 2. Live Integration & Workflow Verification Results

### 2.1 Live API Integration via `:5174/api` Same-Origin Proxy
Executed live HTTP requests against `http://localhost:5174` using seeded `@ops.local` accounts (`receiver@ops.local`, `picker@ops.local`):
- **App Shell Serve:** `GET http://localhost:5174/` returned HTML containing `OpsPlatform Scan` (`200`).
- **Module 00 Auth, `ops_session` & CSRF (`x-csrf-token`):**
  - `POST /api/v1/auth/login` (`receiver@ops.local`) → `200`, issued `HttpOnly` `ops_session` cookie + `csrfToken`.
  - `GET /api/v1/auth/me` with `Cookie: ops_session=...` → `200`, returned `roles: ['receiving_operator']`.
  - `POST /api/v1/auth/logout` without `x-csrf-token` → `403` (CSRF enforced); with `x-csrf-token` → `200`.
- **RBAC Enforcement:**
  - `receiving_operator` attempting `POST /api/v1/picking/tasks/.../claim` (`WH-09`) → `403`.
- **Workflow & Lookup APIs via `:5174/api` Proxy:**
  - `WH-04` (`GET /api/v1/receipts?status=in_progress`) → `200`.
  - `WH-05` (`GET /api/v1/putaway/tasks`) → `200`.
  - `WH-01` (`GET /api/v1/warehouses` & `GET /api/v1/warehouses/:id/locations`) → `200`.
  - `WH-03` (`GET /api/v1/products/lookup/barcode?barcode=NONEXISTENT-999`) → `200` (`resolution: 'not_found'`).
  - `WH-09` (`GET /api/v1/picking/tasks`) as `picking_operator` → `200`.
  - `WH-10` (`GET /api/v1/packing/tasks`) as `picking_operator` → `200`.

### 2.2 Automated Unit / Component & Build Checks (Verified After Final Edit)
- **Scan Frontend Tests (`@ops/scan-web`, `jsdom`, mocked `fetch`):** `npm test --workspace=@ops/scan-web -- --no-file-parallelism` → **Passed** (`1` file, `5/5` tests: `LOC:` QR parsing, role-filtered `ScanHubPage`, `viewer`/`finance_manager` denial, `Enter`-triggered `ScanInputBar`, and `WH-03` barcode lookup before `WH-10` `pack-item`).
- **Desktop Regression Tests (`@ops/web`, `jsdom`, mocked `fetch`):** `npm test --workspace=@ops/web -- --no-file-parallelism` → **Passed** (`18` files, `62/62` tests).
- **TypeScript Typecheck:** `npm run typecheck --workspace=@ops/scan-web` → **Passed** (`exit 0`).
- **Production Build:** `npm run build --workspace=@ops/scan-web` → **Passed** (`dist/index.html`, `dist/assets/*.css`, `dist/assets/*.js`).
- **Lint:** `npm run lint` → **Passed** (`exit 0`).

### 2.3 Browser E2E Check (Blocked by Environment)
- **Chrome DevTools MCP (`http://localhost:5174/login` at `390x844`):** **Blocked / Not Run** — Chrome DevTools failed to connect because `/Users/webkorps/Library/Application Support/Google/Chrome/DevToolsActivePort` does not exist.

---

## 3. Mobile-Reuse Boundary Review (`frontend/`, `scan-web/`, `backend/`, `packages/`, Future `mobile/`)

1. **Reusable Contracts (`@ops/contracts`):**
   - `packages/contracts/` contains pure Zod schemas and canonical role arrays (`WH04_RECEIVE_ROLES`, `WH05_EXECUTE_ROLES`, `WH09_EXECUTE_ROLES`, `WH10_EXECUTE_ROLES`, `WH04_BLIND_ROLES`) with zero DOM/React coupling. TypeScript-based native clients can reuse them directly; non-TS native clients (Swift/Kotlin/Flutter) can mirror the JSON contracts.
2. **Authentication & Session Differences (Web vs. Native Mobile):**
   - `scan-web/src/services/apiClient.ts` uses browser `ops_session` cookies (`credentials: 'include'`) + `x-csrf-token`.
   - Future native Android/iOS clients should use **`Authorization: Bearer <bearerToken>`** (already returned by `POST /api/v1/auth/login` in `backend/src/modules/auth/auth.routes.ts:35` and accepted by `backend/src/middleware/auth.ts` without CSRF) stored in OS secure storage (Keychain/Keystore).
3. **Workflow Logic Currently Embedded in UI Components:**
   - Step transitions (`claim -> start -> scan location -> scan SKU -> confirm`), `LOC:` + `WH-01` validation orchestration, and `WH-03` barcode matching currently live inside React page components (`ScanReceivingPage`, `ScanPutawayPage`, `ScanPickingPage`, `ScanPackingPage`).
   - `scan-web/src/utils/scanParsers.ts` (`parseLocationScan`, `createIdempotencyKey`) is already pure TypeScript.
4. **Shared Packages & Future Extraction Recommendation:**
   - `@ops/ui` is React DOM + CSS tokens and is **not** reusable in native mobile UI.
   - Do **not** extract speculative packages now; when a future `mobile/` initiative is authorized (if TypeScript-based), extract `parseLocationScan`, `createIdempotencyKey`, and a transport-agnostic `scanApi` (accepting a token/fetch adapter) into a small `@ops/scan-core` package.

---

## 4. Defects Fixed & Remaining Limitations

- **Defects Fixed:** None required during `SCAN-F01` live proxy verification (`SCAN-E01` endpoints, auth, CSRF, and role boundaries functioned as designed).
- **Remaining Limitations:**
  1. Live Chrome DevTools browser E2E on `http://localhost:5174` could not run (`DevToolsActivePort` missing).
  2. `@ops/scan-web` Vitest tests (`5/5`) use mocked `fetch` under `jsdom` rather than live DOM-to-backend execution.
  3. Live mutation tests for `WH-04` line recording, `WH-05` placement, `WH-09` confirm-pick, and `WH-10` pack-item were not executed against seeded DB rows in the `:5174` proxy script (read/auth/role-denial endpoints were verified live).
