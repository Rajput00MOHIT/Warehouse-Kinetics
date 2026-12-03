# WMS Product-Wide Roadmap Reconciliation (Post-WH15 Formal Closure)

**Audit Date:** 2026-11-27  
**Execution Type:** Documentation and Evidence Audit Only (No Implementation Authorized)  
**Canonical Roadmap Reviewed:** `docs/roadmap/phase-status-and-roadmap.md`

---

## 1. Audit Date & Repository State Reviewed

- **Audit Date:** `2026-11-27`
- **Repository Scope:** Monorepo WMS product (`frontend/`, `backend/`, `packages/contracts/`, `packages/ui/`, `docs/`), inspected immediately following the formal closure of `WH-15` at checkpoint `WH15-G01`.
- **Canonical Baseline:** `docs/roadmap/phase-status-and-roadmap.md` reflects completed implementation across `Phase 0`, `Module 00 — Platform Identity & Access`, `RBAC-01`, and operational modules `WH-01` through `WH-15` (migrations `0001` through `0019`), with no further `WH-16+` modules currently authorized in the roadmap.

---

## 2. Canonical Roadmap Structure

The canonical WMS roadmap in `docs/roadmap/phase-status-and-roadmap.md` is organized into:

1. **Foundation & Governance (`Phase 0`, Mobbin Benchmarking, Operational Governance, `Module 00`, `RBAC-01`):**
   - `Phase 0`: Monorepo foundation (`frontend/`, `backend/`, `packages/contracts/`, `packages/ui/`, `docs/`).
   - `Mobbin Benchmarking`: Skipped by explicit decision (`docs/design/mobbin-research-log.md`; not a blocker).
   - `Operational Governance`: Execution protocol and documentation index (`ANTIGRAVITY_MASTER_EXECUTION.md`, `DOCUMENTATION_INDEX.md`, `MARKDOWN_INSTRUCTION_AUDIT.md`, `CHECKPOINT_PROMPT_TEMPLATE.md`).
   - `Module 00`: Platform Identity & Access (`0005_auth_users_sessions.sql`), covering backend auth (`Phase D, Step 02`), operational shell (`Phase E, Step 01`), and frontend login/`AuthProvider`/CSRF (`Phase E, Step 02`).
   - `RBAC-01`: Role Separation & Application Experience (`docs/governance/RBAC_MATRIX.md`).
2. **Core Warehouse Operational Modules (`WH-01` through `WH-15`):**
   - Each module follows a gated checkpoint structure (`A01` Domain Research, `B01` Workflows & Business Rules, `B02` PO Decision Lock, `C01` Schema & Migration Design, `D01`/`D02` Backend & Contracts, `E01` Frontend Workspace, `F01` Integration & Workflow Acceptance, `G01` Formal Module Closure).
   - Database migrations span `0001` through `0019`.

---

## 3. Module-by-Module Status Table

