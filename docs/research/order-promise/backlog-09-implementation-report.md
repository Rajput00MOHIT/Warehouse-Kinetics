# Backlog 09 — Implementation Report (Task #48 · R05 / DM-08)

**Status:** **DEVELOPMENT COMPLETE — QA DEFERRED**  
**Task Number:** Task #48 (Backlog 09) — Order Promise & Release Optimization  
**Source References:** `R05`, `DM-08`  
**Execution Mode:** Development Only (Broad QA Deferred, Formal Closure Deferred)  
**Date:** 2026-12-02

---

## 1. Verified Task Number and Source References
- Registered as **Task #48 (Backlog 09 · `R05`, `DM-08`) — Order Promise & Release Optimization** in `docs/roadmap/phase-status-and-roadmap.md` (next available canonical task number after Task #47).

## 2. Existing-State Audit Findings
- Documented in [backlog-09-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/order-promise/backlog-09-existing-state-audit.md).
- `WH-08` already owned `outbound_orders`, `outbound_order_lines`, `order_allocations`, FIFO/FEFO/LIFO allocation, non-self `shelf_life_override_approved_by`, and `releaseToPicking`.
- `R02` / Backlog 06 owned physical storage location/zone capacity rather than outbound release throughput capacity; live execution workload signals were available in `pick_tasks`, `pack_tasks`, `pick_waves`, `replenishment_recommendations`, `work_items`, and `shift_assignments`.

## 3. Product Owner Decisions and Status
- **No arbitrary capacity defaults:** Unconfigured capacity thresholds (`NULL`) are treated as unconstrained while still surfacing live workload metrics.
- **Shelf-life percentage conversion:** Requires `products.shelf_life_days`; missing `shelf_life_days` generates an explainable limitation message.

