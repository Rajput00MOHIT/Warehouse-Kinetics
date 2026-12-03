# WH12-B01 — Workflows & Business Rules Proposal

**Module:** WH-12 — Returns & Reverse Logistics (RMA)  
**Checkpoint:** `WH12-B01` — Workflows & Business Rules Proposal  
**Date:** `2026-11-27`  
**Readiness Verdict:** **`READY FOR WH12-B02`**

> [!NOTE]
> All workflows, state transitions, invariants, role proposals, and recommendations in this document are **proposals only**. No Product-Owner decisions have been locked, and no SQL migrations, contracts, backend code, RBAC rules, or frontend screens were created or modified in `WH12-B01`.

---

## 1. Preflight Evidence & Canonical Roadmap Status
- **Roadmap Gate:** [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md) confirms `WH12-A01` is complete (`READY WITH BLOCKING DECISIONS`) and `WH12-B01` is the current authorized checkpoint.
- **Sources Reconciled:** [wh12-a01-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-12/wh12-a01-domain-research-and-existing-state-audit.md), [wms-rd-01-operational-research-discovery.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wms-rd-01-operational-research-discovery.md), [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md), and migrations `0007` (WH-04), `0010` (WH-06), `0012` (WH-08), `0013` (WH-09), `0014` (WH-10), `0015` (WH-11).

---

## 2. Existing-State Summary (from `WH12-A01`)
- Zero RMA/return tables, contracts, API routes, or UI exist today.
- Reusable foundations: WH-06 `inventory_balances` (`available`, `quarantined`, `blocked`, `damaged`) and `inventory_ledger_entries`; WH-01 `locations` (`dock`, `staging_bay`, `quarantine`); WH-03 `products` (`track_batch`, `track_serial`, `track_expiry`); WH-08/WH-11 read-only `outbound_orders`, `shipments`, and `pack_packages` (`lpn_code`); established `idempotency_key` + `request_fingerprint` + optimistic `version` + non-self approval patterns.

---

## 3. Domain Boundaries & Ownership Model (Non-Negotiable)
- **WH-06 (Inventory Control & Ledger):** Remains the sole authority for `inventory_balances` and `inventory_ledger_entries`. Returned goods **never** become `available` on physical receipt; they enter `quarantined` (or await disposition) and move to final states (`available`, `damaged`, `blocked`, or leave custody via `scrap`/`RTV`) only through WH-06-authorized ledger operations.
- **WH-08 (Outbound Orders):** Immutable once terminal (`released_to_picking`/`cancelled`). WH-12 may reference `outbound_orders(id)` read-only but never mutates order lines or quantities.
- **WH-09 (Picking):** `pick_out` ledger entries and `pick_executions` are immutable; returns are new reverse-logistics events, never picking reversals.
- **WH-10 (Packing):** Historical `pack_tasks` and `pack_packages` are never mutated. Returned LPNs/packages may be referenced for RTO matching without altering WH-10 records.
- **WH-11 (Dispatch / Shipping):** Dispatched `shipments` are immutable; WH-12 may reference `shipments(id)` read-only for RTO/customer return traceability.
- **WH-04 (Inbound / Receiving):** PO/ASN supplier receiving is not overloaded for customer/RTO returns.

---

## 4. End-to-End Operational Workflows (Proposed)

### A. Return Authorization / Intake
- **Actors:** Warehouse Manager / Supervisor / Inventory Controller (pre-authorized RMA) or Receiving Operator (unplanned/blind intake if permitted by `OQ-WH12-01`).
- **Channel Distinction:** `return_type` distinguishes `customer_return` vs `carrier_rto` (`OQ-WH12-02`).
- **Reference Linking:** Optional or mandatory `order_id` / `shipment_id` belonging to the same `(warehouse_id, client_id)` (`OQ-WH12-03`). Blind returns (`no order/RMA`) enter `exception_hold` until client/SKU is identified (`OQ-WH12-08`).
- **Validation:** Enforce `client_warehouse_allocations`, duplicate-RMA-reference guard, and `idempotency_key`.

