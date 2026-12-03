# Complete WMS Functional Benchmark & Gap Analysis Checklist

**Document Version:** 1.0.0  
**Date:** 2026-11-30  
**Scope:** Global Warehouse Management System (WMS) Functional Benchmark, Architecture Audit, and Comprehensive Product Gap Analysis  
**Repository Baseline:** Monorepo with Fastify v5 + PostgreSQL 16+ Backend (`@ops/api`), React 18 + Vite Web App (`@ops/web`), React Mobile Scan Web App (`@ops/scan-web`), Shared Contracts (`@ops/contracts`), and UI Primitives (`@ops/ui`). Current implementation spans **Module 00** (Auth/RBAC) and **WH-01 through WH-15** (`0001`–`0019` migrations).

---

## 1. Executive Summary

A modern, enterprise-tier Warehouse Management System (WMS) serves as the physical execution and operational brain of the supply chain. While Enterprise Resource Planning (ERP) systems handle financial ledgers and purchase commitments, the WMS controls the physical movement, storage, verification, labor, tracking, and transformation of inventory inside four walls.

### Current Product State (Strengths)
Our platform has implemented a **rock-solid transactional core** across 15 core operational modules:
- **Module 00 & Security:** Strict 9-role RBAC, session cookie + CSRF authentication, warehouse-scoped multi-tenancy, and immutable audit logs.
- **Master Data (WH-01–WH-03):** Hierarchical physical warehouse topology (`warehouse -> zone -> location` down to aisle/rack/shelf/bin), 3PL client isolation with rate contracts, SKU catalog with multi-UOM conversions and CSV bulk onboarding.
- **Inbound to Storage (WH-04–WH-06):** Inbound ASN/PO receiving with blind counting and supervisor discrepancy resolution, directed putaway task materialization, and an append-only immutable inventory ledger tracking 4 physical stock states (`available`, `quarantined`, `blocked`, `damaged`) with blind cycle count variance approvals.
- **Order Fulfillment & Outbound (WH-07–WH-11):** Replenishment/movement tasks, outbound order intake with FIFO/FEFO/LIFO allocation, discrete picking execution, cartonization/packing with gross weight capture and LPN verification, and shipment dispatch staging.
- **Post-Fulfillment & Support (WH-12–WH-15):** Comprehensive RMA returns with 4-grade inspection and 6 disposition paths, 3PL billing engine with daily storage snapshots and statement reconciliations, operational reporting with UTC guardrails and CSV streaming, and generic webhook outbox delivery with DLQ replay.
- **Mobile Execution (`@ops/scan-web`):** Dedicated mobile-first web app supporting keyboard-wedge barcode and `LOC:` QR scanning for Receiving, Putaway, Picking, and Packing.

### Core Strategic Gaps
Despite this strong foundation, when benchmarked against industry standards (Tier-1 WMS platforms like Manhattan Associates, Blue Yonder, Körber/HighJump, SAP EWM, and modern 3PL SaaS platforms like ShipBob, Logiwa, and Extensiv), several enterprise-grade operational, hardware, and automation capabilities are currently missing or deferred:
1. **Physical Hardware & Thermal Printing:** Absence of direct thermal printing (ZPL/EPL for Zebra/Honeywell printers) and document generation (real PDF Bill of Lading, Packing Slips, SSCC-18 Pallet Placards).
2. **Multi-Carrier Shipping Engine (TMS Integration):** Carrier assignment and tracking numbers in WH-11 are manual text inputs; no live carrier rating, postage purchasing, or automated label generation (FedEx, UPS, DHL, USPS, LTL).
3. **Advanced Fulfillment Optimization:** Picking is strictly discrete (1 order = 1 task); missing Wave Management, Batch/Cluster Picking, Zone/Pass-and-Pick, and Put-Wall consolidation.
4. **Dock, Gate & Yard Management (YMS):** No appointment scheduling, dock door management, trailer tracking, or yard spotting.
5. **Labor Management & Productivity (LMS):** No engineered labor standards, picks/hour tracking, or task interleaving.
6. **3PL Self-Service Client Portal:** External clients cannot log in to inspect their stock, create orders, or download reports.
7. **Supply Chain EDI & Pre-built Integrations:** Webhooks exist (WH-15), but standard B2B EDI (850, 856, 940, 945, 846) and native e-commerce connectors (Shopify, Amazon, NetSuite) are absent.
8. **Offline Mobile Floor Resilience:** Mobile scanning requires active WiFi; no offline store-and-forward queue for warehouse dead zones.

