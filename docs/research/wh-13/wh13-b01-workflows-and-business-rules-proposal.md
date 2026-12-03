# WH13-B01 — Workflows & Business Rules Proposal

**Module:** WH-13 — Billing & Financial Reconciliation  
**Checkpoint:** `WH13-B01` — Workflows & Business Rules Proposal  
**Date:** `2026-11-27`  
**Execution Mode:** Proposal & decision preparation only (no implementation; recommendations are **not** approvals)  
**Readiness Verdict:** **`READY FOR WH13-B02`**

---

## 1. Checkpoint Identity & Preflight Evidence

- **Canonical Roadmap:** [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md) confirms `WH-12` is formally closed (`WH12-G01`, `CLOSED WITH DOCUMENTED LIMITATIONS`) and `WH-13` Phase A (`WH13-A01`) is complete with `READY WITH BLOCKING DECISIONS` ([wh13-a01-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-13/wh13-a01-domain-research-and-existing-state-audit.md)).
- **Unresolved Decisions Verified:** All ten questions `OQ-WH13-01` through `OQ-WH13-10` in `WH13-A01` remain `PENDING` with no prior Product-Owner resolution.
- **RBAC Baseline:** [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md) and [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts) define the 9 canonical roles, including `finance_manager`, `warehouse_owner`, `warehouse_admin`, `warehouse_manager`, and `viewer`.

---

## 2. Existing-State Facts Carried Forward from `WH13-A01`

1. **WH-02 Commercial Master:** `clients` (`currency` default `INR`, tax ID, billing email/address), `client_contracts` (`(client_id, warehouse_id)` scoped, versioned, non-self approved `approved_by <> created_by`, `effective_date`, `expiry_date`, `billing_frequency`, `free_storage_days`, `minimum_billing_amount`), and `rate_card_rules` (`charge_category`, free-text `activity_type`, `billing_unit`, `rate_amount`, `environment_filter`).
2. **Physical Measurement Reality (`0001`, `0006`, `0014`):** `locations` (`max_weight`, `max_volume`, dimensions), `products` (`weight_kg`, `length_cm`, `width_cm`, `height_cm`), and `pack_packages` (`weight_kg`, dimensions) are all **nullable**. `inventory_balances` (`0010`) tracks `base_uom` (`unit | kg | litre`), `stock_state`, `location_id`, and `first_received_at`, but does **not** track pallet counts or cubic volume.
3. **Upstream Immutability:** `WH-04` completed receipts, `WH-05` placements, `WH-06` `inventory_ledger_entries`, `WH-10` sealed/completed packages, `WH-11` dispatched shipments, and `WH-12` return receipts/inspections are append-only or terminally immutable.

---

## 3. Proposed Domain Model & Terminology

- **Candidate Billable Event (`billable_events`):** Immutable snapshot of an eligible upstream operational fact (`source_module`, `source_entity_type`, `source_entity_id`, `activity_type`, `quantity`, `billing_unit`, `event_timestamp`, `idempotency_key`), rated against an active `client_contract` + `rate_card_rule`.
- **Billing Run (`billing_runs`):** Scoped execution for `(warehouse_id, client_id, period_start, period_end)` that collects eligible events, computes storage accruals, evaluates rates, aggregates charges, and produces a **Billing Statement** (`billing_statements`) with immutable line items (`billing_statement_lines`).
- **Financial Adjustment (`billing_adjustments`):** Append-only credit/debit or dispute-resolution record linked to a statement or billable event, requiring non-self approval (`approved_by <> created_by`).

---

## 4. End-to-End Workflows (A–E)

### A. Contract & Rate Readiness
1. **Preconditions:** Client status is `active` or `suspended` (suspended clients still accrue storage for held stock per `WH-02`); `client_contracts.status = 'active'`; `event_date BETWEEN effective_date AND COALESCE(expiry_date, '9999-12-31')`.
2. **Rule Matching:** Match `(charge_category, activity_type, billing_unit)` and `environment_filter` (exact environment match takes precedence over `NULL` wildcard).
3. **Failure / Hold Behavior:** If no active contract or matching rate rule exists for an eligible event, the event enters `held_missing_rate` (visible for `finance_manager` / `warehouse_manager` review) rather than silently dropping revenue or guessing a rate.
4. **Mid-Period Contract Revision:** If a contract is `superseded` mid-period, each event is rated using the contract version active on `event_timestamp` and snapshots `(contract_id, contract_version, rate_card_rule_id, rate_amount)`.