| Module / Phase | Canonical Status | Latest Completed Checkpoint | Formal Closure (`G01`) | Key Evidence Paths | Documented Limitations / Notes |
|---|---|---|---|---|---|
| **Phase 0** | Complete | Foundation Setup | N/A (Foundation) | `docs/roadmap/phase-status-and-roadmap.md` | Monorepo (`frontend/`, `backend/`, `packages/contracts/`, `packages/ui/`, `docs/`) established. |
| **Mobbin Benchmarking** | Skipped by Decision | Skipped | N/A | `docs/design/mobbin-research-log.md` | Explicitly skipped; not a blocker. |
| **Operational Governance** | Complete | Protocol & Index Established | N/A | `docs/roadmap/phase-status-and-roadmap.md` | References `ANTIGRAVITY_MASTER_EXECUTION.md`, `DOCUMENTATION_INDEX.md`, `MARKDOWN_INSTRUCTION_AUDIT.md`, `CHECKPOINT_PROMPT_TEMPLATE.md`. |
| **Module 00 — Platform Identity & Access** | Implementation Complete | `Phase E, Step 02` (Frontend Login / AuthProvider / CSRF) | **No standalone `F01`/`G01` closure report** | `0005_auth_users_sessions.sql`, `auth.postgres.test.ts`, `rbac.postgres.test.ts`, `docs/roadmap/phase-status-and-roadmap.md` | Live PostgreSQL auth verified; no separate `F01`/`G01` closure document recorded. |
| **WMS `RBAC-01`** | Complete (with open PO items) | Role Separation & App Experience | N/A (Cross-cutting Governance) | `docs/governance/RBAC_MATRIX.md`, `docs/roadmap/phase-status-and-roadmap.md` | Preserves cross-module API read/execute ambiguities (`WH03_READ_ROLES`, `WH05_READ_ROLES`, `WH06_READ_ROLES`, `WH07_READ_ROLES`, `wh06.routes.ts:219`) pending PO sign-off. |
| **WH-01 — Warehouse & Location Setup** | Implementation Complete | Implementation (`0001`–`0002`, `0004`) | **Pending (`F01`/`G01` missing)** | `wh01.test.ts`, `docs/roadmap/phase-status-and-roadmap.md` | `pg-mem` tests pass; **Live API/PG integration & formal `F01`/`G01` closure pending**; deployment prerequisite: external IDP for production. |
| **WH-02 — Client and Contract Setup** | Implementation Complete | Implementation (`0003`–`0004`) | **Pending (`F01`/`G01` missing)** | `wh02.test.ts`, `docs/roadmap/phase-status-and-roadmap.md` | `pg-mem` tests pass; **Live API/PG integration & formal `F01`/`G01` closure pending**. |
| **WH-03 — Product and SKU Master** | Implementation Complete | `E01` (Frontend Workspace) | **Pending (`F01`/`G01` missing)** | `0006`, `wh03.postgres.test.ts`, `docs/roadmap/phase-status-and-roadmap.md` | `D01` (`0006`), `D02` (CSV Bulk Import), `E01` complete; live PG verified (`wh03.postgres.test.ts`); no `F01`/`G01` closure report in `docs/research/wh-03/`. |
| **WH-04 — Inbound & Receiving** | **Formally Closed** | `Phase G, Step 01` | **Closed** (recorded in roadmap / `wh-04` domain doc; no standalone `g01` file) | `0007`–`0008`, `wh04.postgres.test.ts` (`69/69`), `docs/roadmap/phase-status-and-roadmap.md` | Accepted limitation: no automated browser E2E run. |
| **WH-05 — Putaway & Storage** | **Formally Closed** | `M05-G01` | **Closed** (recorded inline in roadmap; no standalone `m05-g01` file) | `0009_wh05_putaway_storage.sql`, `wh05.postgres.test.ts`, `PutawayPage.test.tsx`, `docs/roadmap/phase-status-and-roadmap.md` (lines 361–371), `docs/research/wh-05/m05-b02-putaway-product-owner-decision-lock-report.md` | `M05-F01`/`M05-G01` evidence documented inline in roadmap (`78/78` tests passed: `@ops/web` 19/19 mocked `fetch`, `@ops/api` 41/41 incl. `pg-mem` & live PG 16+); non-blocking limitation: no automated browser E2E framework configured; `wh06PostingStatus = 'pending'` boundary preserved. |
| **WH-06 — Inventory Control & Ledger** | **Formally Closed** | `M06-G01` | **Closed** (recorded in roadmap / `wh-06` domain doc; no standalone `g01` file) | `0010`, `wh06.postgres.test.ts` (`88/88`), `docs/roadmap/phase-status-and-roadmap.md` | Known limitation: no Playwright/Cypress browser E2E. |
| **WH-07 — Replenishment & Internal Movement** | **Formally Closed** | `M07-G01` | **Closed** (recorded in roadmap / `wh-07` domain doc; no standalone `g01` file) | `0011`, `wh07.postgres.test.ts` (`101/101`), `docs/roadmap/phase-status-and-roadmap.md` | Known limitations: browser E2E not run; cross-module RBAC ambiguities preserved. |
| **WH-08 — Order & Fulfillment** | **Formally Closed** | `M08-G01` | **Closed** | `0012`, `docs/research/wh-08/m08-g01-module-acceptance-and-closure-review.md` | Deferred risks: browser E2E unverified (`DevToolsActivePort` missing), cross-module RBAC ambiguities open, raw UUID inputs in `OrdersWorkspacePage` create-order drawer. |
| **WH-09 — Picking & Wave Execution** | **Formally Closed** | `M09-G01` | **Closed** (no standalone `m09-g01` file; linked via `m09-c01-schema-and-migration-design.md`) | `0013`, `docs/research/wh-09/m09-c01-schema-and-migration-design.md`, `docs/roadmap/phase-status-and-roadmap.md` | Accepted with limitations: browser E2E unverified (`DevToolsActivePort` missing), cross-module `RBAC_MATRIX.md` ambiguities open, `Materialize Pick Task` uses raw `orderId` UUID input. |
| **WH-10 — Packing & Cartonization** | **Formally Closed** | `WH10-G01` | **Closed** | `0014`, `docs/research/wh-10/wh10-g01-formal-module-closure.md` | Limitation: browser E2E not executed (no Playwright/Cypress). |
| **WH-11 — Dispatch / Shipping** | **Formally Closed** | `WH11-G01` | **Closed** | `0015`, `docs/research/wh-11/wh11-g01-formal-module-closure.md` | Limitation: browser E2E not executed (no Playwright/Cypress). |
| **WH-12 — Returns & Reverse Logistics / RMA** | **Formally Closed** | `WH12-G01` | **Closed** | `0016`, `docs/research/wh-12/wh12-g01-formal-module-closure-completion-report.md` | Limitation: live Chrome DevTools browser E2E blocked (`DevToolsActivePort` missing). |
| **WH-13 — Billing & Financial Reconciliation** | **Formally Closed** | `WH13-G01` | **Closed** | `0017`, `docs/research/wh-13/wh13-g01-formal-module-closure-report.md` | Limitation: live Chrome DevTools browser E2E blocked (`DevToolsActivePort` missing). |
| **WH-14 — Operational Reporting & Analytics** | **Formally Closed** | `WH14-G01` | **Closed** | `0018`, `docs/research/wh-14/wh14-g01-formal-module-closure-report.md` | Limitations: browser E2E blocked (`DevToolsActivePort` missing); `KPI-INV-04` starts from `WH-13` snapshot activation; `KPI-ORD-03` SLA % & `KPI-INV-05` valuation/COGS deferred; `KPI-STR-01` dependent on nullable weights/dims. |
| **WH-15 — External Integrations & Automation** | **Formally Closed** | `WH15-G01` | **Closed** | `0019`, `docs/research/wh-15/wh15-g01-formal-module-closure-report.md` | Limitations: browser E2E blocked (`DevToolsActivePort` missing); outbound HTTP delivery tests used stubbed `fetch` (no live vendor adapters in v1); Gate/Yard, Labour/Shift, Equipment, Product Media, Redis/BullMQ deferred. |

