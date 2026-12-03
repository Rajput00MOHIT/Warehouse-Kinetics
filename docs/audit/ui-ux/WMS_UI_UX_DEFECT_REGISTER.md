# WMS UI/UX Defect Register

**Audit Date:** 2026-12-02

| ID | Area | File | Defect | Severity | Status |
|---|---|---|---|---|---|
| `UI-01` | Navigation | `packages/contracts/src/common/roles.ts` | Internal roles landed on `/warehouses`, `/clients`, `/inventory`, `/inbound`, `/putaway` instead of `/dashboard` | High | **Fixed** |
| `UI-02` | Dropdown Z-Index | `packages/ui/src/tokens/tokens.css` | `--z-dropdown: 20` was below `--z-drawer: 30` and `--z-modal: 40`, risking clipping inside drawers/modals | High | **Fixed (`--z-dropdown: 45`)** |
| `UI-03` | Design Tokens | `packages/ui/src/tokens/tokens.css` | Missing explicit `--icon-sm/md/lg/xl` (`16/18/20/24px`) and `--control-height` tokens | Medium | **Fixed** |
| `UI-04` | Label ZPL Export | `frontend/src/features/labels/LabelsWorkspacePage.tsx` | `Copy ZPL` existed without direct `.zpl` file download; copy icon was `14px` instead of `16px` | Medium | **Fixed** |
| `UI-05` | Searchable Selectors | `CrossDockWorkspacePage.tsx`, `ConsolidationWorkspacePage.tsx`, `DispatchWorkspacePage.tsx` | Raw UUID inputs for Inbound Order / Outbound Order | Medium | **Fixed** (`Select` / `OrderLookup`) |
| `UI-06` | Remaining Secondary UUID Filters | `MovementsWorkspacePage.tsx`, `ShipmentDetailPage.tsx`, `ScanLocationCheckPage.tsx` | Secondary filter/optional dock/load fields still accept optional UUID strings | Low | **Documented** |