### B. Operational Event Eligibility & C. Billable Event Lifecycle
```
detected -> validated -> rated -> included_in_run -> finalized
               |            |
               v            v
          held_exception   excluded (cancelled / non-billable)
```
- **Transitions & Audit:** Every state change writes `audit_logs` (`source_system = 'wh13'`). Once `finalized`, a billable event cannot be updated or deleted; corrections occur only via `billing_adjustments`.
- **Duplicate Protection:** Unique constraint on `(warehouse_id, client_id, source_module, source_entity_type, source_entity_id, activity_type)` + `idempotency_key` prevents double-ingestion on retries.

### D. Billing Run Lifecycle
`draft -> calculating -> pending_review -> approved -> finalized` (or `failed` / `cancelled` prior to `finalized`):
1. **Period Selection:** `(warehouse_id, client_id, period_start, period_end)` — prevents overlapping `approved`/`finalized` runs for the same `(warehouse_id, client_id, period)`.
2. **Collection & Accrual:** Collects unbilled `rated` events up to `period_end` + computes daily storage occupancy snapshots for `[period_start, period_end]`.
3. **Aggregation & Minimums:** Sums line amounts per category (`storage`, `handling`, `packaging`, `special`), applies `minimum_billing_amount` top-up if configured, and records `version` for optimistic concurrency.
4. **Review, Non-Self Approval & Finalization:** `finance_manager` or `warehouse_owner` (different from `prepared_by`) approves; finalization locks the statement via DB immutability trigger (`BEFORE UPDATE OR DELETE`).
5. **Interrupted Run Recovery:** `calculating` runs use transactional checkpoints; failed runs can be safely retried or cancelled without mutating `finalized` history.

### E. Reconciliation & Adjustments
- **Pre-Finalization:** Held events (`held_missing_rate`, quantity discrepancy, disputed) are resolved or excluded before `approved`/`finalized`, and the `draft` run is recalculated.
- **Post-Finalization:** Disputed charges, late-arriving reversals, or manual credits/debits create a `billing_adjustments` record (`credit` or `debit`), requiring `finance_manager` / `warehouse_owner` non-self approval (`approved_by <> created_by`), preserving the original finalized statement untouched.

---

## 5. Event Eligibility & Charge-Category Feasibility Matrix

| Category | Operational Source | Candidate Trigger | Measurement | Existing Support | Missing Data | Contract Dependency | Exceptions | Duplicate Protection | Recommendation | Confidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Storage** | `WH-06` `inventory_balances` + `inventory_ledger_entries` | Daily EOD occupancy | `bin_day` / `unit` | `location_id`, `on_hand_qty_base`, `first_received_at` | Daily snapshot table; `cbm_day`/`pallet_day` dims nullable | `storage` + `free_storage_days` | Free days, `quarantined`/`damaged` policy | `(wh, client, date, loc, prod)` | **Include** (`bin_day`/`unit`); defer `cbm_day` | Evidence-backed |
| **Receiving** | `WH-04` `receipts` / `receipt_lines` | `receipts.status = 'completed'` | `unit`, `order` | `accepted_qty_base`, `completed_at` | None for `unit`/`order`; pallet count missing | `handling` | Cancelled/short-closed GRN | `(wh, 'wh04', receipt_line_id)` | **Include** (`unit`/`order`) | Evidence-backed |
| **Putaway** | `WH-05` `putaway_placements` | `wh06_posting_status = 'posted'` | `unit` | `placed_qty_base`, `placed_at` | Pallet count missing | `handling` | Cancelled tasks excluded | `(wh, 'wh05', placement_id)` | **Include** (`unit`) | Evidence-backed |
| **Picking** | `WH-09` `pick_executions` | Pick confirmed (`pick_out`) | `unit`, `order` | `picked_qty_base`, `picked_at` | Carton/pallet pick UOM | `handling` | Short-picked / cancelled orders | `(wh, 'wh09', execution_id)` | **Include** (`unit`/`order`) | Evidence-backed |
| **Packing** | `WH-10` `pack_packages` / `pack_tasks` | `sealed` / `completed` | `carton`, `unit`, `order` | Package count, `packed_qty_base` | `weight_kg`/dims nullable | `packaging` | Voided packages excluded | `(wh, 'wh10', package_id)` | **Include** (`carton`/`unit`/`order`) | Evidence-backed |
| **Dispatch** | `WH-11` `shipments` | `status = 'dispatched'` | `order`, `carton` | `shipment_id`, package count, `dispatched_at` | Shipment weight/freight cost | `handling` | Pre-dispatch `cancelled` excluded | `(wh, 'wh11', shipment_id)` | **Include** (`order`/`carton`) | Evidence-backed |
| **Returns** | `WH-12` `return_receipts`, `return_inspections` | Receipt / `dispositioned` | `unit`, `order` | `received_qty_base`, `disposition_action` | None | `handling` / `special` | Unknown-SKU hold; cancelled RMA | `(wh, 'wh12', entity_id)` | **Include** | Evidence-backed |
| **Special / VAS** | Manual / supervisor-logged VAS | Approved VAS entry | `hour`, `unit`, `order` | `rate_card_rules` (`special`) | No VAS request table yet | `special` | Unapproved VAS excluded | `(wh, 'wh13', vas_id)` | **Require Decision** (simple manual VAS vs defer) | Uncertain |

