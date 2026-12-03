# WMS 16-Gap Progress Register

| Gap ID | Title | Priority | Verification Status | Implementation Status |
|---|---|---|---|---|
| `GAP-15` | QA Seed Fallback SQL Column & Async Hash Bug | Low | Confirmed | Complete (Postgres verified) |
| `GAP-01` | Internal Employee Management CRUD API & UI | High | Confirmed | Complete (Postgres verified) |
| `GAP-02` | Password Reset, Temp Password & Invitation Flow | High | Confirmed | Complete (Postgres verified) |
| `GAP-05` | Binary File & Image Upload Storage | Medium | Confirmed | Complete (Postgres verified) |
| `GAP-06` | External Notification Delivery | Medium | Confirmed | Complete (In-app + adapter outbox verified; external SMTP/Twilio/FCM unconfigured) |
| `GAP-09` | Cycle Count Role Gate Mismatch | Low | Confirmed | Complete (`WH06_COUNT_ROLES` verified) |
| `GAP-08` | Mobile Dispatch LPN Server-Side Verification | Low | Confirmed | Complete (`verify-lpn` + `/confirm` fix) |
| `GAP-10` | Supplier Returns Create Form | Low | Confirmed | Complete |
| `GAP-11` | Work Orchestration Block/Cancel UI Actions | Low | Confirmed | Complete |
| `GAP-12` | Billing Manual Event Ingestion UI | Low | Confirmed | Complete |
| `GAP-13` | Cross-Browser Camera Barcode Scanning | Low | Confirmed | Complete (`@zxing/browser` fallback + 3 pages) |
| `GAP-07` | Offline Scan Queue & CSRF Repair | Medium | Confirmed | Complete (`apiFetch` CSRF + safety guards + recovery UI) |
| `GAP-04` | Physical Thermal Printer Integration | Medium | Confirmed | Complete (TCP/9100 verified via local test socket; physical hardware pending) |
| `GAP-14` | Stale Phase 0 Content on `/dev` Page | Low | Confirmed | Complete |
| `GAP-03` | Enterprise SSO / OIDC | Medium (External) | Confirmed | Framework Complete (RS256 JWKS verified; live IdP externally blocked) |
| `GAP-16` | Live External Carrier Configuration | External | Confirmed | Guard Complete (Production cred guard verified; live Shiprocket externally blocked) |