### B. Physical Return Receipt
- **Actors:** `receiving_operator` (or `WH12_EXECUTE_ROLES` per `OQ-WH12-09`).
- **Execution:** Operator records actual received SKUs, `received_base_qty`, `batch_number` / `serial_number` / `expiry_date` (matching `WH-03` tracking rules), condition notes, and staging/quarantine `location_id`.
- **Edge Cases:**
  - *Partial receipt:* RMA remains open (`partially_received` / `received`) for remaining expected lines or supervisor short-close.
  - *Over-receipt / unexpected SKU:* Flagged as discrepancy/exception (`over_return` / `unexpected_sku`); never silently credited to `available` stock.
  - *Unknown SKU:* Held in `exception_hold` without posting to `inventory_balances` until identified (`OQ-WH12-08`).
  - *Unsafe / contaminated / damaged:* Routed directly to `quarantined` / `damaged` staging; cannot be fast-tracked to `available`.
- **Ledger Timing (`OQ-WH12-04`):** Proposed **Option A** posts `return_receipt` into WH-06 `quarantined` upon physical receipt confirmation (with `idempotency_key` + `request_fingerprint`).

### C. Inspection & Grading
- **Actors:** Inspector (`receiving_operator` or `inventory_controller` / `operations_supervisor`).
- **Verification:** Condition of product & outer packaging, `batch_number` / `serial_number` / `expiry_date` validation (expired stock cannot be graded `A` / restockable), and quantity reconciliation (`inspected_qty <= received_qty`).
- **Proposed Grades (`OQ-WH12-05`):**
  - `grade_a_sellable` — Intact, unexpired, sellable condition → eligible for `restock` (`available`).
  - `grade_b_rework` — Damaged packaging / needs relabeling or rework → `quarantined` / `rework`.
  - `grade_c_damaged` — Functional/cosmetic damage → `damaged` / `blocked` or `RTV`.
  - `grade_d_scrap` — Unusable, expired, or contaminated → `scrap` / `dispose`.
- **Escalation & Non-Self Approval (`OQ-WH12-06`):** Supervisor/controller approval (`approved_by <> inspected_by`) required before posting `restock` (`available`), `scrap`, or `RTV` dispositions.

### D. Disposition Paths
| Disposition | Required Evidence & Approval | WH-06 Stock State & Ledger Impact | Custody / Reversibility |
| --- | --- | --- | --- |
| **Restock (`restock_available`)** | `grade_a_sellable`, non-expired, non-self supervisor/controller approval | Transfers `quarantined → available` (or posts `return_restock` `+qty` to `available`) | Remains in warehouse (`available`); reversible only via WH-06 adjustment/state transfer |
| **Quarantine (`keep_quarantined`)** | Inspection notes / hold reason | Remains in `quarantined` (no `available` credit) | Held pending client/QA review; re-openable for re-inspection |
| **Damaged / Blocked (`mark_damaged` / `block`)** | Damage reason + condition notes | Transfers `quarantined → damaged` or `blocked` | Restricted in warehouse; reversible via WH-06 state transfer |
| **Return to Vendor (`rtv`)** | `grade_c/d` or supplier defect + non-self approval | Deducts `quarantined`/`damaged` (`return_to_vendor` `-qty`) | Leaves warehouse custody (terminal) |
| **Repair / Rework (`rework`)** | `grade_b_rework` + rework notes | Remains `quarantined` / `blocked` until rework passes re-inspection | Re-openable to `grade_a` after rework |
| **Scrap / Destruction (`scrap`)** | `grade_d_scrap` + non-self approval + reason | Deducts `quarantined`/`damaged` (`return_scrap` `-qty`) | Terminal destruction/write-off |
| **Client Claim (`client_claim`)** | Carrier/client claim ref + non-self approval | Remains `blocked`/`damaged` or written off via WH-06 | Terminal or claim-settled |

### E. Closure & Audit
- **Closure Preconditions:** Every received line is fully dispositioned (`SUM(dispositioned_qty) == received_base_qty`), 0 `open` exceptions remain, and any unreceived expected lines are explicitly short-closed/cancelled.
- **Audit & Reconciliation:** Full traceability from `rma_requests` → `return_receipts` → `return_inspections` → `return_dispositions` → WH-06 `inventory_ledger_entries` → `audit_logs`.