## 4. Workflow and Architecture Decisions
- Documented in [backlog-09-workflow-and-architecture-proposal.md](file:///Users/webkorps/Desktop/new%20product/docs/research/order-promise/backlog-09-workflow-and-architecture-proposal.md).
- Added `OrderPromiseService` (`orderPromise`) as an additive layer that evaluates eligibility, shelf-life, cutoff priority, and release capacity before delegating authorized releases to `Wh08Service.releaseToPicking`.

## 5. Database Migration Details
- Created [0041_order_promise_release.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0041_order_promise_release.sql) and applied it cleanly to both `warehouse_ops` and `warehouse_ops_qa`:
  - Extended `outbound_orders` with `requested_delivery_date`, `promised_delivery_date`, `cutoff_at`, `promise_status`, `last_promise_evaluated_at`.
  - Created `client_shelf_life_rules`, `order_release_policies`, `order_promise_evaluations`, and `order_release_decisions`.

## 6. Contract Changes
- Created [orderPromise.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/orderPromise/orderPromise.contract.ts) and exported via `packages/contracts/src/index.ts`.

## 7. Backend Service and API Changes
- Implemented [orderPromise.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/orderPromise/orderPromise.service.ts) and [orderPromise.routes.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/orderPromise/orderPromise.routes.ts), registered in `backend/src/app.ts`:
  - `GET /api/v1/order-promise/overview` (`WH08_READ_ROLES`)
  - `POST /api/v1/order-promise/shelf-life-rules` (`WH08_MANAGE_ROLES`)
  - `POST /api/v1/order-promise/release-policies` (`WH08_MANAGE_ROLES`)
  - `PATCH /api/v1/order-promise/orders/:orderId/commitments` (`WH08_MANAGE_ROLES`)
  - `POST /api/v1/order-promise/orders/:orderId/evaluate` (`WH08_MANAGE_ROLES`)
  - `POST /api/v1/order-promise/orders/:orderId/release` (`WH08_MANAGE_ROLES`)
  - `POST /api/v1/order-promise/re-evaluate` (`WH08_MANAGE_ROLES`)

## 8. Frontend Implementation
- Added [orderPromiseClient.ts](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/orderPromiseClient.ts) and [OrderPromisePage.tsx](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/orderPromise/OrderPromisePage.tsx).
- Wired `/order-promise` (`WH-ORDER-PROMISE`, `WH08_NAV_ROLES`) in `frontend/src/app/App.tsx` and `frontend/src/layouts/AppShell.tsx`.

## 9. Order Promise Evaluation Behavior
- Evaluates each order line against live `inventory_balances` and `outbound_order_lines.allocated_base_qty` without reserving or mutating stock, producing explainable `promiseStatus` (`eligible`, `partial_eligible`, `blocked_inventory`, `blocked_shelf_life`, `blocked_hold`, `deferred_capacity`).

## 10. Shelf-Life Eligibility Behavior
- Resolves SKU-specific client rule -> client default rule -> `products.min_remaining_shelf_life_days`, evaluating against `promisedDeliveryDate ?? requestedDeliveryDate ?? today`.
- Classifies `eligibleQty`, `belowShelfLifeQty`, `expiredQty`, `missingExpiryQty`, `quarantinedOrBlockedQty`, and `reservedOtherQty`. Expired stock is never eligible.

## 11. Cutoff and Priority Behavior
- Computes `cutoffStatus` (`missed`, `approaching`, `on_track`, `not_configured`) using `warehouses.timezone` and `order_release_policies.cutoff_time_local` (or order `cutoff_at`), assigning explainable `priorityTier` (`urgent`, `due_today`, `approaching_cutoff`, `standard`, `blocked`).

## 12. Capacity-Based Release Behavior
- Checks live `pick_tasks`, `pack_tasks`, and `outbound_orders` pending release against `order_release_policies`.
- Defers capacity-constrained orders (`deferred_capacity`) without calling `Wh08Service.releaseToPicking`, supports `reEvaluateDeferredOrders`, and prevents duplicate release (`409 CONFLICT`).

## 13. Integration Details
- Delegates actual picking release to `Wh08Service.releaseToPicking`; preserves `WH-06` ledger, `WH-08` allocations, `WH-09` picking, `WMS-WORK01`, `WMS-WAVE01`, and `R02` location capacity.

## 14. RBAC and Isolation Behavior
- Enforces `WH08_READ_ROLES` / `WH08_MANAGE_ROLES` (rejecting `viewer` with `403`) and `assertWarehouseScope` (rejecting cross-warehouse requests with `403`).

## 15. Focused Test Results
- `DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/warehouse_ops_qa" npx vitest run test/order-promise.postgres.test.ts --dir backend` -> **3/3 passed**.
- `npx vitest run test/OrderPromisePage.test.tsx --dir frontend` -> **1/1 passed**.

## 16. Typecheck and Build Results
- `npm run typecheck && npm run build` across `@ops/contracts`, `@ops/ui`, `@ops/api`, `@ops/web`, and `@ops/scan-web` -> **exited with code 0**.

## 17. Known Limitations
- No browser E2E or broad regression campaign executed (deferred by Development-Only mode).
- Warehouse operating holiday calendars beyond `warehouses.working_days` are not modeled.

## 18. Deferred Requirements
- Broad QA validation, fresh database reset verification, and formal module closure.

## 19. Files Created and Modified
- `backend/src/db/migrations/0041_order_promise_release.sql` (created)
- `packages/contracts/src/orderPromise/orderPromise.contract.ts` (created)
- `packages/contracts/src/index.ts` (modified)
- `backend/src/modules/orderPromise/orderPromise.service.ts` (created)
- `backend/src/modules/orderPromise/orderPromise.routes.ts` (created)
- `backend/src/app.ts` (modified)
- `frontend/src/services/orderPromiseClient.ts` (created)
- `frontend/src/features/orderPromise/OrderPromisePage.tsx` (created)
- `frontend/src/app/App.tsx` (modified)
- `frontend/src/layouts/AppShell.tsx` (modified)
- `backend/test/order-promise.postgres.test.ts` (created)
- `frontend/test/OrderPromisePage.test.tsx` (created)
- `docs/research/order-promise/backlog-09-existing-state-audit.md` (created)
- `docs/research/order-promise/backlog-09-workflow-and-architecture-proposal.md` (created)
- `docs/research/order-promise/backlog-09-implementation-report.md` (created)
- `docs/roadmap/phase-status-and-roadmap.md` (modified)

## 20. Final Development Status
**DEVELOPMENT COMPLETE — QA DEFERRED**
