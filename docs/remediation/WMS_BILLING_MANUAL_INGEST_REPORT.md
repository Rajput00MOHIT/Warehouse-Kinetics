# WMS Billing Manual Event Ingestion & Dev Page Report (`GAP-12`, `GAP-14`)

- **`GAP-12` (Billing Manual Event Ingestion UI):**
  - Added **Ingest Billable Event** button and Drawer form (`IngestBillableEventSchema`: Warehouse, Client, Source Module, Activity Type, Billing Unit, Quantity, Reference Type, Reference UUID, Event Timestamp, Idempotency Key) to `frontend/src/features/billing/BillingWorkspacePage.tsx` calling `ingestBillableEvent`.
- **`GAP-14` (Stale Phase 0 Content on `/dev`):**
  - Updated `frontend/src/features/foundation/OverviewPage.tsx` to display accurate 5-workspace architecture, `0001`–`0046` migrations, operational modules, and external configuration boundaries.
