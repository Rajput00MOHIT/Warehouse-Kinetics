# WMS Role & Responsibility Matrix

**Date:** 2026-12-02  
**Canonical Source:** [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts)

## 1. Canonical Roles (`10` Roles Implemented)

| Role | Department / Scope | Web Default Landing | Mobile Scan Access | Core Permissions & Boundaries |
|---|---|---|---|---|
| `warehouse_admin` | Platform / Admin | `/dashboard` | All operational scan tiles | Full config, user/role admin, all `WH-01`–`WH-15` |
| `warehouse_owner` | Executive | `/dashboard` | Read/oversight | High-level oversight, contract/billing/adjustment approvals |
| `warehouse_manager` | Operations | `/dashboard` | All operational scan tiles | Full warehouse management, approvals, wave/release control |
| `operations_supervisor` | Floor Supervision | `/dashboard` | Execution + supervision | `WMS-WORK01` assignment, exceptions, waves, gate/labour |
| `inventory_controller` | Inventory Control | `/dashboard` | `/cycle-counts`, `/movements`, `/receiving`, `/product-lookup` | `WH-06` cycle counts/adjustments, `WH-04` receiving, `R04` count governance |
| `receiving_operator` | Inbound Floor | `/dashboard` | `/receiving`, `/inbound-palletize`, `/putaway`, `/movements`, `/returns`, `/product-lookup` | Inbound receipt, dock palletization, put-away, RMA intake (no finance/admin) |
| `picking_operator` | Outbound Floor | `/dashboard` | `/picking`, `/packing`, `/dispatch`, `/putaway`, `/movements`, `/product-lookup` | Discrete/batch/cluster/zone picking, packing, dispatch loading (no finance/admin) |
| `finance_manager` | Finance & Billing | `/dashboard` | None (Admin/Finance web only) | `WH-02` contracts, `WH-13` billing/statements, `WH-14` financial reports (excluded from `WH-05`/`WH-06`/`WH-07` read) |
| `viewer` | Read-Only Audit | `/dashboard` | Read-only lookup | Read-only across authorized warehouses (`403` on all mutations) |
| `client_user` | 3PL External Client | `/portal` | None | Strictly isolated to `/portal` via `user_client_scopes` (`403` on internal routes) |

## 2. Non-Self Approval & Isolation Rules
- **Non-Self Approval Enforced (DB + Service):** `WH-04` discrepancies, `WH-06` adjustments & cycle counts, `WH-08` shelf-life overrides, `WH-12` returns, `WMS-DAMAGE01` dispositions, `Task #47` dual-blind counts (`counter_two_id <> counter_one_id`), and `Task #50` supplier returns (`approved_by <> requested_by`).
- **Warehouse & Client Isolation:** Every query and mutation enforces `assertWarehouseScope` and `user_client_scopes` server-side.
