# WH12-A01 — Domain Research & Existing-State Audit

**Module:** WH-12 — Returns & Reverse Logistics (RMA)  
**Checkpoint:** `WH12-A01` — Domain Research & Existing-State Audit  
**Date:** `2026-11-27`  
**Readiness Verdict:** **`READY WITH BLOCKING DECISIONS`**

---

## 1. Checkpoint Identity & Scope
This checkpoint establishes the repository-grounded domain research and existing-state audit for **WH-12 — Returns & Reverse Logistics (RMA)** following the formal closure of **WH-11 — Dispatch / Shipping** (`CLOSED WITH DOCUMENTED LIMITATIONS`).

- **Mode:** Read-only research, repository audit, dependency mapping, and documentation only.
- **Numbering Note:** [wms-rd-01-operational-research-discovery.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wms-rd-01-operational-research-discovery.md) defines `WH-12` as **Returns & Reverse Logistics (RMA)** (superseding an earlier draft table entry `WH-19` in [warehouse-operations-deep-dive-workbook.md](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md)). Canonical identifier `WH-12` is preserved.

---

## 2. Evidence Reviewed (Exact Repository Paths)
- **Roadmap & Discovery:** [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md), [wms-rd-01-operational-research-discovery.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wms-rd-01-operational-research-discovery.md), [warehouse-operations-deep-dive-workbook.md](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md).
- **WH-11 Closure & Design:** [wh11-g01-formal-module-closure.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-11/wh11-g01-formal-module-closure.md), [wh11-f01-live-integration-and-workflow-acceptance.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-11/wh11-f01-live-integration-and-workflow-acceptance.md), [wh11-b02-product-owner-decision-lock.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-11/wh11-b02-product-owner-decision-lock.md), [wh11-c01-schema-and-migration-design.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-11/wh11-c01-schema-and-migration-design.md).
- **Database Migrations:**
  - [0001_wh01_warehouse_location_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql) (`locations`, `staging_bay`, `dock`, `quarantine` zone/location patterns)
  - [0003_wh02_client_contract_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0003_wh02_client_contract_setup.sql) (`client_warehouse_allocations`)
  - [0006_wh03_product_master.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0006_wh03_product_master.sql) (`products`, `track_batch`, `track_serial`, `track_expiry`)
  - [0007_wh04_inbound_receiving.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0007_wh04_inbound_receiving.sql) (`inbound_orders`, `receipts`, `receipt_lines`, `receipt_line_tracking`, `receiving_discrepancies`)
  - [0010_wh06_inventory_control.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0010_wh06_inventory_control.sql) (`inventory_balances`, `inventory_ledger_entries`, `chk_inv_bal_state`, `chk_inv_ledger_type`, `wh06_reconciliations`)
  - [0012_wh08_order_fulfillment.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0012_wh08_order_fulfillment.sql) (`outbound_orders`, `trg_outbound_orders_terminal_immutable`)
  - [0013_wh09_picking_execution.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0013_wh09_picking_execution.sql) (`pick_out` deduction boundary)
  - [0015_wh11_dispatch_shipping.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0015_wh11_dispatch_shipping.sql) (`shipments`, `shipment_packages`, `trg_shipments_terminal_immutable`)
- **Contracts & RBAC:** [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts), [wh06.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh06/wh06.repository.ts).

---

## 3. Current-State Capability Inventory

| Capability | Existing State in Repository | Gap for WH-12 (RMA) |
| --- | --- | --- |
| RMA / Return Entities | None (`0001`–`0015` have zero return/RMA tables) | Need RMA authorization, return receipt, inspection/grading, and disposition tables (pending B01/B02/C01) |
| Stock States (`WH-06`) | `inventory_balances.stock_state IN ('available', 'quarantined', 'blocked', 'damaged')` | Reusable! Need decision on return ledger `movement_type` and quarantine-before-inspection gating |
| Inbound Receiving (`WH-04`) | `inbound_orders` (`PO`, `ASN`, `transfer`, `manual`), `receipts`, `receipt_line_tracking` | Designed for supplier PO/ASN intake; lacks RMA/order/shipment linkage, customer/RTO type, grading (A/B/C/D), and disposition |
| Outbound References (`WH-08`/`WH-11`) | `outbound_orders`, `shipments`, `shipment_packages` (all immutable once terminal) | Read-only reference targets for customer/RTO return matching |
| Non-Self Approval Pattern | Enforced in `WH-06`, `WH-07`, `WH-09`, `WH-10`, `WH-11` (`resolved_by <> reported_by`) | Reusable for return exception/disposition approvals |
| RBAC Roles (`roles.ts`) | `receiving_operator`, `picking_operator`, `inventory_controller`, `operations_supervisor`, `warehouse_manager`, `warehouse_admin`, `viewer` | No `WH12_*_ROLES` defined yet |