---

## 6. Financial Integrity & Control Requirements

- **Mandatory for Phase 1:** Idempotent ingestion (`idempotency_key` + `request_fingerprint`), unique source-event keys, immutable `contract_version` + `rate_amount` snapshotting on rated lines, PostgreSQL `NUMERIC(14, 4)` / `NUMERIC(12, 2)` decimal arithmetic (never JS floating-point for persistence), warehouse/client scope enforcement, `BEFORE UPDATE OR DELETE` immutability triggers on finalized statements, non-self approval on billing run approval & adjustments, and `audit_logs` (`source_system = 'wh13'`).
- **Future Enhancements:** Automated ERP webhook push, multi-currency FX conversion, and statutory e-invoicing/GST portal integration.

---

## 7. RBAC & Separation-of-Duties Proposal (Canonical Roles Only)

- `WH13_READ_ROLES`: `['warehouse_admin', 'warehouse_owner', 'warehouse_manager', 'finance_manager', 'viewer']`
- `WH13_PREPARE_ROLES` (draft runs, resolve held events, propose adjustments): `['warehouse_admin', 'warehouse_manager', 'finance_manager']`
- `WH13_APPROVE_ROLES` (approve/finalize runs, approve adjustments — non-self `approved_by <> created_by`): `['warehouse_admin', 'warehouse_owner', 'finance_manager']`

---

## 8. Exception & Edge-Case Matrix

| Edge Case | Detection | Proposed Handling |
| --- | --- | --- |
| Missing active contract or rate rule | Rate lookup returns null | Hold event as `held_missing_rate`; block finalization until resolved or explicitly excluded. |
| Cancelled / reversed upstream event | Source status = `cancelled` / `voided` | Exclude before rating; if already finalized, generate offsetting `credit` adjustment. |
| Late-arriving operational event | `event_timestamp < period_end` after period finalized | Include in next open period with original `event_timestamp` & contract version active at `event_timestamp`. |
| Duplicate event ingestion | Unique constraint on `(wh, source_module, source_entity_id, activity_type)` | Idempotent no-op if fingerprint matches; `409 CONFLICT` on mismatch. |

---

## 9. Product-Owner Decision Register (`OQ-WH13-01`–`OQ-WH13-10`)

Each decision below has **Product-owner selection status: `PENDING`**.

1. **`OQ-WH13-01` — Phase 1 Financial Output:**
   - **Recommendation:** **Option A — Operational Billing Statements & Charge Ledgers** (pro-forma statements, line-level audit, CSV export; defer statutory tax-invoice numbering & AR payment gateway).
   - **Supporting Evidence:** `0001`–`0016` have no tax engine, invoice series, or payment tables.
   - **Consequences:** Operational: enables immediate client charge reconciliation. Data-integrity: clean immutable statement ledger without premature statutory lock-in.
   - **Risk / Alternative / Uncertainty:** Risk: clients expecting legal tax invoices need an external accounting system; Alternative: Option B (full statutory e-invoicing); Uncertainty: jurisdiction-specific e-invoice mandates.
2. **`OQ-WH13-02` — Storage Billing Basis:**
   - **Recommendation:** **Option A — Daily EOD `bin_day` and `unit` occupancy** derived from `WH-06` `inventory_balances` / `inventory_ledger_entries`.
   - **Supporting Evidence:** `locations.max_volume` and `products` dimensions (`0001`, `0006`) are nullable.
   - **Consequences:** Operational: works 100% with existing SKU/location data. Data-integrity: deterministic daily count.
   - **Risk / Alternative / Uncertainty:** Risk: `cbm_day`/`sqft_month`/`pallet_day` rate rules cannot auto-rate without dimensions; Alternative: Option B (require mandatory SKU/location dimensions).
3. **`OQ-WH13-03` — Free Storage & Stock-State Rules:**
   - **Recommendation:** **Option A — Count `free_storage_days` from `inventory_balances.first_received_at`**, billing `available`, `blocked`, and `damaged` stock, and excluding `quarantined` (or configurable per contract).
   - **Supporting Evidence:** `WH-06` & `WH-12` place uninspected returns in `quarantined`.
   - **Consequences / Risk / Alternative:** Avoids charging clients while warehouse delays inspection; Alternative: bill all states including `quarantined`.
