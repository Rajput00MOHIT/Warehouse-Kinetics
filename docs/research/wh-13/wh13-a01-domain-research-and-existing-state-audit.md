# WH13-A01 — Domain Research & Existing-State Audit

**Module:** WH-13 — Billing & Financial Reconciliation  
**Checkpoint:** `WH13-A01` — Domain Research & Existing-State Audit  
**Date:** `2026-11-27`  
**Mode:** Research, repository inspection, dependency mapping, and documentation only (no implementation)  
**Readiness Verdict:** **`READY WITH BLOCKING DECISIONS`**

---

## 1. Checkpoint Identity & Preflight Evidence

- **Canonical Roadmap Status:** Per [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md), `WH-12 — Returns & Reverse Logistics / RMA` is formally closed at `WH12-G01` (`CLOSED WITH DOCUMENTED LIMITATIONS`, `2026-11-27`), and the next canonical checkpoint is **`WH-13` Phase A (`WH13-A01` — Domain Research & Existing-State Audit)**.
- **Workbook Mapping Note:** In the original discovery workbook ([warehouse-operations-deep-dive-workbook.md](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md)), `Billing and financial reconciliation` was numbered `WH-20` (Section 9.1–9.4 covers Storage Billing, Handling Billing, Delivery Cost Comparison, and Financial Research Output). In the consolidated canonical roadmap, implemented modules span `WH-01`–`WH-12`, making `WH-13` the canonical module identifier for Billing & Financial Reconciliation.
- **RBAC Baseline:** [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md) and [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts) define 9 canonical roles, including `finance_manager`, `warehouse_owner`, `warehouse_manager`, `warehouse_admin`, `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, and `viewer`.

---

## 2. Existing-State Evidence Table

| Finding | Repository evidence | Current behavior | Gap or risk | Confidence |
| --- | --- | --- | --- | --- |
| **Client commercial profile exists** | [0003_wh02_client_contract_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0003_wh02_client_contract_setup.sql) (`clients`), [client.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh02/contract.contract.ts) | `clients` stores `currency` (`VARCHAR(3) DEFAULT 'INR'`), `tax_country`, `tax_id_type`, `tax_identifier`, `billing_email`, `billing_address`, `status`. | No tax rate, GST/VAT split, or invoice numbering series exists. | High |
| **Versioned contracts & rate cards exist** | `0003_wh02_client_contract_setup.sql` (`client_contracts`, `rate_card_rules`), [wh02.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh02/wh02.service.ts) | `client_contracts` is scoped to `(client_id, warehouse_id)`, versioned (`>= 1`), non-self approved (`approved_by <> created_by`), with `effective_date`, `expiry_date`, `billing_frequency`, `free_storage_days`, `minimum_billing_amount`. | No tiered pricing, no contract-version snapshot on operational events, and `rate_card_rules.activity_type` is free-text `VARCHAR(48)` without an enum mapping to WH-04–WH-12 events. | High |
| **Rate-rule units defined in Zod only** | [contract.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh02/contract.contract.ts) (`RateBillingUnitSchema`) | Zod enforces `pallet_day`, `bin_day`, `cbm_day`, `sqft_month`, `unit`, `carton`, `pallet`, `order`, `hour`; DB `billing_unit` is unconstrained `VARCHAR(24)`. | Storage capacity units (`cbm_day`, `sqft_month`, `pallet_day`) lack physical dimension/pallet-count snapshots on `inventory_balances` or `locations` unless derived/configured. | High |
| **Zero billing/invoice/ledger tables exist** | `backend/src/db/migrations/0001`–`0016` | Migrations `0001`–`0016` contain zero billing-run, billable-event, invoice, credit/debit-note, payment, or period-lock tables. | Full WH-13 billing schema, calculation engine, and financial ledger must be designed from scratch. | High |
| **WH-06 is sole inventory ledger authority** | [0010_wh06_inventory_control.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0010_wh06_inventory_control.sql), [wh06.repository.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/wh06/wh06.repository.ts) | `inventory_balances` and append-only `inventory_ledger_entries` track `available`, `quarantined`, `blocked`, `damaged` quantities with `base_uom` and `idempotency_key`. | `inventory_balances` is a mutable current snapshot; historical daily storage occupancy requires either daily snapshots or ledger replay. | High |
| **RBAC `finance_manager` exists** | [roles.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/common/roles.ts), [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md) | `finance_manager` already exists and holds read/approve permissions in WH-02 and read access in WH-06. | WH-13 role groups (`WH13_READ_ROLES`, `WH13_MANAGE_ROLES`, `WH13_APPROVE_ROLES`) must be defined without inventing unapproved roles. | High |
| **Idempotency & immutability patterns** | `0002`, `0010`, `0014`, `0015`, `0016` | `(warehouse_id, idempotency_key)` + `request_fingerprint` and PostgreSQL `BEFORE UPDATE OR DELETE` immutability triggers are standard across WH-06–WH-12. | WH-13 must apply the same idempotency and immutability guarantees to billing runs, charges, and finalized statements/invoices. | High |

---

## 3. Existing Billing / Commercial Architecture (`WH-02`)

1. **Client Master (`clients`, `client_contacts`):**
   - Stores legal name, display name, tax identity (`tax_country`, `tax_id_type`, `tax_identifier`), `billing_email`, `billing_address`, and `currency` (3-letter ISO, default `INR`).
   - Status lifecycle: `onboarding | active | suspended | offboarded`. Note from `wh-02-domain-research.md`: suspending a client blocks future intake while preserving storage billing for existing inventory.
2. **Client Contracts (`client_contracts`):**
   - Composite FK `(client_id, warehouse_id) REFERENCES client_warehouse_allocations(client_id, warehouse_id)` ensures contracts exist only for active client-warehouse pairs.
   - Lifecycle: `draft -> pending_approval -> active -> superseded | expired | terminated`.
   - Non-self approval enforced in DB (`chk_contract_creator_not_approver`: `approved_by IS NULL OR approved_by <> created_by`).
   - Commercial terms: `effective_date`, `expiry_date`, `billing_frequency` (`weekly | biweekly | monthly | custom_cycle`), `free_storage_days` (`>= 0`), `minimum_billing_amount` (`>= 0`).
3. **Rate Card Rules (`rate_card_rules`):**
   - Fields: `charge_category` (`storage | handling | packaging | special`), `activity_type` (`VARCHAR(48)`), `billing_unit` (`RateBillingUnitSchema`), `rate_amount` (`NUMERIC(12, 4) >= 0`), `environment_filter` (`ambient | chilled | frozen | ...` nullable).
   - Uniqueness per `(contract_id, scope_key)` prevents ambiguous duplicate rules within the same contract version.
   - **Critical Architectural Observation:** WH-02 provides the *rate-card master* only; there is no billing calculation engine, no charge ledger, and no invoice/reconciliation module.

---

## 4. Operational Event-Source Inventory

| Source Table / Module | Owning Module | Terminal / Billable States | Quantity & Unit Semantics | Ownership & Timestamp | Idempotency / Immutability | Suitability for WH-13 |
| --- | --- | --- | --- | --- | --- | --- |
| `inventory_ledger_entries` & `inventory_balances` (`0010`, `0013`, `0016`) | WH-06 | Append-only ledger (`17` movement types) | `qty_delta_base`, `balance_after_base`, `base_uom` (`unit \| kg \| litre`) | `warehouse_id`, `client_id`, `created_at` | Append-only + `(warehouse_id, idempotency_key)` | **Primary** for storage occupancy reconstruction & inventory-movement reconciliation |
| `receipts`, `receipt_lines` (`0007`, `0008`) | WH-04 | `completed` | `accepted_qty_base`, `damaged_qty_base`, `base_uom` | `warehouse_id`, `client_id`, `completed_at` | Completed GRNs immutable via trigger | **Primary** for inbound receiving handling charges |
| `putaway_placements` (`0009`) | WH-05 | `wh06_posting_status = 'posted'` | `placed_qty_base`, `base_uom`, `destination_location_id` | `warehouse_id`, `client_id`, `placed_at` | Append-only placement rows | **Primary** for putaway handling charges |
| `pick_executions` (`0013`) | WH-09 | Executed pick events (`pick_out`) | `picked_qty_base`, `base_uom`, `source_location_id` | `warehouse_id`, `client_id`, `picked_at` | Immutable execution rows + idempotency | **Primary** for picking charges (unit/order/carton) |
| `pack_tasks`, `pack_packages` (`0014`) | WH-10 | `completed` / `sealed` | `packed_qty_base`, package count, `carton_type_code`, `weight_kg` | `warehouse_id`, `client_id`, `sealed_at` / `completed_at` | Terminal immutability trigger | **Primary** for packaging & cartonization charges |
| `shipments`, `shipment_packages` (`0015`) | WH-11 | `dispatched` (excl. `cancelled`) | Package count, `shipment_id`, `carrier_name` | `warehouse_id`, `client_id`, `dispatched_at` | Terminal immutability trigger + idempotent confirm | **Primary** for dispatch/handover charges |
| `return_receipts`, `return_inspections` (`0016`) | WH-12 | `return_receipt` / `dispositioned` | `received_qty_base`, `inspected_qty_base`, `disposition_action` | `warehouse_id`, `client_id`, `received_at` / `approved_at` | Append-only receipts + terminal immutability | **Primary** for returns intake, inspection, RTV/scrap handling |
| `outbound_orders` (`0012`) | WH-08 | `dispatched` / `short_closed` (excl. `cancelled`) | Order count, line count | `warehouse_id`, `client_id`, `updated_at` | Optimistic `version` | **Reference** for per-order handling fees (only once terminal) |

---

## 5. Existing Financial & Accounting Capabilities

- **Implemented:** Client tax/billing metadata (`clients`), versioned contracts & rate cards (`client_contracts`, `rate_card_rules`), and `finance_manager` role.
- **Absent:** Charge event capture/rating, storage snapshot/accrual engine, billing-period definitions and cutoff locks, billing statements / invoices / credit-debit notes, tax calculation, dispute & adjustment workflows, payment/settlement tracking, and CSV/ERP financial exports.

---

## 6. Billing-Domain Research & Charge-Category Feasibility Matrix

| Category | Trigger Event | Required Qty / Unit | Governing Contract Rule | Exceptions / Reversals | Evidence for Customer Reconciliation |
| --- | --- | --- | --- | --- | --- |
| **Storage** | Daily inventory occupancy (or `putaway` start to `pick_out`/`rtv`/`scrap` end) | `unit`, `pallet_day`, `bin_day`, `cbm_day`, `sqft_month` | `charge_category = 'storage'`, `free_storage_days`, `environment_filter` | `free_storage_days` grace period; `quarantined`/`damaged` stock rules; zero-stock days | Daily balance snapshot / ledger-reconstructed opening + closing qty per SKU/location |
| **Receiving & Putaway** | WH-04 `receipts` (`completed`) / WH-05 `putaway_placements` | `unit`, `carton`, `pallet`, `order` | `charge_category = 'handling'` | Cancelled GRNs excluded; short-closed receipts billed on accepted qty only | `receipt_number`, `inbound_order_id`, `received_at`, `accepted_qty_base` |
| **Picking** | WH-09 `pick_executions` (on `pick_out`) | `unit`, `carton`, `order` | `charge_category = 'handling'` | Cancelled/short-picked orders; pick exceptions | `pick_task_number`, `order_number`, `picked_qty_base` |
| **Packing** | WH-10 `pack_packages` (`sealed`) / `pack_tasks` (`completed`) | `carton`, `unit`, `order` | `charge_category = 'packaging'` | Voided packages excluded before seal/dispatch | `package_number`, `lpn_code`, `carton_type_code`, `sealed_at` |
| **Dispatch / Shipping** | WH-11 `shipments` (`dispatched`) | `order`, `carton`, `pallet` | `charge_category = 'handling'` | Pre-dispatch `cancelled` shipments excluded | `shipment_number`, `tracking_number`, `dispatched_at` |
| **Returns Processing** | WH-12 `return_receipts` / `return_inspections` (`dispositioned`) | `unit`, `order` | `charge_category = 'handling'` or `'special'` | Unknown-SKU holds not billed until mapped/resolved; cancelled RMAs excluded | `rma_number`, `receipt_number`, `inspection_number`, `disposition_action` |
| **Special Handling / VAS** | Manual/approved special-service or rework/RTV/scrap events | `hour`, `unit`, `order` | `charge_category = 'special'` | Unapproved or cancelled VAS requests | Operator/supervisor approval log + `reason_code` |

---

## 7. Data Ownership & Dependency Map

- **Upstream Authorities (Read-Only for WH-13):** `WH-01` (warehouses/locations/environments), `WH-02` (`clients`, `client_contracts`, `rate_card_rules`), `WH-03` (`products`, `base_uom`), `WH-04`–`WH-05` (inbound/putaway), `WH-06` (`inventory_balances`, `inventory_ledger_entries`), `WH-08`–`WH-12` (outbound, picking, packing, dispatch, returns).
- **WH-13 Ownership:** WH-13 owns billable event snapshots, rated charge lines, billing runs/periods, billing statements/invoices, financial adjustments/credit-debit notes, and reconciliation records. **WH-13 must never mutate upstream operational tables or `inventory_balances`.**

---

## 8. Critical Risks & Control Requirements

1. **Duplicate Charges from Retries:** Upstream retries or re-runs of a billing job must be prevented via deterministic `(warehouse_id, source_module, source_entity_id, charge_type)` uniqueness and `idempotency_key` + `request_fingerprint`.
2. **Non-Terminal / Cancelled Activity Billing:** Billing must only evaluate terminal operational states (`completed`, `dispatched`, `dispositioned`) and explicitly exclude `cancelled` or `voided` entities.
3. **Contract / Rate Changes Affecting Historical Charges:** Rated charges must snapshot `contract_id`, `contract_version`, `rate_card_rule_id`, and `rate_amount` at rating time; contract revisions (`superseded`) must never retroactively alter finalized periods.
4. **Partial Fulfillment & Reversals:** Short-closed orders (`WH-08`), short-closed receipts (`WH-04`), and `WH-12` returns must bill strictly on actual executed quantities, with adjustments/credit notes for post-finalization corrections.
5. **Storage Unit Measurement Gap:** `cbm_day`, `sqft_month`, and `pallet_day` in `RateBillingUnitSchema` lack pallet/CBM dimensions on `inventory_balances` unless product/location dimensions or bin-occupancy counts are defined.
6. **Period Cutoff, Timezone & Rounding:** Billing periods require explicit UTC/warehouse-timezone cutoff timestamps, `NUMERIC(12, 2)` / `NUMERIC(14, 4)` deterministic rounding, and period-lock immutability triggers.
7. **Unauthorized Changes to Finalized Financial Records:** Finalized billing statements/invoices must enforce PostgreSQL immutability triggers (`BEFORE UPDATE OR DELETE`), with corrections handled only via append-only credit/debit adjustments and non-self approval (`finance_manager` / `warehouse_owner`).

---

## 9. Product-Owner Question Register (`OQ-WH13-01`–`OQ-WH13-10`)

| ID | Topic | Category | Question & Recommended Option A | Consequence if Unresolved |
| --- | --- | --- | --- | --- |
| `OQ-WH13-01` | Phase 1 Financial Output Scope | Commercial / Accounting | Should Phase 1 generate **internal billing statements / pro-forma charge ledgers with reconciliation & export** (Option A), or legally compliant tax invoices (GST/e-invoicing) with payment gateway settlement (Option B)? *Recommend Option A.* | Determines whether tax engine, statutory invoice numbering, and AR settlement are in scope. |
| `OQ-WH13-02` | Storage Billing Basis | Commercial / Technical | Should Phase 1 storage billing use **daily end-of-day bin/unit occupancy snapshots** (`bin_day` / `unit`) derived from `inventory_ledger_entries` (Option A), or volumetric `cbm_day`/`sqft_month` requiring mandatory SKU/location dimensions (Option B)? *Recommend Option A.* | `cbm_day`/`sqft_month` cannot be computed reliably where SKU/location dimensions are null. |
| `OQ-WH13-03` | Free Storage Days & Stock State Scope | Commercial | Should `free_storage_days` apply per `inventory_balances.first_received_at` (excluding `quarantined`? or including all non-dispatched states)? *Recommend Option A: count from `first_received_at` for `available` + `blocked` + `damaged`, configurable or inclusive of `quarantined`.* | Directly changes storage charge totals and client disputes. |
| `OQ-WH13-04` | Standardized `activity_type` Mapping | Technical / Commercial | Should WH-13 standardize a canonical `activity_type` catalog mapping `WH-04`–`WH-12` events to `rate_card_rules.activity_type` (Option A), or allow unmapped manual matching (Option B)? *Recommend Option A.* | Free-text `activity_type` in `0003` would otherwise fail deterministic auto-rating. |
| `OQ-WH13-05` | Minimum Billing Amount Enforcement | Commercial | Should `client_contracts.minimum_billing_amount` apply as a period-close top-up line when total period charges fall below the minimum (Option A), or be informational only (Option B)? *Recommend Option A.* | Affects period-close calculation logic. |
| `OQ-WH13-06` | Tax Handling in Phase 1 | Regulatory / Accounting | Should Phase 1 record pre-tax amounts with optional flat tax % override per statement (Option A), or full multi-jurisdiction GST/VAT tax calculation (Option B)? *Recommend Option A.* | Tax schema and compliance scope cannot be designed without this decision. |
| `OQ-WH13-07` | Billing Period Cutoff & Timezone | Technical / Commercial | Should billing periods use UTC date boundaries (Option A) or warehouse-local timezone boundaries (Option B)? *Recommend Option A (UTC) with explicit period start/end timestamps.* | Midnight boundary events may shift between billing periods. |
| `OQ-WH13-08` | Rounding & Currency Precision | Accounting | Should line-level amounts compute at `NUMERIC(14, 4)` and round half-up to 2 decimal places (`NUMERIC(12, 2)`) at statement total (Option A)? *Recommend Option A.* | Prevents penny/paisa drift across high-volume line items. |
| `OQ-WH13-09` | Financial Adjustment & Dispute Approval | Governance / RBAC | Should manual charge adjustments / credit-debit notes require `finance_manager` or `warehouse_owner` non-self approval (`approved_by <> created_by`) (Option A)? *Recommend Option A.* | Prevents unauthorized financial write-offs. |
| `OQ-WH13-10` | RBAC Role Reuse | Governance / RBAC | Should WH-13 reuse canonical roles (`finance_manager`, `warehouse_owner`, `warehouse_admin`, `warehouse_manager`, `viewer` read-only) without adding new roles (Option A)? *Recommend Option A.* | Preserves the 9-role canonical RBAC model. |

---

## 10. Readiness Verdict & Recommended Next Checkpoint

- **Readiness Verdict:** **`READY WITH BLOCKING DECISIONS`**
  - *Rationale:* Commercial master foundations (`clients`, `client_contracts`, `rate_card_rules`) and all upstream operational event sources (`WH-04`–`WH-12`) are live and verified in PostgreSQL (`0001`–`0016`). However, `WH-13` cannot proceed to schema design until `OQ-WH13-01`–`OQ-WH13-10` (especially Phase 1 statement vs. statutory tax-invoice scope, storage measurement basis, and `activity_type` mapping) are resolved.
- **Recommended Next Checkpoint:** **`WH13-B01` — Workflows & Business Rules Proposal** (not started; awaiting explicit authorization).