---

## 5. Proposed State Machines & Transitions

```text
[expected] ──(Physical Receipt)──▶ [received / partially_received] ──(Start Inspection)──▶ [inspecting]
    │                                        │                                                  │
    │ (Pre-Receipt Cancel)                   │ (Unknown/Over-Return/Mismatch)                   ▼
    ▼                                        ▼                                          [dispositioned] (Terminal)
[cancelled] (Terminal)               [exception_hold] ──(Non-Self Resolve)──────────────────────▲
```

| Entity | From State | Trigger / Action | Role | Preconditions & Validation | To State | Approval? | WH-06 Ledger? | Reversible? | Audit Event |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RMA | `—` | Create RMA | Manage / Execute | Valid `(warehouse_id, client_id)`, optional order/shipment | `expected` | No | No | Yes (cancel) | `rma.created` |
| RMA | `expected` | Cancel RMA | Manage | `received_qty == 0`, `cancel_reason` | `cancelled` | No | No | No | `rma.cancelled` |
| RMA / Receipt | `expected` / `partially_received` | Confirm Receipt | Execute | `idempotency_key`, `qty > 0`, tracking valid | `received` / `partially_received` | No | Yes (`+quarantined` if `OQ-WH12-04` A) | No (use disposition/reversal) | `rma.receipt_confirmed` |
| RMA | `received` / `partially_received` | Start / Submit Inspection | Execute / Manage | `inspected_qty <= received_qty`, expiry/grade check | `inspecting` | Non-self for A/D/RTV | No | Yes (re-inspect) | `rma.inspected` |
| RMA | `inspecting` | Confirm Disposition | Manage (non-self) | `approved_by <> inspected_by`, all qty accounted | `dispositioned` | Yes (non-self) | Yes (state transfer or out) | No (terminal) | `rma.dispositioned` |
| RMA | Any non-terminal | Report Exception | Execute / Manage | `reason`, `exception_type` | `exception_hold` | No | No | Via resolve | `rma.exception_reported` |
| Exception | `open` | Resolve Exception | Manage | `resolved_by <> reported_by` | `reopened` / `cancelled` | Yes (non-self) | No | No | `rma.exception_resolved` |

### Core Proposed Invariants
1. **No duplicate receipt or disposition posting:** Enforced via `(warehouse_id, idempotency_key)` + `request_fingerprint` + optimistic `version`.
2. **No `available` stock before approved disposition:** Receipt enters `quarantined` (never `available`).
3. **No self-approval:** `approved_by <> inspected_by` for restock/scrap/RTV; `resolved_by <> reported_by` for exceptions.
4. **Strict tenant/warehouse isolation:** `client_warehouse_allocations` and `user_warehouse_scopes` enforced on all entities.
5. **Zero upstream mutation:** `outbound_orders`, `pick_executions`, `pack_tasks`, `pack_packages`, and `shipments` are read-only references.
6. **WH-06 ledger ownership:** WH-12 invokes WH-06 ledger/balance services rather than mutating balances directly.
7. **No silent closure:** `dispositioned` requires `SUM(dispositioned_qty) == received_base_qty` and 0 open exceptions.

---

## 6. Product-Owner Decision Packet (`OQ-WH12-01` – `OQ-WH12-10`)

### `OQ-WH12-01` — Pre-Authorized RMA vs Unplanned / Blind Returns
1. **Exact Question:** Are both **pre-authorized RMAs** and **unplanned/blind returns** (arriving without a prior RMA) permitted in Phase 1?
2. **Why It Matters:** Real 3PL docks frequently receive unannounced carrier RTOs or customer parcels without prior portal entry.
3. **Option A:** Support both pre-authorized RMAs (`expected`) and unplanned/blind intake (created directly at dock receipt; held in `exception_hold` if SKU/client is unknown).
4. **Option B:** Require a pre-authorized RMA before any dock receipt is permitted.
5. **Operational Consequences:** Option A prevents dock bottlenecks; Option B forces supervisors to create RMAs before operators can log arrivals.
6. **Data-Integrity Consequences:** Option A allows `rma_requests` to start in `expected` or `received`; Option B requires `expected` first.
7. **RBAC / Audit Consequences:** Option A logs `is_unplanned = true` and `created_by` for audit.
8. **Risks:** Option A risks unlinked returns if operators skip searching existing RMAs; mitigated by optional `order_id`/`shipment_id` lookup.
9. **Recommendation (Phase 1):** **Option A**.
10. **Supporting Evidence:** Mirrors WH-04 blind-receiving support (`is_blind_receiving` in `0007`).
11. **Uncertain:** Whether any client contract strictly forbids blind returns.
12. **PO Selection:** **`PENDING`**

