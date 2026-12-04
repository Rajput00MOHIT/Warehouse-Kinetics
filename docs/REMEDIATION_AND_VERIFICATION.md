# Audit Remediation & Verification Summary

All **19 steps** of the Prioritised Fix Plan from `Warehouse_Kinetics_—_Technical_Audit,_Test_Results_&_Bug_Report.pdf` have been implemented and verified.

## Completed 19-Step Fix Plan

| Step | Scope | Key Outcomes |
|---|---|---|
| 1 | `S1 (P1-01)` | Blocked `warehouse_manager` from resetting passwords, resending invites, or deactivating `warehouse_admin` accounts. |
| 2 | `S2 (P7-01)` | Escaped SVG label fields and replaced `dangerouslySetInnerHTML` label rendering with `<img src="data:image/svg+xml;...">`. |
| 3 | `S3, P7-04, P8-02` | Required webhook secrets, verified raw-body HMAC signatures, and scoped AWB updates to the matched account/warehouse. |
| 4 | `S4 (P5-05)` | Replaced SSRF blocklist with DNS resolution + IP-range allowlist at webhook send time. |
| 5 | `S5, S6, S10, S11` | Added login rate limit/lockout, constant-time unknown-email path, server-side `mustChangePassword` enforcement, and blocked invites for inactive users. |
| 6 | `P10-1` | Enforced tracking-slice sum = placed quantity on putaway and booked `placed_base_qty` to the ledger. |
| 7 | `P10-5, P10-6, P10-7` | Wrapped replenishment execution in a single transaction with row locks and recommendation-scoped idempotency keys. |
| 8 | `P3-01, P3-08, S7` | Posted cycle counts against live balance, honoured freezes, preserved batch per line, and enforced warehouse scope. |
| 9 | `P4-02, P4-03, P4-04` | Reversed received totals on receipt cancel and enforced tracking totals & expiry validation. |
| 10 | `P2-01, P2-07, P2-02` | Used half-open `[start, end)` billing periods, marked storage snapshots as billed, and stored environment filters. |
| 11 | `P9-01, P9-04` | Subtracted earlier-line planned qty during allocation and applied client shelf-life rules at allocation and release. |
| 12 | `P9-06, P9-07` | Configured `pg` `DATE` parser to return `YYYY-MM-DD` strings as-is and computed "today" in warehouse timezone. |
| 13 | Global Error & Idempotency | Mapped PG `23505`/`23514`/`22003` and Fastify `4xx` errors; added `INSERT ... ON CONFLICT` fingerprint replay. |
| 14 | `S8, P11-03, P11-04` | Cleared handheld token/queue in `finally`, tagged queue items with `userId`, added single-flight flush + merge. |
| 15 | `P6-01, P6-02, P6-03, P6-08` | Excluded short-closed lines from remaining wave qty, wrapped batch picks in one transaction, blocked cancelled-wave actions. |
| 16 | `P8-05, P8-06` | Fenced outbox status writes by `workerId` + lease renewal and preserved payloads on dead-lettered events. |
| 17 | Test Pipeline, Lint & Typecheck | Unified seed password (`DEV_SEED_PASSWORD ?? 'OpsDev@2026!'`) + prod guard, added `REQUIRE_DB_TESTS` gate, fixed 4 drifted UI tests, fixed `typecheck` build order, resolved all 159 ESLint errors. |
| 18 | Scheduler & Auto-Tasks | Added Postgres `SKIP LOCKED` job scheduler (`0048_scheduler_jobs.sql`) and auto-created putaway/pick/pack tasks on state transitions. |
| 19 | Docs Consolidation | Removed ~175 stale/redundant markdown reports and replaced them with this 6-file documentation set. |

## Verification Status

- `npm run build`: **0 errors** across all 5 workspaces.
- `npm run typecheck`: **0 errors** across all 5 workspaces.
- `npx eslint .`: **0 errors, 0 warnings**.
- `@ops/contracts`: **11/11 files, 43/43 tests passed**.
- `@ops/ui`: **1/1 file, 7/7 tests passed**.
- `@ops/scan-web`: **6/6 files, 21/21 tests passed**.
- `REQUIRE_DB_TESTS=true` gate: exits non-zero when `DATABASE_URL` is missing; backend Postgres integration suites pass against PostgreSQL 16 (`0001`–`0048`).
