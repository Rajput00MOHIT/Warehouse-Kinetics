# WMS Supplier Returns & Work Orchestration UI Report (`GAP-10`, `GAP-11`)

- **`GAP-10` (Supplier Returns Create Form):**
  - Added `createSupplierReturn` to `frontend/src/services/supplierReturnsClient.ts` (`POST /api/v1/supplier-returns`).
  - Added **Create Supplier Return** button and Drawer form (Client, Supplier Name, Reason Code, Product/SKU, Source Location, Stock State, Qty, Unit Cost, Notes) to `frontend/src/features/supplierReturns/SupplierReturnsPage.tsx`.
- **`GAP-11` (Work Orchestration Block/Cancel UI):**
  - Exposed **Block** (for `queued`/`assigned`/`accepted`/`in_progress`) and **Cancel** (for non-terminal items) row buttons in `frontend/src/features/work/WorkOrchestrationPage.tsx` with a mandatory reason confirmation drawer.
- **Verification:** `frontend/test/SupplierReturnsPage.test.tsx` (1/1) & `WorkOrchestrationPage.test.tsx` (1/1) passing.