---

## 2. Functional Domain Benchmark & Gap Matrix

| Domain # | Functional Area | Industry Standard Capability | Current Platform Baseline | Severity |
|---|---|---|---|:---:|
| **DM-01** | **Warehouse Topology & Slotting** | Dynamic slotting optimization, ABC velocity analysis, volumetric cube calculation, HazMat/temperature zoning | Hierarchical topology (Zone/Location, Aisle/Rack/Shelf/Bin), picking/dock eligibility flags. Static manual allocation. | **High** |
| **DM-02** | **Item Master & Packaging** | Multi-tier packaging hierarchy (Each -> Case -> Pallet), Catch-Weight, serial genealogy, BOM kits | Base UOM + package multiplier, barcodes, lot/expiry tracking. No catch-weight, BOM kitting, or serial genealogy. | **High** |
| **DM-03** | **Yard & Dock Management (YMS)** | Appointment scheduling portal, dock door assignment, trailer check-in/out, yard spotting, demurrage tracking | Non-existent. Dock doors are purely static location records. | **High** |
| **DM-04** | **Inbound & Receiving** | Pallet LPN generation at dock, container de-stuffing, cross-docking (opportunistic & planned), AQL inspection | Inbound PO/ASN, blind receiving, discrepancy approval, GRN. No dock LPN tagging or cross-docking. | **High** |
| **DM-05** | **Putaway & Storage Placement** | Dynamic constraint-based directed putaway (cube, weight, velocity, height, consolidation) | Rule-based suggested putaway to compatible locations; operator override supported. | **Medium** |
| **DM-06** | **Inventory Control & Ledger** | Real-time multi-state balances, immutable ledger, blind cycle counting, wall-to-wall stock-take freezes | Full immutable ledger, 4 stock states (`available`, `quarantined`, `blocked`, `damaged`), blind cycle count sessions. | **Low** |
| **DM-07** | **Replenishment & Movements** | Demand-driven wave replenishment, top-off min/max replenishment, task interleaving | Ad-hoc transfers, internal movement tasks, basic replenishment flag. No task interleaving. | **Medium** |
| **DM-08** | **Order Intake & Allocation** | Multi-channel order throttling, wave allocation, customer MRSL (shelf-life), FIFO/FEFO/LIFO | Order intake, FIFO/FEFO/LIFO allocation, reservation locks, backorder support. No wave grouping. | **Medium** |
| **DM-09** | **Picking Methodologies** | Wave, Batch, Cluster (multi-tote), Zone / Pick-and-Pass, Pick-to-Light, Voice picking | Strictly discrete single-order picking. Mobile bin & SKU barcode verification. | **Critical** |
| **DM-10** | **Packing, Cartonization & VAS** | Automated 3D cartonization, put-walls, kitting/assembly work orders, gift messages, retail UCC-128 compliance | Pack tasks, manual carton creation, weight capture, scan-verification, LPN sealing. | **High** |
| **DM-11** | **Shipping & Carrier Dispatch** | Multi-carrier API engine (rates/labels), VICS Bill of Lading (BOL), LTL pallet manifests, End-of-Day closes | Manual carrier/tracking/dock input, LPN loading verification, load grouping, dispatch confirmation. | **Critical** |
| **DM-12** | **Returns & Reverse Logistics** | Customer/carrier return intake, blind return matching, 4-grade inspection, multi-disposition routing | Implemented in WH-12: 4-grade inspection, 6 disposition paths with non-self supervisor approval. | **Low** |
| **DM-13** | **Labor Management (LMS)** | Engineered labor standards, real-time pick/pack throughput tracking, idle time detection, travel heatmaps | Non-existent. Audit logs record timestamps but no performance metrics or labor standards. | **Medium** |
| **DM-14** | **3PL Client Portal & Billing** | Dedicated external client login portal, automated tiered billing, custom packaging surcharges, invoice generation | Complete WH-13 internal billing engine (snapshots, billable events, statements). No client self-service portal. | **High** |
| **DM-15** | **Supply Chain Integrations & EDI** | Pre-built ANSI X12 EDI (850, 856, 940, 945, 846), Shopify/Amazon/NetSuite connectors, Carrier APIs | Generic webhook intake, transactional outbox worker (`SKIP LOCKED`), DLQ replay. No EDI or pre-built connectors. | **High** |
| **DM-16** | **Hardware, Mobile & Printing** | Direct network thermal printing (ZPL/EPL), offline-first mobile sync, native camera barcode scanning | Mobile scan web app (`@ops/scan-web`) for 4 workflows. No ZPL printing, no PDF generation, no offline store-and-forward. | **Critical** |
| **DM-17** | **Quality, Safety & Compliance** | Full Lot/Serial Track-and-Trace recall reporting, photo evidence capture, HAZMAT/Cold-chain compliance | Basic lot/batch & expiry tracking. No photo attachments, no automated recall report, no temperature tracking. | **Medium** |
| **DM-18** | **Analytics & Intelligence** | Predictive inventory health, order SLA forecasting, dock-to-stock metrics, OTIF (On-Time In-Full) tracking | Operational summary, throughput, occupancy, financial analytics, streamed CSV exports. | **Low** |

