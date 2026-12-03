# WMS Employee Account & Task Assignment Architecture

**Date:** 2026-12-02

## 1. Employee Accounts & Workforce Profiles
- **Authentication (`Module 00`):** `users`, `user_roles`, `sessions` (`0005_auth_users_sessions.sql`), supporting role assignment, active/inactive status, `has_global_warehouse_access`, and warehouse scoping (`user_warehouses`).
- **Workforce & Shifts (`WMS-LABOUR01`, `0022`):** `workforce_profiles`, `shift_schedules`, and `shift_assignments` (`attendance_status = 'checked_in'`, skills, active load cap `5`).

## 2. Supervisor Task Assignment & Mobile Execution Flow
1. **Task Materialization (`WMS-WORK01`, `0034`):** All `13` operational categories (`receiving`, `putaway`, `movement`, `replenishment`, `picking`, `wave`, `packing`, `damage`, `cycle_count`, `dispatch`, `returns`, `gate_yard`, `equipment`) synchronize into `work_items`.
2. **Eligibility Filtering (`WorkService.listEligibleWorkers`):** Filters operators by `warehouse_id`, required role/skill, `checked_in` shift attendance, and active workload cap.
3. **Assignment & Reassignment (`WorkService.assignWorkItem`):** Optimistic `version` check + syncs assignee back to source entity (`pick_tasks.assigned_to`, `putaway_tasks.assigned_to`, etc.).
4. **Mobile Execution (`@ops/scan-web`):** Assigned operator logs in, sees role-filtered workflows on `ScanHubPage`, claims/starts the task, scans bin/SKU/LPN, and submits with `idempotencyKey`. Cross-operator execution of an exclusively assigned task is blocked (`403 PERMISSION_DENIED` unless supervisor).
