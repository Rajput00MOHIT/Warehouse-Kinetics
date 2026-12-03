# Backlog 10 — Capability Gap Analysis (`R06` / `DM-09`)

**Task:** Task #49 (Backlog 10) — Advanced Picking Extensions (`B10-A01`)  
**Source References:** `R06`, `DM-09`  
**Date:** 2026-12-02

---

## 1. Capability Gap Matrix

| Capability | Existing Implementation | Evidence | Gap | Business Impact | Dependency | Recommendation |
|---|---|---|---|---|---|---|
| **Discrete Single-Order Picking** | **Implemented** | `Wh09Service`, `ScanPickingPage.tsx` | None for core discrete flow; missing mobile exception button | High baseline coverage | `WH-08`, `WH-06` | **High-value improvement** (add mobile exception trigger) |
| **Zone Picking & Pick-and-Pass** | **Not Implemented** | `zones` (`0001`), `pick_tasks` (`0013`) 1:1 with order | Cannot split multi-zone orders into zone sub-tasks, route totes sequentially/parallel, or gate `WH-10` packing on all-zone completion | **High** — multi-zone travel waste & premature packing | `WH-01`, `WH-09`, `WH-10`, `WMS-WORK01` | **Critical operational requirement** |
| **Cluster / Cart-Compartment Picking** | **Partially Implemented** | `pick_wave_orders.tote_code`, `wave_type = 'cluster'` (`0030`) | No cart/compartment scan verification, no tote-to-order enforcement, no mobile cluster-pick flow | **High** — wrong-tote mis-picks in multi-order runs | `WMS-WAVE01`, `@ops/scan-web` | **Critical operational requirement** |
| **Mobile Batch Pick Execution (`@ops/scan-web`)** | **Not Implemented** | `WaveService.confirmBatchPick` (API only), `ScanPickingPage.tsx` (discrete only) | Operators cannot execute `WMS-WAVE01` batch/cluster waves from `@ops/scan-web` | **High** — batch waves unusable on handheld RF scanners | `WMS-WAVE01`, `@ops/scan-web` | **Critical operational requirement** |
| **Rule-Based Strategy & Wave Auto-Builder** | **Not Implemented** | `WaveService.createWave` requires manual `orderIds` | No automatic order-to-strategy classification (batch vs cluster vs zone vs discrete) or wave candidate grouping | **Medium-High** — manual supervisor wave assembly overhead | `OrderPromiseService` (Task #48), `WMS-WAVE01` | **High-value improvement** |
| **Dynamic Route Recalculation** | **Partially Implemented** | `WMS-ROUTE01` (`routing.engine.ts`) static `route_snapshot` at release | No mid-pick recalculation when an aisle edge becomes blocked or congested | **Medium** — sub-optimal detouring during aisle closures | `WMS-ROUTE01` | **Advanced capability** |
| **Mobile Short-Pick & Count-Trigger Bridge** | **Partially Implemented** | `Wh09Service.reportPickException` (API/web only), `CountGovernanceService.fireTrigger` | `ScanPickingPage.tsx` lacks short-pick/damaged-stock reporting; short-pick doesn't auto-fire Backlog 08 perpetual count trigger | **High** — inventory discrepancies persist until manual supervisor action | `WH-09`, Backlog 08 (`countGovernance`) | **High-value improvement** |
| **Picker Productivity & Travel Telemetry** | **Not Implemented** | `pick_executions` timestamps, `route_snapshot.totalDistanceM` | No pick-rate (units/hr, lines/hr), travel-distance, or exception-rate aggregation per operator | **Medium** — limited labour visibility | `WMS-LABOUR01`, `WH-14` | **Advanced capability** |
| **Pick-to-Light / Voice / Robotics (MHE)** | **Not Implemented** | None (`DM09-06`) | No hardware PLC/MFS/voice-headset adapters | **Low** for current software phase | External MHE hardware | **Out of current scope** (Future enterprise) |