### `OQ-WH12-02` — Customer Returns vs Carrier / RTO Return Unification
1. **Exact Question:** Are **Customer Returns** and **Carrier/RTO Returns** unified under one RMA workflow (distinguished by `return_type` / `source_channel`)?
2. **Why It Matters:** Avoids building two parallel return pipelines while preserving reporting/operational distinction.
3. **Option A:** Unified RMA workflow with explicit `return_type IN ('customer_return', 'carrier_rto')` and optional `shipment_id` / `lpn_code` reference.
4. **Option B:** Separate modules/workflows for Customer RMA vs Carrier RTO.
5. **Operational Consequences:** Option A shares intake, inspection, and WH-06 disposition screens; Option B duplicates UI/API.
6. **Data-Integrity Consequences:** Option A stores `return_type` on `rma_requests` (`CHECK` constraint).
7. **RBAC / Audit Consequences:** Unified audit trail with `return_type` filter.
8. **Risks:** Low; RTO-specific fields (e.g. `carrier_name`, `tracking_number`) remain nullable.
9. **Recommendation (Phase 1):** **Option A**.
10. **Supporting Evidence:** WH-11 `shipments` already provides `shipment_id` + `tracking_number` for RTO matching.
11. **Uncertain:** Whether RTOs ever skip inspection and auto-restock (not recommended without inspection).
12. **PO Selection:** **`PENDING`**

### `OQ-WH12-03` — Original Order / Shipment Linkage & Over-Return Rules
1. **Exact Question:** Is linkage to an original `outbound_order` / `shipment` optional or mandatory, and is over-return (> shipped qty) blocked or routed to exception?
2. **Why It Matters:** Blind returns or legacy orders may lack system order IDs, and customers sometimes return extra/wrong items.
3. **Option A:** `order_id` and `shipment_id` are **optional** (validated within same `(warehouse_id, client_id)` when provided); if received qty exceeds original shipped/packed qty, log an `over_return` exception (`exception_hold`) rather than silently dropping physical stock.
4. **Option B:** `order_id` mandatory and over-returns hard-blocked (`409`).
5. **Operational Consequences:** Option A allows physical dock intake of discrepancies; Option B blocks dock intake on data mismatches.
6. **Data-Integrity Consequences:** Nullable `order_id`, `shipment_id` FKs with tenant check.
7. **RBAC / Audit Consequences:** Over-return requires supervisor exception resolution (`resolved_by <> reported_by`).
8. **Risks:** Over-return could be abused if not gated by non-self approval; mitigated by `exception_hold`.
9. **Recommendation (Phase 1):** **Option A**.
10. **Supporting Evidence:** Consistent with WH-04 discrepancy-hold pattern (`receiving_discrepancies`).
11. **Uncertain:** Exact tolerance policy per client.
12. **PO Selection:** **`PENDING`**

