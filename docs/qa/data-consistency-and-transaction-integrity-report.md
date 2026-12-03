# Data Consistency and Transaction Integrity Report (Phase 7)

**Date:** 2026-12-01  
**Target QA Database:** `warehouse_ops_qa`

---

## 1. Inventory & Ledger Reconciliation
- **QA Seed Reconciliation:** `SUM(inventory_balances.on_hand_qty_base) = 80.0000` matches `SUM(inventory_ledger_entries.qty_delta_base) = 80.0000`.
- **E2E Inbound -> Putaway -> Ledger Check (`qa-e2e-integrity.postgres.test.ts`):** `20` received and placed into `PCK-1`; `inventory_balances = 20` and `inventory_ledger_entries = 20`.
- **Quarantine Isolation:** Quarantined stock (`stock_state = 'quarantined'`) is excluded from `WH-08` outbound allocation and `Cross-Dock` opportunistic matching (`ineligibleReasons`).
- **Environmental Violation Isolation (`capacity.postgres.test.ts`):** Recording out-of-range temperature readings (`12.5°C` in a `2–8°C` zone) creates `environmental_violations` with `affected_sku_count = 1, affected_qty_base = 5` without mutating `inventory_balances` (`on_hand_qty_base = 5`, `stock_state = 'available'`).

## 2. Order, Packaging & Concurrency Integrity
- **Order-to-Pick Traceability:** `WH-08` allocation reserves `inventory_balances.reserved_qty_base` and `WH-09` materializes pick tasks only after `release-to-picking`.
- **Packaging Hierarchy Integrity:** `product_packaging_levels` rejects circular hierarchies (`400`), protects parent levels with active children (`409`), and never mutates `inventory_balances`.
- **Optimistic Locking & Idempotency:** Verified `409 Conflict` on stale `version` across `cross_dock_plans`, `product_packaging_levels`, `environmental_violations`, `WH-04`, `WH-05`, `WH-08`, and `WH-11`.
