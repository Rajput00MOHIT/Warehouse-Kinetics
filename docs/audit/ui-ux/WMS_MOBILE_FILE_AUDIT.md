# WMS Mobile Scan Web File-by-File Audit (`@ops/scan-web`)

**Audit Date:** 2026-12-02  
**Total Feature & Layout Files Audited:** `13` feature screens + `ScanShell.tsx`, `ScanInputBar.tsx`, `CameraScanner.tsx`, `offlineQueue.ts`

| File Path | Module | Component | Purpose | UX Condition | Functional Condition | Dependencies | Required Correction | Verification |
|---|---|---|---|---|---|---|---|---|
| `scan-web/src/layouts/ScanShell.tsx` | Platform | `ScanShell` | Mobile header, back nav, warehouse badge, offline sync | Good | Working | `AuthContext`, `offlineQueue` | Added online/offline sync indicator (`DM16-03`) | `ScanApp.test.tsx` |
| `scan-web/src/services/offlineQueue.ts` | `DM16-03` | `offlineQueue` | LocalStorage store-and-forward mutation queue | Good | Working | `localStorage` | Added in Phase C | `ScanOfflineQueue.test.tsx` |
| `scan-web/src/features/auth/LoginPage.tsx` | `Module 00` | `LoginPage` | Mobile operator login | Good | Working | `AuthContext` | None | `ScanApp.test.tsx` |
| `scan-web/src/features/hub/ScanHubPage.tsx` | Platform | `ScanHubPage` | Role-filtered mobile workflow launcher (`11` tiles) | Good | Working | `@ops/contracts` roles | Added `/dispatch` tile | `ScanApp.test.tsx` |
| `scan-web/src/features/receiving/ScanReceivingPage.tsx` | `WH-04` | `ScanReceivingPage` | Blind inbound barcode receiving | Good | Working | `scanApi` | None | `ScanWorkflowsF05.test.tsx` |
| `scan-web/src/features/inboundOps/ScanInboundPalletizePage.tsx` | `R03` | `ScanInboundPalletizePage` | Dock LPN/SSCC palletization | Good | Working | `scanApi` | None | `ScanApp.test.tsx` |
| `scan-web/src/features/putaway/ScanPutawayPage.tsx` | `WH-05` | `ScanPutawayPage` | Put-away task claim & bin scan | Good | Working | `scanApi` | None | `ScanWorkflowsF05.test.tsx` |
| `scan-web/src/features/movements/ScanMovementsPage.tsx` | `WH-07` / `REPLENISH01` | `ScanMovementsPage` | Internal movements & wave replenishment | Good | Working | `scanApi` | None | `ScanExpansionBacklog02.test.tsx` |
| `scan-web/src/features/picking/ScanPickingPage.tsx` | `WH-09` / `B10` | `ScanPickingPage` | Discrete, batch/cluster wave, zone handoff & short-pick | Good | Working | `scanApi` | Extended in Phase A | `ScanWorkflowsF05.test.tsx`, `ScanPhaseA.test.tsx` |
| `scan-web/src/features/packing/ScanPackingPage.tsx` | `WH-10` | `ScanPackingPage` | Pack task scan verification | Good | Working | `scanApi` | None | `ScanWorkflowsF05.test.tsx` |
| `scan-web/src/features/dispatch/ScanDispatchPage.tsx` | `WH-11` | `ScanDispatchPage` | LPN loading verification & dispatch confirm | Good | Working | `scanApi` | Added in Phase A | `ScanPhaseA.test.tsx` |
| `scan-web/src/features/cycle-counts/ScanCycleCountPage.tsx` | `WH-06` | `ScanCycleCountPage` | Blind cycle count execution | Good | Working | `scanApi` | None | `ScanExpansionBacklog02.test.tsx` |
| `scan-web/src/features/returns/ScanReturnsPage.tsx` | `WH-12` | `ScanReturnsPage` | Mobile RMA intake | Good | Working | `scanApi` | None | `ScanExpansionBacklog02.test.tsx` |
| `scan-web/src/features/products/ScanProductLookupPage.tsx` | `WH-03` | `ScanProductLookupPage` | Barcode & packaging lookup | Good | Working | `scanApi` | None | Verified via build |
| `scan-web/src/features/capacity/ScanLocationCheckPage.tsx` | `R02` | `ScanLocationCheckPage` | Location capacity & compatibility check | Minor UUID input | Working | `scanApi` | Optional warehouse `<Select>` enhancement | Verified via build |