### `OQ-WH12-04` — Inventory Ledger Posting Timing (Receipt vs Disposition)
1. **Exact Question:** When does returned stock enter WH-06 `inventory_balances`: upon **physical receipt** into `quarantined`, or only upon **final disposition**?
2. **Why It Matters:** Determines whether physical stock in the returns cage is visible in WH-06 `quarantined` inventory immediately upon dock receipt.
3. **Option A:** Post into WH-06 `inventory_balances` with `stock_state = 'quarantined'` upon **physical receipt** (for identified SKUs), then transfer/adjust upon **disposition**.
4. **Option B:** Defer all WH-06 ledger entries until **final disposition** (return cage is off-ledger until graded).
5. **Operational Consequences:** Option A gives immediate visibility of quarantined physical stock in WH-06; Option B hides received returns from WH-06 until inspected.
6. **Data-Integrity Consequences:** Option A requires a `quarantine_location_id` (or returns staging location) at receipt and uses WH-06 state transfer on disposition.
7. **RBAC / Audit Consequences:** Both require `idempotency_key`; Option A ensures physical custody matches WH-06 balances immediately.
8. **Risks:** Option A requires `scrap`/`RTV` dispositions to post an outbound deduction from `quarantined`.
9. **Recommendation (Phase 1):** **Option A** (receipt posts to `quarantined`; never `available` before disposition).
10. **Supporting Evidence:** WH-05 putaway + WH-06 `quarantined` state already model non-sellable on-hand stock.
11. **Uncertain:** Whether unknown-SKU items (no `product_id`) wait in `exception_hold` before posting (yes, `product_id` is `NOT NULL` in `inventory_balances`).
12. **PO Selection:** **`PENDING`**

### `OQ-WH12-05` — Phase 1 Inspection Grades & Disposition Paths
1. **Exact Question:** Which inspection grades and disposition paths belong in Phase 1?
2. **Why It Matters:** Defines the exact enum values, UI forms, and WH-06 ledger transitions.
3. **Option A:** 4 grades (`grade_a_sellable`, `grade_b_rework`, `grade_c_damaged`, `grade_d_scrap`) and 6 dispositions (`restock_available`, `keep_quarantined`, `mark_damaged`, `rework`, `rtv`, `scrap`).
4. **Option B:** Minimal 2-path (`restock_available` vs `damaged_scrap` only).
5. **Operational Consequences:** Option A covers real 3PL operations (`rework`, `RTV`, `quarantine`, `scrap`, `restock`) without overbuilding external portals.
6. **Data-Integrity Consequences:** Clean `CHECK` constraints on `grade` and `disposition_action`.
7. **RBAC / Audit Consequences:** High-risk dispositions (`restock_available`, `rtv`, `scrap`) gated by non-self approval.
8. **Risks:** Slightly more UI options than Option B, mitigated by clear grade-to-disposition defaults.
9. **Recommendation (Phase 1):** **Option A**.
10. **Supporting Evidence:** Aligns with `wms-rd-01` line 49 & 199 (Grade A/B/C/D triage, restock, rework, RTV, scrap).
11. **Uncertain:** Whether `client_claim` is needed as a 7th disposition or covered by `keep_quarantined`/`mark_damaged` + reason code.
12. **PO Selection:** **`PENDING`**

### `OQ-WH12-06` — Non-Self Approval Requirements
1. **Exact Question:** Which return actions require **non-self supervisor/controller approval** (`approved_by <> actor_id` / `resolved_by <> reported_by`)?
2. **Why It Matters:** Prevents a single operator from receiving a return and unilaterally restocking unsellable goods or writing off/scrapping client inventory.
3. **Option A:** Require non-self approval (`inventory_controller`, `operations_supervisor`, `warehouse_manager`, `warehouse_admin`) for: (1) high-risk dispositions (`restock_available`, `rtv`, `scrap`), and (2) all return exception resolutions.
4. **Option B:** Require non-self approval only for `scrap` and exceptions (allow operator self-restock).
5. **Operational Consequences:** Option A enforces dual control on sellable restock and inventory write-off.
6. **Data-Integrity Consequences:** `CHECK (approved_by IS NULL OR approved_by <> inspected_by)` and `CHECK (resolved_by IS NULL OR resolved_by <> reported_by)`.
7. **RBAC / Audit Consequences:** Prevents single-actor inventory inflation or shrinkage.
8. **Risks:** Requires a second user for final disposition approval; mitigated by allowing `inventory_controller`/`supervisor`/`manager`/`admin` to approve.
9. **Recommendation (Phase 1):** **Option A**.
10. **Supporting Evidence:** Matches WH-06 cycle count (`chk_cc_non_self`), WH-09, WH-10, and WH-11 non-self resolution patterns.
11. **Uncertain:** None.
12. **PO Selection:** **`PENDING`**

