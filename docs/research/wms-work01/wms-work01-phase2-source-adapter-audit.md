# WMS-WORK01 Phase 2 — Operational Source Adapter Audit

**Audit Date:** 2026-12-01  
**Canonical Task Number:** Task #42 (Backlog 03 · `WMS-WORK01` Phase 2)  
**Database Schema Check:** `0034_work_orchestration.sql` (`chk_work_category` already includes all 13 categories; zero new migrations required)

---

## 1. Existing Adapter Architecture

- [`WorkService.syncWorkItems`](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/work/work.service.ts) queries authoritative domain tables per `warehouseId`, translates them into a normalized `SourceRecord`, computes deterministic `priorityScore` + `priorityExplanation`, and upserts `work_items` keyed by `UNIQUE (source_entity_type, source_entity_id)` (`ON CONFLICT DO NOTHING` for inserts; status-snapshot diffing for updates).
- `syncAssigneeToSource` propagates `assigned_to` back to authoritative source tables that have an `assigned_to` column.

## 2. Currently Supported Source Categories (Phase 1)

1. `putaway` (`WH-05` · `putaway_tasks`)
2. `internal_movement` (`WH-07` · `internal_movement_tasks`)
3. `replenishment` (`WH-REPLENISH` · `replenishment_recommendations`)
4. `picking` (`WH-09` · `pick_tasks`)
5. `wave_picking` (`WMS-WAVE01` · `pick_waves`)
6. `packing` (`WH-10` · `pack_tasks`)
7. `damage_inspection` (`WMS-DAMAGE01` · `damage_incidents`)

## 3. Six Missing Adapter Categories & Source-Domain Mappings

| # | Category | Source Module | Authoritative Table | Source Reference | Status Mapping (`source -> work_items`) | `assigned_to` Sync |
|---|---|---|---|---|---|---|
| 1 | `receiving` | `WH-04` | `inbound_orders` | `inbound_number` | `completed`/`closed_short`→`completed`; `cancelled`→`cancelled`; `receiving`/`partially_received`→`in_progress`; `expected`/`arrived`/`draft`→`queued` | Read-only (no `assigned_to` col) |
| 2 | `cycle_count` | `WH-06` | `cycle_count_sessions` | `count_number` | `completed`→`completed`; `cancelled`→`cancelled`; `in_progress`/`pending_review`→`in_progress`; `draft`→`assigned`/`queued` | Supported (`assigned_to`) |
| 3 | `dispatch` | `WH-11` | `shipments` | `shipment_number` | `dispatched`→`completed`; `cancelled`→`cancelled`; `loading`→`in_progress`; `exception_hold`→`blocked`; `staged`→`assigned`/`queued` | Supported (`assigned_to`) |
| 4 | `returns` | `WH-12` | `rma_requests` | `rma_number` | `dispositioned`→`completed`; `cancelled`→`cancelled`; `partially_received`/`received`/`inspecting`→`in_progress`; `exception_hold`→`blocked`; `expected`→`assigned`/`queued` | Supported (`assigned_to`) |
| 5 | `gate_yard` | `WMS-GATE01` | `gate_passes` | `pass_number` | `checked_out`/`work_completed`→`completed`; `cancelled`→`cancelled`; `dock_assigned`/`at_dock`→`in_progress`; `registered`/`checked_in`→`queued` | Read-only (no `assigned_to` col) |
| 6 | `equipment` | `WMS-EQUIP01` | `equipment_maintenance_logs` | `title` | `completed`→`completed`; `cancelled`→`cancelled`; `in_progress`→`in_progress`; `scheduled`→`queued` | Read-only (uses `technician_name`) |

## 4. Eligibility, Blind-Count, & Ownership Rules

- **Eligibility (`WMS-LABOUR01`):** Uses existing `workforce_profiles`, `shift_assignments.attendance_status === 'checked_in'`, `user_warehouse_scopes`, and active task cap (`5`). Required skills map cleanly to category names (`receiving`, `cycle_count`, `dispatch`, `returns`, `gate_yard`, `equipment`) without inventing unapproved certifications.
- **Blind-Count Protection (`WH-06`):** The `cycle_count` adapter copies only `id`, `count_number`, `warehouse_id`, `client_id`, `status`, `assigned_to`, and `created_at` — never expected quantities or system balances.
- **Dependency Mapping:** `shipments.pack_task_id` automatically links `pack_before_dispatch` (`shipment -> pack_task`), blocking dispatch work until packing completes!

## 5. Synchronization & Idempotency Strategy

- `UNIQUE (source_entity_type, source_entity_id)` prevents duplicate work items across repeated syncs.
- Terminal `work_items` (`completed`, `cancelled`) are never reopened by stale source updates.
- Authoritative source services (`Wh04Service`, `Wh06Service`, `Wh11Service`, `Wh12Service`, `GateService`, `EquipmentService`) retain 100% transaction and ledger ownership.