---

## 4. Product-Wide Remaining-Work Register

Every remaining item identified across the repository is classified strictly into one of the six canonical categories:

### A. Unfinished Implementation
- **None (`0` items)** within approved v1 module scopes (`Module 00` and `WH-01` through `WH-15` all have completed database migrations, contracts, backend APIs, and frontend workspaces).

### B. Verification Gap
1. **`WH-01` Live API/PG Integration & Formal Closure (`F01`/`G01`):** Only `pg-mem` tests (`wh01.test.ts`) are recorded; live PostgreSQL integration and formal `F01`/`G01` closure are pending.
2. **`WH-02` Live API/PG Integration & Formal Closure (`F01`/`G01`):** Only `pg-mem` tests (`wh02.test.ts`) are recorded; live PostgreSQL integration and formal `F01`/`G01` closure are pending.
3. **`WH-03` Formal Acceptance & Closure (`F01`/`G01`):** `wh03.postgres.test.ts` verified live PG, and `E01` is complete, but no `F01` or `G01` formal closure report is recorded in `docs/research/wh-03/`.
4. **`Module 00` Formal Acceptance & Closure (`F01`/`G01`):** Live PG auth tests (`auth.postgres.test.ts`, `rbac.postgres.test.ts`) pass, but no separate `F01`/`G01` closure report exists.
5. **Product-Wide Automated Browser E2E Verification (`WH-01`–`WH-15`):** No Playwright/Cypress E2E suite exists and Chrome DevTools MCP live browser E2E is blocked across modules due to missing `DevToolsActivePort`.