---

## 3. Detailed Gap Analysis by Domain

### 3.1 Facility Topology, Storage & Slotting (DM-01)
- **Current State:** WH-01 supports multi-warehouse, zones, and 4-tier location hierarchy (`aisle -> rack -> shelf -> bin`). Locations carry `is_picking_eligible` and `is_dispatch_eligible` flags.
- **Gaps:**
  - *Dynamic Slotting Optimization:* No automated slotting recommendations based on product velocity (ABC classification), order frequency, seasonal affinity, or item dimensions/weight. High-velocity items cannot be automatically assigned to golden-zone pick faces.
  - *Capacity & Dimension Constraints:* Locations lack physical constraint enforcement (max cube volume in m³, maximum shelf weight capacity in kg, height clearances).
  - *Temperature & Hazard Classes:* Zones lack environmental tags (ambient, cold chain 2–8°C, frozen -20°C, HazMat Class 1–9) with cross-contamination validation rules during putaway.

### 3.2 Product Master, Packaging & Catch-Weight (DM-02)
- **Current State:** WH-03 manages SKUs, primary and secondary barcodes, lot/batch tracking flags, expiry date flags, base UOM (`unit`, `kg`, `litre`), and a single `packageMultiplier`.
- **Gaps:**
  - *Multi-Level Packaging Hierarchies:* Real warehouses operate in Each -> Inner Pack -> Master Case -> Pallet (TI-HI: Tiers per layer, High layers per pallet). The system lacks multi-tier packaging definitions with distinct barcodes per packaging level (e.g., scanning case barcode vs each barcode).
  - *Catch-Weight Management:* Variable weight items (food, produce, wire/metal, chemicals) where inventory is tracked in dual UOM (e.g. 5 cases on hand, but exact weight is 104.2 kg) are not supported.
  - *Serial Number Tracking & Genealogy:* Only lot/batch tracking is supported. Discrete unit-level serial number scanning (recording unique serials from inbound GRN through picking/packing to customer dispatch) is absent.
  - *Kitting & Bill of Materials (BOM):* No assembly/disassembly workflows or dynamic bundled kit management.

### 3.3 Yard, Gate & Dock Management / YMS (DM-03)
- **Current State:** Completely missing. Docks are simply marked as locations with `is_dispatch_eligible = true`.
- **Gaps:**
  - *Carrier Appointment Scheduling:* No self-service portal or calendar tool for carriers/vendors to book delivery or pickup appointment slots.
  - *Gate Check-In & Security:* No gate security workflow to record driver details, tractor/trailer plate numbers, seal numbers, and arrival/departure timestamps.
  - *Yard Inventory & Spotting:* No visibility into trailers parked in the yard (loaded, empty, detention clock ticking) or yard truck movement tasking.
  - *Demurrage & Detention Tracking:* Inability to monitor detention thresholds to prevent carrier detention penalties.

