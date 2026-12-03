# WH15-F01 — Live Integration & Workflow Acceptance Report

**Module:** WH-15 — External Integrations & Automation  
**Checkpoint:** `WH15-F01` — Live Integration & Workflow Acceptance  
**Status:** `WH15-F01 COMPLETE WITH LIMITATIONS — ACCEPTANCE EVIDENCE DOCUMENTED`  
**Next Checkpoint:** `WH15-G01` — Formal Module Closure *(not started; awaiting explicit Product Owner authorization)*

---

## 1. Preflight Review & Environment

- **Preflight Files Inspected:** `docs/roadmap/phase-status-and-roadmap.md`, `wh15-b02-product-owner-decision-lock.md`, `wh15-c01-schema-and-migration-design.md`, `wh15-d01-implementation-completion-report.md`, `wh15-e01-frontend-integrations-and-dlq-workspace-completion-report.md`, `wh15.routes.ts`, `wh15.service.ts`, `wh15.repository.ts`, `wh15.crypto.ts`, `wh15Client.ts`, `IntegrationsWorkspacePage.tsx`.
- **Environment:** Local PostgreSQL (`127.0.0.1:5432/warehouse_ops`, migrations `0001`–`0019` applied) and `npm run dev` (`task-3462`, `:4000` backend & `:5173` frontend). No production credentials or production data were used.

---

## 2. Workflow-by-Workflow Acceptance Matrix

| Workflow | Test Method & Endpoint / Operation | Expected & Observed Result | Status |
| --- | --- | --- | --- |
| **A. Connector Lifecycle** | Live cookie+CSRF `POST /api/v1/integrations/connectors`, `PATCH /connectors/:id` (`active`), `GET /connectors` (`warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `picking_operator`) | Admin creates/activates (`201`/`200`), owner reads (`200`), picker denied (`403`), manager denied on unassigned warehouse (`403`) | **Passed (Live PG + Cookie/CSRF)** |
| **B. Credential Handling & `503` Policy** | `POST /connectors/:id/rotate-credential`; `POST /connectors` on `appNoKey` without `INTEGRATION_SECRET_KEY`; unit AES-256-GCM checks | Plaintext never returned; `rotate-credential` succeeds (`200`); absent `INTEGRATION_SECRET_KEY` fails closed (`503 SERVICE_UNAVAILABLE`) | **Passed (Live PG + Unit)** |
| **C. Inbound Event Monitoring** | `POST /api/v1/integrations/webhooks/inbound` with rotated HMAC-SHA256 + timestamp + API key | Routed to `WH-08` `Wh08Service.createOrder` (`202 processed`), duplicate returns `200 duplicate_ignored`, mismatched fingerprint returns `409` | **Passed (Live PG)** |
| **D. Outbound Delivery & Dispatch** | `POST /outbox/enqueue` → `POST /outbox/process` (mocked outbound `fetch` `400` → `200`) + `integration_delivery_attempts` query | `400` transitions directly to `dead_letter`; replay + `200` transitions to `delivered`; both attempts recorded in `integration_delivery_attempts` | **Passed (Live PG + stubbed HTTP target)** |
| **E. Dead-Letter Queue & Replay** | `POST /outbox/:id/replay` (`warehouse_manager` vs. `warehouse_admin`) + `audit_logs` query | Manager denied (`403`); Admin succeeds (`200` → `pending`); `wh15_dlq_replayed` written to `audit_logs` | **Passed (Live PG + Cookie/CSRF)** |
| **F. 90-Day Payload Purge** | `POST /api/v1/integrations/purge-expired` after backdating `purge_after_at` | Nulls expired `payload` while preserving metadata (`outboxPurged >= 1`) | **Passed (Live PG)** |
| **G. Live Browser E2E** | Chrome DevTools MCP (`list_pages` against `http://localhost:5173`) | Blocked: `DevToolsActivePort` missing at `/Users/webkorps/Library/Application Support/Google/Chrome/DevToolsActivePort` (`ENOENT`) | **Blocked** |

---

## 3. Defects Found & Fixed Within F01 Scope

- **Defect Found:** `Wh15Repository.transitionOldCredentialsOnRotate` in `backend/src/modules/wh15/wh15.repository.ts` failed with PostgreSQL `500` (`inconsistent types deduced for parameter $3`) when `rotate-credential` ran against live PostgreSQL.
- **Fix Applied:** Cast `$3::varchar` in `SET status = $3::varchar` and `CASE WHEN $3::varchar = 'revoked'`, then re-verified `@ops/api` typecheck, build, `wh15.postgres.test.ts`, `wh15.acceptance.postgres.test.ts`, and `npm run lint`.

---

## 4. Tests & Exact Commands Executed

1. `DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/warehouse_ops" npx vitest run --dir backend test/wh15.postgres.test.ts test/wh15.acceptance.postgres.test.ts` → **Passed** (`2/2` files, `4/4` tests)
2. `npm run typecheck --workspace=@ops/api && npm run build --workspace=@ops/api && npm run lint` → **Passed** (`0` errors)
3. Prior `WH15-E01` mocked frontend tests (unchanged frontend code): `npm test --workspace=@ops/web -- --no-file-parallelism` → `18/18` files, `62/62` tests passed (mocked `fetch` under `jsdom`, distinct from live browser E2E).

---

## 5. Limitations, Untouched Scope & Verdict

- **Limitations:** Live Chrome DevTools browser E2E could not connect (`DevToolsActivePort` missing); outbound HTTP delivery targets in live PG tests used stubbed `fetch` responses (no external third-party vendor endpoints).
- **Untouched Scope:** `WH-01`–`WH-14`, `0001`–`0019` migrations, `roles.ts`, `RBAC_MATRIX.md`, and `WH15-B02` locked decisions remain untouched.
- **Verdict:** **`WH15-F01 COMPLETE WITH LIMITATIONS — ACCEPTANCE EVIDENCE DOCUMENTED`**
- **Next Checkpoint:** `WH15-G01 — Formal Module Closure` *(not started; awaiting explicit Product Owner authorization)*
