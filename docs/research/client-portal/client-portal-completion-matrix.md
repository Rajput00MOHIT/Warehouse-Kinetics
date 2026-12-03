# Client Portal Capability Completion Matrix (Task #32 Pre-Implementation Audit)

**Audit Date:** 2026-12-01  
**Baseline Reviewed:** `WMS-PORTAL01` (`0026_client_portal.sql`), `WMS-PORTAL02`, `WMS-PORTAL03`, `WMS-PORTAL04`, and `WH-01`–`WH-15`.

---

## Classification Legend
- **COMPLETE:** Fully implemented across contracts, backend, authorization/isolation, frontend UI, and automated tests.
- **PARTIALLY COMPLETE:** Backend or partial UI exists, but a core client-facing control, filter, or lifecycle action is missing.
- **MISSING:** Not yet exposed in the Client Portal.
- **OUT OF APPROVED SCOPE:** Explicitly excluded by existing WMS module boundaries (e.g., no AR payment ledger in `WH-13`, no client order cancellation after release).

---

## Capability Matrix

### A. Portal Foundation
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| Authentication & Session Management | **COMPLETE** | `0005_auth_users_sessions.sql`, `auth.service.ts`, `auth.routes.ts` (cookie + CSRF + bearer) |
| `client_user` Role & `user_client_scopes` | **COMPLETE** | `0026_client_portal.sql`, `roles.ts`, `auth.repository.ts` (`listUserClientIds`) |
| Multi-Client & Warehouse Switching | **COMPLETE** | `portal.service.ts` (`resolveAuthorizedClientIds`), `ClientPortalPage.tsx` |
| Role-Based Navigation & Landing Redirect | **COMPLETE** | `roles.ts` (`resolveDefaultLandingPath` -> `/portal`), `AppShell.tsx`, `App.tsx` |
| Access Denied & Cross-Client Isolation | **COMPLETE** | `portal.service.ts` (`403 PERMISSION_DENIED`), `portal.postgres.test.ts` |
| Client Membership Admin (Create/Toggle/Revoke) | **PARTIALLY COMPLETE** | Backend `POST/PATCH/DELETE /api/v1/portal/memberships` complete; UI lacks Activate/Deactivate & Revoke row actions |

### B. Dashboard
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| Authoritative Scoped KPIs (Stock, SKUs, Orders, ASNs, Shipments, Notifications) | **COMPLETE** | `GET /api/v1/portal/dashboard`, `portal.repository.ts`, `ClientPortalPage.tsx` |
| 30-Day Operational Summary | **COMPLETE** | `GET /api/v1/portal/reports/summary`, `ClientPortalPage.tsx` |

### C. Inventory & Catalog
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| Live Stock Balances & Warehouse/SKU Search | **COMPLETE** | `GET /api/v1/portal/inventory`, `portal.repository.ts` |
| Stock State Filter (`available`, `quarantined`, `blocked`, `damaged`) | **PARTIALLY COMPLETE** | Supported in `PortalInventoryQuerySchema` & backend; missing dropdown in `ClientPortalPage.tsx` |
| Product Catalog & Media Visibility (`WMS-MEDIA01`) | **PARTIALLY COMPLETE** | `GET /api/v1/portal/products` exists; not rendered as a dedicated catalog view in UI |
| Immutable Stock Movement Ledger | **COMPLETE** | `GET /api/v1/portal/movements`, `ClientPortalPage.tsx` |

### D. Outbound Order Management
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| Order Listing, Status Tracking & Detail Drawer | **COMPLETE** | `GET /api/v1/portal/orders`, `GET /api/v1/portal/orders/:orderId` (`Wh08Service`) |
| Self-Service Order Creation | **COMPLETE** | `POST /api/v1/portal/orders` (`Wh08Service.createOrder`), `CreateOrderDrawer` |
| Shipment & Tracking Visibility | **COMPLETE** | `GET /api/v1/portal/shipments`, `ClientPortalPage.tsx` |
| Client Order Cancellation / Amendment | **OUT OF APPROVED SCOPE** | Not approved for external clients post-submission; internal `WH-08` governance applies |

### E. Inbound Receiving
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| Inbound ASN Listing & Detail Drawer | **COMPLETE** | `GET /api/v1/portal/receiving`, `GET /api/v1/portal/receiving/:inboundId` (`Wh04Service`) |
| Self-Service ASN Submission | **COMPLETE** | `POST /api/v1/portal/receiving` (`Wh04Service`), `Submit ASN` drawer |

### F. Returns & Damage
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| RMA Listing, Creation & Detail Drawer | **COMPLETE** | `GET/POST /api/v1/portal/returns`, `GET /api/v1/portal/returns/:rmaId` (`Wh12Service`) |
| Damage Incident Visibility (`WMS-DAMAGE01`) | **COMPLETE** | `GET /api/v1/portal/damage`, `ClientPortalPage.tsx` |
| Client Return Evidence / Photo Attachment | **MISSING** | Deferred from `WMS-PORTAL03`; requires `rma_evidence` table + endpoints + UI |

### G. Billing & Financial Documents
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| Finalized Billing Statement List & Detail | **COMPLETE** | `GET /api/v1/portal/billing/statements`, `GET /api/v1/portal/billing/:statementId` (`Wh13Service`) |
| Deterministic Multi-Page PDF Download | **COMPLETE** | `GET /api/v1/portal/billing/:statementId/pdf`, `portal.pdf.ts` |
| Payment Gateway / AR Ledger | **OUT OF APPROVED SCOPE** | `WH-13` does not implement AR ledger or payment collection |

### H. Documents & Communication
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| Unified Documents Center | **COMPLETE** | `GET /api/v1/portal/documents` (`product_media` + `damage_evidence`) |
| Notifications List & Mark-as-Read | **PARTIALLY COMPLETE** | Backend supports `unreadOnly`; UI lacks category/unread filters & `Mark All Read` |

### I. Integrations & Developer Capabilities
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| Client API Keys & Webhook Endpoints (`WH-15`) | **MISSING** | `WH-15` (`integration_connectors`, `integration_credentials`, `Wh15Service`) supports `client_id`, but not yet exposed in `/api/v1/portal/integrations` or UI |

### J. Support & Account Management
| Capability | Classification | Evidence & Source Files |
|---|---|---|
| Organization Profile, Contracts & Allocations | **COMPLETE** | `GET /api/v1/portal/account`, `GET /api/v1/portal/contracts` |
| Membership Deactivation / Revocation Controls | **PARTIALLY COMPLETE** | Backend `PATCH/DELETE` complete; UI controls missing |