### 3.4 Inbound Receiving, Cross-Docking & QC (DM-04)
- **Current State:** WH-04 provides comprehensive PO/ASN intake, blind counting, discrepancy recording with supervisor approval, and GRN generation.
- **Gaps:**
  - *Pallet LPN Receipt on Dock:* Operators cannot receive full mixed or homogeneous pallets at the dock and print/affix an immediate License Plate Number (LPN) for single-scan pallet handling.
  - *Opportunistic & Planned Cross-Docking:* If an inbound SKU has pending backorders in WH-08, the system cannot intercept the stock at receiving and direct it straight to the packing/staging area, bypassing storage putaway.
  - *Container De-Stuffing & Devanning:* No workflow for ocean containers (unloading container manifest, sorting mixed pallets, recording container damage).
  - *Advanced Quality Control (AQL):* No formal statistical quality inspection sampling (e.g., ISO 2859 / ANSI/ASQ Z1.4 tables) where only a calculated sample size is inspected before accepting/rejecting the lot.

### 3.5 Putaway & Storage Algorithms (DM-05)
- **Current State:** WH-05 suggests target locations based on zone compatibility and existing stock. Operators can override with reason codes.
- **Gaps:**
  - *Volumetric & Weight Validation:* Suggestions do not calculate remaining available cube volume or weight capacity at the candidate location.
  - *Multi-Step Putaway:* No interim staging routing (dock -> quarantine buffer -> high-bay reserve -> forward pick face).
  - *Consolidation Logic:* Putaway does not prioritize consolidating partial pallets or matching existing lots to prevent inventory fragmentation.

### 3.6 Inventory Control & Cycle Counting (DM-06)
- **Current State:** WH-06 is highly robust: 4 inventory states (`available`, `quarantined`, `blocked`, `damaged`), immutable append-only ledger, non-self variance approvals, and blind cycle counting.
- **Gaps:**
  - *Perpetual / Triggered Cycle Counts:* Counting is only initiated manually. Missing automated counts triggered by inventory events (e.g. zero-confirmation on pick, pick discrepancy, location variance).
  - *Wall-to-Wall Physical Inventory:* No full facility freeze mode with dual-blind counter verification and comprehensive inventory reconciliation.
  - *Mobile Count Interface:* Cycle counting is currently only available on desktop; operators on the floor cannot count via `@ops/scan-web`.

### 3.7 Replenishment & Task Interleaving (DM-07)
- **Current State:** WH-07 handles ad-hoc transfers and internal movement tasks.
- **Gaps:**
  - *Demand-Driven Wave Replenishment:* Replenishment is not dynamically calculated when a wave of orders exceeds the current forward pick face capacity.
  - *Task Interleaving:* No dispatch algorithm that interleaves tasks to maximize worker efficiency (e.g. assigning a nearby putaway task immediately after an operator confirms a pick, eliminating empty travel/deadheading).
  - *Mobile Movement Tasks:* Operators cannot claim and execute movement tasks from `@ops/scan-web`.

### 3.8 Outbound Order Management & Allocation (DM-08)
- **Current State:** WH-08 manages outbound orders, reservation locking, backorders, and FIFO/FEFO/LIFO allocation strategies.
- **Gaps:**
  - *Wave Management:* Orders cannot be grouped into waves based on shipping cutoff times, common carriers, delivery zones, or single-line vs multi-line profiles.
  - *Customer-Specific Shelf-Life Rules (MRSL):* Enterprise clients frequently require that shipped stock has at least 60% or 90 days of remaining shelf life; currently shelf life override is an all-or-nothing flag.
  - *Order Throttling & Priority Queuing:* Inability to dynamically reprioritize orders based on expedited shipping or SLA risk.

