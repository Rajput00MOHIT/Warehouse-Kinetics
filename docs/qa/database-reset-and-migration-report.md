# Database Reset and Migration Report (Phase 1)

**Date:** 2026-12-01  
**Target QA Database:** `warehouse_ops_qa` (isolated local PostgreSQL 19.0 on `127.0.0.1:5432`)  
**Preserved Original Database:** `warehouse_ops` (50 MB, untouched — not dropped or truncated)

---

## 1. Environment & Safety Verification
- **Engine:** Embedded PostgreSQL 19.0 (`aarch64-apple-darwin24.6.0`), local single-developer instance (`127.0.0.1:5432`).
- **Safety Strategy:** Preserved `warehouse_ops` intact and created a separate isolated database `warehouse_ops_qa` (`CREATE DATABASE warehouse_ops_qa`). No production or shared staging databases were touched.

---

## 2. Migration Execution & Idempotency Verification
- **First Run (`npm run migrate --workspace=@ops/api` against `warehouse_ops_qa`):**
  - Applied **38 / 38** migrations sequentially (`0001_wh01_warehouse_location_setup.sql` through `0038_warehouse_capacity_environmental.sql`) with **0 errors**.
- **Second Run (Idempotency Check):**
  - Applied `[]`, skipped all **38 / 38** migrations cleanly.

---

## 3. Schema Integrity Inspection (`information_schema` & `pg_indexes`)
- **Tables (`public`):** `118`
- **Foreign Keys:** `515`
- **Check Constraints:** `1,830`
- **Indexes:** `438`
- **Canonical Seed (`seed.ts`):** Executed cleanly (`Seeded development users successfully (email domain: @ops.local).`).