### C. Production-Readiness Gap
1. **External IDP Integration (`WH-01` Deployment Prerequisite):** Production deployment requires replacing/integrating local dev auth with an external Identity Provider (IDP).
2. **Automated Browser E2E Runner Provisioning:** Configure Playwright/Cypress or a working Chrome `DevToolsActivePort` environment to execute end-to-end UI smoke and workflow tests against a live server.
3. **Production Secret & Outbound Security Provisioning (`WH-15`):** Provision `INTEGRATION_SECRET_KEY` and enforce HTTPS outbound webhook/integration endpoints in production environments.
4. **`RBAC-01` API Read-Role Tightening (`RBAC_MATRIX.md`):** Resolve preserved cross-module API read/execute ambiguities (`WH03_READ_ROLES`, `WH05_READ_ROLES`, `WH06_READ_ROLES`, `WH07_READ_ROLES`, and `wh06.routes.ts:219`) with explicit PO sign-off before production hardening.

### D. Deferred Capability
Documented in `docs/research/wms-rd-01-operational-research-discovery.md`, `docs/roadmap/phase-status-and-roadmap.md`, and module closure reports (`WH-10`–`WH-15`):
1. **Product Media / Image Upload (`WH-03`):** SKU image and media asset management.
2. **Gate & Yard Management (`WH-05` workbook):** Dock scheduling, gate check-in/out, yard slot tracking.
3. **Labour & Shift Management (`WH-21` workbook):** Operator shift rosters, productivity tracking, labour allocation.
4. **Equipment Management (`WH-22` workbook):** Forklift/MHE/handheld fleet tracking and maintenance.
5. **Mobile-First Operator Scan UI:** Dedicated RF/camera barcode scanning UX for `receiving_operator` and `picking_operator`.
6. **ZPL / PDF Label Printing:** Native thermal label (ZPL) and document PDF generation pipelines.
7. **Unified Damage Management & Disposition Lifecycle:** Cross-module consolidated damage workflow beyond per-module exceptions.
8. **Advanced `WH-14` Analytics & Self-Service:** Client Self-Service Portal, PDF/Scheduled Report exports, `KPI-ORD-03` SLA %, and `KPI-INV-05` Inventory Valuation / COGS.
9. **Live `WH-15` Vendor Adapters & Queue Infrastructure:** Concrete third-party ERP/WMS/carrier connector adapters and Redis/BullMQ external job queue backing.
10. **Statutory Tax Invoices & Accounts Receivable (`WH-13`):** Full statutory tax invoicing, AR ledger, and payment reconciliation.
11. **Automated Pack Stations & External Carrier Manifest APIs (`WH-10` / `WH-11`):** Hardware scale/cubiscan integration and live carrier API manifesting.

### E. Accepted Limitation
1. **Unverified Live Browser E2E (`WH-04`–`WH-15`):** Accepted at closure because Playwright/Cypress is not configured and Chrome DevTools MCP fails on missing `DevToolsActivePort`.
2. **Mocked `fetch` in Frontend Unit Tests (`@ops/web`):** Frontend Vitest suites stub HTTP `fetch` rather than hitting a live backend during unit runs.
3. **Raw UUID Inputs in Drawers (`WH-08`, `WH-09`):** `OrdersWorkspacePage` create-order drawer (`WH-08`) and `Materialize Pick Task` (`WH-09`) accept raw UUID inputs rather than searchable entity pickers.
4. **`WH-14` KPI Historical & Nullable Data Constraints:** `KPI-INV-04` history begins only from `WH-13` snapshot activation; `KPI-STR-01` storage utilization depends on nullable SKU weights/dimensions.
5. **`WH-15` Stubbed Outbound HTTP Delivery Targets:** Acceptance tests verified delivery machinery using stubbed `fetch` targets rather than live external vendor endpoints.
6. **Preserved Closed-Module RBAC Read Ambiguities (`RBAC-01`):** Closed modules (`WH-03`, `WH-05`, `WH-06`, `WH-07`) retain broader API read roles pending PO resolution.

