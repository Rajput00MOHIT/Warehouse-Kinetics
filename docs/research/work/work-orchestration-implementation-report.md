# WMS-WORK01: Unified Warehouse Work Orchestration & Labor Dispatch — Implementation Report

## 1. Existing-State Findings

- `WMS-LABOUR01` (`0022_labour_shift_management.sql`) already provides `workforce_profiles`, `shift_schedules`, `shift_assignments` (`attendance_status`), and `labour_activities`.
- Authoritative operational task tables already exist across modules (`putaway_tasks`, `internal_movement_tasks`, `replenishment_recommendations`, `pick_tasks`, `pick_waves`, `pack_tasks`, `damage_incidents`), but no unified orchestration, cross-module dependency, or labor-eligibility dispatch layer existed.

## 2. Database & Contracts

- **Migration:** [`0034_work_orchestration.sql`](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0034_work_orchestration.sql)
  - `work_items`: references `(source_entity_type, source_entity_id)` with `UNIQUE (source_entity_type, source_entity_id)` to prevent duplicate work items and avoid duplicating authoritative domain data.
  - `work_item_dependencies`: directed blocking dependency graph (`replenishment_before_wave`, `pick_before_pack`, `blocking`) with self-check and BFS cycle prevention.
  - `work_assignment_history`: immutable audit trail of `created`, `assigned`, `reassigned`, `accepted`, `started`, `blocked`, `resumed`, `cancelled`, and `priority_overridden` transitions.
- **Contracts:** [`work.contract.ts`](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/work/work.contract.ts) exported from [`packages/contracts/src/index.ts`](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/index.ts).

## 3. Backend Orchestration, Eligibility & Prioritization

- **Modules:** [`work.repository.ts`](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/work/work.repository.ts), [`work.service.ts`](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/work/work.service.ts), [`work.routes.ts`](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/work/work.routes.ts), registered in [`app.ts`](file:///Users/webkorps/Desktop/new%20product/backend/src/app.ts).
- **Source Synchronization:** `POST /api/v1/work/sync` pulls from `WH-05` (`putaway_tasks`), `WH-07` (`internal_movement_tasks`), `WH-REPLENISH` (`replenishment_recommendations`), `WH-09` (`pick_tasks`), `WMS-WAVE01` (`pick_waves`), `WH-10` (`pack_tasks`), and `WMS-DAMAGE01` (`damage_incidents`), linking `replenishment -> wave` and `pick -> pack` dependencies automatically.
- **Eligibility (`WMS-LABOUR01`):** Evaluates `users.is_active`, `workforce_profiles.status`, `user_warehouse_scopes` / global access, active shift `attendance_status === 'checked_in'`, required `skills`, and active task capacity (`MAX_CONCURRENT_TASKS = 5`).
- **Deterministic Prioritization:** `Base(priority) + CategoryBonus + AgeHours(cap 24) + CutoffBonus + BlockedPenalty`, with supervisor override (`POST /api/v1/work/items/:id/priority`) and optimistic locking (`expectedVersion`) on assignment.

## 4. Frontend Workspace

- Built [`workClient.ts`](file:///Users/webkorps/Desktop/new%20product/frontend/src/services/workClient.ts) and [`WorkOrchestrationPage.tsx`](file:///Users/webkorps/Desktop/new%20product/frontend/src/features/work/WorkOrchestrationPage.tsx) at `/work` (`WH-WORK`) in [`App.tsx`](file:///Users/webkorps/Desktop/new%20product/frontend/src/app/App.tsx) and [`AppShell.tsx`](file:///Users/webkorps/Desktop/new%20product/frontend/src/layouts/AppShell.tsx), providing Overview KPIs, Work Queue, Employee Workload & Dispatch Suggestions, My Work Queue (with direct deep links to authoritative module execution screens), and Task Detail / Priority Override drawers.

## 5. Verification & Remaining Limitations

- **Focused Tests:** `work.postgres.test.ts` (4/4 passed) and `WorkOrchestrationPage.test.tsx` (1/1 passed).
- **Limitations:** Receiving, cycle count, dispatch, returns, gate/yard, and equipment task tables are supported in the `work_category` enum and can be added as additional source adapters in `syncWorkItems` without schema changes.