### 3.9 Picking Methodologies & Optimization (DM-09) — *CRITICAL*
- **Current State:** WH-09 provides discrete order-by-order pick task materialization, claiming, and bin/SKU confirmation.
- **Gaps:**
  - *Batch Picking:* Inability to combine multiple orders containing identical SKUs into a single aggregated pick run.
  - *Cluster Picking:* Inability to pick multiple orders simultaneously into distinct cart compartments/totes.
  - *Zone / Pick-and-Pass Picking:* Large warehouses cannot divide order lines across different warehouse zones and route the tote between zones.
  - *Pick Route Optimization:* Pick lists do not calculate the optimal shortest path through warehouse aisles (Traveling Salesperson Problem / S-shape / serpentine routing).
  - *MHE / Light & Voice Picking:* No interfaces for pick-to-light, pick-to-cart displays, or voice picking headsets.

### 3.10 Consolidation, Packing & Value-Added Services (DM-10)
- **Current State:** WH-10 materializes pack tasks from picked orders, supports manual carton creation, weight capture, and LPN verification.
- **Gaps:**
  - *Put-Walls & Sortation:* When items are batch-picked, there is no Put-Wall workflow to scan items and direct them to specific order cubbies for packing consolidation.
  - *Automated 3D Cartonization:* The system cannot recommend the optimal shipping box size based on the 3D dimensions and orientation of order items.
  - *Value-Added Services (VAS):* No tracking or instructions for price ticketing, hanger insertion, security tagging, gift messages, or custom packaging.
  - *Retail Compliance Labeling:* No automated generation of GS1-128 / UCC-128 serialized shipping container labels compliant with major big-box retailers (Walmart, Target, Amazon).

### 3.11 Shipping, Manifesting & Carrier Integrations (DM-11) — *CRITICAL*
- **Current State:** WH-11 groups packed orders into shipments, verifies LPNs, allows manual entry of carrier name and AWB/tracking number, and records dispatch.
- **Gaps:**
  - *Multi-Carrier API Engine:* No automated integration with parcel carriers (FedEx, UPS, DHL, USPS) or aggregators (EasyPost, Shippo) to generate real shipping labels, buy postage, and fetch tracking numbers.
  - *Freight / LTL Documentation:* No automated generation of standard VICS Bill of Lading (BOL), Master BOL, or pallet placards for LTL/FTL freight shipments.
  - *Carrier Manifest / End-of-Day Closes:* No automated electronic manifest generation (e.g. USPS SCAN form, FedEx EOD manifest transmission).
  - *Carrier Rate Shopping:* Inability to automatically select the cheapest or fastest carrier service meeting the customer's delivery SLA.

### 3.12 Returns & Reverse Logistics / RMA (DM-12)
- **Current State:** WH-12 is fully implemented and mature: RMA intake, quarantine receiving, 4-grade inspection (A/B/C/D), and 6 disposition paths with non-self approval.
- **Gaps:**
  - *Mobile Return Processing:* Inability to perform return intake and inspection on `@ops/scan-web`.
  - *Carrier Return Label Generation:* Inability to generate pre-paid customer return labels via API.
  - *Vendor Return Merchandise Authorization (VRMA):* RTV (Return-to-Vendor) dispositions do not generate an outbound shipping workflow or debit memo.

### 3.13 Labor Management System / LMS (DM-13)
- **Current State:** Completely missing.
- **Gaps:**
  - *Engineered Labor Standards (ELS):* No standard baseline times defined per operational task (e.g. 45 seconds per pick, 2 minutes per pallet putaway).
  - *Productivity & Throughput Analytics:* Inability to track operator efficiency (picks/hour, lines/hour, cartons packed/hour) in real time.
  - *Indirect Time & Idle Time Tracking:* No tracking of non-productive time (breaks, team meetings, equipment breakdown, warehouse cleaning).
  - *Shift & Certification Management:* No assignment of tasks based on equipment certifications (e.g. reach truck vs. electric pallet jack).

### 3.14 3PL Client Management & Customer Portal (DM-14)
- **Current State:** WH-02 manages clients and rate cards; WH-13 calculates daily storage snapshots, captures billable activity events, and creates statements.
- **Gaps:**
  - *Self-Service 3PL Client Portal:* Clients have no login access to view their own inventory balances, monitor order fulfillment status, submit ASNs, or download billing invoices.
  - *Tiered & Complex Rating Rules:* Inability to configure volume discount tiers, peak-season storage rate multipliers, or custom packaging material fees.
  - *Statutory Tax Invoicing & Payment Gateway:* Statements are internal operational charge documents; no integration with accounting systems (QuickBooks, Xero, Stripe) for automated credit card payment or tax invoice issuance.