### F. Missing or Conflicting Evidence
1. **Unclosed Formal Acceptance/Closure Trails (`4` modules):** `Module 00`, `WH-01`, `WH-02`, and `WH-03` have completed implementation checkpoints without formal `F01`/`G01` closure records.
2. **Inline vs. Standalone Closure Artifacts (`5` closed modules):** `WH-04`, `WH-05`, `WH-06`, `WH-07`, and `WH-09` are marked formally closed inline in `docs/roadmap/phase-status-and-roadmap.md` (with `WH-05` `M05-F01`/`M05-G01` evidence documented inline at lines 361–371 and backed by `wh05.postgres.test.ts` and `PutawayPage.test.tsx`), but lack standalone `*g01*.md` closure files on disk (unlike `WH-08` and `WH-10`–`WH-15`). *(Correction note: line 334 of `phase-status-and-roadmap.md` belongs to `M06-F01`/`M06-G01` under `WH-06`, not `WH-05`.)*

---

## 5. Accepted Limitations and Deferred Scope

- **Accepted Limitations** are documented risks explicitly signed off by the Product Owner during `WH-04` through `WH-15` module closures (detailed in Section 4.E). They do not reopen closed v1 modules unless the PO schedules a dedicated remediation/hardening pass.
- **Deferred Scope** (`11` items in Section 4.D) represents v2+ product capabilities intentionally excluded from v1 (`WH-01`–`WH-15`) and tracked across `wms-rd-01-operational-research-discovery.md` and module closure reports.

---

## 6. Missing or Conflicting Evidence

1. **Missing Formal Closure Records (`4` modules):** `Module 00`, `WH-01`, `WH-02`, and `WH-03` have no `F01`/`G01` closure record on disk or inline closure entry in the canonical roadmap.
2. **Inline vs. Standalone Closure Formatting (`WH-04`, `WH-05`, `WH-06`, `WH-07`, `WH-09`):** These five modules are marked formally closed in `docs/roadmap/phase-status-and-roadmap.md` (for `WH-05`, `M05-F01` and `M05-G01` are documented inline at lines 361–371 and supported by `wh05.postgres.test.ts`, `PutawayPage.test.tsx`, and `m05-b02-putaway-product-owner-decision-lock-report.md`), but unlike `WH-08` and `WH-10`–`WH-15`, they do not have standalone `*g01*.md` closure files in their `docs/research/wh-XX/` directories (`WH-09` links to `m09-c01-schema-and-migration-design.md`). Additionally, `wh-05-domain-research.md` still shows an earlier `M05-C03` header (`phase-status-and-roadmap.md` lines 361–367 and `m05-b02-putaway-product-owner-decision-lock-report.md` supersede it).

---

## 7. Product-Wide Pending-Work Counts by Category

Each category below is counted separately using explicit, non-overlapping counting units:

| # | Category | Count | Explicit Counting Unit |
|---|---|---|---|
| 1 | **Remaining approved implementation checkpoints** | **0** | Count of authorized v1 implementation checkpoints (`D01`–`E01`) not yet marked complete across `Module 00` and `WH-01`–`WH-15`. |
| 2 | **Remaining required verification checkpoints** | **5** | `4` module verification/closure gaps (`Module 00`, `WH-01`, `WH-02`, `WH-03` missing `F01`/`G01` closure) + `1` product-wide automated Browser E2E verification gap across `WH-01`–`WH-15`. |
| 3 | **Production-readiness items** | **4** | Distinct operational/security prerequisites (`External IDP`, `Browser E2E Runner`, `WH-15 INTEGRATION_SECRET_KEY + HTTPS`, `RBAC-01 Read-Role Tightening`). |
| 4 | **Deferred capabilities** | **11** | Distinct v2+ functional capabilities documented in `WMS-RD-01` and module closure reports (Section 4.D). |
| 5 | **Accepted limitations** | **6** | Distinct recurring limitations accepted across closed modules `WH-04`–`WH-15` (Section 4.E). |
| 6 | **Missing or conflicting evidence** | **2** | Distinct documentation/trail gaps (`Module 00`/`WH-01`–`WH-03` missing `F01`/`G01` closure records; and `WH-04`/`05`/`06`/`07`/`09` closed inline without standalone `*g01*.md` files). |
| 7 | **Blocked items** | **1** | Distinct environmental blocker (`DevToolsActivePort` missing for Chrome DevTools MCP live browser E2E). |

---

## 8. Critical Dependencies and Blockers

