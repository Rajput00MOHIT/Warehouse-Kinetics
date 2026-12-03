# WH11-B01 — Workflows & Business Rules Proposal

**Module:** WH-11 — Dispatch / Shipping  
**Checkpoint:** `WH11-B01` — Workflows & Business Rules  
**Date:** `2026-11-27`  
**Readiness Verdict:** **`READY FOR WH11-B02`**

> [!NOTE]
> All workflows, state transitions, invariants, and recommendations in this document are **proposals only** pending Product-Owner approval in **`WH11-B02`**. No schema, migration, contract, RBAC, or application code changes were made in `WH11-B01`.

---

## 1. Mandatory Domain Separation: Core Relationships

### A. Shipment ↔ Order
- **Option A1 (Proposed): 1:1 Active Shipment per Outbound Order** (an order can have at most one non-cancelled `shipment`; if cancelled pre-dispatch, a replacement shipment can be created).
  - *Operational consequences:* Aligns with WH-09 single-order picking and WH-10 single-order packing; simple operator queue and dispatch confirmation.
  - *Data-integrity consequences:* Enforced via partial unique index `uq_shipments_active_order ON shipments(order_id) WHERE status <> 'cancelled'`.
  - *Risks:* Cannot split one packed order across two separate carrier trucks on different days.
- **Option A2: 1:N Multiple/Partial Shipments per Outbound Order.**
  - *Operational consequences:* Supports split deliveries when an order has many cartons across multiple vehicles.
  - *Data-integrity consequences:* Requires package-level remaining-to-ship tracking per order and complicates "when is the order fully dispatched?" checks.
- **Proposal:** Option A1 (`1:1` active shipment per order) for Phase 1, governed by **`OQ-WH11-01`**.

### B. Shipment ↔ Package (Independent of Shipment ↔ Order)
- **Option B1 (Proposed): 1:N Packages per Shipment, with Single Active Assignment per Package** (one shipment holds `1..N` sealed `pack_packages`, and each `pack_package` belongs to at most one non-cancelled/non-released shipment at a time, reassignable only if the prior shipment is cancelled pre-dispatch).
  - *Operational consequences:* Supports multi-carton orders (`WH-10` `1:N` cartons) while preventing a sealed carton from being double-dispatched.
  - *Data-integrity consequences:* Enforced via `shipment_packages` join table with `UNIQUE (package_id) WHERE is_active = true` (or `status <> 'cancelled'`).
  - *Risks:* A single carton cannot be split across two dispatches (physically impossible for a sealed LPN).
- **Option B2: 1:1 Single Package per Shipment.**
  - *Consequences:* Breaks multi-carton orders from WH-10 unless every carton becomes a separate shipment.
- **Proposal:** Option B1 (`1:N` packages per shipment, max 1 active shipment per package), governed independently by **`OQ-WH11-11`**.

### C. Shipment ↔ Load / Manifest
- **Option C1 (Proposed): Optional `dispatch_loads` / Manifest Grouping (`1:N` Shipments per Load)** — a `dispatch_load` (carrier manifest / dock load) optionally groups `1..N` `shipments` (across multiple orders) leaving on the same vehicle/carrier at a `dock`, while individual shipments can also dispatch directly if no load is needed.
  - *Operational consequences:* Keeps internal `shipments` (order custody) distinct from carrier `dispatch_loads` (vehicle/dock handover).
  - *Data-integrity consequences:* Nullable `load_id` on `shipments` referencing `dispatch_loads(id)`.
- **Option C2: Individual Shipments Only (No Load/Manifest Entity in Phase 1).**
  - *Consequences:* Simpler Phase 1 UI/API; carrier consolidation must be tracked externally.
- **Proposal:** Option C1 (or C2 if PO prefers minimal Phase 1), governed by **`OQ-WH11-02`**.

---

## 2. Proposed Operational Workflows & State Transitions

```text
WH-10 Ready (pack_tasks.status = 'packed', all active pack_packages.status = 'sealed')
  │
  ▼ [Create / Materialize Shipment]
[draft / staged] ──(Assign Dock / Load / Carrier)──▶ [loading] ──(Scan LPNs & Confirm)──▶ [dispatched] (Terminal / Immutable)
  │                                                      │
  ├──(Report Exception)───────────────────────────▶ [exception_hold] ──(Non-Self Resolve: reopen / cancel)
  │
  └──(Pre-Dispatch Cancel)────────────────────────▶ [cancelled] (Terminal; packages released for re-shipment)
```

