# WH11-A01 — Domain Research & Existing-State Audit

**Module:** WH-11 — Dispatch / Shipping  
**Checkpoint:** `WH11-A01` — Domain Research & Existing-State Audit  
**Date:** `2026-11-27`  
**Readiness Verdict:** **`READY WITH BLOCKING DECISIONS`**

---

## 1. Executive Summary
This audit establishes the repository-grounded baseline for **WH-11 — Dispatch / Shipping** following the formal closure of **WH-10 — Packing & Cartonization** (`CLOSED WITH DOCUMENTED LIMITATIONS` in [wh10-g01-formal-module-closure.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh10-g01-formal-module-closure.md)).

**Key Conclusions:**
- **Zero existing WH-11 implementation:** There are no dispatch, shipment, manifest, carrier-handover, or tracking tables, Zod contracts, API routes, or frontend pages in the repository.
- **Strong upstream foundations:** WH-01 already models `dock` / `staging_bay` locations and `is_dispatch_eligible`; WH-08 models `outbound_orders` (with `shipping_notes`); WH-09 executes the irreversible `pick_out` inventory deduction; WH-10 produces `pack_tasks` (`status = 'packed'`) and `1:N` `pack_packages` (`status = 'sealed'`, indexed by `idx_pack_pkg_wh_dispatch`).
- **Critical immutability & data gaps:** Both `outbound_orders` (`released_to_picking`) and `pack_tasks` (`packed`) + `pack_packages` (`sealed`) are protected by PostgreSQL immutability triggers. WH-11 must record dispatch state in its own tables without mutating `outbound_orders`, `pack_tasks`, `pack_packages`, `inventory_balances`, or `inventory_ledger_entries`. Furthermore, `outbound_orders` currently lacks consignee/delivery-address/carrier/tracking fields.
- **Blocking Product-Owner Decisions:** 10 unresolved domain questions (`OQ-WH11-01`–`10`) must be resolved in Phase B (`WH11-B01` / `WH11-B02`) before schema design (`WH11-C01`).

---

## 2. Repository & Migration Evidence Reviewed
- Canonical roadmap & WH-10 closure: [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md), [wh10-g01-formal-module-closure.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh10-g01-formal-module-closure.md), [wh10-b02-product-owner-decision-lock.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh10-b02-product-owner-decision-lock.md), [wh10-c01-schema-and-migration-design.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh10-c01-schema-and-migration-design.md), [wh10-f01-live-integration-and-workflow-acceptance.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-10/wh10-f01-live-integration-and-workflow-acceptance.md).
- Database migrations `0001`–`0014`, specifically:
  - [0001_wh01_warehouse_location_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0001_wh01_warehouse_location_setup.sql): `warehouses.dock_count`, `locations.level_type` (`dock`, `staging_bay`), `locations.is_dispatch_eligible`.
  - [0007_wh04_inbound_receiving.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0007_wh04_inbound_receiving.sql): inbound `carrier_name` / `vehicle_number` pattern.
  - [0010_wh06_inventory_control.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0010_wh06_inventory_control.sql): `inventory_balances`, `inventory_ledger_entries`.
  - [0012_wh08_order_fulfillment.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0012_wh08_order_fulfillment.sql): `outbound_orders`, `outbound_order_lines`, `order_allocations`, `trg_outbound_orders_terminal_immutable`.
  - [0013_wh09_picking_execution.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0013_wh09_picking_execution.sql): `pick_tasks`, `pick_executions` (`pick_out`).
  - [0014_wh10_packing_execution.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0014_wh10_packing_execution.sql): `pack_tasks`, `pack_packages`, `idx_pack_pkg_wh_dispatch`, `trg_pack_tasks_terminal_immutable`, `trg_pack_packages_voided_immutable`.
- RBAC & Contracts: [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts), [packing.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh10/packing.contract.ts).

---

## 3. Existing WH-11 Capabilities & Gaps

| Area | Existing Repository State | Gap for WH-11 |
| --- | --- | --- |
| Dispatch / Shipment Tables | None (`0001`–`0014` end at WH-10 packing) | Need WH-11 shipment / dispatch / manifest / exception tables (pending B01/B02/C01) |
| Dispatch Dock / Staging Locations | `locations.level_type IN ('dock', 'staging_bay')` and `is_dispatch_eligible` in `0001` | Not yet linked to outbound shipment staging/loading workflows |
| Ready-to-Dispatch Packages | `pack_tasks.status = 'packed'` and `pack_packages.status = 'sealed'` (`idx_pack_pkg_wh_dispatch`) | Sealed packages are ready for dispatch, not yet dispatched |
| Consignee / Shipping Info | `outbound_orders.shipping_notes` only | Missing consignee, address, contact, shipping method, carrier, tracking #, documents |
| Carrier / Label / Tracking APIs | None | Out of Phase 1 unless approved; no integrations exist |
| RBAC Roles | `WH10_*_ROLES` reuse `picking_operator` | No `WH11_*_ROLES` or `dispatch_operator` role defined |
| Frontend Routes | `/warehouses` through `/packing` | No `/dispatch` or `/shipments` UI |