### `OQ-WH12-07` — Additive WH-06 Inventory Ledger Movement Types
1. **Exact Question:** Should WH-06 `chk_inv_ledger_type` be extended with additive return movement types (`return_receipt`, `return_rtv_out`, `return_scrap_out`)?
2. **Why It Matters:** `0010_wh06_inventory_control.sql` line 77 (`chk_inv_ledger_type`) currently lists only putaway/transfer/adjustment/cycle_count/reconciliation/reversal (and `0013` added `'pick_out'`).
3. **Option A:** Add additive `chk_inv_ledger_type` values `'return_receipt'`, `'return_rtv_out'`, `'return_scrap_out'` (while using WH-06 `state_transfer_in`/`out` for `quarantined → available`/`damaged`).
4. **Option B:** Reuse generic `adjustment_in` / `adjustment_out` for returns.
5. **Operational Consequences:** Option A gives clean financial/3PL audit separation between manual adjustments and RMA returns.
6. **Data-Integrity Consequences:** Additive `ALTER TABLE inventory_ledger_entries DROP CONSTRAINT chk_inv_ledger_type; ADD CONSTRAINT ...` (same pattern as `0013`!).
7. **RBAC / Audit Consequences:** Clear `source_module = 'wh12'` + distinct `movement_type` in WH-06 ledger.
8. **Risks:** None; strictly additive.
9. **Recommendation (Phase 1):** **Option A**.
10. **Supporting Evidence:** Exact precedent in `0013_wh09_picking_execution.sql` adding `'pick_out'`.
11. **Uncertain:** None.
12. **PO Selection:** **`PENDING`**

### `OQ-WH12-08` — Unknown / Unidentified SKU Handling
1. **Exact Question:** How are **unidentified / unknown-SKU** returned items handled at intake?
2. **Why It Matters:** `inventory_balances.product_id` is `NOT NULL` referencing `products(id, client_id)`.
3. **Option A:** Allow logging an unidentified return line/exception (`product_id IS NULL` on `return_exceptions` / hold) placing the RMA in `exception_hold` without posting to `inventory_balances` until a supervisor/controller maps the `product_id` or cancels/disposes.
4. **Option B:** Reject any physical receipt without a valid `product_id`.
5. **Operational Consequences:** Option A records physical arrival at the dock instead of losing track of mystery parcels.
6. **Data-Integrity Consequences:** Keeps `inventory_balances` 100% SKU-clean (`NOT NULL`).
7. **RBAC / Audit Consequences:** Non-self supervisor resolution required to map SKU or reject.
8. **Risks:** Needs aging visibility on `exception_hold` RMAs.
9. **Recommendation (Phase 1):** **Option A**.
10. **Supporting Evidence:** Enforced by `0010` `inventory_balances.product_id NOT NULL` FK.
11. **Uncertain:** None.
12. **PO Selection:** **`PENDING`**

### `OQ-WH12-09` — Phase 1 Execution Roles
1. **Exact Question:** Which existing canonical role(s) execute RMA intake/receipt and inspection/disposition in Phase 1?
2. **Why It Matters:** Determines `WH12_READ_ROLES`, `WH12_MANAGE_ROLES`, `WH12_EXECUTE_ROLES`, and `WH12_NAV_ROLES`.
3. **Option A:** Reuse existing canonical roles without adding a new role: `WH12_EXECUTE_ROLES` = `receiving_operator` + `inventory_controller` + `operations_supervisor` + `warehouse_manager` + `warehouse_admin` (for intake/inspection); `WH12_MANAGE_ROLES` = `inventory_controller` + `operations_supervisor` + `warehouse_manager` + `warehouse_admin` (for RMA approval, disposition approval, exception resolution, cancel); `WH12_READ_ROLES` adds `warehouse_owner` + `viewer` (and optionally `finance_manager`? or keep `finance_manager` excluded from floor ops).
4. **Option B:** Introduce a new `returns_operator` role.
5. **Operational Consequences:** Option A aligns with `RBAC_MATRIX.md` where `receiving_operator` handles dock intake (`WH-04`) and `inventory_controller` handles stock grading/state control (`WH-06`).
6. **Data-Integrity Consequences:** Zero `0005` / `RoleSchema` churn.
7. **RBAC / Audit Consequences:** Preserves `picking_operator` focus on outbound (`WH-09`/`WH-10`/`WH-11`) and `receiving_operator` on inbound/returns (`WH-04`/`WH-12`).
8. **Risks:** None; `finance_manager` read access can be confirmed in B02.
9. **Recommendation (Phase 1):** **Option A**.
10. **Supporting Evidence:** [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md) & [wms-rd-01-operational-research-discovery.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wms-rd-01-operational-research-discovery.md) line 49.
11. **Uncertain:** Whether `picking_operator` or `finance_manager` should have read access to WH-12.
12. **PO Selection:** **`PENDING`**

