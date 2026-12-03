# Backlog 07 (`R03`, `DM-04`) — Inbound Palletization, Container Unloading & Quality Control: Existing-State Audit

**Canonical Task Number:** Task #46 (next available after Task #45 Backlog 06 & QA Closure)  
**Source References:** `R03`, `DM-04`  
**Audit Date:** 2026-12-02

---

## 1. Repository & Canonical Register Verification
- Verified `docs/roadmap/phase-status-and-roadmap.md`: Tasks #39–#45 and the WMS Complete Functional QA & Stabilization campaign are closed/complete. **Task #46** is the next available canonical task number.

---

## 2. Classification of Existing vs. Missing Capabilities

### A. Already Implemented (Preserved Authoritative Owners)
1. **Receiving (`WH-04` — `inbound_orders`, `inbound_lines`, `receipts`, `receipt_lines`, `receipt_discrepancies`, `receipt_line_tracking`):**
   - PO/ASN intake, blind receiving, discrepancy capture, non-self approval, completion, and `WH-06` ledger posting (`awaiting_putaway`).
2. **Gate & Yard (`WMS-GATE01` — `gate_passes`, `gate_movements`):**
   - Gate registration, `vehicle_type: 'container'`, `security_seal_in`, dock assignment, and `gate_out`.
3. **Put-Away (`WH-05`), Inventory (`WH-06`), Damage (`WMS-DAMAGE01`), Work Orchestration (`WMS-WORK01`):**
   - `WH-05` owns putaway tasks; `WH-06` owns `inventory_balances` & `inventory_ledger_entries`; `WMS-DAMAGE01` owns damage incidents; `WMS-WORK01` already supports `receiving`, `putaway`, `damage_inspection`, and `gate_yard` categories.
4. **Product & Capacity Intelligence (`Task #44`, `Task #45`):**
   - `WH-03` provides multi-barcode resolution (`EAN13`, `UPC`, `GTIN14`, `ISBN`, `SSCC`) and `product_packaging_levels`; `CapacityService` provides dock/staging compatibility checks.

### B. Missing Capabilities (To Implement in Task #46)
1. **Inbound Container & Unloading Execution:** No dedicated `inbound_containers` or M:N `inbound_container_orders` linking containers to multiple inbound orders, seal verification, dock unloading lifecycle, or partial unloading tracking.
2. **Inbound Palletization (Dock LPN / Pallet Handling Units):** No `inbound_pallets` or `inbound_pallet_items` linking physical pallets (`pallet_number` / `sscc_code`) to `receipt_lines`, supporting single/mixed-SKU pallets, lot/expiry tracking, pallet closure, and controlled supervisor reopening.
3. **Configurable Inbound Quality Inspection:** No `inbound_qc_inspections` recording structured inspection checklists (`visual`, `packaging`, `quantity`, `temperature`, `lot_batch`, `expiry`, etc.), outcomes (`accepted`, `accepted_with_warning`, `rejected`, `partially_accepted`, `quarantined`, `awaiting_further_inspection`), and reconciliation summaries without directly mutating `inventory_balances`.

### C. Explicitly Outside Task #46
- Replacement `WH-04` receiving, `WH-06` inventory ledger, `WH-05` put-away, `WMS-GATE01` gate/yard, `WMS-WORK01` orchestration engine, robotics/conveyors, or automated supplier financial debits.