---

## 4. WH-08 → WH-09 → WH-10 → WH-11 Dependency Map
1. **WH-08 (`0012`):** `outbound_orders` (`released_to_picking`, immutable) + `order_allocations`.
2. **WH-09 (`0013`):** `pick_tasks` (`completed` / `short_closed`) + `pick_executions` commits `WH-06` `pick_out` (`inventory_balances` decremented).
3. **WH-10 (`0014`):** `pack_tasks` (`packed`) + `pack_packages` (`sealed`, LPN, optional weight/dimensions) with zero inventory mutation.
4. **WH-11 (Target):** Consumes `pack_tasks.status = 'packed'` and `pack_packages.status = 'sealed'` (plus WH-01 `is_dispatch_eligible` dock/staging locations) to record shipment/manifest/handover and custody transfer.

---

## 5. Inventory, Package, Order & Custody Boundaries
- **WH-09 `pick_out` Boundary Preserved:** Physical stock deduction already occurred in WH-09 (`pick_out`). WH-11 **must NOT** deduct `inventory_balances` or emit another `pick_out` ledger entry.
- **WH-10 Immutability Boundary Preserved:**
  - `trg_pack_tasks_terminal_immutable` (`0014`) blocks updates to `pack_tasks` once `status = 'packed'`.
  - `trg_pack_packages_voided_immutable` (`0014`) allows `sealed` `pack_packages` to transition only to `voided` before dispatch, not to a `dispatched` status on `pack_packages`.
  - `trg_outbound_orders_terminal_immutable` (`0012`) blocks updates to `outbound_orders` once `status = 'released_to_picking'`.
  - **Consequence:** WH-11 must track shipment/dispatch custody in WH-11 tables (e.g., `shipments` + `shipment_packages`), treating `pack_packages.status = 'sealed'` as "ready for dispatch" rather than "dispatched".

---

## 6. Proposed Dispatch Workflow Candidates (Proposals Only — Not Approved Rules)
1. **Candidate A — Order-Based Single-Shipment Dispatch:** One `shipment` per `packed` `outbound_order`, bundling all `sealed` `pack_packages` of that order, moving through `staged → loaded → dispatched` (with vehicle/carrier/handover confirmation).
2. **Candidate B — Multi-Order Consolidated Manifest / Carrier Load:** Multiple `packed` orders/packages grouped under a carrier `dispatch_manifest` / `load` at a `dock` (`is_dispatch_eligible = true`), supporting dock handover sign-off.
3. **Candidate C — Partial / Multi-Shipment Dispatch:** Allowing a subset of `sealed` packages on an order to dispatch separately (requires PO decision on whether partial dispatch is permitted in Phase 1).

---

## 7. Data Availability & Missing-Data Analysis
- **Available Today:** `warehouse_id`, `client_id`, `order_id`, `order_number`, `order_reference`, `priority`, `shipping_notes`, `pack_task_id`, `package_id`, `package_number`, `lpn_code`, `carton_type_code`, nullable `weight_kg` / `length_cm` / `width_cm` / `height_cm`, `sealed_at`, `locations` (`is_dispatch_eligible`).
- **Missing Today:** Consignee name, delivery address lines/city/state/postal/country, consignee phone/email, shipping method / service level, carrier code/name, tracking number / AWB, vehicle/driver/seal metadata, handover timestamp/pod notes, and shipping documents/manifests.

---

## 8. Exception & Recovery Research
Candidate exception scenarios requiring Phase B specification:
- **Failed handover / carrier no-show:** Shipment remains staged at dock; can be reassigned or cancelled before dispatch confirmation.
- **Damaged or missing sealed package at dock:** Needs exception hold + escalation/supervisor resolution (mirroring WH-09/WH-10 non-self resolution) and decision on whether void/repack in WH-10 is allowed before dispatch.
- **Package mismatch at loading scan:** LPN scan validation against manifest/shipment.
- **Dispatch cancellation / reversal:** Allowed before physical handover (`staged`/`loading`), disallowed after `dispatched` (immutable custody transfer).
- **Duplicate dispatch confirmation:** Prevented via `idempotency_key` + `request_fingerprint` + optimistic `version` locking.

---

