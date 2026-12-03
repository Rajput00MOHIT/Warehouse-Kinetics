# WMS Complete Application Audit (`Phase 0`)

**Audit Date:** 2026-12-02  
**Repository:** `/Users/webkorps/Desktop/new product` (`warehouse-ops-platform@0.1.0`)  
**Scope:** Complete Backend (`36` modules, `458` routes), Database (`43` migrations, `131+` tables), Web (`52` routes), Mobile Scan (`13` routes), Shared UI (`@ops/ui`), Shared Contracts (`@ops/contracts`)

---

## 1. Module-Wise Audit Summary

| Module / Area | Status | Key Findings | Priority |
|---|---|---|---|
| **Module 00 — Auth & Default Landing** | **Defect Found** | `resolveDefaultLandingPath` in `roles.ts` routes internal roles to `/warehouses`, `/clients`, `/inventory`, `/inbound`, `/putaway` instead of `/dashboard`. OIDC SSO scaffolding added (`503` when unconfigured). | **P1 (High)** |
| **WH-01 — Warehouse & Location** | Verified | `wh01.postgres.test.ts` + `wh01.test.ts` pass; `Locations` & `Zones` integrated with `R02` capacity. | Verified |
| **WH-02 — Client & Contract** | Verified | `wh02.postgres.test.ts` (`1/1`) & `wh02.test.ts` pass; non-self contract approval enforced. | Verified |
| **WH-03 — Product & Packaging** | Verified | Multi-tier UOM/TI-HI (`0037`), barcodes, quality checks, and `product_media` metadata URLs work. | Verified |
| **WH-04 — Inbound & Receiving** | Verified | Blind receiving, non-self discrepancy approval, GRN, plus `R03` container/pallet/QC (`0039`). | Verified |
| **WH-05 — Put-away & Storage** | Verified | Hybrid claim/assign, environment hard-block, `WH-06` ledger integration. | Verified |
| **WH-06 — Inventory & Ledger** | Verified | Immutable `inventory_ledger_entries`, `countGovernance` (`0040`), `1:1` QA balance reconciliation (`80.0000`). | Verified |
| **WH-07 — Internal Movement** | Verified | Atomic movement pairs, `WMS-REPLENISH01`, `WMS-SLOT01`, `CrossDockWorkspacePage` picker standardized. | Verified |
| **WH-08 — Order & Allocation** | Verified | FIFO/FEFO/LIFO allocation, `OrderPromiseService` (`0041`) shelf-life/cutoff/capacity throttling. | Verified |
| **WH-09 — Picking & Waves** | Verified | Discrete, `WMS-WAVE01` batch/cluster, `WMS-ROUTE01` TSP, `B10` zone pick-and-pass (`0042`), productivity telemetry. | Verified |
| **WH-10 — Packing & Consolidation** | Verified | Put-wall (`0035`), 3D cartonization, `WH-10` multi-zone gate. | Verified |
| **WH-11 — Dispatch & Carrier** | Verified (Sandbox) | Dispatch loading (web + `@ops/scan-web` `/dispatch`); `shiprocket.adapter.ts` in `sandbox_fixture` without prod credentials. | External Dep |
| **WH-12 — Returns & Supplier Debit** | Verified | Customer RMA (web + `@ops/scan-web`), `WMS-REVERSE01`, `R09` supplier returns & debit notes (`0043`). | Verified |
| **WH-13 — Billing & Reconciliation** | Verified | Rate cards, snapshots, finalized PDF invoices (`portal.pdf.ts`). Payment/AR/GST excluded by PO. | Verified |
| **WH-14 — Reporting & Analytics** | Verified | Operational/financial summaries, CSV stream, `DM18-01` OTIF/Dock-to-Stock/Valuation KPIs. Scheduled email BI deferred. | Verified |
| **WH-15 — Integrations** | Verified (Stubbed) | Transactional outbox + DLQ replay verified with stubbed `fetch`; X12 EDI deferred. | Deferred |
| **WMS-LABEL01 — Label Generation** | **Partial (UI Export)** | Backend generates Code128 SVG, QR SVG, ZPL, HTML + print/reprint logs; inspect `LabelsWorkspacePage.tsx` for ZPL/HTML download & print actions. | **P1 (High)** |
| **@ops/ui Design System** | **Needs Token Polish** | `tokens.css` lacks explicit `--icon-sm/md/lg/xl` (`16/18/20/24px`) and `--control-height` tokens. | **P2 (Medium)** |
| **Asset & Document Storage** | **Metadata-URL Only** | `product_media`, `damage_evidence`, `rma_evidence` store URLs + metadata in PG with RBAC; external S3/GCS object upload not provisioned. | **External Dep** |

---

## 2. Prioritized Remediation Plan (Phases 1–14)

1. **Phase 1 (P1):** Fix `resolveDefaultLandingPath` in `packages/contracts/src/common/roles.ts` so all internal roles default to `/dashboard` (preserving `client_user` -> `/portal` and deep links).
2. **Phase 2 (P2):** Add standardized icon-size (`16px`/`18px`/`20px`/`24px`) and control-height tokens to `packages/ui/src/tokens/tokens.css`.
3. **Phase 3 (P1):** Verify/enhance `LabelsWorkspacePage.tsx` ZPL/HTML download + browser print action and duplicate-print prevention, and document physical thermal printer hardware boundary.
4. **Phases 4–13:** Take a verified JSON/SQL backup of `warehouse_ops_qa`, reset `warehouse_ops_qa` with a controlled **single-master dataset** (`1` client, `1` warehouse, `1` contract, `1` SKU, `1` zone/rack/shelf/bin) + **multiple employees** across all canonical roles, execute full end-to-end tests (`qa-e2e-integrity.postgres.test.ts` + all workspace tests + `typecheck` + `build`).
5. **Phase 14:** Produce `docs/audit/WMS_FINAL_PRODUCTION_READINESS_REPORT.md` with exact evidence and verdict.
