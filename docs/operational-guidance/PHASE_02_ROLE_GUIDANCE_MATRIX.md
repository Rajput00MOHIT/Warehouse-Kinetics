# Phase 2 — Role Guidance Matrix

| Role | Primary Guidance Focus | Executable Eligibility & Separation of Duties |
|---|---|---|
| `warehouse_admin` | Warehouse setup (`WH-01`), employee access (`USERS`), dead-letter webhooks (`WH-15`), operational exceptions | Cannot self-approve contracts (`WH-02` requires `finance_manager`/`warehouse_owner`) or creator-blocked adjustments |
| `warehouse_owner` | Contract approvals (`WH-02`), billing approvals (`WH-13`), damage approvals (`DAMAGE`) | Enforces non-self-approval against creator/preparer |
| `warehouse_manager` | Client onboarding (`WH-02`), inventory adjustments (`WH-06`), damage approvals, order allocation (`WH-08`) | Cannot approve `WH-02` contracts or `WH-13` billing runs |
| `finance_manager` | Contract approvals (`WH-02`), billing runs (`WH-13`), held missing-rate events, overdue statements | Prioritizes `WH-02` & `WH-13` only; floor pick/pack/receiving excluded |
| `operations_supervisor` | Receipt discrepancy approvals (`WH-04`), putaway/pick/pack/dispatch holds, gate dwell alerts, order release (`WH-08`) | Non-self-approval enforced on `WH-04` receipts & exceptions |
| `inventory_controller` | Draft SKUs (`WH-03`), cycle counts (`WH-06`), damage inspection (`DAMAGE`), RMAs (`WH-12`) | Cannot self-approve own adjustments or damage inspections |
| `receiving_operator` | Arrived inbound orders, in-progress GRNs (`WH-04`), putaway tasks (`WH-05`) | Receives `WAITING_FOR_ANOTHER_ROLE` when GRN awaits supervisor approval |
| `picking_operator` | Pick tasks (`WH-09`), pack tasks (`WH-10`), staged shipments (`WH-11`) | Prioritizes tasks assigned directly to `principal.userId` |
| `viewer` | Read-only status, responsible role/employee, and handoff visibility | `isExecutableByCurrentUser = false` on all items |
| `client_user` | Client-scoped visibility | Strictly isolated to `principal.clientIds` |
