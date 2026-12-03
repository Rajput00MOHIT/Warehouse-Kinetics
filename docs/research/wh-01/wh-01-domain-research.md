# WH-01: Warehouse & Location Setup — Domain Research & Proposal

**Process ID:** WH-01  
**Process Name:** Warehouse & Location Setup  
**Phase:** Phase 1 — R&D & Domain Modelling  
**Status:** Decisions Approved — Schema & Migration Plan Ready for Review  
**Linked Documents:**
- Master PRD & R&D Kit v0.1
- [warehouse-operations-deep-dive-workbook.md](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md)
- [ux-master-instructions.md](file:///Users/webkorps/Desktop/new%20product/docs/design/ux-master-instructions.md)

---

## 1. Evidence & Separation Rules

Every statement in this document is tagged using the Workbook's evidence taxonomy:

- **CONFIRMED (PRD):** Explicitly defined in the Master PRD & R&D Kit v0.1 or user prompt.
- **HYPOTHESIS / ASSUMPTION:** Proposed operational behaviour requiring user/operator validation before engineering.
- **OPEN QUESTION:** Unresolved business or operational decision requiring stakeholder approval.
- **FIELD VERIFIED:** _None yet._ No warehouse site visit or operator interview has been recorded in this session.

> **Important:** The Entity & Relationship Proposal in Section 5 is a **conceptual domain model**, not a finalized database schema. No migrations or tables will be created until this proposal is reviewed and approved.

---

## 2. Domain Investigation (10 Core Areas)

### 2.1 Warehouse Creation & Configuration
- **CONFIRMED (PRD §10.2):** A Warehouse record requires: Warehouse ID, Warehouse name, address, time zone, operating calendar, warehouse type, total capacity, zones/aisles/racks/shelves/bins, docks, yard, storage restrictions, and operational status.
- **CONFIRMED (PRD Market Focus):** Market focus is India initially, with international expansion evaluated later. Therefore, address, time zone (default `Asia/Kolkata` as `HYPOTHESIS`), and metric/imperial unit preferences must not be hardcoded to one country.
- **HYPOTHESIS:** Warehouse types should support at least: `fulfilment_centre`, `3pl_multi_client`, `distribution_centre`, `cold_storage`, `manufacturing`, `cross_dock`, and `general_storage`.
- **OPEN QUESTION (OQ-WH01-01):** Which operational calendar granularity is needed in Phase 1 (working days + shift windows, or simple holiday/operating-hours metadata)?

### 2.2 Warehouse Hierarchy
- **CONFIRMED (Prompt & PRD §5.1, §10.3):** Target hierarchy is `Warehouse → Zone → Aisle → Rack → Shelf → Bin`.
- **HYPOTHESIS:** Not every physical area in an Indian SME or 3PL warehouse uses all 6 levels:
  - **Racked storage:** Uses all levels (`Zone → Aisle → Rack → Shelf → Bin`).
  - **Floor / bulk / staging / receiving / dock areas:** Often exist directly under a `Zone` (e.g., `Receiving Zone → Floor Bay 01`) without `Aisle → Rack → Shelf`.
  - **Recommendation:** Model **Zone** as a mandatory grouping under **Warehouse**, and allow **Location** (`Bin` / `Bay` / `Dock` / `Staging Slot`) to carry optional `aisle`, `rack`, `shelf`, and `bin` coordinates (or a parent-child location tree) so both 6-level racked warehouses and flat floor-storage warehouses work without artificial dummy racks.
- **OPEN QUESTION (OQ-WH01-02):** Should `Zone` be a first-class entity with its own configuration (temperature/hazard/client rules inherited by child locations), while `Aisle / Rack / Shelf / Bin` are structured location coordinates? (Recommended: Yes — keeps hierarchy clean and bulk generation fast.)

### 2.3 Location Types
- **CONFIRMED (Prompt):** Required location types: `storage`, `picking`, `receiving`, `staging`, `quarantine`, `dispatch`.
- **HYPOTHESIS:** Additional operational types often needed in PRD §7 (Gate/Yard & Returns): `dock`, `yard`, `returns`, `packing_station`, `damage_hold`.
- **CONFIRMED (PRD §10.3):** Eligibility flags must distinguish what operations are permitted at a location:
  - `isPutawayEligible`
  - `isPickingEligible`
  - `isReplenishmentEligible`
  - `isReceivingEligible` / `isDispatchEligible` (`HYPOTHESIS`)
  - Example: A `quarantine` location must **not** be `isPickingEligible` (prevents accidental allocation/picking of uninspected stock).

### 2.4 Location Capacity (Quantity, Weight, Volume, Dimensions)
- **CONFIRMED (Prompt & PRD §10.3):** Capacity attributes include quantity limit (units/cartons/pallets), weight limit, volume, and physical dimensions (length, width, height).
- **HYPOTHESIS:** Capacity enforcement varies by warehouse:
  - Some locations enforce **strict** weight/volume limits (e.g., high-bay pallet racking where overloading is a safety hazard).
  - Some floor/bulk locations track **advisory** capacity or pallet-position count only.
  - **Recommendation:** Support explicit UoMs (`kg`, `cm`, `cbm`) and a `capacityEnforcement` mode (`strict` | `advisory` | `none`) per location or zone.
- **OPEN QUESTION (OQ-WH01-03):** In Phase 1, should location occupancy be tracked only as `empty` / `occupied` / `full` until `Product Master` (WH-03) and `Inventory Ledger` (WH-12) exist, with numeric capacity fields validated at setup time?

### 2.5 Storage Restrictions & Compatibility Rules
- **CONFIRMED (PRD §7.5, §10.3):** Put-away and storage must validate product compatibility and storage restrictions.
- **HYPOTHESIS:** Core restriction dimensions:
  - **Environment / Temperature:** `ambient`, `chilled`, `frozen`, `climate_controlled`
  - **Hazard / Compliance:** `non_hazardous`, `flammable`, `corrosive`, `fragile`, `high_value`
  - **Handling / Equipment:** `manual`, `pallet_jack`, `reach_truck`, `forklift`
  - **Velocity / ABC Class:** `fast_moving`, `medium`, `slow_moving` (for slotting/picking proximity)
- **HYPOTHESIS:** Zones define default restrictions; individual locations can inherit or override them.

### 2.6 Location Status & Availability
- **CONFIRMED (PRD §7.6, §10.3):** Locations have operational statuses (`active`, `inactive`, `blocked`) and occupancy state.
- **HYPOTHESIS:** Separate **Administrative Status** from **Physical Occupancy**:
  - **Administrative Status:** `draft` (optional) → `active` ↔ `blocked` (e.g., damaged rack, cycle count freeze, spill) → `inactive` (decommissioned).
  - **Occupancy State (computed when inventory exists):** `empty`, `partially_occupied`, `full`.
  - **Availability Rule:** A location is **available for put-away** only when `status === 'active'` AND `isPutawayEligible === true` AND (if `strict` capacity) remaining capacity > 0.

### 2.7 Location Codes, Barcode & QR Identification
- **CONFIRMED (Prompt & PRD §10.3):** Every location needs a unique `locationCode` and scannable barcode / QR identification.
- **HYPOTHESIS:**
  - **Deterministic Code Format:** `{ZONE}-{AISLE}-{RACK}-{SHELF}-{BIN}` (e.g., `Z01-A02-R03-S01-B04`), unique within a Warehouse (`(warehouseId, locationCode)` unique).
  - **Barcode / QR Payload:** Store `barcodeValue` (defaulting to `locationCode` or a warehouse-prefixed URI/URN such as `LOC:{warehouseCode}:{locationCode}`) so handheld scanners and mobile cameras can unambiguously resolve the exact warehouse and location.
  - **Label Printing:** Support exporting printable location label data (Code-128 + QR payload + human-readable coordinates) in Phase 1/2.

### 2.8 Multi-Warehouse & Client Ownership Considerations
- **CONFIRMED (PRD §10.3, §10.4, §11.4):**
  - The platform supports multiple warehouses and multiple clients (3PL / multi-client fulfilment).
  - **Hard Rule (PRD §11.4):** *"No accidental client inventory mixing."*
- **HYPOTHESIS:** Locations must support a `clientAllocationMode`:
  - `shared`: Multiple clients' stock may coexist (only when separated by LPN/bin rules and permitted by client contract).
  - `dedicated`: Restricted to a single `dedicatedClientId` (common for 3PL dedicated cages/zones/bins).
- **OPEN QUESTION (OQ-WH01-04):** Should client restriction be enforced at the **Zone** level, **Location** level, or both (Location inherits Zone's `dedicatedClientId` unless overridden)?

### 2.9 Creation, Editing, Deactivation & Validation Workflows
- **Single Warehouse Creation:** Create warehouse → configure address, timezone, type, operating hours → activate.
- **Zone Creation:** Create zone inside warehouse → set environment, hazard, client allocation mode → activate.
- **Single Location Creation & Bulk Location Generation:**
  - Single: Create individual dock, staging, quarantine, or bin location.
  - **Bulk Generator (`HYPOTHESIS` — high operational value):** Operators rarely create 2,000 bins one by one. Provide a structured bulk generator (e.g., Zone `Z01`, Aisles `01..04`, Racks `01..10`, Shelves `A..D`, Bins `01..06` → preview 960 generated codes + collision check → atomic create).
- **Editing & Deactivation:**
  - Editing capacity/restrictions must validate against current occupancy (when inventory exists).
  - Deactivating (`active` → `inactive`) or blocking (`active` → `blocked`) requires a reason code and audit log entry.

### 2.10 Operational Exceptions & Audit Requirements
- **CONFIRMED (PRD §15.2):** Critical actions must record Actor, Action, Entity, Previous value, New value, Timestamp, Reason, Approval, and Source system.
- **Key Exceptions:** Duplicate location code, deactivating a warehouse/zone/location that has active stock or open tasks, shrinking capacity below occupied stock, invalid parent/zone state, partial failure in bulk generation.

---

## 3. Workflow & State Diagrams

### 3.1 Warehouse Lifecycle
```mermaid
stateDiagram-v2
    [*] --> Draft : Create Warehouse
    Draft --> Active : Activate (address & timezone valid)
    Active --> Maintenance : Schedule Maintenance / Audit
    Maintenance --> Active : Resume Operations
    Active --> Inactive : Deactivate (no active stock/tasks)
    Maintenance --> Inactive : Deactivate (no active stock/tasks)
    Inactive --> Active : Reactivate
```

### 3.2 Location Lifecycle
```mermaid
stateDiagram-v2
    [*] --> Active : Create / Bulk Generate
    Active --> Blocked : Block (damage, cycle count, spill, reason required)
    Blocked --> Active : Unblock (supervisor approval / reason)
    Active --> Inactive : Deactivate (occupancy == 0 & no open tasks)
    Blocked --> Inactive : Deactivate (occupancy == 0 & no open tasks)
    Inactive --> Active : Reactivate
```

### 3.3 Bulk Location Generation Flow
```mermaid
flowchart TD
    A["Select Warehouse & Zone"] --> B["Define Coordinate Ranges (Aisle, Rack, Shelf, Bin)"]
    B --> C["Set Location Type, Eligibility, Capacity & Restrictions"]
    C --> D["Preview Generated Codes & Check Collisions"]
    D -->|Collisions Found| E["Highlight Conflicts / Choose Skip or Abort"]
    E --> B
    D -->|Valid| F["Confirm Bulk Creation"]
    F --> G["Atomic Transaction: Create Locations + Audit Entry"]
```

---

## 4. Entity & Relationship Proposal (Conceptual — Not Final DB Schema)

```mermaid
erDiagram
    WAREHOUSE ||--o{ ZONE : contains
    WAREHOUSE ||--o{ LOCATION : owns
    ZONE ||--o{ LOCATION : groups
    WAREHOUSE ||--o{ AUDIT_LOG : records

    WAREHOUSE {
        uuid id
        string code "unique"
        string name
        string warehouseType
        string status "draft|active|maintenance|inactive"
        string timezone
        string addressLine1
        string city
        string state
        string postalCode
        string country
        int dockCount
    }

    ZONE {
        uuid id
        uuid warehouseId
        string code "unique per warehouse"
        string name
        string environmentType "ambient|chilled|frozen|controlled"
        string hazardClass
        string clientAllocationMode "shared|dedicated"
        uuid dedicatedClientId "nullable"
        string status "active|blocked|inactive"
    }

    LOCATION {
        uuid id
        uuid warehouseId
        uuid zoneId
        string locationCode "unique per warehouse"
        string barcodeValue "unique per warehouse"
        string locationType "storage|picking|receiving|staging|quarantine|dispatch|dock|yard"
        string aisle "nullable"
        string rack "nullable"
        string shelf "nullable"
        string bin "nullable"
        boolean isPutawayEligible
        boolean isPickingEligible
        boolean isReplenishmentEligible
        string capacityEnforcement "strict|advisory|none"
        decimal maxWeightKg "nullable"
        decimal maxVolumeCbm "nullable"
        int maxUnits "nullable"
        decimal lengthCm "nullable"
        decimal widthCm "nullable"
        decimal heightCm "nullable"
        uuid dedicatedClientId "nullable"
        string status "active|blocked|inactive"
        string blockReason "nullable"
    }
```

---

## 5. Business Rules & Validation Rules

### Business Rules (`BR-WH01`)
- **BR-WH01-01 (Code Uniqueness):** `warehouse.code` is globally unique. `zone.code`, `location.locationCode`, and `location.barcodeValue` are unique within a `warehouseId`.
- **BR-WH01-02 (Quarantine Isolation):** Locations with `locationType === 'quarantine'` must default `isPickingEligible = false` and `isReplenishmentEligible = false`.
- **BR-WH01-03 (Deactivation Guard):** A Warehouse, Zone, or Location cannot transition to `inactive` if it holds non-zero inventory or has open operational tasks (enforced via inventory/task hooks in later phases).
- **BR-WH01-04 (Client Isolation):** If a Zone has `clientAllocationMode === 'dedicated'`, child Locations inherit `dedicatedClientId` and cannot be reassigned to a different client without changing the Zone or moving the Location.
- **BR-WH01-05 (Audit Trail):** Every create, update, status transition (`block`, `unblock`, `deactivate`), and bulk generation must write an immutable audit record containing actor, timestamp, previous state, new state, and reason (for blocks/deactivations).

### Validation Rules (`VR-WH01`)
- **VR-WH01-01:** `warehouse.code` and `locationCode` must match uppercase alphanumeric + hyphen/underscore pattern (`^[A-Z0-9][A-Z0-9_-]{1,47}$`), trimmed and normalized to uppercase.
- **VR-WH01-02:** `maxWeightKg`, `maxVolumeCbm`, `maxUnits`, `lengthCm`, `widthCm`, `heightCm` must be strictly `> 0` when provided.
- **VR-WH01-03:** `blockReason` is mandatory (min 5 characters) when setting status to `blocked` or `inactive`.
- **VR-WH01-04:** Bulk generation preview must cap single-batch creation (e.g., max `5,000` locations per request) to prevent accidental runaway generation.

---

## 6. Exception Scenarios

| ID | Exception | Detection | Immediate Action | Recovery | Approval | Audit Requirement |
|---|---|---|---|---|---|---|
| EX-WH01-01 | Duplicate `locationCode` or `barcodeValue` | Unique constraint / pre-flight check | Reject creation with `CONFLICT` (409) & highlight conflicting code | User adjusts coordinate range or chooses "skip existing" in bulk mode | None | Log failed bulk attempt if applicable |
| EX-WH01-02 | Deactivating an occupied location | Inventory/task check before transition | Block transition with `CONFLICT` (409) and show current stock/task count | Transfer/clear stock (WH-10) or cancel/reassign tasks, then retry | Supervisor / Inventory Controller | Log blocked attempt & final deactivation |
| EX-WH01-03 | Blocking a location with active pick/put-away tasks | Open task check on status change | Allow block for safety, flag affected open tasks as `Blocked` / exception | Supervisor reassigns tasks to alternate locations | Operations Supervisor | Record block reason & affected task IDs |
| EX-WH01-04 | Shrinking capacity below current occupancy | Capacity check on edit | Reject edit with `VALIDATION_ERROR` (400) | Move excess stock out first or adjust limit | Warehouse Manager | Record old/new capacity attempt |
| EX-WH01-05 | Bulk generation collision mid-batch | Pre-flight collision check + DB transaction | Roll back entire batch (atomic) or skip existing if explicitly selected | Review preview report and re-run | Warehouse Admin | Single batch audit entry with count |

---

## 7. API Requirements (Using `@ops/contracts` Envelopes)

All endpoints live under `/api/v1/` and return `createApiSuccessSchema` / `ApiErrorEnvelopeSchema` with `x-request-id`:

- **Warehouses:**
  - `GET /api/v1/warehouses` — Paginated list (`PaginationQuerySchema`, search, filter by `status`, `warehouseType`)
  - `POST /api/v1/warehouses` — Create warehouse
  - `GET /api/v1/warehouses/:warehouseId` — Get warehouse details + summary counts (zones, locations by status)
  - `PATCH /api/v1/warehouses/:warehouseId` — Update warehouse configuration
  - `POST /api/v1/warehouses/:warehouseId/status` — Transition status (`active` | `maintenance` | `inactive`) with `reason`
- **Zones:**
  - `GET /api/v1/warehouses/:warehouseId/zones` — List zones for a warehouse
  - `POST /api/v1/warehouses/:warehouseId/zones` — Create zone
  - `PATCH /api/v1/warehouses/:warehouseId/zones/:zoneId` — Update zone
- **Locations:**
  - `GET /api/v1/warehouses/:warehouseId/locations` — Paginated list, filter by `zoneId`, `locationType`, `status`, `isPickingEligible`, `isPutawayEligible`, search by `locationCode` / `barcodeValue`
  - `POST /api/v1/warehouses/:warehouseId/locations` — Create single location
  - `POST /api/v1/warehouses/:warehouseId/locations/bulk-preview` — Preview generated codes & detect collisions
  - `POST /api/v1/warehouses/:warehouseId/locations/bulk` — Atomically create bulk locations
  - `PATCH /api/v1/warehouses/:warehouseId/locations/:locationId` — Update capacity, eligibility, restrictions
  - `POST /api/v1/warehouses/:warehouseId/locations/:locationId/status` — Block, unblock, or deactivate with mandatory `reason`

---

## 8. Screen & Interaction Requirements (`ux-master-instructions.md`)

All UIs must reuse `AppShell` and `@ops/ui` components without decorative cards or visual clutter:

1. **Warehouses List (`/warehouses`)**
   - Breadcrumbs: `Operations > Warehouses`
   - Primary action: `Create Warehouse` (opens dedicated form page or clean drawer)
   - `TableToolbar` (search by code/name, filter by status/type) + full-width `DataTable` + `Pagination`
   - Columns: `Code`, `Name`, `Type`, `City / Region`, `Zones`, `Locations`, `Status` (`StatusBadge`), `Actions` (`DropdownMenu`)
   - States: Loading, Empty (`EmptyState` with `Create Warehouse` CTA), Error (`ErrorState` with Retry).
2. **Warehouse Detail & Hierarchy Workspace (`/warehouses/:warehouseId`)**
   - Header: Warehouse name, code, `StatusBadge`, `Edit` / `Change Status` (`ConfirmationDialog` for deactivation)
   - `Tabs`:
     - **Zones:** `DataTable` of zones + `Create Zone` drawer
     - **Locations:** `TableToolbar` (search `locationCode`/barcode, filter by `Zone`, `Type`, `Status`) + `DataTable` (compact density toggle, numeric capacity columns) + `Create Location` & `Bulk Generate Locations` actions
     - **Configuration & Audit:** Warehouse address, timezone, operating hours, and immutable audit trail table.
3. **Bulk Location Generator (Dedicated Page or Multi-step Drawer)**
   - Step 1: Select Zone & coordinate pattern (`Aisle`, `Rack`, `Shelf`, `Bin` ranges)
   - Step 2: Set Location Type, Eligibility toggles (`Switch`), Capacity & Restrictions
   - Step 3: Live collision preview table showing generated codes + conflict `StatusBadge` before committing.

---

## 9. Acceptance Criteria (`AC-WH01`)

- **AC-WH01-01:** Authorized users can create, view, edit, and transition status of a Warehouse with Zod-validated inputs and clear field-level errors.
- **AC-WH01-02:** Users can create Zones under a Warehouse with environment, hazard, and client allocation rules.
- **AC-WH01-03:** Users can create single Locations and bulk-generate coordinate-based Locations with a pre-flight collision preview.
- **AC-WH01-04:** Duplicate `locationCode` or `barcodeValue` within the same Warehouse is rejected with `409 CONFLICT` and actionable error messaging.
- **AC-WH01-05:** Blocking or deactivating a Location requires a `reason` and writes an immutable audit log entry; deactivating an occupied location is blocked.
- **AC-WH01-06:** `quarantine` locations default to `isPickingEligible = false`.
- **AC-WH01-07:** All list views support search, filtering, pagination, loading, empty, and error recovery states using `@ops/ui` components and WCAG 2.2 AA keyboard/ARIA compliance.

---

## 10. Approved Decisions (`DECISION`)

| ID | Decision | Approved Specification |
|---|---|---|
| **DEC-WH01-01** | **Operating Calendar** | Support warehouse-level `timezone`, `workingDays`, and `shifts` configuration. Defer holiday calendars; never hardcode a universal schedule. |
| **DEC-WH01-02** | **Location Hierarchy** | `Zone` is a first-class entity. `Location` uses a flexible self-referencing parent-child hierarchy (`parentLocationId` + `levelType`) supporting Aisle/Rack/Shelf/Bin as well as flat locations (floor storage, docks, staging bays) without dummy levels. |
| **DEC-WH01-03** | **Capacity & Occupancy** | Implement configurable capacity limits and measurement units in WH-01. Do not implement live stock occupancy yet; clearly distinguish configured capacity from actual occupancy (wired to Product Master & Inventory Ledger later). |
| **DEC-WH01-04** | **Client Ownership** | Support Zone-level default client ownership and optional Location-level override, with effective ownership resolution and conflict validation. Location ownership does not replace inventory stock ownership. |
| **DEC-WH01-05** | **Target Segment** | Anchor initial defaults and validation on multi-client 3PL / fulfilment warehouses in India as a validation hypothesis, not a permanent product limitation. |

See [wh-01-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-01/wh-01-schema-and-migration-plan.md) for the finalized relational schema, migration plan, and future-compatibility review.
