# WH11-B02 — Product-Owner Decision Lock

**Module:** WH-11 — Dispatch / Shipping  
**Checkpoint:** `WH11-B02` — Product-Owner Decision Lock  
**Approval Date:** `2026-11-27`  
**Status:** **`LOCKED (OQ-WH11-01 – OQ-WH11-11)`**

---

## 1. Product Owner Approval Statement
On `2026-11-27`, the Product Owner explicitly approved **all 11 recommended Option A selections (`OQ-WH11-01` through `OQ-WH11-11`)** from [wh11-b01-workflows-and-business-rules.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-11/wh11-b01-workflows-and-business-rules.md).

This document formally locks those decisions for Phase 1 of **WH-11 — Dispatch / Shipping**. No decision was inferred, modified, or expanded beyond the Product Owner's explicit approval.

---

## 2. Locked Product-Owner Decisions (`OQ-WH11-01` – `OQ-WH11-11`)

### `OQ-WH11-01` — Shipment-to-Order Cardinality
**Approved: Option A — 1:1 Active Shipment per Outbound Order**
- An outbound order can have at most one non-cancelled active shipment.
- A replacement shipment may be created after the previous shipment is cancelled pre-dispatch.
- Phase 1 does not support multiple partial shipments for one order.

### `OQ-WH11-02` — Consolidated Carrier Load / Manifest Grouping
**Approved: Option A — Optional `dispatch_loads` Grouping**
- A dispatch load may group multiple shipments for carrier or dock handover.
- Individual shipments may dispatch without belonging to a load.
- Keep internal shipment records distinct from load/manifest grouping.

### `OQ-WH11-03` — Short-Closed Packed Order Eligibility
**Approved: Option A — Eligible After WH10 Readiness**
- Orders whose packing task is `packed`, including approved short-closed quantities, are eligible.
- All active packages must remain sealed.
- WH-11 must not fabricate missing packed or shipped quantities.
- No additional WH-11 supervisor approval gate is introduced by this decision.

### `OQ-WH11-04` — Consignee and Delivery-Address Ownership
**Approved: Option A — Capture on WH11 Shipments**
- Consignee, delivery address, and contact data are captured on WH-11 shipment records.
- WH-08 outbound orders remain unchanged.
- Fields remain nullable in Phase 1 as specified in B01.

### `OQ-WH11-05` — Manual Carrier and Tracking Capture
**Approved: Option A — Manual Capture; No Carrier APIs in Phase 1**
- Carrier, service, tracking/AWB, vehicle, and driver information may be captured manually.
- No external carrier API integration is included in Phase 1.
- Individual carrier/vehicle/tracking fields are not silently made mandatory beyond the approved B01 wording.

### `OQ-WH11-06` — Dock / Dispatch-Eligible Location Assignment
**Approved: Option A — Optional Dispatch Location**
- Dispatch-location assignment is optional.
- When assigned, the location must be active, belong to the same warehouse, and have `is_dispatch_eligible = true`.
- Dispatch is not blocked solely because a warehouse has no configured dispatch-eligible location.

### `OQ-WH11-07` — Package-Level LPN Scan Verification
**Approved: Option A — Per-Package Verification Required**
- Each package must be explicitly verified before dispatch confirmation.
- Verification must be attributable to the operator and time.
- Order-level confirmation alone cannot replace per-package verification.
- Any bulk verification UX must still preserve per-package verification evidence.

### `OQ-WH11-08` — Pre-Dispatch Cancellation and Non-Self Exception Handling
**Approved: Option A**
- Pre-dispatch cancellation is allowed.
- Cancellation releases package assignments for eligible re-shipment.
- Non-self exception resolution is required (`resolved_by <> reported_by`).
- Dispatched records remain strictly immutable.
- No post-dispatch cancellation or mutation is introduced.

### `OQ-WH11-09` — Internal Dispatch Summary vs PDF Manifest
**Approved: Option A — Internal JSON/UI Dispatch Summary**
- Phase 1 provides an internal dispatch summary and handover record.
- Server-side PDF/ZPL manifest generation is excluded from Phase 1.
- No document-rendering dependencies are added.

### `OQ-WH11-10` — Phase 1 RBAC Execution Role
**Approved: Option A — Reuse `picking_operator`**
- Reuse the existing `picking_operator` role for WH-11 Phase 1 dispatch execution.
- Align WH-11 role groups with the established WH-09/WH-10 reuse pattern.
- Do not create a `dispatch_operator` role or alter role schema as part of this decision.

### `OQ-WH11-11` — Shipment-to-Package Cardinality and Reassignment
**Approved: Option A**
- A shipment may contain multiple sealed packages (`1:N`).
- A package may belong to at most one active shipment at a time.
- Package reassignment is allowed only after the previous shipment is cancelled pre-dispatch.
- Shipment-to-package cardinality remains independent of shipment-to-order cardinality.

---

## 3. Explicit Phase 1 Exclusions & Boundaries
- **No double inventory deduction:** WH-09 `pick_out` remains the stock deduction boundary; WH-11 never mutates `inventory_balances` or emits `pick_out` ledger entries.
- **No upstream mutation:** WH-08 `outbound_orders`, WH-10 `pack_tasks`, and WH-10 `pack_packages` remain protected by their immutability triggers.
- **Excluded from Phase 1:** Partial/split shipments per order, live carrier APIs, rate shopping, server-side PDF/ZPL manifest/label generation, digital POD signature/photo capture, RMA/reverse logistics, and a dedicated `dispatch_operator` role.

---

## 4. Governance & Next-Step Confirmation
- Confirmed that no decision was inferred or altered from the Product Owner's explicit Option A approvals.
- **Schema design (`WH11-C01`) and implementation remain unstarted and unauthorized.**

---

## 5. Files Created or Modified
- Created: [wh11-b02-product-owner-decision-lock.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-11/wh11-b02-product-owner-decision-lock.md)
- Modified: [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