### A. Dispatch Readiness
- **Prerequisites:** `outbound_orders.status = 'released_to_picking'`, `pack_tasks.status = 'packed'`, and every active (`status <> 'voided'`) `pack_packages` row for the order has `status = 'sealed'`.
- **Short-closed quantities:** Orders whose `pack_tasks.status = 'packed'` after WH-09/WH-10 short-closure are eligible (`OQ-WH11-03`). WH-11 never fabricates missing quantities.
- **Dock/Staging (`WH-01`):** Optional (or mandatory per `OQ-WH11-06`) assignment to an active `locations` row with `is_dispatch_eligible = true` in the same `warehouse_id`.
- **Revalidation:** At dispatch confirmation, the service re-verifies inside a `FOR UPDATE` transaction that `pack_tasks.status = 'packed'`, all linked `pack_packages` remain `sealed` (none voided), and no `open` dispatch exceptions exist.

### B. Shipment Preparation
- **Creation:** Materializes a `shipment` linked to `order_id`, `pack_task_id`, `warehouse_id`, `client_id`, and all `sealed` `pack_packages` for the order. Idempotent on active `order_id` (`OQ-WH11-01`).
- **Consignee & Carrier Data (`OQ-WH11-04`, `OQ-WH11-05`):** Captured on `shipments` (consignee name, address, contact, carrier name, service level, tracking/AWB, vehicle/driver) so immutable WH-08 `outbound_orders` is never mutated.

### C. Dispatch Execution
- **Queue & Execution:** Operators view ready-to-dispatch packed orders and staged shipments, claim/start loading, optionally/required scan each package `lpn_code` (`OQ-WH11-07`), optionally group into a `dispatch_load` (`OQ-WH11-02`), and submit **Confirm Dispatch** with an `idempotency_key` + `request_fingerprint`.
- **Custody Transfer:** `shipments.status` transitions to `dispatched` (`dispatched_by`, `dispatched_at`), immutable thereafter, with `audit_logs` (`source_system = 'wh11'`).

### D. Cancellation & Recovery
- **Pre-dispatch cancellation (`draft` / `staged` / `loading` / `exception_hold`):** Allowed with `cancel_reason` (`OQ-WH11-08`); releases `shipment_packages` (`is_active = false`) so the sealed cartons can be re-staged on a new shipment.
- **Post-dispatch (`dispatched`):** Strictly immutable; cannot be cancelled or altered.
- **Exceptions:** Missing, damaged-at-dock, wrong-LPN, or failed-handover exceptions place the shipment in `exception_hold`. Non-self supervisor resolution (`resolved_by <> reported_by`) supports `reopen` or `cancel`.

---

## 3. Proposed Business Invariants

| # | Proposed Invariant | Repository Evidence | Proposed Enforcement Layer | Unresolved PO Choice |
| --- | --- | --- | --- | --- |
| 1 | WH-11 never deducts `inventory_balances` or writes `pick_out` ledger entries. | `0013` `pick_out`, `0014` zero-inventory boundary | Service design + integration tests | None (locked by WH-09/WH-10) |
| 2 | WH-11 never mutates `outbound_orders`, `pack_tasks`, or `pack_packages`. | `0012` & `0014` immutability triggers | WH-11-owned tables + DB triggers | None |
| 3 | A `pack_package` cannot be dispatched twice concurrently. | `0014` `pack_packages` | Partial unique index on active `shipment_packages(package_id)` + `FOR UPDATE` | `OQ-WH11-11` |
| 4 | A shipment cannot dispatch unless WH-10 readiness + LPN scan (if required) + 0 open exceptions hold. | `0014` `idx_pack_pkg_wh_dispatch` | Service transaction revalidation | `OQ-WH11-03`, `OQ-WH11-07` |
| 5 | Package-to-shipment assignment is auditable and concurrency-safe. | `0001` `audit_logs` | `FOR UPDATE` lock + `audit_logs` | `OQ-WH11-11` |
| 6 | Dispatch confirmation is idempotent and protected against duplicate execution. | `0013`/`0014` `idempotency_key` + `request_fingerprint` | Unique index `(warehouse_id, idempotency_key)` + version lock | None |
| 7 | Warehouse & client isolation applies to every WH-11 entity and endpoint. | `0003` `client_warehouse_allocations`, `0005` `user_warehouse_scopes` | Composite tenant FKs + service scope guards | None |
| 8 | Cancellation and recovery preserve historical dispatch events. | `0014` void preservation | Soft status (`cancelled`) + immutable `dispatched` trigger | `OQ-WH11-08` |
| 9 | Short-closed quantities are never fabricated as packed/shipped. | `0013`/`0014` `short_closed` | Read-only snapshot from `pack_task_lines` | `OQ-WH11-03` |
| 10 | Distinct lifecycle states (`staged`, `loading`, `dispatched`, `exception_hold`, `cancelled`) are preserved. | `0013`/`0014` task state machines | DB `CHECK` constraints + trigger | `OQ-WH11-02` |

