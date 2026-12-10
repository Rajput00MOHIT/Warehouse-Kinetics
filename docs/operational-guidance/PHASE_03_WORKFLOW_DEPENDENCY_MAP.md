# Phase 3 — Workflow Dependency Map

The guidance engine derives next actions from persisted PostgreSQL workflow states without inventing transitions:

1. **Setup Prerequisites**: `WH-01` Warehouse (`draft` missing zones/storable/dock → `active`) → `WH-02` Client (`onboarding` missing allocation → `active`) → Contract (`draft` missing rate rules → `pending_approval` → `active`) → `WH-03` Product (`draft` → `active`).
2. **Inbound**: `GATE` dwell > 4h → `WH-04` Inbound (`expected` → `arrived` → Receipt `in_progress` → `pending_approval` → `completed`) → `WH-05` Putaway (`pending`/`assigned` → `exception_hold` → `completed`) → `WH-06` Inventory.
3. **Inventory & Exceptions**: `DAMAGE` (`reported` → `pending_approval` → `approved` → `dispositioned`), `WH-06` Adjustments (`pending_approval` → `approved`), `WH-06` Cycle Counts (`in_progress` → `pending_review` → `completed`).
4. **Outbound**: `WH-08` Order (`confirmed` → `allocated` / `backordered` → `released_to_picking`) → `WH-09` Pick (`pending`/`assigned`/`exception_hold` → `completed`) → `WH-10` Pack (`pending`/`assigned`/`exception_hold` → `packed`) → `WH-11` Shipment (`staged`/`loading`/`exception_hold` → `dispatched`).
5. **Returns & Billing**: `WH-12` RMA (`received`/`inspecting` → `dispositioned`), `WH-13` Held Events (`held_missing_rate` blocked on `WH-02` rate rule) → Billing Run (`pending_review` → `approved` → `finalized`) → Overdue Statement (`finalized` + `unpaid` + `due_date_utc < NOW()`).