4. **`OQ-WH13-04` — Standardized Activity Catalog:**
   - **Recommendation:** **Option A — Canonical `activity_type` catalog** mapping `WH-04`–`WH-12` triggers (`inbound_receiving`, `putaway`, `picking`, `packing_carton`, `dispatch_order`, `return_intake`, `return_disposition`, `storage_daily`, `vas_manual`) without breaking existing `rate_card_rules` schema.
   - **Supporting Evidence:** `0003` `rate_card_rules.activity_type` is free-text `VARCHAR(48)`.
   - **Consequences / Risk / Alternative:** Enables deterministic auto-rating; Risk: existing free-text rules need mapping; Alternative: manual rule-to-event mapping UI.
5. **`OQ-WH13-05` — Minimum Billing Enforcement:**
   - **Recommendation:** **Option A — Apply `minimum_billing_amount` as a period-close top-up line** per `(client, warehouse, period)` before adjustments.
   - **Supporting Evidence:** `client_contracts.minimum_billing_amount` (`0003`) is defined per `(client_id, warehouse_id)` contract.
   - **Consequences / Risk / Alternative:** Guarantees contractual floor revenue; Alternative: informational reporting only.
6. **`OQ-WH13-06` — Tax Handling:**
   - **Recommendation:** **Option A — Pre-tax statement totals with optional flat tax % summary field** (deferring multi-jurisdiction GST/VAT engine to external accounting/Phase 2).
   - **Supporting Evidence:** `clients` has `tax_country`/`tax_identifier` (`0003`), no tax-rate tables exist.
   - **Consequences / Risk / Alternative:** Keeps WH-13 focused on operational accuracy; Alternative: full GST/IGST/CGST/SGST engine in WH-13.
7. **`OQ-WH13-07` — Billing Cutoff & Timezone:**
   - **Recommendation:** **Option A — UTC period boundaries** (`[period_start 00:00:00Z, period_end 23:59:59.999Z]`) stored in `TIMESTAMPTZ`.
   - **Supporting Evidence:** All `0001`–`0016` timestamps use `TIMESTAMPTZ` in UTC; `warehouses` has no timezone column.
   - **Consequences / Risk / Alternative:** Reproducible without schema changes to `WH-01`; Alternative: add `timezone` to `warehouses`.
8. **`OQ-WH13-08` — Rounding & Currency Precision:**
   - **Recommendation:** **Option A — Compute event/line amounts at `NUMERIC(14, 4)` and round half-up to `NUMERIC(12, 2)` at statement line/total**.
   - **Supporting Evidence:** `rate_card_rules.rate_amount` is `NUMERIC(12, 4)` and `minimum_billing_amount` is `NUMERIC(12, 2)` (`0003`).
   - **Consequences / Risk / Alternative:** Prevents floating-point drift; Alternative: round per-event to 2 decimals.
9. **`OQ-WH13-09` — Adjustment Approval:**
   - **Recommendation:** **Option A — Non-self approval (`approved_by <> created_by`) by `finance_manager` or `warehouse_owner`** for all manual adjustments and post-finalization credit/debit notes.
   - **Supporting Evidence:** Matches `WH-02` (`chk_contract_creator_not_approver`), `WH-06` adjustments, and `WH-12` non-self approval patterns.
   - **Consequences / Risk / Alternative:** Strong separation of duties; Alternative: single-user adjustment for small amounts.
10. **`OQ-WH13-10` — RBAC & Financial Access:**
    - **Recommendation:** **Option A — Reuse existing 9 canonical roles** (`finance_manager`, `warehouse_owner`, `warehouse_admin`, `warehouse_manager`, `viewer`) with zero new roles.
    - **Supporting Evidence:** `finance_manager` already exists in `roles.ts` and `RBAC_MATRIX.md`.
    - **Consequences / Risk / Alternative:** Zero auth/RBAC churn; Alternative: add dedicated `billing_clerk` role.

---

## 10. Readiness Verdict & Recommended Next Checkpoint

- **Readiness Verdict:** **`READY FOR WH13-B02`**
  - *Rationale:* All workflows, charge-category feasibility analyses, financial integrity controls, and decision packets for `OQ-WH13-01`–`OQ-WH13-10` are complete and evidence-backed for Product-Owner sign-off.
- **Recommended Next Checkpoint:** **`WH13-B02` — Product-Owner Decision Lock** (not started; awaiting explicit authorization).