---

## 4. RBAC & Operational Roles Analysis
- **Option A (Proposed for Phase 1):** Reuse `picking_operator` in `WH11_EXECUTE_ROLES` and `WH11_READ_ROLES` (matching WH-09 and WH-10), while `WH11_MANAGE_ROLES` (`warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller`) governs cancellation, dock/load overrides, and non-self exception resolution, and `viewer` has read-only access.
- **Option B:** Introduce a new `dispatch_operator` role in `roles.ts` and `0005` / `RBAC_MATRIX.md`.
- Governed by **`OQ-WH11-10`**; no edits to `roles.ts` in `WH11-B01`.

---

## 5. Product-Owner Decision Packet (`OQ-WH11-01` – `OQ-WH11-11`)

### `OQ-WH11-01` — Shipment-to-Order Cardinality
1. **Question:** Can one outbound order have only one active shipment (`1:1`), or multiple partial shipments (`1:N`)?
2. **Why it matters:** Determines table uniqueness, partial-dispatch UI, and order-completion tracking.
3. **Options:** **Option A:** `1:1` active shipment per order (new shipment allowed only after pre-dispatch cancellation). **Option B:** `1:N` partial shipments per order.
4. **Operational consequences:** Option A keeps dock dispatch 1-step per packed order; Option B requires split-shipment selection and partial order-dispatch tracking.
5. **Data-model consequences:** Option A uses `UNIQUE (order_id) WHERE status <> 'cancelled'`; Option B removes that constraint and tracks per-package dispatch status.
6. **Risks & tradeoffs:** Option A cannot split one order across two trucks on different days without repacking; Option B adds UI/state complexity.
7. **Recommendation:** **Option A** (consistent with WH-10 single-order packing).
8. **Uncertain:** Whether any client requires split-truck dispatch for large single orders.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-02` — Consolidated Carrier Load / Manifest Grouping
1. **Question:** Should WH-11 support an optional `dispatch_loads` / manifest entity grouping multiple shipments onto one truck/carrier handover, or only individual order shipments?
2. **Why it matters:** Dock teams often load multiple orders onto one carrier trailer and sign off once per trailer.
3. **Options:** **Option A:** Optional `dispatch_loads` grouping `1..N` shipments (individual shipments can still dispatch standalone). **Option B:** Individual shipments only in Phase 1.
4. **Operational consequences:** Option A adds a `Loads / Manifests` tab and batch handover; Option B keeps Phase 1 focused on order shipments.
5. **Data-model consequences:** Option A adds `dispatch_loads` + nullable `shipments.load_id`; Option B omits `dispatch_loads`.
6. **Risks & tradeoffs:** Option A adds 1 extra table and UI workflow; Option B may require manual per-order clicks for multi-order pickups.
7. **Recommendation:** **Option A** (optional `dispatch_loads` with standalone shipment support).
8. **Uncertain:** Whether dock operators dispatch order-by-order or trailer-by-trailer.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-03` — Short-Closed Packed Order Eligibility
1. **Question:** Are orders whose `pack_tasks.status = 'packed'` with short-closed lines eligible for dispatch without additional supervisor sign-off?
2. **Why it matters:** Determines whether WH-11 blocks on upstream short-closes already approved in WH-09/WH-10.
3. **Options:** **Option A:** Eligible immediately once `pack_tasks.status = 'packed'` and all active packages are `sealed`. **Option B:** Require an extra WH-11 supervisor approval gate.
4. **Operational consequences:** Option A avoids redundant approval friction; Option B adds an approval step.
5. **Data-model consequences:** Option A checks `pack_tasks.status = 'packed'`; Option B adds `short_close_approved_by/at`.
6. **Risks & tradeoffs:** Option A trusts WH-09/WH-10 non-self short-close governance.
7. **Recommendation:** **Option A** (consistent with WH-10 closure).
8. **Uncertain:** Whether finance/customer-service sign-off is desired before shipping short orders.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-04` — Consignee & Delivery-Address Ownership
1. **Question:** Where should consignee, delivery address, and contact fields be stored in Phase 1?
2. **Why it matters:** `outbound_orders` (`0012`) currently has only `shipping_notes TEXT`.
3. **Options:** **Option A:** Store optional/nullable consignee, address, and contact fields on WH-11 `shipments`. **Option B:** Add consignee/address columns retroactively to WH-08 `outbound_orders`.
4. **Operational consequences:** Option A keeps closed WH-08 untouched; Option B requires modifying WH-08 contracts, API, and UI.
5. **Data-model consequences:** Option A puts `consignee_name`, `delivery_address_*`, `consignee_phone/email` on `shipments`; Option B alters `0012` schema.
6. **Risks & tradeoffs:** Option A enters shipping details at dispatch (or leaves optional for internal/3PL pickup).
7. **Recommendation:** **Option A** (capture on WH-11 `shipments`, nullable in Phase 1).
8. **Uncertain:** Whether consignee fields should be required before `Confirm Dispatch`.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-05` — Manual Carrier & Tracking Capture vs Carrier APIs
1. **Question:** Should Phase 1 capture carrier, service level, vehicle/driver, and tracking/AWB manually, or integrate live carrier APIs?
2. **Why it matters:** Carrier APIs require external credentials, rate contracts, and label engines.
3. **Options:** **Option A:** Manual carrier/vehicle/tracking capture (optional or required at confirm) with zero external carrier APIs. **Option B:** Integrate external carrier APIs in Phase 1.
4. **Operational consequences:** Option A works immediately for any carrier/3PL fleet; Option B introduces external integration dependencies.
5. **Data-model consequences:** Option A stores `carrier_name`, `service_level`, `tracking_number`, `vehicle_number`, `driver_name` on `shipments`/`dispatch_loads`.
6. **Risks & tradeoffs:** Option A requires manual tracking entry.
7. **Recommendation:** **Option A**.
8. **Uncertain:** Which fields (e.g., `carrier_name` or `vehicle_number`) are mandatory at dispatch confirmation.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-06` — Dock / Dispatch-Eligible Location Assignment
1. **Question:** Is assigning a `locations` row (`is_dispatch_eligible = true`) optional or mandatory before dispatch?
2. **Why it matters:** WH-01 already defines `is_dispatch_eligible` on `locations`.
3. **Options:** **Option A:** Optional `dispatch_location_id` validated against `locations(id, warehouse_id)` where `is_dispatch_eligible = true` and `status = 'active'`. **Option B:** Mandatory dock location before loading/dispatch.
4. **Operational consequences:** Option A supports warehouses without configured dock locations; Option B enforces dock-level tracking.
5. **Data-model consequences:** Nullable vs `NOT NULL` `dispatch_location_id` on `shipments`.
6. **Risks & tradeoffs:** Option B blocks dispatch if a warehouse hasn't configured `is_dispatch_eligible` bays.
7. **Recommendation:** **Option A** (optional, consistent with WH-09/WH-10 `staging_location_id`).
8. **Uncertain:** Whether multi-dock warehouses require dock-level reporting in Phase 1.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-07` — Package-Level LPN Scan Verification at Loading
1. **Question:** Must operators scan/verify each sealed package LPN before dispatch confirmation?
2. **Why it matters:** Prevents shipping the wrong carton or leaving a carton behind at the staging bay.
3. **Options:** **Option A:** Support explicit per-package LPN verification (`verified_at` / `verified_by` on `shipment_packages`), required before `Confirm Dispatch`. **Option B:** Order-level dispatch confirmation without per-package scan.
4. **Operational consequences:** Option A adds 1 scan/verify step per carton; Option B is faster but risks missed cartons.
5. **Data-model consequences:** `verified_by`, `verified_at` columns on `shipment_packages`.
6. **Risks & tradeoffs:** Option A improves accuracy at the cost of 1 click/scan per carton.
7. **Recommendation:** **Option A**.
8. **Uncertain:** Whether bulk "Verify All" in UI is acceptable alongside individual LPN scan.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-08` — Pre-Dispatch Cancellation & Non-Self Exception Handling
1. **Question:** Should WH-11 allow pre-dispatch cancellation (releasing packages) and non-self supervisor exception resolution?
2. **Why it matters:** Damaged/missing cartons at the dock need safe recovery without mutating WH-06 inventory or post-dispatch records.
3. **Options:** **Option A:** Allow cancellation before `dispatched` + non-self exception resolution (`reopen` / `cancel`); `dispatched` is strictly immutable. **Option B:** Disallow cancellation once staged.
4. **Operational consequences:** Option A enables dock recovery; Option B leaves stuck shipments.
5. **Data-model consequences:** `dispatch_exceptions` with `chk_dispatch_exc_non_self (resolved_by IS NULL OR resolved_by <> reported_by)` + terminal immutability trigger on `dispatched` / `cancelled`.
6. **Risks & tradeoffs:** None significant; mirrors WH-09/WH-10 governance.
7. **Recommendation:** **Option A**.
8. **Uncertain:** None.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-09` — Internal Dispatch Summary vs PDF Manifest Generation
1. **Question:** Should Phase 1 provide an internal JSON/UI dispatch summary & handover record only, or server-side PDF/ZPL manifest generation?
2. **Why it matters:** PDF/ZPL engines add external rendering dependencies.
3. **Options:** **Option A:** Internal JSON/UI dispatch summary & handover record only (consistent with WH-10 internal LPN summary). **Option B:** Server-side PDF manifest generation.
4. **Operational consequences:** Option A keeps Phase 1 lean and browser-printable; Option B requires PDF templating.
5. **Data-model consequences:** Option A needs no blob/document storage.
6. **Risks & tradeoffs:** Option A defers formatted carrier paperwork to post-Phase 1.
7. **Recommendation:** **Option A**.
8. **Uncertain:** Whether carrier drivers require a printed PDF handover slip in Phase 1.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-10` — Phase 1 RBAC Execution Role
1. **Question:** Should WH-11 reuse `picking_operator` for Phase 1 dispatch execution, or introduce a dedicated `dispatch_operator` role?
2. **Why it matters:** Affects `roles.ts`, `user_roles`, `RBAC_MATRIX.md`, and frontend navigation.
3. **Options:** **Option A:** Reuse `picking_operator` for Phase 1 dispatch execution (`WH11_*_ROLES` aligned with `WH09`/`WH10`). **Option B:** Introduce a new `dispatch_operator` role.
4. **Operational consequences:** Option A lets existing warehouse operators execute packing & dispatch seamlessly; Option B enforces strict separation of duties.
5. **Data-model consequences:** Option B requires updating `RoleSchema` and `0005` / `RBAC_MATRIX.md` seed/role definitions.
6. **Risks & tradeoffs:** Option A defers dedicated dispatch-only role separation; Option B requires provisioning new user accounts/roles.
7. **Recommendation:** **Option A** for Phase 1 continuity (or **Option B** if PO wants dedicated dispatch role separation).
8. **Uncertain:** Whether existing deployments have separate dock staff accounts.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

### `OQ-WH11-11` — Shipment-to-Package Cardinality & Reassignment
1. **Question:** Can a shipment contain multiple sealed packages (`1:N`), and can a package belong to more than one active shipment at a time?
2. **Why it matters:** Keeps package custody distinct from order-to-shipment cardinality (`OQ-WH11-01`).
3. **Options:** **Option A:** `1:N` sealed packages per shipment, with at most **1 active shipment per package** (reassignment allowed only after prior shipment is `cancelled` pre-dispatch). **Option B:** `1:1` one package per shipment.
4. **Operational consequences:** Option A handles multi-carton orders cleanly and prevents double-dispatching a carton.
5. **Data-model consequences:** `shipment_packages` join table with `UNIQUE (package_id) WHERE is_active = true`.
6. **Risks & tradeoffs:** None; physically accurate custody model.
7. **Recommendation:** **Option A**.
8. **Uncertain:** None.
9. **PO Selection:** `[ ] Option A (Recommended)   [ ] Option B`

---

## 6. Readiness Verdict
**`READY FOR WH11-B02`**  
All workflows, relationship separations, invariants, and 11 Product-Owner decisions (`OQ-WH11-01`–`11`) are prepared for **`WH11-B02` (Product-Owner Decision Lock)**.