---

## 4. Real-World Returns / RMA Workflow (Multi-Client 3PL)
In a multi-client 3PL warehouse, returns arrive via two primary channels:
1. **Customer Returns:** Initiated via an expected RMA (linked to an `outbound_order` and/or `shipment`), or arriving unannounced/blind with only a tracking/order slip.
2. **Carrier / RTO (Return-to-Origin) Returns:** Undelivered outbound shipments returned by the carrier (`shipments.status = 'dispatched'`) with intact or damaged sealed `pack_packages` (`lpn_code`).

Operational stages:
1. **Return Authorization / Intake (`RMA`):** Optional or mandatory pre-authorized RMA referencing `client_id`, `warehouse_id`, and (when known) `order_id` / `shipment_id`.
2. **Physical Receipt:** Dock/returns intake records actual received SKUs, quantities, `batch_number` / `serial_number` / `expiry_date`, and discrepancies (overages, shortages, unidentified/unexpected SKUs).
3. **Inspection & Grading:** Returned items are held in non-sellable state (`quarantined` / staging) — **never immediately `available`** — until graded (e.g., Grade A: sellable/restock, Grade B: repackage/rework, Grade C: damaged/salvage, Grade D: scrap/dispose/RTV).
4. **Disposition & Ledger Posting:** Approved disposition routes stock into WH-06 (`available` restock, `quarantined`/`blocked`/`damaged`, or write-off/RTV/scrap) with full traceability and non-self approval for high-risk dispositions.

---

## 5. Proposed Lifecycle & Status Concepts (Proposals Only — Not Approved Rules)
- **Proposed Return (`rma_requests` / `return_orders`) Statuses:**
  - `expected` (pre-authorized RMA) → `received` (physical intake logged) → `inspecting` → `dispositioned` (terminal) / `exception_hold` / `cancelled` (pre-receipt only).
- **Proposed Line Inspection Grades:**
  - `grade_a_restock`, `grade_b_rework`, `grade_c_damaged`, `grade_d_scrap_rtv` (or mapped directly to WH-06 `stock_state` + disposition action).

---

## 6. Inventory & Ledger Ownership Boundaries
- **WH-06 Remains Ledger Authority:** All inventory increases from approved restock/quarantine/damaged dispositions **must** flow through WH-06 (`inventory_balances` + `inventory_ledger_entries`), potentially via an additive `chk_inv_ledger_type` value (e.g., `return_receipt` / `return_restock`) or controlled adjustment — **subject to PO decision**.
- **No Retroactive Mutation:** WH-12 must **never** mutate `outbound_orders` (`0012`), `pick_executions` (`0013` `pick_out`), `pack_tasks` / `pack_packages` (`0014`), or `shipments` (`0015`).
- **WH-04 Separation:** WH-04 PO/ASN receiving must not be silently overloaded as the RMA workflow, because returns require outbound/shipment linkage, grading, quarantine-first gating, and client-specific dispositions (RTV/scrap/restock).

---

## 7. Roles, Warehouse Scope & Approval Considerations
- **Candidate Role Mapping (No changes made in A01):**
  - Execution/Receipt: `receiving_operator` (or `receiving_operator` + `picking_operator`? Needs PO decision `OQ-WH12-09`).
  - Inspection & Disposition Approval: `inventory_controller`, `operations_supervisor`, `warehouse_manager`, `warehouse_admin` (with non-self approval `approved_by <> inspected_by` / `resolved_by <> reported_by` for restock/scrap/write-off).
  - Read-Only: `viewer` (and `finance_manager`? Needs confirmation).
