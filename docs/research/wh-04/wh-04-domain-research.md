# Module 04 · Inbound & Receiving (WH-04) — Domain Research, Workflows & Business Rules

**Module / Process ID:** Module 04 / WH-04  
**Process Name:** Inbound & Receiving  
**Current Phase / Step:** Phase G · Step 01 — Final Sign-off & Module Closure  
**Status:** Complete / Approved (Phases A–G Signed Off; Closed Within Approved Scope)  
**Linked Documents:**
- [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md)
- [warehouse-operations-deep-dive-workbook.md](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md)
- [wh-01-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-01/wh-01-domain-research.md)
- [wh-02-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-02/wh-02-domain-research.md)
- [wh-03-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-03/wh-03-domain-research.md)
- [ux-master-instructions.md](file:///Users/webkorps/Desktop/new%20product/docs/design/ux-master-instructions.md)
- [api-conventions.md](file:///Users/webkorps/Desktop/new%20product/docs/architecture/api-conventions.md)

---

## 1. Existing-State Audit (Verified Implementation)

- **Module 00 (Identity, RBAC & Audit):** Canonical roles (`RoleSchema` in [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts)): `warehouse_admin`, `warehouse_owner`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `viewer`. Warehouse scope enforced via `RequestPrincipal` and `assertWarehouseScope` in [auth.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/middleware/auth.ts). Immutable `audit_logs` enforces append-only history ([0002_wh01_audit_immutability_trigger.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0002_wh01_audit_immutability_trigger.sql)).
- **Module 01 (Warehouse & Location):** [location.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh01/location.contract.ts) defines `receiving`, `dock`, `staging`, `quarantine`, and `storage` location types with `isReceivingEligible`, `isPutawayEligible`, and `isPickingEligible` flags.
- **Module 02 (Client & Contract):** [0003_wh02_client_contract_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0003_wh02_client_contract_setup.sql) enforces `(client_id, warehouse_id)` allocations (`client_warehouse_allocations.is_active`).
- **Module 03 (Product & Master Data):** [0006_wh03_product_master.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0006_wh03_product_master.sql) and [product.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh03/product.contract.ts) provide client-scoped `products` (`unit | kg | litre`, `draft | active | discontinued`), `product_uoms` (`base_quantity_multiplier`), `product_barcodes` (`(client_id, barcode_value)`), and ambiguity-safe `lookupBarcode`.
- **Module 04 Gap (Verified):** No inbound, ASN, PO, receipt/GRN, or inventory tables/APIs/screens exist yet.

---

## 2. Approved Product-Owner Decisions (`OQ-WH04`)

- **`OQ-WH04-01` — Blind Receiving (Approved):** Blind receiving (creating/counting a receipt without pre-existing ASN/PO expected quantities, or with expected quantities hidden during count) is allowed for `operations_supervisor`, `warehouse_manager`, `inventory_controller`, and `warehouse_admin`. Unrestricted blind-receiving authority is **not** granted to `receiving_operator` by default. Every blind-received session records `isBlindReceiving = true` and hides expected quantities on the operator counting screen so counts reflect physical reality.
- **`OQ-WH04-02` — Overage (Approved):** Excess quantity above expected may be recorded, must automatically create an `overage` discrepancy, and requires authorized supervisor/manager/controller approval before receipt completion. No universal percentage tolerance is invented.
- **`OQ-WH04-03` — Segregation of Duties (Approved):** `receiving_operator` may complete an **exact, discrepancy-free** receipt. Any receipt with discrepancies (shortage, overage, damage, unexpected SKU), shelf-life overrides, or exceptional approvals requires `operations_supervisor`, `warehouse_manager`, `inventory_controller`, or `warehouse_admin`. Both `receivedBy` and `approvedBy` are preserved in the audit trail; self-approval (`approvedBy === receivedBy`) is prevented by default.
- **`OQ-WH04-04` — Inventory Availability (Approved):** Receipt completion creates an `awaiting_putaway` handoff state for `acceptedQuantity`. Receipt completion does **not** make stock pickable; `WH-05` Putaway and `WH-06` Inventory Control own the authoritative inventory ledger transition. Receiving must not create a separate inventory ledger.
- **`OQ-WH04-05` — Dock and Yard (Approved):** Full dock-slot scheduling and yard gate-in/gate-out are deferred. Lightweight carrier, vehicle, and arrival/check-in details are included in Phase 1.

---

## 3. Inbound & Receiving State Model

An **Inbound Order** represents the expected (or ad-hoc) shipment from a client/supplier to a warehouse. Because one inbound order may arrive across **multiple deliveries/trucks**, each physical unloading event creates its own **Receiving Session / Receipt (GRN)**.

### 3.1 Inbound Order Lifecycle

```mermaid
stateDiagram-v2
    [*] --> draft: Create expected inbound
    draft --> expected: Release for receiving
    draft --> cancelled: Cancel
    expected --> arrived: Check in delivery
    expected --> cancelled: Cancel (no receipts)
    arrived --> receiving: Start receiving session
    receiving --> partially_received: Complete partial receipt
    partially_received --> arrived: Check in next delivery
    partially_received --> receiving: Start next receiving session
    partially_received --> completed: Close short (approved)
    receiving --> completed: Complete final/full receipt
```

| State | Meaning | Entry Conditions | Allowed Actions | Next States | Required Role | Editable? | Terminal? | Audit |
|---|---|---|---|---|---|---|---|---|
| `draft` | Planned inbound not yet visible on dock | Valid `clientId`, active `(clientId, warehouseId)` allocation | Edit header/lines, add/remove lines, Release, Cancel | `expected`, `cancelled` | `warehouse_admin`, `warehouse_manager`, `operations_supervisor`, `inventory_controller` | Yes | No | `inbound.create`, `inbound.update` |
| `expected` | Released to dock; awaiting arrival | At least 1 expected line (`expectedQty > 0`) | Check in delivery, edit non-received lines, Cancel | `arrived`, `cancelled` | Check-in: +`receiving_operator`; Edit/Cancel: planners | Header/unreceived lines | No | `inbound.release`, `inbound.cancel` |
| `arrived` | Delivery checked in with dock/receiving bay | Active `isReceivingEligible` location selected | Start receiving session | `receiving` | `receiving_operator`, supervisors, managers | Check-in metadata only | No | `inbound.check_in` |
| `receiving` | Active receiving session(s) in progress | Session started | Record counts/scans, submit receipt | `partially_received`, `completed` | `receiving_operator` + supervisors/controllers | No (expected lines frozen) | No | `receipt.start` |
| `partially_received` | >=1 receipt completed, open expected balance remains | Partial receipt completed | Check in next delivery, start next session, Close Short | `arrived`, `receiving`, `completed` | Close Short: supervisor/manager/controller | No | No | `inbound.close_short` |
| `completed` | All expected lines fulfilled or formally closed short | Zero open balance or approved short-close | Read-only + view receipts/audit | — | `WH04_READ_ROLES` | No | **Yes** | `inbound.complete` |
| `cancelled` | Inbound cancelled before any receipt completed | Zero completed receipts | Read-only + view audit | — | Planners (`reason` required) | No | **Yes** | `inbound.cancel` |

### 3.2 Receiving Session / Receipt (GRN) Lifecycle

| State | Meaning | Entry Conditions | Allowed Actions | Next States | Required Role | Terminal? | Audit |
|---|---|---|---|---|---|---|---|
| `in_progress` | Operator actively scanning/counting delivery at dock | Active `receivingLocationId` (`isReceivingEligible = true`) | Scan/add lines, record accepted/damaged/rejected qty, capture batch/serial/expiry, submit for completion, cancel session | `pending_approval`, `completed`, `cancelled` | `receiving_operator`, supervisor, controller, manager | No | `receipt.create`, `receipt.line_record` |
| `pending_approval` | Count submitted, but discrepancies or shelf-life overrides exist | >=1 discrepancy (`short`, `over`, `damaged`, `unexpected_sku`, `shelf_life_override`) | Review discrepancies, recount/adjust (before approval), Approve & Complete, Reject/Reopen | `completed`, `in_progress` | Approve: `operations_supervisor`, `warehouse_manager`, `inventory_controller`, `warehouse_admin` (non-self) | No | `receipt.submit_for_approval` |
| `completed` | Immutable GRN finalized; accepted qty handed off as `awaiting_putaway` | Exact match (by operator/supervisor) OR approved discrepancies (by non-self approver) | Read-only GRN + audit + Putaway handoff (`WH-05`) | — | Read: `WH04_READ_ROLES` | **Yes** | `receipt.complete` |
| `cancelled` | Unfinished dock session aborted before completion | Status is `in_progress` | Read-only + audit | — | Supervisor, controller, manager, admin (`reason` required) | **Yes** | `receipt.cancel` |

---

## 4. End-to-End Receiving Workflow (15-Step Journey)

1. **Create Expected Inbound:** Planner selects `warehouseId` (`active`) and `clientId` (active `client_warehouse_allocations`), sets `referenceType` (`PO | ASN | transfer | manual`) and `referenceNumber`.
2. **Select Client & Warehouse:** Backend enforces `assertWarehouseScope` and active client allocation.
3. **Add Expected Product Lines:** Select `active` `WH-03` products belonging to `clientId`, specify `expectedUom` and `expectedQuantity` (converted to `base_uom` for comparison).
4. **Save & Release Inbound:** Transition `draft` → `expected` so dock teams see the upcoming delivery.
5. **Arrival & Check-In:** When the truck arrives, operator/supervisor records optional `vehicleNumber`, `carrierName`, `arrivalTime`, and transitions `expected` → `arrived`.
6. **Confirm Receiving Location:** Select an `active` location in `warehouseId` with `isReceivingEligible = true` (e.g., `RECEIVING` bay or `DOCK`).
7. **Start Receiving Session:** Creates a `Receipt` in `in_progress` (or starts a **Blind Receiving** session if initiated by `operations_supervisor` / `warehouse_manager` / `inventory_controller` without an ASN/PO, setting `isBlindReceiving = true`).
8. **Identify Products (SKU / Barcode):** Operator scans barcode; `WH-03` resolves `(clientId, barcodeValue)` deterministically (or prompts disambiguation if blind-scanned across clients).
9. **Record Quantities & UOM:** Operator enters counted quantity and UOM (`unit`, `carton`, `pallet`, `kg`, `litre`).
10. **Convert to Base UOM:** System multiplies by `product_uoms.base_quantity_multiplier` using `WH-03` precision rules (integer for `unit`, up to 4 decimals for `kg`/`litre`).
11. **Split Accepted vs. Damaged / Held / Rejected:**
    - **Expected Quantity:** Quantity promised on the ASN/PO line.
    - **Physically Counted Quantity:** Total physical quantity observed at the dock (`accepted + damaged + rejected`).
    - **Accepted Quantity:** Good, conformant quantity handed off as `awaiting_putaway`.
    - **Damaged / Rejected Quantity:** Non-sellable quantity isolated to a `quarantine` location (`isPickingEligible = false`) or marked rejected-at-dock.
12. **Capture Batch, Serial & Expiry:** Prompted automatically from `WH-03` flags (`trackBatch`, `trackSerial`, `trackExpiry`). Multiple batches or serial lists may be captured as sub-entries under one receiving line.
13. **Review Discrepancies:** System compares `counted` vs. `expected` (and checks shelf life). Any variance routes the receipt to `pending_approval`.
14. **Complete Receipt:**
    - If **exact & discrepancy-free**: `receiving_operator` (or supervisor/manager/controller) completes immediately (`in_progress` → `completed`).
    - If **discrepancies/overrides exist**: non-self `operations_supervisor`, `warehouse_manager`, `inventory_controller`, or `warehouse_admin` reviews and approves (`pending_approval` → `completed`).
15. **Handoff to Putaway / Inventory (`WH-05` / `WH-06`):** Accepted quantities enter `awaiting_putaway` at `receivingLocationId` (visible as unputaway stock, **not** pickable).

---

## 5. Discrepancy Types and Exception Handling

| Exception / Discrepancy | Detection | Receiving Continues? | Scope Blocked | Required Reason / Evidence | Who May Resolve / Approve | Audit Event | Disposition / Handoff |
|---|---|---|---|---|---|---|---|
| **Shortage** | `counted < expected` on line | Yes | Receipt approval required (or inbound stays `partially_received`) | Mandatory reason if closing short | `operations_supervisor`, `warehouse_manager`, `inventory_controller`, `warehouse_admin` | `receipt.discrepancy`, `inbound.close_short` | Accept actual `acceptedQty`; short balance stays open or closed short |
| **Overage** | `counted > expected` on line | Yes | Receipt completion blocked until approved (`OQ-WH04-02`) | Mandatory reason + variance note | Supervisor, manager, controller, admin (non-self) | `receipt.discrepancy`, `receipt.approve` | Approved excess enters `awaiting_putaway`; rejected excess stays off-ledger |
| **Damaged Goods** | `damagedQty > 0` | Yes | Requires `quarantineLocationId` + approval | Mandatory damage reason/notes | Supervisor, manager, controller, admin (non-self) | `receipt.damage_recorded` | `damagedQty` isolated to `quarantine` (`isPickingEligible = false`) |
| **Wrong Product** | Scanned SKU does not match expected line | Yes (other lines) | Line flagged as `unexpected_sku` or rejected | Mandatory reason | Supervisor, controller, manager | `receipt.discrepancy` | Reject at dock or accept as unexpected line with approval |
| **Unexpected SKU** | Active `clientId` SKU arrived with no expected line | Yes | Receipt requires approval | Mandatory reason | Supervisor, controller, manager, admin | `receipt.unexpected_line` | Approved → `awaiting_putaway`; rejected → dock return |
| **Unknown Barcode** | Barcode not found in `WH-03` for `clientId` | Yes (other items) | That item cannot be received until registered | N/A | `inventory_controller` registers SKU/barcode in `WH-03` | `WH-03` `product.barcode_add` | Re-scan once registered |
| **Ambiguous Cross-Client Barcode** | Context-free scan matches >1 client | No (until disambiguated) | Scan prompt blocked until `clientId` selected | Operator selects client/inbound | Operator / Supervisor | — | Resolves to exact client SKU |
| **Missing Expected Inbound** | Truck arrives with no ASN/PO | Yes (if blind receiving authorized) | `receiving_operator` blocked; authorized role starts blind receipt | Blind-receiving reason | `operations_supervisor`, `warehouse_manager`, `inventory_controller`, `warehouse_admin` | `receipt.blind_start` | Counted blind (`isBlindReceiving = true`) & approved |
| **Duplicate Delivery / Submission** | Duplicate `idempotencyKey` or already-completed receipt | No duplicate created | Replay returns existing state or `409 CONFLICT` | N/A | System idempotency guard | `—` | Safe retry without double-counting |
| **UOM Mismatch** | Invalid UOM for product or fractional `unit` | No (line rejected) | Line save blocked (`400 VALIDATION_ERROR`) | N/A | Operator corrects UOM/quantity | — | Re-enter valid UOM/qty |
| **Batch / Serial / Expiry Mismatch** | Missing batch/expiry, duplicate serial, or `serials.length !== acceptedQty` | No (line rejected) | Line save blocked (`400 VALIDATION_ERROR`) | N/A | Operator captures exact batch/serial/expiry | — | Re-submit line |
| **Insufficient Remaining Shelf Life** | `(expiryDate - today) < minRemainingShelfLifeDays` | Yes (other lines) | Line blocked unless supervisor/controller overrides | Mandatory override reason | `inventory_controller`, `warehouse_manager`, `operations_supervisor` | `receipt.shelf_life_override` | Approved → `awaiting_putaway`; rejected → `quarantine`/reject |
| **Product Inactive / Discontinued** | `product.status !== 'active'` | Yes (other lines) | Line blocked (`409 CONFLICT`) | N/A | `inventory_controller` activates in `WH-03` (if valid) | — | Cannot receive against `draft`/`discontinued` |
| **Invalid / Inaccessible Location** | Location inactive, wrong warehouse, or `isReceivingEligible = false` | No (session start blocked) | Session blocked (`400`/`403`) | N/A | Supervisor selects valid `receiving` location | — | Re-select valid bay |

---

## 6. Product & Tracking Rules (WH-03 Reuse)

- All SKU, UOM, and barcode rules reuse `WH-03` without duplication:
  - Products must belong to `inbound.clientId` and have `status === 'active'`.
  - Quantities convert to `product.baseUom` via `product_uoms.base_quantity_multiplier` (`unit`: integer-only; `kg`/`litre`: up to 4 decimals).
  - **Multi-Lot / Multi-Serial Lines:** One receiving line (for a SKU) may contain multiple batch/expiry sub-entries (e.g., 60 units of Batch A exp 2027-06 + 40 units of Batch B exp 2027-09) or a list of unique serial numbers whose count equals `acceptedQuantity` (+ optional `damagedQuantity` serials).

---

## 7. Roles and Permission Matrix (Canonical Roles)

All routes enforce `assertWarehouseScope(principal, warehouseId)` and active `(clientId, warehouseId)` allocation.

| Role | Create/Edit Inbound | Release Inbound | Check In | Start Receiving | Record Counts/Scans | Blind Receiving | Approve Discrepancies | Complete Exact Receipt | Cancel Inbound/Session | View Audit |
|---|---|---|---|---|---|---|---|---|---|---|
| `warehouse_admin` | Yes | Yes | Yes | Yes | Yes | Yes | Yes (non-self) | Yes | Yes | Yes |
| `warehouse_manager` | Yes | Yes | Yes | Yes | Yes | Yes | Yes (non-self) | Yes | Yes | Yes |
| `operations_supervisor` | Yes | Yes | Yes | Yes | Yes | Yes | Yes (non-self) | Yes | Yes | Yes |
| `inventory_controller` | Yes | Yes | No | Yes | Yes | Yes | Yes (non-self) | Yes | Yes | Yes |
| `receiving_operator` | No | No | Yes | Yes | Yes | **No** | **No** | **Yes (exact only)** | No | Yes |
| `finance_manager` | Read | Read | No | No | No | No | No | No | No | Yes |
| `warehouse_owner` | Read | Read | No | No | No | No | No | No | No | Yes |
| `picking_operator` | No | No | No | No | No | No | No | No | No | No |
| `viewer` | Read | Read | No | No | No | No | No | No | No | Yes |

---

## 8. UX and Workspace Structure

Aligned with [ux-master-instructions.md](file:///Users/webkorps/Desktop/new%20product/docs/design/ux-master-instructions.md) and `@ops/ui`:
- **Navigation:** `Inbound & Receiving` (`/inbound`) under Operational Modules in `AppShell` (visible to `WH04_READ_ROLES`).
- **Screen 1 — Inbound List (`/inbound`):**
  - *Users:* Planners, Supervisors, Operators.
  - *Info & Actions:* `TableToolbar` (search `referenceNumber` / `vehicleNumber`, filter by `warehouseId`, `clientId`, `status`, `referenceType`), `DataTable`, `Pagination`, primary `Create Inbound` `Drawer`, secondary `Start Blind Receipt` `Drawer` (role-gated). Loading/empty/error/retry states.
- **Screen 2 — Inbound Detail (`/inbound/:inboundId`):**
  - *Info & Actions:* Header summary (client, warehouse, reference, status badge, check-in info), Tabs for `Expected Lines`, `Receipts / Deliveries`, and `Audit Log`. Actions: `Release`, `Check In`, `Start Receiving Session`, `Close Short`, `Cancel` (all role-gated).
- **Screen 3 — Receiving Session Workspace (`/inbound/receipts/:receiptId`):**
  - *Users:* `receiving_operator` (desktop or tablet/handheld-friendly responsive layout with large scan input & touch targets), Supervisors/Controllers.
  - *Main Task:* Scan barcode / select SKU → auto-resolve UOM & tracking prompts → enter accepted & damaged quantities + batch/serial/expiry → submit line. Shows expected vs. counted progress (hidden when `isBlindReceiving = true`).
  - *Discrepancy Review & Completion:* Highlights variances (`short`, `over`, `damaged`, `unexpected_sku`, `shelf_life_override`); allows `receiving_operator` to complete when exact, or routes to `Submit for Approval` → non-self supervisor/controller `Approve & Complete` confirmation with `reason`.

---

## 9. Concurrency, Idempotency and Audit

- **Optimistic Concurrency:** Receipt and receipt-line updates carry an expected `version` (or transactional `SELECT ... FOR UPDATE` row lock) so two operators scanning the same receipt simultaneously cannot overwrite each other's counts.
- **Idempotency:** Line submissions and receipt completion accept an `idempotencyKey` (and guard terminal status transitions `in_progress` / `pending_approval` → `completed` inside the DB transaction) so flaky dock Wi-Fi retries never create duplicate lines or duplicate GRNs.
- **Post-Completion Immutability:** Completed receipts cannot be edited, deleted, or cancelled in Phase 1. Future corrections require formal adjustment/reversal in `WH-06 Inventory Control`.
- **Immutable Audit Events (`audit_logs`):** `inbound.create`, `inbound.update`, `inbound.release`, `inbound.check_in`, `inbound.close_short`, `inbound.cancel`, `receipt.create`, `receipt.blind_start`, `receipt.line_record`, `receipt.discrepancy`, `receipt.shelf_life_override`, `receipt.submit_for_approval`, `receipt.approve`, `receipt.complete`, `receipt.cancel` — all recording `warehouseId`, `actorId`, `actorRole`, `requestId`, `previousValue`, `newValue`, and `reason`.

---

## 10. Inventory Handoff Boundary

- **Receiving (`WH-04`) Owns:** Expected inbound orders, delivery check-ins, receiving sessions, counted/accepted/damaged/rejected quantities, discrepancy records, and GRN completion status (`awaiting_putaway`).
- **Putaway (`WH-05`) & Inventory (`WH-06`) Own:** Authoritative stock ledger balances, movement from `receiving` bay to `storage`/`picking` bins, putaway confirmation, pickable availability, and inventory adjustments.

---

## 11. Open Questions & Acceptance Criteria

- **Remaining Open Questions:** None blocking Phase C schema planning (`OQ-WH04-01` through `OQ-WH04-05` are approved). Minor implementation details (e.g., exact GRN number format `GRN-YYYYMMDD-XXXX`) will be finalized in Phase C.
- **Workflow Acceptance Criteria (`AC-WH04-WF`):**
  - `AC-WH04-WF-01`: Inbound orders follow the defined state machine and enforce active warehouse, client allocation, and active product rules.
  - `AC-WH04-WF-02`: Multi-delivery partial receiving, blind receiving (hiding expected qty), overage approval, and non-self SoD are enforced on the backend.
  - `AC-WH04-WF-03`: Damaged goods route to `quarantine`, accepted goods hand off as `awaiting_putaway`, and completed receipts are immutable and idempotent.

---

## 12. Module Closure & WH-05 Handoff Sign-Off

- **Module Status:** **Complete / Approved** (Phases A–G complete; migrations `0001–0008` applied on local PostgreSQL; 18 backend endpoints in `wh04.routes.ts`; frontend routes `/inbound`, `/inbound/:inboundId`, `/inbound/receipts/:receiptId`; `69/69` workspace tests, build, typecheck, and lint passed; no automated browser E2E test executed).
- **WH-04 → WH-05 Handoff Contract:**
  - Accepted receipt quantities are exposed via stable `receipt_lines.id` identifiers with associated `receipt_line_tracking` records (batch/serial/expiry).
  - Accepted quantities transition strictly to `putaway_handoff_status = 'awaiting_putaway'` on GRN completion.
  - Damaged quantities require `quarantineLocationId`; rejected quantities are excluded from the accepted putaway handoff.
  - WH-04 does not create pickable or available inventory and does not implement WH-05 Putaway or WH-06 Inventory Control; WH-05 must consume `awaiting_putaway` receipt lines through its own workflow and ledger rules.
- **Closure Boundary:** WH-04 is closed within its approved scope. Future changes require a documented defect correction, a formally approved WH-04 change, or a downstream module integration requirement.