### 3.15 Supply Chain EDI & External Connectors (DM-15)
- **Current State:** WH-15 provides generic inbound webhooks, transactional outbox worker (`SKIP LOCKED`), and DLQ replay.
- **Gaps:**
  - *Standard Supply Chain EDI (ANSI X12 / EDIFACT):* No translation engine for standard retail/logistics EDI documents:
    - EDI 850 (Purchase Order)
    - EDI 856 (Ship Notice / ASN)
    - EDI 940 (Warehouse Shipping Order)
    - EDI 945 (Warehouse Shipping Advice)
    - EDI 846 (Inventory Inquiry / Advice)
  - *E-Commerce & Marketplace Connectors:* No out-of-the-box sync adapters for Shopify, WooCommerce, Amazon (FBA Prep & Seller Fulfilled Prime), or Magento.
  - *ERP Integrations:* No direct connectors for NetSuite, SAP S/4HANA, Microsoft Dynamics 365, or Odoo.

### 3.16 Hardware, Label Printing & Mobile Execution (DM-16) — *CRITICAL*
- **Current State:** `@ops/scan-web` provides a dedicated mobile web UI on port 5174 for Receiving, Putaway, Picking, and Packing.
- **Gaps:**
  - *Direct Network Thermal Printing (ZPL / EPL):* System cannot send raw ZPL commands over TCP (Port 9100) or Cloud Print to industrial Zebra/Honeywell barcode printers.
  - *Document & PDF Generation:* No PDF engine to render and print standard warehouse documents:
    - Product Barcode Labels
    - Location Rack/Bin Barcode Labels
    - Pallet Placards / SSCC-18 Labels
    - Packing Slips & Commercial Invoices
    - Bills of Lading (BOL)
  - *Offline Store-and-Forward Queue:* `@ops/scan-web` requires an uninterrupted internet connection. If an operator walks into a metal racking dead zone or cold-storage freezer with no WiFi, all scans fail.
  - *Device Camera Barcode Scanning:* Scanning relies exclusively on hardware keyboard-wedge RF guns sending `Enter`. Phone/tablet camera scanning via WebRTC / BarcodeDetector API is not supported.

### 3.17 Quality, Safety, Compliance & Media (DM-17)
- **Current State:** Basic lot numbers and expiry dates are stored; damaged stock can be isolated.
- **Gaps:**
  - *Product Recall Execution Report:* Inability to generate a one-click audit report tracing a tainted lot number across all inbound receipts, storage locations, order picks, and customer shipments within 2 hours (FDA/FSMA compliance).
  - *Photo & Media Evidence:* Operators cannot take or upload photos of damaged inbounds, defective returns, or broken cartons to store alongside the incident record.
  - *Temperature & Cold-Chain Logging:* No tracking of temperature probe data during receiving or storage for perishable/pharmaceutical goods.

### 3.18 Advanced Reporting, Analytics & BI (DM-18)
- **Current State:** WH-14 provides operational summaries, throughput trends, occupancy, open exceptions, and CSV exports.
- **Gaps:**
  - *Predictive & Forecasting Analytics:* No predictive models for storage capacity exhaustion, labor staffing requirements, or outbound wave bottlenecks.
  - *Industry Standard KPIs:* Missing automated calculations for On-Time In-Full (OTIF), Dock-to-Stock turnaround time, Order Lead Time, and Inventory Turnover Ratio.
  - *Automated Scheduled Email Reports:* Reports must be viewed on-screen or downloaded manually; no scheduled daily/weekly PDF/Excel executive email distributions.

---

## 4. Master WMS Implementation & Gap Checklist

Use this actionable checklist to prioritize, schedule, and track product enhancements toward complete enterprise WMS readiness.

