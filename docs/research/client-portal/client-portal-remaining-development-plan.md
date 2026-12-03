# Client Portal Remaining Development Plan (Task #32 Closure Scope)

Based on [client-portal-completion-matrix.md](file:///Users/webkorps/Desktop/new%20product/docs/research/client-portal/client-portal-completion-matrix.md), the following remaining core capabilities are locked for implementation in **Task #32 (`WMS-PORTAL-CLOSURE`)**:

---

## 1. Client Integrations & Developer Credentials (`WH-15` Reuse)
- **Business Purpose:** Allow authorized client organizations (`client_user` with `admin` role or `PORTAL_ADMIN_ROLES`) to self-manage API keys, webhook endpoints, signing secrets, and view/replay outbound webhook deliveries scoped strictly to their `client_id` and allocated `warehouse_id`.
- **Backend & Contracts:**
  - `GET /api/v1/portal/integrations` — list client-scoped `WH-15` connectors & masked credentials.
  - `POST /api/v1/portal/integrations` — create a `WH-15` connector for `(clientId, warehouseId)`, returning the one-time plaintext API key / signing secret (never stored in plaintext).
  - `PATCH /api/v1/portal/integrations/:connectorId` — enable/pause/disable endpoint or update subscribed events.
  - `POST /api/v1/portal/integrations/:connectorId/rotate` — rotate `api_key` or `signing_secret` via `Wh15Service.rotateCredential`.
  - `GET /api/v1/portal/integrations/outbox` & `POST /api/v1/portal/integrations/outbox/:eventId/replay` — inspect delivery attempts and trigger controlled replay.
- **Database Changes:** None required (`0019_wh15_integrations_automation.sql` already has `client_id` + `fk_wh15_conn_alloc`).
- **Frontend:** New **Integrations & API** tab in `ClientPortalPage.tsx` with Connectors table, Outbox Delivery History table, Create Integration Drawer (with one-time secret display banner), Rotate Credential modal/drawer, and Pause/Activate/Replay buttons.

## 2. Client Return Evidence / Photo Attachments (`WH-12` + `WMS-PORTAL03`)
- **Business Purpose:** Allow clients to attach supporting photos/documents to their RMA requests and preview them in both the RMA Detail drawer and the unified Documents Center.
- **Database Changes:** Additive migration `0027_portal_return_evidence.sql` creating `rma_evidence` (`id`, `rma_id` FK `rma_requests`, `client_id`, `evidence_type`, `file_name`, `file_url`, `mime_type`, `file_size_bytes`, `caption`, `uploaded_by`, `created_at`).
- **Backend & Contracts:**
  - `POST /api/v1/portal/returns/:rmaId/evidence` (validates file type/size, client ownership, non-viewer `client_role`, writes `audit_logs`).
  - `GET /api/v1/portal/returns/:rmaId/evidence` & include `rma_evidence` in `GET /api/v1/portal/documents`.
- **Frontend:** Evidence list + "Attach Evidence" form inside the RMA Detail drawer.

## 3. Inventory Stock State Filter & Product Catalog View
- **Business Purpose:** Expose the existing backend `stockState` filter (`available`, `quarantined`, `blocked`, `damaged`) and render the client's Product Catalog (`GET /api/v1/portal/products` with `WMS-MEDIA01` thumbnails) on the Inventory & Catalog tab.
- **Frontend:** Add Stock State `<Select>` filter and Product Catalog card on `Inventory & Stock` tab.

## 4. Notifications Filtering & Mark All Read
- **Business Purpose:** Let clients filter notifications by category and unread status, and mark all notifications read in one click.
- **Backend:** Add `POST /api/v1/portal/notifications/read-all` and optional `category` filter on `GET /api/v1/portal/notifications`.
- **Frontend:** Add Category & Unread filters + `Mark All Read` button on `Notifications & Account` tab.

## 5. Membership Deactivation & Revocation UI Controls
- **Business Purpose:** Complete the UI for `PATCH` (Activate/Deactivate) and `DELETE` (Revoke) on the Portal User Memberships Admin table.
- **Frontend:** Add Activate/Deactivate and Revoke action buttons with confirmation feedback in `ClientPortalPage.tsx`.
