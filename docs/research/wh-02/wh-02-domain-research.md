# WH-02: Client and Contract Setup — Domain Research & Proposal

**Process ID:** WH-02  
**Process Name:** Client and contract setup  
**Master Process Register Position:** #2 (Critical Priority — immediately following `WH-01 Warehouse setup and layout` and preceding `WH-03 Product and SKU master`)  
**Status:** Decisions Approved — Schema & Migration Plan Ready for Review (Do Not Implement Until Schema Approved)  
**Linked Documents:**
- Master PRD & R&D Kit v0.1 (§2.2, §6.1, §6.3, §10.4, §10.8, §11.4, §12.1–12.2, §15.2)
- [warehouse-operations-deep-dive-workbook.md](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md)
- [wh-01-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-01/wh-01-domain-research.md)
- [ux-master-instructions.md](file:///Users/webkorps/Desktop/new%20product/docs/design/ux-master-instructions.md)

---

## 1. Evidence & Research Discipline

- **CONFIRMED (PRD):** Explicitly defined in the Master PRD & R&D Kit v0.1 or approved WH-01 decisions.
- **SOURCE VERIFIED:** Supported by cited external industry/regulatory references (Section 15).
- **HYPOTHESIS / ASSUMPTION:** Proposed operational or commercial behaviour requiring stakeholder validation.
- **OPEN QUESTION:** Unresolved business/commercial decision requiring approval before schema & implementation.
- **FIELD VERIFIED:** _None yet._ No warehouse finance or 3PL client-onboarding interview has been conducted in this session.

---

## 2. Why WH-02 Is Next in the Approved Sequence

1. **CONFIRMED (Workbook §3 & §16):** `WH-02 (Client and contract setup)` is explicitly designated as #2 in the Master Process Register and First Research Sprint.
2. **CONFIRMED (WH-01 Decision `DEC-WH01-05`):** Our initial target profile is **multi-client 3PL / fulfilment warehouses in India**.
3. **Operational Dependency:** `WH-01` already created `zones.default_client_id` and `locations.override_client_id`. `WH-03 (Product and SKU master)` and `WH-12 (Inventory Ledger)` require an authoritative **Client** entity to enforce inventory ownership isolation, and `WH-20 (Billing)` requires versioned **Contracts & Rate Cards** before chargeable events begin.

---

## 3. Operational Purpose & Scope Boundaries

### Business Purpose
- **CONFIRMED (PRD §10.4, §10.8, §12):** Establish the legal, operational, and commercial identity of every Warehouse Client, govern which warehouses they can use, and define versioned storage/handling rate cards before inventory arrives.
- **CONFIRMED (PRD §11.4):** Prevent accidental client inventory mixing and ensure every financial charge is traceable to an approved contract rule.

### Scope Boundaries
- **In Scope (WH-02):** Client master, legal/tax & billing profile, contacts, warehouse allocation & ownership rules, contract lifecycle, and rate-card rules (storage, handling, packaging, free storage period, minimum billing).
- **Out of Scope (Deferred):** SKU/Product master (`WH-03`), inbound/outbound execution (`WH-04`–`WH-17`), invoice generation, billing calculation runs, and profitability reporting (`WH-20`).

---

## 4. Business Actors, Roles & Responsibilities

| Actor (PRD §6) | Responsibility in WH-02 | System Access | Approval Required |
|---|---|---|---|
| **Warehouse Owner** | Approves commercial contracts, rate overrides, and client offboarding | Read / Approve | Contract activation & early termination |
| **Finance and Billing Manager** | Configures billing details, rate cards, free storage days, minimum billing | Create / Edit Contracts & Rate Cards | Required for rate-card revisions |
| **Warehouse Manager** | Configures warehouse allocations (`dedicated_only` vs `shared_allowed`) | Read / Configure Allocations | Required for dedicated space allocation |
| **Warehouse Administrator** | Manages client onboarding, status, and permissions | Full Admin | Audit logged |
| **Warehouse Client (External)** | Future portal consumer of contract terms & SLAs | Read-only (future) | N/A |

---

## 5. Current Operational Problems & Pain Points

- **Revenue Leakage (`SOURCE VERIFIED` — Extensiv, Fulfillt):** Tracking 3PL rate cards and accessorials in spreadsheets leads to unbilled handling events, missed minimum-space commitments, and manual billing errors.
- **Invoice Disputes (`SOURCE VERIFIED` — GullySystem, PRD §2.2):** Without explicit, versioned rules for storage start/end events, free storage days, and rate effective dates, clients dispute monthly invoices.
- **Silent Rate Changes (`HYPOTHESIS`):** Overwriting a rate in place corrupts historical billing reconstruction and auditability.
- **Uncontrolled Client Mixing (`CONFIRMED` — PRD §11.4):** Without explicit client-to-warehouse allocation and WH-01 zone/location ownership linkage, multi-client stock can be placed in incompatible zones.

---

## 6. End-to-End Workflows (Structured Specification)

### Workflow 1: Client Onboarding & Activation
- **Trigger:** New 3PL client signs commercial agreement or requests warehouse onboarding.
- **Actor:** Warehouse Administrator / Finance & Billing Manager.
- **Preconditions:** At least one active Warehouse exists in `WH-01`.
- **Main Steps:**
  1. Create Client record (`code`, `legalName`, `displayName`, `taxIdentifier`, `billingEmail`, `billingAddress`, `currency`).
  2. Add primary operations and billing contacts.
  3. Configure at least one `ClientWarehouseAllocation` (`warehouseId`, `ownershipRule`).
  4. Activate Client (`onboarding` → `active`).
- **Decision Points:** Is client `dedicated_only` or `shared_allowed` at the allocated warehouse?
- **Outputs:** Active `Client` record + `ClientWarehouseAllocation` available to `WH-01`, `WH-03`, and `WH-04`.
- **Failure Paths:** Duplicate `client.code` (`409 CONFLICT`), invalid tax ID format (`400 VALIDATION_ERROR`), activation attempted without billing details or warehouse allocation (`400 VALIDATION_ERROR`).
- **Audit Events:** `client.create`, `client.allocation_create`, `client.status_change`.

### Workflow 2: Contract & Rate Card Creation and Approval
- **Trigger:** Finance & Billing Manager sets up commercial terms for an onboarded client.
- **Actor:** Finance & Billing Manager (creator); Warehouse Owner / Finance Manager (approver).
- **Preconditions:** Client exists (`onboarding` or `active`) and is allocated to the target Warehouse.
- **Main Steps:**
  1. Create `ClientContract` in `draft` (`contractNumber`, `effectiveDate`, `expiryDate`, `billingFrequency`, `freeStorageDays`, `minimumBillingAmount`).
  2. Add `RateCardRule` items (`chargeCategory`, `activityType`, `billingUnit`, `rateAmount`, optional `environmentFilter`).
  3. Submit contract (`draft` → `pending_approval`).
  4. Approver reviews and activates (`pending_approval` → `active`).
- **Decision Points:** Does `[effectiveDate, expiryDate]` overlap an existing `active` contract for the same `(clientId, warehouseId)`?
- **Outputs:** Approved, immutable `active` Contract & Rate Card ready for future `WH-20` billing.
- **Failure Paths:** Overlapping active contract dates (`409 CONFLICT`), missing rate rules on submit (`400 VALIDATION_ERROR`), unauthorized approver (`403 PERMISSION_DENIED`).
- **Audit Events:** `contract.create`, `contract.submit`, `contract.approve`, `contract.reject`.

### Workflow 3: Rate Revision / Contract Versioning
- **Trigger:** Annual rate escalation (`SOURCE VERIFIED` — 3PL CPI/labor adjustment) or negotiated rate change.
- **Actor:** Finance & Billing Manager + Approver.
- **Preconditions:** An `active` contract exists.
- **Main Steps:**
  1. Clone/create new contract version (`version = N + 1`, `status = draft`) with new `effectiveDate`.
  2. Modify rate rules on the new draft version.
  3. Approve & activate new version; system atomically transitions prior version to `superseded`.
- **Decision Points:** Must prior version's `expiryDate` / `superseded` boundary align with new `effectiveDate`?
- **Outputs:** New `active` contract version; historical version preserved as `superseded`.
- **Failure Paths:** Attempting to edit an `active` rate rule directly (`409 CONFLICT`).
- **Audit Events:** `contract.version_create`, `contract.supersede`, `contract.activate`.

### Workflow 4: Client Suspension & Offboarding
- **Trigger:** Billing non-payment/dispute (suspension) or end of 3PL engagement (offboarding).
- **Actor:** Finance & Billing Manager / Warehouse Owner.
- **Preconditions:** Client is `active` (for suspension) or `active`/`suspended` (for offboarding).
- **Main Steps:**
  1. Enter mandatory `reason` (and confirmation dialog).
  2. For offboarding: verify zero active contracts and zero WH-01 dedicated zone/location references (and zero inventory in later phases).
  3. Transition status (`suspended` or `offboarded`).
- **Outputs:** Updated client status blocking new operational allocations.
- **Failure Paths:** Active contracts or WH-01 dedicated references exist (`409 CONFLICT`).
- **Audit Events:** `client.status_change` with mandatory `reason`.

---

## 7. Workflow States & Transitions

### 7.1 Client Lifecycle
```mermaid
stateDiagram-v2
    [*] --> Onboarding : Create Client
    Onboarding --> Active : Activate (billing & >=1 allocation valid)
    Active --> Suspended : Suspend (reason required)
    Suspended --> Active : Reactivate (reason required)
    Active --> Offboarded : Offboard (no active contracts / WH-01 refs / stock)
    Suspended --> Offboarded : Offboard (no active contracts / WH-01 refs / stock)
```

### 7.2 Contract & Rate Card Lifecycle
```mermaid
stateDiagram-v2
    [*] --> Draft : Create Contract + Rate Rules
    Draft --> PendingApproval : Submit (>=1 rate rule)
    PendingApproval --> Active : Approve (no date overlap)
    PendingApproval --> Draft : Reject (reason required)
    Active --> Superseded : New Version Activated
    Active --> Expired : Expiry Date Reached
    Active --> Terminated : Early Termination (reason + approval)
```

---

## 8. Business Rules & Validations

- **BR-WH02-01 (Unique Client Code):** `client.code` is globally unique (`^[A-Z0-9][A-Z0-9_-]{1,47}$`).
- **BR-WH02-02 (Non-Overlapping Active Contracts):** At most one `active` contract may cover overlapping dates for a `(clientId, warehouseId)` pair.
- **BR-WH02-03 (Immutable Active Rate Cards):** `active`, `superseded`, `expired`, and `terminated` contracts cannot have their rate rules edited in place; changes require a new contract version.
- **BR-WH02-04 (Offboarding Guard):** A Client cannot be offboarded while holding `active` contracts or active dedicated `WH-01` zone/location ownership.
- **BR-WH02-05 (Append-Only Audit):** All client, allocation, contract, and rate-card mutations log to `audit_logs`.
- **VR-WH02-01 (Dates):** `expiryDate >= effectiveDate` when `expiryDate` is set.
- **VR-WH02-02 (Non-Negative Rates & Minimums):** `freeStorageDays >= 0`, `minimumBillingAmount >= 0`, `rateAmount >= 0`.
- **VR-WH02-03 (India GSTIN Hint — `SOURCE VERIFIED`):** When `country === 'IN'` and `taxIdentifier` is provided, validate 15-character GSTIN pattern (`^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$`) if strict mode is approved (`OQ-WH02-03`).

---

## 9. Exceptions, Failure Scenarios & Recovery Paths

| ID | Exception | Detection | Immediate Action | Recovery |
|---|---|---|---|---|
| **EX-WH02-01** | Duplicate `client.code` or `contractNumber` | DB unique constraint | Reject with `409 CONFLICT` | Use unique identifier |
| **EX-WH02-02** | Overlapping active contract dates | Pre-activation query | Reject with `409 CONFLICT` | Adjust `effectiveDate` or supersede/terminate prior contract |
| **EX-WH02-03** | Editing an `active` rate card in place | Status guard | Reject with `409 CONFLICT` | Create new contract version (`N + 1`) |
| **EX-WH02-04** | Offboarding client still linked in WH-01 | Cross-table check | Reject with `409 CONFLICT` | Clear/reassign WH-01 dedicated zones/locations first |
| **EX-WH02-05** | Suspending client with active inventory | Status check | Allow suspension (blocks future intake); preserve storage billing | Resolve commercial hold or offboard stock |

---

## 10. Data Entities & Relationships (Conceptual — Not Final DB Schema)

```mermaid
erDiagram
    CLIENT ||--o{ CLIENT_CONTACT : has
    CLIENT ||--o{ CLIENT_WAREHOUSE_ALLOCATION : allocated_to
    CLIENT ||--o{ CLIENT_CONTRACT : signs
    CLIENT_CONTRACT ||--o{ RATE_CARD_RULE : defines

    CLIENT {
        uuid id
        string code "unique"
        string legalName
        string displayName
        string status
        string taxIdentifier "nullable"
        string billingEmail
        string billingAddress
        string country "default IN"
        string currency "default INR"
    }

    CLIENT_CONTACT {
        uuid id
        uuid clientId
        string name
        string role "operations|billing|admin"
        string email
        string phone
        boolean isPrimary
    }

    CLIENT_WAREHOUSE_ALLOCATION {
        uuid id
        uuid clientId
        uuid warehouseId
        string ownershipRule "dedicated_only|shared_allowed"
        boolean isActive
    }

    CLIENT_CONTRACT {
        uuid id
        uuid clientId
        uuid warehouseId
        string contractNumber "unique"
        int version
        string status
        date effectiveDate
        date expiryDate "nullable"
        string billingFrequency
        int freeStorageDays
        decimal minimumBillingAmount
        string approvedBy "nullable"
    }

    RATE_CARD_RULE {
        uuid id
        uuid contractId
        string chargeCategory "storage|handling|packaging|special"
        string activityType
        string billingUnit
        decimal rateAmount
        string environmentFilter "nullable"
    }
```

---

## 11. Dependencies on WH-01 & Future Modules

- **WH-01 (Warehouse & Location Setup):** `zones.default_client_id` and `locations.override_client_id` reference client identity; WH-02 provides the authoritative `clients` master.
- **WH-03 (Product & SKU Master):** SKUs belong to a `clientId`.
- **WH-12 (Inventory Ledger):** Every stock balance & transaction records `clientId` ownership.
- **WH-20 (Billing & Financial Reconciliation):** Reads `CLIENT_CONTRACT` + `RATE_CARD_RULE` snapshots to calculate storage/handling charges.

---

## 12. Permissions, Audit & API Considerations

- **Permissions (`requireRole`):**
  - Read: `warehouse_admin`, `warehouse_manager`, `finance_manager`, `operations_supervisor`, `viewer`.
  - Client/Allocation Write: `warehouse_admin`, `warehouse_manager`, `finance_manager`.
  - Contract/Rate Card Approve: `warehouse_admin`, `finance_manager`, `warehouse_owner`.
- **API Endpoints (`/api/v1/clients...`):**
  - `GET/POST /api/v1/clients`, `GET/PATCH /api/v1/clients/:clientId`, `POST /api/v1/clients/:clientId/status`
  - `GET/POST /api/v1/clients/:clientId/allocations`
  - `GET/POST /api/v1/clients/:clientId/contracts`, `POST /api/v1/clients/:clientId/contracts/:contractId/submit`, `POST /api/v1/clients/:clientId/contracts/:contractId/approve`, `POST /api/v1/clients/:clientId/contracts/:contractId/terminate`
  - `GET /api/v1/clients/:clientId/audit-logs`

---

## 13. Required Screens & UX Workflows (`ux-master-instructions.md` + `@ops/ui`)

1. **Clients List (`/clients`):** `TableToolbar` (search code/legal name, filter by status), full-width `DataTable`, `Pagination`, `Create Client` `Drawer`.
2. **Client Detail (`/clients/:clientId`):** `Tabs`:
   - `Overview & Contacts`
   - `Warehouse Allocations`
   - `Contracts & Rate Cards` (with `Create Contract` / `Rate Card Rules` `Drawer` and `ConfirmationDialog` for activation/termination)
   - `Audit Log`

---

## 14. Acceptance Criteria (`AC-WH02`)

- **AC-WH02-01:** Authorized users can create, list, edit, suspend, and offboard Clients with Zod validation.
- **AC-WH02-02:** Users can allocate Clients to Warehouses (`dedicated_only` | `shared_allowed`).
- **AC-WH02-03:** Users can create versioned Contracts with Rate Card Rules, submit for approval, and activate them.
- **AC-WH02-04:** Overlapping active contracts for the same `(client, warehouse)` are rejected with `409 CONFLICT`.
- **AC-WH02-05:** Active contracts reject in-place rate-rule edits (`409 CONFLICT`).
- **AC-WH02-06:** Offboarding a client with active contracts or WH-01 dedicated zone/location references is blocked (`409 CONFLICT`).
- **AC-WH02-07:** All mutations record immutable `audit_logs` and enforce RBAC (including production 401 guard).

---

## 15. External Sources (`SOURCE VERIFIED`)

1. **3PL Rate Card & Billing Best Practices:** [Extensiv — 3PL Billing](https://www.extensiv.com/), [Fulfillt](https://www.fulfillt.com/), [GullySystem](https://www.gullysystem.com/) (storage snapshot models, activity-based handling triggers, minimum commitments, and revenue leakage prevention).
2. **India GSTIN 15-Digit Structure:** [Official GST Portal (gst.gov.in)](https://www.gst.gov.in/) (2-digit state code + 10-char PAN + 1-char entity code + `'Z'` + 1-char checksum).

---

## 16. Resolved Decisions (`DECISION`) & Traceability

| ID | Original Question | Approved Decision | Traceability & Requirements |
|---|---|---|---|
| **DEC-WH02-01** (`OQ-WH02-01`) | WH-01 Client Reference (`clients.id` vs `clients.code`) | **Resolved:** Use UUID foreign keys to `clients.id`; UI displays `clients.code`. | Never use `clients.code` as a relational FK. Convert WH-01 `zones.default_client_id` and `locations.override_client_id` to `UUID` referencing `clients(id)` after creating `clients` in migration `0003`. |
| **DEC-WH02-02** (`OQ-WH02-02`) | Contract Scope (`(client, warehouse)` vs multi-warehouse) | **Resolved:** Phase 1 contracts are scoped strictly to `(client_id, warehouse_id)`. | Enforced via schema & service validation. Multi-warehouse master agreements + schedules are deferred as a future extension path. |
| **DEC-WH02-03** (`OQ-WH02-03`) | Tax ID Validation (strict GSTIN vs flexible) | **Resolved:** Flexible & country-aware (`tax_country`, `tax_id_type`, `tax_identifier`). | Validate 15-char India GSTIN format only when `tax_id_type === 'IN_GSTIN'`. Format validation is **not** legal registration verification. |
| **DEC-WH02-04** (`OQ-WH02-04`) | Contract Approval (`creator != approver` vs role-only) | **Resolved:** Requires an authorized role-based approver (`finance_manager` or `warehouse_owner`) who is **not** the contract creator (`approved_by <> created_by`). | Enforced in service & DB `CHECK` constraint. Records `created_by`, `approved_by`, `approved_at`, `version` in audit trail. Note: `finance_manager` and `warehouse_owner` must be added to `backend/src/middleware/auth.ts`. |

See [wh-02-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-02/wh-02-schema-and-migration-plan.md) for the complete schema, cross-module migration ordering, and rollback plan.