- **Tenant & Warehouse Isolation:** Every RMA entity must enforce `client_warehouse_allocations(client_id, warehouse_id)` and `user_warehouse_scopes`.

---

## 8. Exception Scenarios
- **Blind / Unreferenced Return:** Parcel arrives with no RMA or unreadable order/shipment reference (held in `exception_hold` until client/SKU identified).
- **Over-Return / Unexpected SKU:** Returned quantity exceeds original shipped quantity, or SKU was not on the referenced order.
- **Batch / Serial / Expiry Mismatch:** Returned serial/batch does not match `pick_executions` / `outbound_order_lines` or is expired.
- **Damaged / Tampered Carrier RTO:** Sealed LPN arrives crushed or missing items.
- **Duplicate RMA Receipt:** Idempotency key + `request_fingerprint` prevents double-posting stock into `inventory_balances`.

---

## 9. Reuse Opportunities & Implementation Gaps
- **Reuse:**
  - WH-06 `inventory_balances` (`available`, `quarantined`, `blocked`, `damaged`) and `inventory_ledger_entries` + `audit_logs`.
  - WH-01 `locations` (`staging_bay`, `dock`, `quarantine` zones).
  - WH-03 `products` (`track_batch`, `track_serial`, `track_expiry`).
  - WH-08 / WH-11 read-only `outbound_orders`, `shipments`, and `pack_packages` (`lpn_code`) for return matching.
  - Established `idempotency_key` + `request_fingerprint` + optimistic `version` + non-self exception resolution patterns.
- **Gaps:**
  - No RMA authorization, return receipt, inspection/grading, or disposition tables, contracts, API routes, or UI exist today.

---

## 10. Risks, Dependencies & Unresolved Product-Owner Decisions (`OQ-WH12-01` – `OQ-WH12-10`)

| ID | Unresolved Product-Owner Question |
| --- | --- |
| `OQ-WH12-01` | Are both **pre-authorized RMAs** and **unplanned/blind returns** (no prior RMA) permitted in Phase 1? |
| `OQ-WH12-02` | Are **Customer Returns** and **Carrier/RTO Returns** unified under one RMA workflow (with a `return_type` / `source_channel`)? |
| `OQ-WH12-03` | Is linkage to an original `outbound_order` / `shipment` optional or mandatory, and is over-return (> shipped qty) blocked or routed to exception? |
| `OQ-WH12-04` | When does returned stock enter WH-06 `inventory_balances`: upon **receipt** into `quarantined`, or only upon **final disposition**? |
| `OQ-WH12-05` | Which inspection grades & dispositions belong in Phase 1 (`restock -> available`, `quarantine`, `damaged`, `scrap/dispose`, `RTV/return_to_vendor`)? |
| `OQ-WH12-06` | Which dispositions require **non-self supervisor/controller approval** (e.g., `restock`, `scrap`, `RTV`, or all dispositions)? |
| `OQ-WH12-07` | Should WH-06 `chk_inv_ledger_type` be extended with additive `return_receipt` / `return_disposition` movement types? |
| `OQ-WH12-08` | How are **unidentified / unknown-SKU** returns handled (exception hold until client/SKU mapped, without polluting `inventory_balances`)? |
| `OQ-WH12-09` | Which existing canonical role(s) execute RMA intake/inspection in Phase 1 (`receiving_operator`, `inventory_controller`, or also `picking_operator`)? |
| `OQ-WH12-10` | Are customer refund/credit-memo integrations and carrier reverse-pickup label APIs excluded from Phase 1? |

---

## 11. Recommendation for Next Checkpoint
Proceed to **`WH12-B01` — Workflows & Business Rules** to formalize candidate RMA intake, inspection, disposition, and WH-06 ledger workflows and prepare the complete `OQ-WH12-01`–`10` decision packet for Product-Owner lock in `WH12-B02`.

---

## 12. Sources & Evidence References
All repository paths listed in Section 2 were directly inspected during `WH12-A01`. No code, migrations, contracts, RBAC, or database state were modified.
