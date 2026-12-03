# WH13-B02 — Product-Owner Decision Lock

**Module:** WH-13 — Billing & Financial Reconciliation  
**Checkpoint:** `WH13-B02` — Product-Owner Decision Lock  
**Date:** `2026-11-27`  
**Status:** **`COMPLETE — ALL DECISIONS LOCKED`**  
**Summary Counts:** `10 LOCKED` | `0 DEFERRED` | `0 PENDING` | `0 CONFLICT`

---

## 1. Preflight Evidence & Source Artifacts Reviewed

- **Canonical Roadmap:** [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md) (`WH-12` formally closed at `WH12-G01`).
- **A01 Audit:** [wh13-a01-domain-research-and-existing-state-audit.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-13/wh13-a01-domain-research-and-existing-state-audit.md).
- **B01 Proposal:** [wh13-b01-workflows-and-business-rules-proposal.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-13/wh13-b01-workflows-and-business-rules-proposal.md).
- **WH-02 Foundations:** [0003_wh02_client_contract_setup.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0003_wh02_client_contract_setup.sql), [contract.contract.ts](file:///Users/webkorps/Desktop/new%20product/packages/contracts/src/wh02/contract.contract.ts).

---

## 2. Decision-Lock Traceability Table (`OQ-WH13-01`–`OQ-WH13-10`)

| OQ ID | Topic | Selected Option | Custom Conditions / Clarifications | Rationale | Supporting Evidence | Consequences | Status | Approval Trace |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `OQ-WH13-01` | Phase 1 Financial Output | **Option A:** Operational billing statements & charge ledgers (pro-forma statements, line-level audit, CSV export; defer statutory tax invoices & AR settlement) | None | Matches Phase 1 operational reconciliation without premature statutory e-invoicing lock-in | `0001`–`0016` lack invoice series, tax engine, and AR settlement tables | Clean immutable statement ledger; external accounting handles statutory invoicing | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |
| `OQ-WH13-02` | Storage Billing Basis | **Option A:** Daily EOD `bin_day` and `unit` occupancy derived from `WH-06` | `cbm_day`, `sqft_month`, `pallet_day` deferred where dimensions are missing | 100% supported by existing `inventory_balances` and `inventory_ledger_entries` | `0001`/`0006` dimensions & weights are nullable | Deterministic daily storage accruals without blocking on missing SKU dimensions | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |
| `OQ-WH13-03` | Free Storage & Stock-State Rules | **Option A:** Count `free_storage_days` from `inventory_balances.first_received_at`; bill `available`, `blocked`, and `damaged`, excluding `quarantined` | Stated clarification: `quarantined` excluded by default (configurable per contract) | Prevents charging clients while returned/uninspected goods await warehouse QC | `WH-06` & `WH-12` place uninspected returns in `quarantined` | Fair, auditable storage eligibility per stock state | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |
| `OQ-WH13-04` | Standardized Activity Catalog | **Option A:** Canonical `activity_type` catalog mapping `WH-04`–`WH-12` events to `rate_card_rules.activity_type` | Preserve backward compatibility with existing `0003` `rate_card_rules` schema | Enables deterministic auto-rating across modules | `0003` `activity_type` is `VARCHAR(48)` | Deterministic event-to-rate matching in WH-13 | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |
| `OQ-WH13-05` | Minimum Billing Enforcement | **Option A:** Apply `minimum_billing_amount` as a period-close top-up line per `(client, warehouse, period)` before adjustments | Applied per contract period before manual adjustments | Enforces `client_contracts.minimum_billing_amount` floor cleanly | `0003` `client_contracts.minimum_billing_amount` | Explicit, auditable top-up line on billing statements | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |
| `OQ-WH13-06` | Tax Handling | **Option A:** Pre-tax statement totals with optional flat tax % summary field | Stated clarification: multi-jurisdiction GST/VAT engine deferred to external accounting / Phase 2 | Keeps WH-13 focused on operational charge accuracy | `0003` `clients` stores tax IDs only; no tax-rate tables exist | No unverified tax-compliance claims; clean pre-tax totals | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |
| `OQ-WH13-07` | Billing Cutoff & Timezone | **Option A:** UTC period boundaries (`[period_start 00:00:00Z, period_end 23:59:59.999Z]`) stored in `TIMESTAMPTZ` | Stated clarification: late-arriving events after period close post to next open period with original `event_timestamp` | Consistent with all `0001`–`0016` `TIMESTAMPTZ` timestamps without `WH-01` schema changes | `0001`–`0016` use UTC `TIMESTAMPTZ` | Deterministic, reproducible period cutoffs | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |
| `OQ-WH13-08` | Rounding & Currency Precision | **Option A:** Compute event/line amounts at `NUMERIC(14, 4)` and round half-up to `NUMERIC(12, 2)` at statement line/total | Stated clarification: database decimal arithmetic (`NUMERIC`), never JS floating-point for persistence | Prevents aggregation drift across high-volume events | `0003` `rate_amount` `NUMERIC(12,4)`, `minimum_billing_amount` `NUMERIC(12,2)` | Exact monetary reconciliation | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |
| `OQ-WH13-09` | Adjustment Approval | **Option A:** Non-self approval (`approved_by <> created_by`) by `finance_manager` or `warehouse_owner` for all manual adjustments and post-finalization credit/debit notes | Stated clarification: finalized statements remain immutable; corrections only via append-only adjustments | Enforces separation of duties and auditability | `WH-02`, `WH-06`, `WH-12` non-self approval patterns | Zero silent mutation of finalized financial history | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |
| `OQ-WH13-10` | RBAC & Financial Access | **Option A:** Reuse existing 9 canonical roles (`finance_manager`, `warehouse_owner`, `warehouse_admin`, `warehouse_manager`, `viewer`) | Stated clarification: no new billing role introduced | Preserves canonical RBAC model | `roles.ts` & `RBAC_MATRIX.md` | `WH13_READ_ROLES`, `WH13_PREPARE_ROLES`, `WH13_APPROVE_ROLES` map cleanly to existing roles | `LOCKED` | `WH13-B02` · `2026-11-27` (PO explicit approval) |

---

## 3. Conflict & Integrity Review

- **Conflicts:** `0 CONFLICT`. All 10 locked decisions are mutually consistent, preserve `WH-02` contract ownership, `WH-06` inventory/ledger ownership, `WH-04`–`WH-12` operational ownership, and the 9-role canonical RBAC model.

---

## 4. Readiness Verdict & Recommended Next Checkpoint

- **Readiness Verdict:** **`READY FOR WH13-C01`**
- **Recommended Next Checkpoint:** **`WH13-C01` — Schema & Migration Design** (not started; awaiting explicit authorization).
