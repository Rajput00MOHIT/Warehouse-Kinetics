# WH12-B02 — Product-Owner Decision Lock

**Module:** WH-12 — Returns & Reverse Logistics (RMA)  
**Checkpoint:** `WH12-B02` — Product-Owner Decision Lock  
**Approval Date:** `2026-11-27`  
**Status:** **`LOCKED (OQ-WH12-01 – OQ-WH12-10)`**

---

## 1. Product Owner Approval Statement
On `2026-11-27`, the Product Owner explicitly approved **all recommended Option A decisions for `OQ-WH12-01` through `OQ-WH12-10`** from [wh12-b01-workflows-and-business-rules-proposal.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-12/wh12-b01-workflows-and-business-rules-proposal.md).

This document formally locks those decisions for Phase 1 of **WH-12 — Returns & Reverse Logistics (RMA)**. No decision was inferred, modified, or expanded beyond the Product Owner's explicit approval.

---

## 2. Locked Product-Owner Decisions (`OQ-WH12-01` – `OQ-WH12-10`)

### `OQ-WH12-01` — Pre-Authorized RMA vs Unplanned / Blind Returns
**Approved: Option A — Support Both Pre-Authorized RMAs and Unplanned/Blind Intake**
- Both pre-authorized RMAs (`expected`) and unplanned/blind dock arrivals (`received` / `exception_hold` if SKU/client unknown) are supported in Phase 1.

### `OQ-WH12-02` — Customer Returns vs Carrier / RTO Return Unification
**Approved: Option A — Unified RMA Workflow with `return_type`**
- Customer returns (`customer_return`) and carrier/RTO returns (`carrier_rto`) share one RMA workflow distinguished by `return_type` and optional `shipment_id` / `lpn_code` traceability.

### `OQ-WH12-03` — Original Order / Shipment Linkage & Over-Return Rules
**Approved: Option A — Optional Linkage & Exception Hold on Over-Return**
- `order_id` and `shipment_id` are optional (validated within `(warehouse_id, client_id)` when provided).
- Received quantities exceeding original shipped/packed quantities are routed to an `over_return` exception (`exception_hold`) for non-self supervisor resolution rather than silently fabricating or dropping physical stock.

### `OQ-WH12-04` — Inventory Ledger Posting Timing (Receipt vs Disposition)
**Approved: Option A — Post to WH-06 `quarantined` at Physical Receipt**
- Physical receipt of identified SKUs posts into WH-06 `inventory_balances` with `stock_state = 'quarantined'` (never `available` prior to approved disposition).
- Final disposition transfers or deducts stock via WH-06-authorized operations.

### `OQ-WH12-05` — Phase 1 Inspection Grades & Disposition Paths
**Approved: Option A — 4 Grades & 6 Dispositions**
- Grades: `grade_a_sellable`, `grade_b_rework`, `grade_c_damaged`, `grade_d_scrap`.
- Dispositions: `restock_available`, `keep_quarantined`, `mark_damaged`, `rework`, `rtv`, `scrap`.

### `OQ-WH12-06` — Non-Self Approval Requirements
**Approved: Option A — Non-Self Approval for High-Risk Dispositions & Exceptions**
- Non-self approval (`approved_by <> inspected_by`) is required for `restock_available`, `rtv`, and `scrap` dispositions.
- Non-self resolution (`resolved_by <> reported_by`) is required for all return exceptions.

### `OQ-WH12-07` — Additive WH-06 Inventory Ledger Movement Types
**Approved: Option A — Additive Return Ledger Movement Types**
- Extend WH-06 `chk_inv_ledger_type` additively with `'return_receipt'`, `'return_rtv_out'`, and `'return_scrap_out'` (using WH-06 `state_transfer_in`/`out` for `quarantined → available`/`damaged`).

### `OQ-WH12-08` — Unknown / Unidentified SKU Handling
**Approved: Option A — Exception Hold Until SKU Identified**
- Unidentified items (`product_id IS NULL`) can be logged as hold/exception records placing the RMA in `exception_hold` without polluting WH-06 `inventory_balances`, until a supervisor/controller maps the `product_id` or cancels/disposes.

### `OQ-WH12-09` — Phase 1 Execution Roles
**Approved: Option A — Reuse Existing Canonical Roles**
- No new `returns_operator` role is created.
- `WH12_EXECUTE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`.
- `WH12_MANAGE_ROLES`: `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`.
- `WH12_READ_ROLES` / `WH12_NAV_ROLES`: `WH12_EXECUTE_ROLES` + `warehouse_owner`, `viewer`.

### `OQ-WH12-10` — Exclusion of Refunds, Credit Memos & Carrier Return-Label APIs
**Approved: Option A — Excluded from Phase 1**
- Customer refund/credit-memo processing and external carrier reverse-pickup/return-label APIs are excluded from WH-12 Phase 1.

---

## 3. Governance & Next-Step Confirmation
- **Schema design (`WH12-C01`) and implementation remain unstarted and unauthorized.**

---

## 4. Files Created or Modified
- Created: [wh12-b02-product-owner-decision-lock.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-12/wh12-b02-product-owner-decision-lock.md)
- Modified: [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