### 4.1 Topology, Master Data & Slotting
- [ ] **DM01-01:** Implement location dimension and weight capacity limits (max cube volume, max shelf weight, max height).
- [ ] **DM01-02:** Add environmental and hazard classification flags to zones (ambient, cold storage, frozen, HazMat).
- [ ] **DM01-03:** Build dynamic slotting recommendation engine (ABC velocity analysis, travel distance minimization).
- [ ] **DM02-01:** Implement multi-level packaging hierarchies (Each -> Inner Pack -> Case -> Pallet TI-HI) with distinct barcodes per level.
- [ ] **DM02-02:** Add catch-weight dual unit of measure support (cases + variable kilograms) for perishable goods.
- [ ] **DM02-03:** Add unit serial number tracking and genealogy from receiving to dispatch.
- [ ] **DM02-04:** Add Kitting / De-kitting and Bill of Materials (BOM) work order management.

### 4.2 Dock, Gate & Yard Management (YMS)
- [ ] **DM03-01:** Build carrier dock appointment scheduling portal with time-slot booking.
- [ ] **DM03-02:** Implement gate check-in/out workflow (driver logging, tractor/trailer plate capture, seal verification).
- [ ] **DM03-03:** Create visual yard inventory management board (trailer status: loaded, empty, spotting queue).
- [ ] **DM03-04:** Add trailer detention and demurrage clock alerts to prevent carrier fees.

### 4.3 Inbound Receiving & Putaway
- [ ] **DM04-01:** Implement dock-level pallet receiving with immediate License Plate Number (LPN) generation.
- [ ] **DM04-02:** Implement opportunistic cross-docking engine (matching inbound stock against pending backorders).
- [ ] **DM04-03:** Build container de-stuffing workflow for ocean freight manifests.
- [ ] **DM04-04:** Add statistical Quality Inspection (AQL sampling tables) for inbound supplier compliance.
- [ ] **DM05-01:** Enhance putaway algorithm with 3D volumetric and shelf-weight constraint validation.
- [ ] **DM05-02:** Implement multi-step putaway routing (dock staging -> buffer -> high bay -> forward pick).

### 4.4 Inventory Control & Replenishment
- [ ] **DM06-01:** Add automated event-triggered cycle count sessions (zero-confirmation, pick discrepancy).
- [ ] **DM06-02:** Implement full facility wall-to-wall physical inventory stock-take mode with freeze controls.
- [ ] **DM06-03:** Port cycle counting workflow to the mobile scan application (`@ops/scan-web`).
- [ ] **DM07-01:** Implement dynamic demand-driven wave replenishment (top-off forward pick bins before wave release).
- [ ] **DM07-02:** Implement task interleaving engine (pairing drop-offs with nearby pick travel).
- [ ] **DM07-03:** Port internal movement and replenishment execution to `@ops/scan-web`.

### 4.5 Advanced Picking & Wave Management
- [ ] **DM09-01:** Build Wave Management engine (grouping orders by carrier cutoff, delivery route, and SKU profile).
- [ ] **DM09-02:** Implement Batch Picking workflow (aggregating identical SKUs across multiple orders).
- [ ] **DM09-03:** Implement Cluster Picking workflow (picking directly into multi-order cart compartments/totes).
- [ ] **DM09-04:** Implement Zone Picking / Pick-and-Pass routing for multi-zone warehouses.
- [ ] **DM09-05:** Implement pick route optimization algorithm (S-shape / serpentine path through aisles).
- [ ] **DM09-06:** Develop hardware integration drivers for Pick-to-Light and Voice Picking terminals.

### 4.6 Consolidation, Packing & Shipping Logistics
- [ ] **DM10-01:** Build Put-Wall consolidation interface for sorting batch-picked totes into single orders.
- [ ] **DM10-02:** Implement 3D volumetric cartonization algorithm (recommending box size from item dimensions).
- [ ] **DM10-03:** Implement retail compliance packaging and automated GS1-128 / UCC-128 shipping container labels.
- [ ] **DM11-01:** Integrate live Multi-Carrier Shipping API engine (FedEx, UPS, DHL, USPS, EasyPost) for rate shopping and label generation.
- [ ] **DM11-02:** Implement automated Bill of Lading (VICS BOL) and Master BOL generation for LTL/freight shipments.
- [ ] **DM11-03:** Build End-of-Day (EOD) carrier manifest closeout and electronic manifest transmission (SCAN forms).