## 9. RBAC & Warehouse-Isolation Findings
- No `WH11_*_ROLES` exist in [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts).
- WH-09 and WH-10 both reuse `picking_operator` for execution and `warehouse_admin` / `warehouse_manager` / `operations_supervisor` / `inventory_controller` for management.
- Warehouse/client tenant isolation (`user_warehouse_scopes`, `client_warehouse_allocations`) must be enforced identically across WH-11.
- Previously documented cross-module `RBAC_MATRIX.md` ambiguities remain open and were not modified in A01.

---

## 10. Future Integration Candidates & Explicit Exclusions
- **Future Candidates (Post-Phase 1 unless PO overrides):** Live carrier rate shopping, external carrier API label generation (ZPL/PDF), automated carrier tracking webhooks, EDI/ASN outbound 945/856 feeds, digital signature / photo Proof of Delivery (POD), and RMA / reverse logistics.

---

## 11. Product-Owner Questions (`OQ-WH11-01` – `OQ-WH11-10`)

| ID | Question | Options | Tradeoffs & Recommendation |
| --- | --- | --- | --- |
| `OQ-WH11-01` | Shipment-to-Order cardinality | **A:** 1:1 order-to-shipment (with optional manifest grouping) · **B:** 1:N partial shipments per order | **Recommend A** for Phase 1 simplicity, matching WH-10 single-order packing. |
| `OQ-WH11-02` | Consolidated carrier manifest / load | **A:** Support optional `dispatch_loads` / manifests grouping multiple shipments · **B:** Individual order shipments only | **Recommend A** if dock loading is batch-based, or **B** for minimal Phase 1; needs PO decision. |
| `OQ-WH11-03` | Short-closed packed orders eligibility | **A:** Eligible once `pack_tasks.status = 'packed'` (all active packages sealed) · **B:** Require supervisor sign-off on short-closed orders | **Recommend A** (consistent with WH-10 readiness rule). |
| `OQ-WH11-04` | Consignee & shipping address source | **A:** Capture/store shipping/consignee fields on WH-11 `shipments` (nullable/optional or required at dispatch) · **B:** Retroactively add to WH-08 `outbound_orders` | **Recommend A** to avoid reopening closed WH-08 schema/UI. |
| `OQ-WH11-05` | Carrier, vehicle, and tracking capture | **A:** Manual carrier name, tracking/AWB, vehicle/driver fields (optional/required at confirm) · **B:** Automated carrier APIs | **Recommend A** (manual operational capture in Phase 1). |
| `OQ-WH11-06` | Dock/staging location requirement | **A:** Optional `is_dispatch_eligible` dock/staging location on shipment · **B:** Mandatory dock assignment | **Recommend A** (optional, consistent with WH-09/WH-10 staging). |
| `OQ-WH11-07` | Package-level LPN scan verification at load | **A:** Optional or required LPN scan before dispatch confirm · **B:** Order-level confirm only | **Recommend A** (LPN verification prevents wrong-carton loading). |
| `OQ-WH11-08` | Pre-dispatch exception & unpack/repack | **A:** Allow cancelling pre-dispatch shipment & reporting non-self dispatch exceptions · **B:** Disallow cancellation once staged | **Recommend A** with non-self exception resolution. |
| `OQ-WH11-09` | Printable internal dispatch note / manifest | **A:** Internal JSON/UI dispatch summary only (no ZPL/PDF engine) · **B:** Server-side PDF manifest | **Recommend A** for Phase 1 (consistent with WH-10 internal LPN summary). |
| `OQ-WH11-10` | Phase 1 RBAC execution role | **A:** Reuse `picking_operator` for Phase 1 dispatch execution · **B:** Introduce new `dispatch_operator` role | **Recommend A** for Phase 1 role continuity unless PO wants dedicated dispatch role. |

---

## 12. Risks, Contradictions & Unresolved Dependencies
- **Immutability Trigger Constraint:** `outbound_orders`, `pack_tasks`, and `pack_packages` cannot be updated after their respective terminal/sealed states; WH-11 must own its own state machine.
- **Missing Consignee Data:** `outbound_orders` does not store delivery address or consignee details, so WH-11 must either capture them at shipment creation or define them as optional in Phase 1.
- **Role Continuity vs Separation:** Reusing `picking_operator` vs adding `dispatch_operator` impacts `roles.ts`, `AppShell.tsx`, and `RBAC_MATRIX.md`.

---

## 13. Readiness Verdict
**`READY WITH BLOCKING DECISIONS`**  
WH-11 is ready to proceed to **`WH11-B01` (Workflows & Business Rules)**, with Phase C (`WH11-C01`) blocked until `OQ-WH11-01`–`10` are locked by the Product Owner in `WH11-B02`.