1. **Environmental Blocker — Chrome DevTools `DevToolsActivePort` Missing:** Blocks live browser E2E execution via Chrome DevTools MCP across all modules (`WH-08`–`WH-15`). Resolving this requires either launching Chrome with remote debugging enabled (`--remote-debugging-port`) or adopting a dedicated Playwright/Cypress E2E runner.
2. **Dependency — `WH-01` / `WH-02` Live PostgreSQL Integration:** `WH-01` and `WH-02` currently rely on `pg-mem` tests (`wh01.test.ts`, `wh02.test.ts`), whereas `WH-03` through `WH-15` run live PostgreSQL acceptance suites.
3. **Dependency — PO Sign-Off on `RBAC-01` Read-Role Tightening:** Backend API route read-role adjustments (`WH03/05/06/07_READ_ROLES` and `wh06.routes.ts:219`) cannot be altered in closed modules without explicit PO authorization.

---

## 9. Recommended Next Bounded Action

- **Exact Next Checkpoint Recorded in Canonical Roadmap:** `Next authorized WMS module / checkpoint` *(not started; awaiting explicit authorization)* (`docs/roadmap/phase-status-and-roadmap.md` line 26).
- **Recommended Next Step:** Execute a **Verification & Closure Hygiene Sweep** for the **`4` genuinely unclosed modules** (**`WH-01`**, **`WH-02`**, **`WH-03`**, and **`Module 00`**), starting with live PostgreSQL acceptance (`F01`) and formal closure (`G01`) for `WH-01` (or `WH-03`, which already has `wh03.postgres.test.ts` verified).

*Rationale:* All v1 feature implementation (`WH-01`–`WH-15`) is complete and `WH-04` through `WH-15` (including `WH-05` at `M05-G01`) are already formally closed; closing the remaining `4` verification/closure trails brings 100% of v1 modules to formal `G01` closure before production-readiness hardening or v2 feature expansion begins.

---

## 10. Product Owner Decisions Required

1. **Verification & Closure Prioritization:** Authorize closing the `4` unclosed trails (`WH-01` live PG + `G01`, `WH-02` live PG + `G01`, `WH-03` `F01`/`G01`, `Module 00` `G01`).
2. **Browser E2E Strategy:** Approve provisioning Playwright (or fixing Chrome `DevToolsActivePort`) to close the product-wide automated Browser E2E verification gap.
3. **RBAC-01 API Read-Role Tightening:** Decide whether to authorize tightening `WH03_READ_ROLES`, `WH05_READ_ROLES`, `WH06_READ_ROLES`, `WH07_READ_ROLES`, and `wh06.routes.ts:219` in a dedicated RBAC hardening pass.
4. **Production-Readiness vs. v2 Scope Sequencing:** Decide whether the next phase after closure hygiene is **Production Hardening** (External IDP, E2E suite, `INTEGRATION_SECRET_KEY`/HTTPS, RBAC tightening) or **v2 Capability Expansion** (selecting from the 11 deferred capabilities such as Mobile Scan UI, ZPL/PDF Printing, Gate/Yard, Labour/Shift, Equipment, or Live ERP/Carrier Adapters).

---

## 11. Source Paths Supporting Material Status Claims

- `docs/roadmap/phase-status-and-roadmap.md`
- `docs/research/wms-rd-01-operational-research-discovery.md`
- `docs/governance/RBAC_MATRIX.md`
- `docs/design/mobbin-research-log.md`
- `docs/research/wh-05/m05-b02-putaway-product-owner-decision-lock-report.md`
- `backend/test/wh05.postgres.test.ts`
- `frontend/test/PutawayPage.test.tsx`
- `docs/research/wh-08/m08-g01-module-acceptance-and-closure-review.md`
- `docs/research/wh-09/m09-c01-schema-and-migration-design.md`
- `docs/research/wh-10/wh10-g01-formal-module-closure.md`
- `docs/research/wh-11/wh11-g01-formal-module-closure.md`
- `docs/research/wh-12/wh12-g01-formal-module-closure-completion-report.md`
- `docs/research/wh-13/wh13-g01-formal-module-closure-report.md`
- `docs/research/wh-14/wh14-g01-formal-module-closure-report.md`
- `docs/research/wh-15/wh15-g01-formal-module-closure-report.md`

---

## 12. Audit & Non-Implementation Statement

No application code, database migrations, shared contracts, test suites, or module states were modified during this reconciliation. No closed modules were reopened, and no new implementation checkpoint or module was started.
