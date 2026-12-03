# WMS — Canonical Roadmap & Pending Task Register Reconciliation

**Audit Date:** 2026-12-01  
**Audit Type:** Read-Only Investigation (No Application Code, Migrations, APIs, or UI Modified)  
**Repository State:** Local workspace `/Users/webkorps/Desktop/new product` (no `.git` directory present in workspace)

---

## 1. Authoritative Documents Inspected

1. [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md) — Canonical roadmap and phase status log.
2. [ANTIGRAVITY_MASTER_EXECUTION.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md) — Master execution protocol and precedence hierarchy.
3. [wms-product-wide-roadmap-reconciliation.md](file:///Users/webkorps/Desktop/new%20product/docs/research/product-wide/wms-product-wide-roadmap-reconciliation.md) — Post-`WH15` product-wide reconciliation.
4. [wms-complete-functional-benchmark-and-gap-checklist.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wms-complete-functional-benchmark-and-gap-checklist.md) — Functional benchmark & numbered gap register (`DM01`–`DM18`).
5. Completion reports for Tasks #35–#39:
   - [task-35-development-scope.md](file:///Users/webkorps/Desktop/new%20product/docs/research/task-35/task-35-development-scope.md) & [wave-management-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/task-35/wave-management-implementation-report.md)
   - [dynamic-slotting-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/slotting/dynamic-slotting-implementation-report.md)
   - [spatial-routing-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/routing/spatial-routing-implementation-report.md)
   - [intelligent-replenishment-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/replenishment/intelligent-replenishment-implementation-report.md)
   - [work-orchestration-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/work/work-orchestration-implementation-report.md)

---

## 2. Task #35–#39 Reconciliation & Numbering Verification

### Numbering Check
- In [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md), Tasks **#29–#32** (`WMS-PORTAL02`–`WMS-PORTAL-CLOSURE`) and Tasks **#35–#39** (`WMS-WAVE01`, `WMS-SLOT01`, `WMS-ROUTE01`, `WMS-REPLENISH01`, `WMS-WORK01`) have **no duplicate task numbers**.
- Tasks **#33 (`WMS-CARRIER01`)** and **#34 (`WMS-REVERSE01`)** carry their Task #33 / #34 identifiers in [carrier-integration-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/carrier/carrier-integration-implementation-report.md) and [reverse-logistics-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/reverse-logistics/reverse-logistics-implementation-report.md), while `phase-status-and-roadmap.md` records them without the `Task #33` / `Task #34` prefix.

### Task #39 (`WMS-WORK01`) Overlap & Adapter Audit
Verified against [work.service.ts](file:///Users/webkorps/Desktop/new%20product/backend/src/modules/work/work.service.ts) and [0034_work_orchestration.sql](file:///Users/webkorps/Desktop/new%20product/backend/src/db/migrations/0034_work_orchestration.sql):
- **Actually integrated in `WorkService.syncWorkItems` & eligibility engine:**
  - `WMS-LABOUR01` (`workforce_profiles`, `shift_schedules`, `shift_assignments` attendance = `checked_in`, skills, active load cap `5`)
  - `WH-05` (`putaway_tasks`)
  - `WH-07` (`internal_movement_tasks`)
  - `WH-REPLENISH` (`replenishment_recommendations`, with automatic `replenishment -> wave` dependency blocking)
  - `WH-09` (`pick_tasks`, with automatic `pick -> pack` dependency blocking)
  - `WMS-WAVE01` (`pick_waves`)
  - `WH-10` (`pack_tasks`)
  - `WMS-DAMAGE01` (`damage_incidents`)
- **Schema-only categories in `chk_work_category` (NO adapters implemented yet):**
  - `receiving`, `cycle_count`, `dispatch`, `returns`, `gate_yard`, `equipment`

---

## 3. Completed vs. Pending & Deferred Task Register

### A. Completed Post-WH15 Tasks (#29–#39)
| Original Task ID | Task Name | Current Status | Evidence |
|---|---|---|---|
| **Task #29 (`WMS-PORTAL02`)** | Client Self-Service Inbound ASN Submission & Tracking | **Complete** | [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md), `portal.service.ts` |
| **Task #30 (`WMS-PORTAL03`)** | Client Self-Service Returns & RMA Management | **Complete** | [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md), `portal.service.ts` |
| **Task #31 (`WMS-PORTAL04`)** | Client Billing Documents & Downloadable PDF Invoices | **Complete** | [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md), `portal.pdf.ts` |
| **Task #32 (`WMS-PORTAL-CLOSURE`)** | Client Portal Development Closure | **Complete** | [client-portal-final-development-closure-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/client-portal/client-portal-final-development-closure-report.md), `0027` |
| **Task #33 (`WMS-CARRIER01`)** | Carrier Integration, Shipment Tracking & Logistics Connectivity | **Complete** (`sandbox_fixture`) | [carrier-integration-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/carrier/carrier-integration-implementation-report.md), `0028` |
| **Task #34 (`WMS-REVERSE01`)** | Carrier-Linked Reverse Logistics, Return Pickup & Shipment Tracking | **Complete** (`sandbox_fixture`) | [reverse-logistics-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/reverse-logistics/reverse-logistics-implementation-report.md), `0029` |
| **Task #35 (`WMS-WAVE01`)** | Wave Management & Batch/Cluster Picking | **Complete** | [wave-management-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/task-35/wave-management-implementation-report.md), `0030` |
| **Task #36 (`WMS-SLOT01`)** | Dynamic Slotting & Intelligent Re-slotting | **Complete** | [dynamic-slotting-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/slotting/dynamic-slotting-implementation-report.md), `0031` |
| **Task #37 (`WMS-ROUTE01`)** | Warehouse Spatial Mapping & Optimized Pick-Path Routing | **Complete** | [spatial-routing-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/routing/spatial-routing-implementation-report.md), `0032` |
| **Task #38 (`WMS-REPLENISH01`)** | Intelligent Replenishment & Forward-Pick Optimization | **Complete** | [intelligent-replenishment-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/replenishment/intelligent-replenishment-implementation-report.md), `0033` |
| **Task #39 (`WMS-WORK01`)** | Unified Warehouse Work Orchestration & Labor Dispatch | **Complete** | [work-orchestration-implementation-report.md](file:///Users/webkorps/Desktop/new%20product/docs/research/work/work-orchestration-implementation-report.md), `0034` |

### B. Pending / Unimplemented Benchmark & Governance Register
*(Source: [wms-complete-functional-benchmark-and-gap-checklist.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wms-complete-functional-benchmark-and-gap-checklist.md) and [wms-product-wide-roadmap-reconciliation.md](file:///Users/webkorps/Desktop/new%20product/docs/research/product-wide/wms-product-wide-roadmap-reconciliation.md))*

| Original Task ID | Task Name | Scope | Current Status | Evidence | Dependencies | Recommended Action |
|---|---|---|---|---|---|---|
| **DM10-01 / DM10-02** | Put-Wall Consolidation & 3D Volumetric Cartonization | Sort batch-picked totes into orders via put-wall; 3D box-size recommendation | **Pending / PO Decision** | `wms-complete-functional-benchmark-and-gap-checklist.md` §4.6; `task-35-development-scope.md` §1 | `WMS-WAVE01` (#35, Complete), `WH-10` | **PO Decision** (eligible next development candidate) |
| **DM06-03 / DM07-03 / DM12-01** | Mobile Scan Expansion (`@ops/scan-web`) | Port Cycle Counting, Replenishment/Movements, and RMA intake to `@ops/scan-web` | **Pending / PO Decision** | `wms-complete-functional-benchmark-and-gap-checklist.md` §4.4, §4.7 | `WH-06`, `WH-07`, `WH-12`, `@ops/scan-web` | **PO Decision** (eligible next development candidate) |
| **DM04-01..04** | Dock LPN Receiving, Opportunistic Cross-Docking, Container De-Stuffing, AQL QC | Cross-docking inbound to backorders; dock LPN tagging; AQL sampling | **Pending / PO Decision** | `wms-complete-functional-benchmark-and-gap-checklist.md` §4.3 | `WH-04`, `WH-05`, `WH-08` | **PO Decision** |
| **DM02-01..04** | Multi-Tier Packaging (TI-HI), Catch-Weight, Serial Genealogy, Kitting/BOM | Each/Case/Pallet barcodes, dual-UOM catch-weight, serial trace, BOM kits | **Deferred / PO Decision** | `wms-complete-functional-benchmark-and-gap-checklist.md` §4.1 | `WH-03`, `WH-04`–`WH-11` | **Defer / PO Decision** |
| **DM11-02 / DM11-03** | VICS BOL PDF & EOD Carrier Manifest Closeout | Automated BOL/Master BOL PDFs and EOD carrier manifest closeout | **Deferred / PO Decision** | `wms-complete-functional-benchmark-and-gap-checklist.md` §4.6 | `WH-11`, `WMS-CARRIER01` | **Defer / PO Decision** |
| **DM16-03** | Offline-First Mobile Store-and-Forward Queue | IndexedDB/local queue in `@ops/scan-web` for WiFi dead zones | **Deferred** | `wms-complete-functional-benchmark-and-gap-checklist.md` §4.9 | `@ops/scan-web` | **Defer** |
| **DM17-01 / DM18-01..02** | Product Recall Report, OTIF/Dock-to-Stock KPIs, Scheduled Reports | Lot recall trace, OTIF SLA %, automated executive email reports | **Deferred** | `wms-complete-functional-benchmark-and-gap-checklist.md` §4.10 | `WH-14`, `WH-06` | **Defer** |
| **WMS-WORK01 (Remaining Adapters)** | Work Orchestration Adapters for Remaining 6 Categories | Wire `receiving`, `cycle_count`, `dispatch`, `returns`, `gate_yard`, `equipment` into `WorkService.syncWorkItems` | **Pending / PO Decision** | `work.service.ts`, `0034_work_orchestration.sql` | `WMS-WORK01` (#39) | **PO Decision** |
| **Module 00 / WH-01–03 Closure** | Formal `F01`/`G01` Closure Reports & Live PG Tests (`WH-01`/`WH-02`) | Formal closure documentation and live PG tests for `wh01`/`wh02` | **Verification Gap** | `wms-product-wide-roadmap-reconciliation.md` §4.B | Core implementation complete | **Verify later** (QA phase) |

---

## 4. Next Eligible Development Task

- **No Task #40 is currently authorized in `docs/roadmap/phase-status-and-roadmap.md` or `ANTIGRAVITY_MASTER_EXECUTION.md`.**
- Per `ANTIGRAVITY_MASTER_EXECUTION.md`, Product Owner authorization is required before starting Task #40.
- The highest-readiness eligible candidates for Product Owner selection as **Task #40** are:
  1. **`DM10-01` / `DM10-02` (Put-Wall Consolidation & 3D Volumetric Cartonization)** — `WMS-WAVE01` (#35) prerequisite is now complete; directly extends `WH-10` packing.
  2. **`DM06-03` / `DM07-03` / `DM12-01` (`@ops/scan-web` Floor Execution Expansion)** — extends mobile scanning to Cycle Counting, Replenishment/Movements, and RMA intake.
  3. **`DM04-02` (Opportunistic & Planned Cross-Docking)** — intercepts inbound receipts for pending `WH-08` backorders.
  4. **`WMS-WORK01` Phase 2 Adapters** — wires `receiving`, `cycle_count`, `dispatch`, `returns`, `gate_yard`, and `equipment` into `WorkService.syncWorkItems`.

**Stopping here per read-only investigation rules and awaiting explicit Product Owner approval before starting Task #40.**
