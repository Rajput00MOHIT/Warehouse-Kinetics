# Backlog 10 — Advanced Picking Domain Research & Competitive Benchmark (`R06` / `DM-09`)

**Task:** Task #49 (Backlog 10) — Advanced Picking Extensions (`B10-A01`)  
**Source References:** `R06`, `DM-09`  
**Date:** 2026-12-02

---

## 1. Advanced Picking Domain Research

### 1.1 Picking Strategy & Orchestration
- Modern WMS platforms select picking strategies dynamically from order profiles (single-line vs multi-line, cube/weight, zone spread, cutoff urgency) rather than forcing a single static method.
- **Wave vs. Waveless:** Wave picking groups orders for scheduled carrier cutoffs; waveless (continuous) release feeds high-priority or e-commerce orders directly into `WMS-WORK01` queues as capacity opens (bridged by Task #48 `OrderPromiseService`).

### 1.2 Batch & Cluster Picking
- **Batch Picking:** Aggregates identical SKUs across multiple orders into one consolidated pick run, followed by downstream Put-Wall sortation (already supported by Task #40 `ConsolidationService`).
- **Cluster Picking:** Assigns each order to a physical tote/cart compartment (`tote_code`) so the picker sorts directly at the pick face. Requires scan-verification of both SKU/bin and target compartment/tote to prevent cross-order mix-ups.

### 1.3 Zone Picking (Parallel & Sequential Pick-and-Pass)
- **Parallel Zone Picking:** Splits a multi-zone order into zone-scoped pick assignments executed concurrently; all zone totes converge at a consolidation/pack staging area before `WH-10` packing begins.
- **Sequential Pick-and-Pass:** Routes a single order tote from Zone A -> Zone B -> Zone C along a defined zone sequence, recording explicit zone handoff scans and blocking downstream packing until all zones complete.

### 1.4 Pick-Path Optimization & Dynamic Rerouting
- **Static vs. Dynamic:** `WMS-ROUTE01` already provides Dijkstra + 2-opt TSP sequencing at wave/task release. Dynamic recalculation becomes relevant when an aisle edge is flagged blocked (`is_blocked`) or congested mid-run.

### 1.5 Mobile Execution, Workforce & Exceptions
- **Scan Integrity:** Mobile picking must enforce deterministic scan order (Location -> SKU/Lot/Serial -> Target Tote/Cart), idempotency keys for WiFi retries, and direct mobile exception reporting (short-pick, empty bin, damaged stock) that triggers `WH-09` `exception_hold` and `WH-06` / Backlog 08 `countGovernance` perpetual cycle counts.
- **Productivity Metrics:** Capturing `started_at`, `completed_at`, units/lines picked, and `route_snapshot.totalDistanceM` enables pick-rate and travel-efficiency telemetry under `WMS-LABOUR01` / `WH-14`.

---

## 2. Competitive WMS Benchmark (Publicly Documented Capabilities)

| Platform | Picking Strategies & Wave/Waveless | Zone & Cluster Picking | Pick-Path & Mobile / MHE | Source Basis |
|---|---|---|---|---|
| **Manhattan Associates (WMOS / Active)** | Wave + waveless continuous order streaming; dynamic task interleaving | Multi-zone parallel & pick-and-pass; cart/tote cluster picking | Dynamic pathing + voice/light/robotics (WES) | Public Manhattan Active WMS documentation & product briefs |
| **Blue Yonder (Luminate WMS)** | Rule-based wave planning + priority task interleaving | Zone-based wave splitting + cluster cart directed picking | Path sequencing + RF/voice/put-to-light | Public Blue Yonder WMS capability overviews |
| **SAP EWM** | Wave templates + Warehouse Order Creation Rules (WOCR) | Activity-area (zone) splitting + pick-handling-unit (HU) cluster picking | Travel distance calculation + RF framework + MFS/PLC | Public SAP Help Portal (SAP EWM WOCR & RF documentation) |
| **Oracle WMS Cloud** | Wave templates + allocation/task-creation rules | Multi-tote cluster & zone pick-and-pass | Aisle/bay/level sequence + RF mobile UI | Public Oracle WMS Cloud User Guide |
| **Körber WMS** | Dynamic wave & waveless orchestration | Multi-order cart & zone consolidation | Directed RF, voice, vision, AMR integration | Public Körber Supply Chain WMS specs |
| **Infor WMS** | Configurable wave & task-group rules | Zone & cluster picking with put-wall handoff | RF mobile + voice/MHE adapters | Public Infor WMS product documentation |

### Relevance Assessment for OpsPlatform WMS
- **High Relevance (Extend Now):** Rule-based strategy/wave builder, mobile batch/cluster tote-scan execution in `@ops/scan-web`, zone-scoped pick execution & multi-zone completion gating, and mobile short-pick exception reporting.
- **Out of Current Scope (Defer):** Direct PLC/MFS robotics control, Pick-to-Light hardware drivers, and Voice-headset audio engines (`DM09-06`).