### 4.7 Returns & Reverse Logistics
- [ ] **DM12-01:** Port RMA intake and physical inspection workflows to `@ops/scan-web`.
- [ ] **DM12-02:** Add automated customer pre-paid return shipping label generation.
- [ ] **DM12-03:** Implement Vendor Return (RTV) outbound shipping workflow with automated debit memo creation.

### 4.8 3PL Client Portal & Billing
- [ ] **DM14-01:** Build dedicated 3PL Client Self-Service Portal (external client login, stock visibility, ASN creation).
- [ ] **DM14-02:** Implement tiered volume billing rules and custom packaging material surcharges.
- [ ] **DM14-03:** Integrate with accounting and ERP platforms (QuickBooks, Xero, Stripe) for automated invoicing.

### 4.9 Hardware, Printing & Mobile Floor Execution
- [ ] **DM16-01:** Build direct thermal network printing service (ZPL/EPL over TCP port 9100) for Zebra printers.
- [ ] **DM16-02:** Implement server-side PDF document generation engine (BOL, Packing Slips, Pallet Placards).
- [ ] **DM16-03:** Implement offline-first local SQLite / IndexedDB store-and-forward queue in `@ops/scan-web`.
- [ ] **DM16-04:** Integrate WebRTC / BarcodeDetector API for device camera barcode scanning on smartphones/tablets.

### 4.10 Labor Management, Compliance & Analytics
- [ ] **DM13-01:** Implement Engineered Labor Standards (ELS) and benchmark time tracking per task.
- [ ] **DM13-02:** Build real-time operator productivity dashboard (picks/hour, lines/hour, idle time tracking).
- [ ] **DM17-01:** Implement one-click Product Recall Execution Report (tracing lot/batch across supply chain in < 2 hours).
- [ ] **DM17-02:** Add photo and media attachment support for damage evidence and RMA inspections.
- [ ] **DM18-01:** Add supply chain industry KPIs: On-Time In-Full (OTIF) and Dock-to-Stock turnaround metrics.
- [ ] **DM18-02:** Implement automated scheduled daily/weekly executive email report distributions.

---

## 5. Recommended Phased Implementation Roadmap

To systematically close these gaps without destabilizing the current production-ready core, the following 4-phase rollout is recommended:

```mermaid
flowchart TD
    Phase1["Phase 1: Hardware, Printing & Carrier Shipping (Critical Operational Enablers)"]
    Phase2["Phase 2: Fulfillment Optimization & Wave Picking (Throughput Enablers)"]
    Phase3["Phase 3: 3PL Client Portal, Yard & Master Data (Enterprise Scaling)"]
    Phase4["Phase 4: Labor Management, WCS Automation & Advanced AI (Full Maturity)"]

    Phase1 --> Phase2
    Phase2 --> Phase3
    Phase3 --> Phase4
```

1. **Phase 1: Hardware, Printing & Carrier Shipping (Critical Operational Enablers)**
   - Priority: *Critical*
   - Scope: Direct ZPL thermal printing, PDF document generation (Packing Slips, BOL, LPN labels), Multi-carrier API engine (EasyPost/FedEx/UPS), and camera scanning on mobile.
2. **Phase 2: Fulfillment Optimization & Wave Picking (Throughput Enablers)**
   - Priority: *High*
   - Scope: Wave Management, Batch & Cluster picking, Put-Walls, 3D Volumetric Cartonization, and Mobile cycle counting / internal movements.
3. **Phase 3: 3PL Client Portal, Yard & Master Data (Enterprise Scaling)**
   - Priority: *High*
   - Scope: Self-service 3PL Client Portal, Gate & Yard Management (YMS), Multi-tier packaging hierarchies (Case/Pallet), and Opportunistic Cross-Docking.
4. **Phase 4: Labor Management, WCS Automation & Advanced Intelligence (Full Maturity)**
   - Priority: *Medium*
   - Scope: Engineered Labor Standards (LMS), Task Interleaving, Dynamic Slotting engine, MHE/WCS automation hooks, and offline store-and-forward mobile sync.