### `OQ-WH12-10` — Exclusion of Refunds, Credit Memos & Carrier Return-Label APIs
1. **Exact Question:** Are customer refund/credit-memo processing and external carrier reverse-pickup/return-label APIs excluded from WH-12 Phase 1?
2. **Why It Matters:** Keeps WH-12 bounded to physical warehouse RMA operations.
3. **Option A:** Exclude financial refunds/credit memos and external carrier return-label APIs from Phase 1 (WH-12 records physical/inventory disposition and reason codes only).
4. **Option B:** Include refund/credit-memo webhooks or carrier return-label APIs in Phase 1.
5. **Operational Consequences:** Option A keeps WH-12 cohesive and fast to deliver.
6. **Data-Integrity Consequences:** No payment/billing or external carrier credential tables needed.
7. **RBAC / Audit Consequences:** Avoids financial PII/refund permissions in WMS.
8. **Risks:** Future `WH-13` (3PL Billing) / `WH-15` (Integrations) can consume WH-12 disposition events later.
9. **Recommendation (Phase 1):** **Option A**.
10. **Supporting Evidence:** Consistent with WH-10/WH-11 Phase 1 exclusions of carrier APIs & billing.
11. **Uncertain:** None.
12. **PO Selection:** **`PENDING`**

---

## 7. RBAC & Separation-of-Duties Proposal
- **Intake / Receipt:** `receiving_operator`, `inventory_controller`, `operations_supervisor`, `warehouse_manager`, `warehouse_admin`.
- **Inspection:** `receiving_operator`, `inventory_controller`, `operations_supervisor`, `warehouse_manager`, `warehouse_admin`.
- **Disposition Approval & Exception Resolution (Non-Self):** `inventory_controller`, `operations_supervisor`, `warehouse_manager`, `warehouse_admin` (must differ from `inspected_by` / `reported_by`).
- **Read-Only Visibility:** `warehouse_owner`, `viewer` (plus above roles).
- **Warehouse & Client Scope:** `user_warehouse_scopes` + `client_warehouse_allocations` enforced on every query and mutation. No role changes made in `WH12-B01`.

---

## 8. Exception & Edge-Case Matrix
- **Unplanned / Blind Return (`OQ-WH12-01`):** Intake allowed; flagged `is_unplanned = true`.
- **Unknown SKU (`OQ-WH12-08`):** `exception_hold`; zero `inventory_balances` posting until SKU mapped.
- **Over-Return (`OQ-WH12-03`):** `over_return` exception (`exception_hold`); requires non-self supervisor resolution.
- **Batch / Serial / Expiry Mismatch:** Blocks `grade_a_sellable` / `restock_available`; routes to `quarantined` / `damaged` / `scrap`.
- **Duplicate Receipt / Disposition:** Rejected/replayed idempotently via `(warehouse_id, idempotency_key)` + `request_fingerprint`.

---

## 9. Risks, Dependencies & Unresolved Questions
- **Dependencies:** WH-06 `wh06.repository.ts` / `wh06.service.ts` ledger posting & state transfer; `0010` `chk_inv_ledger_type` additive extension (`OQ-WH12-07`).
- **All 10 OQs (`OQ-WH12-01`–`10`)** remain **`PENDING`** Product-Owner lock in **`WH12-B02`**.

---

## 10. Readiness Verdict & Recommended Next Checkpoint
**Readiness Verdict:** **`READY FOR WH12-B02`**  
**Next Checkpoint:** **`WH12-B02` — Product-Owner Decision Lock (`OQ-WH12-01`–`10`)** *(not started; awaiting explicit PO decisions and authorization)*.
