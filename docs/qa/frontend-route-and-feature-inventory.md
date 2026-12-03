# Frontend Route & Feature Inventory (Phase 3 & Phase 9)

**Date:** 2026-12-01  
**Applications:** `@ops/web` (41 application routes) and `@ops/scan-web` (11 routes)

---

## 1. `@ops/web` Route Inventory

| Route | Module | Page Component | Primary API Dependency | RBAC | Status |
|---|---|---|---|---|---|
| `/login` | `Module 00` | `LoginPage` | `POST /api/v1/auth/login` | Public | Pass |
| `/`, `/dashboard` | `WH-14` | `DashboardPage` | `/api/v1/reports/*` | Authenticated | Pass |
| `/warehouses`, `/warehouses/:warehouseId` | `WH-01` | `WarehousesListPage`, `WarehouseDetailPage` | `/api/v1/warehouses*` | `WH01_NAV_ROLES` | Pass |
| `/clients`, `/clients/:clientId` | `WH-02` | `ClientsListPage`, `ClientDetailPage` | `/api/v1/clients*` | `WH02_NAV_ROLES` | Pass |
| `/products`, `/products/:productId` | `WH-03` + `Task #44` | `ProductsListPage`, `ProductDetailPage` | `/api/v1/products*` | `WH03_NAV_ROLES` | Pass |
| `/capacity-environment` | `Task #45` | `CapacityEnvironmentalPage` | `/api/v1/capacity/*` | `WH01_NAV_ROLES` | Pass |
| `/gate`, `/labour`, `/equipment`, `/labels` | `GATE`/`LABOUR`/`EQUIP`/`LABEL` | `GateYardPage`, `LabourWorkspacePage`, `EquipmentWorkspacePage`, `LabelsWorkspacePage` | `/api/v1/{gate,labour,equipment,labels}/*` | Module Nav Roles | Pass |
| `/inbound*`, `/putaway*` | `WH-04`, `WH-05` | `InboundListPage`, `InboundDetailPage`, `ReceiptDetailPage`, `PutawayWorkspacePage`, `PutawayTaskDetailPage` | `/api/v1/{inbound,receipts,putaway}/*` | `WH04`/`WH05_NAV_ROLES` | Pass |
| `/inventory*`, `/movements*` | `WH-06`, `WH-07` | `InventoryWorkspacePage`, `CycleCountDetailPage`, `MovementsWorkspacePage`, `MovementTaskDetailPage` | `/api/v1/{inventory,cycle-counts,movements}/*` | `WH06`/`WH07_NAV_ROLES` | Pass |
| `/slotting`, `/replenishment`, `/cross-docking`, `/work`, `/routing` | `SLOT`/`REPLENISH`/`CROSSDOCK`/`WORK`/`ROUTE` | `SlottingWorkspacePage`, `ReplenishmentWorkspacePage`, `CrossDockWorkspacePage`, `WorkOrchestrationPage`, `SpatialRoutingPage` | `/api/v1/{slotting,replenishment,cross-dock,work,routing}/*` | `WH07_NAV_ROLES` | Pass |
| `/orders*`, `/picking*` | `WH-08`, `WH-09`, `WAVE` | `OrdersWorkspacePage`, `OrderDetailPage`, `PickingWorkspacePage`, `PickTaskDetailPage`, `WaveDetailPage` | `/api/v1/{orders,picking,waves}/*` | `WH08`/`WH09_NAV_ROLES` | Pass |
| `/packing*`, `/consolidation` | `WH-10`, `Task #40` | `PackingWorkspacePage`, `PackTaskDetailPage`, `ConsolidationWorkspacePage` | `/api/v1/{packing,consolidation}/*` | `WH10_NAV_ROLES` | Pass |
| `/dispatch*` | `WH-11`, `CARRIER01` | `DispatchWorkspacePage`, `ShipmentDetailPage` | `/api/v1/{dispatch,carrier}/*` | `WH11_NAV_ROLES` | Pass (Fixed `DEF-001`) |
| `/returns*`, `/damage` | `WH-12`, `DAMAGE01` | `ReturnsWorkspacePage`, `RmaDetailPage`, `DamageWorkspacePage` | `/api/v1/{returns,damage}/*` | `WH12`/`DAMAGE_NAV_ROLES` | Pass |
| `/billing*`, `/reports`, `/integrations`, `/portal` | `WH-13`–`WH-15`, `PORTAL` | `BillingWorkspacePage`, `StatementDetailPage`, `ReportsWorkspacePage`, `IntegrationsWorkspacePage`, `ClientPortalPage` | `/api/v1/{billing,reports,integrations,portal}/*` | Module Nav Roles | Pass |

## 2. `@ops/scan-web` Route Inventory

| Route | Module | Page Component | Primary API Dependency | RBAC | Status |
|---|---|---|---|---|---|
| `/login`, `/` | `Auth`, `Hub` | `LoginPage`, `ScanHubPage` | `/api/v1/auth/*` | Authenticated | Pass |
| `/receiving`, `/putaway`, `/picking`, `/packing` | `SCAN-F04` | `ScanReceivingPage`, `ScanPutawayPage`, `ScanPickingPage`, `ScanPackingPage` | `/api/v1/{receipts,putaway,picking,packing}/*` | Execute Roles | Pass |
| `/movements`, `/cycle-counts`, `/returns` | `Task #41` (`SCAN-F05`+) | `ScanMovementsPage`, `ScanCycleCountPage`, `ScanReturnsPage` | `/api/v1/{movements,replenishment,cycle-counts,returns}/*` | Execute Roles | Pass |
| `/product-lookup`, `/location-check` | `Task #44`, `Task #45` | `ScanProductLookupPage`, `ScanLocationCheckPage` | `/api/v1/products/lookup/barcode`, `/api/v1/capacity/locations` | `WH03_READ` / `WH05_EXECUTE` | Pass |
