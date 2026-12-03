# WH15-B01 — Workflows & Business Rules Proposal

**Module:** WH-15 — External Integrations & Automation  
**Checkpoint:** `WH15-B01` — Workflows & Business Rules Proposal  
**Execution Mode:** Research, workflow design, and documentation only (zero implementation)  
**Product Owner Decision Status:** All 10 questions `OQ-WH15-01`–`10` remain **UNRESOLVED / NOT LOCKED**  
**Readiness Verdict:** `PROPOSAL COMPLETE — READY FOR WH15-B02 PRODUCT OWNER DECISION LOCK`

---

## 1. Checkpoint Metadata & Authorization Boundary

- **Authorized Checkpoint:** `WH15-B01 — Workflows & Business Rules Proposal`
- **Authorization Boundary:** Documentation and workflow/business-rule design only. No migrations, contracts, backend modules, workers, frontend screens, RBAC changes, or `WH-01`–`WH-14` modifications are authorized.

---

## 2. Preflight Evidence & Exact Files Inspected

- **Canonical Roadmap (`docs/roadmap/phase-status-and-roadmap.md`):** Confirmed `WH-12` (`WH12-G01`), `WH-13` (`WH13-G01`), and `WH-14` (`WH14-G01`) are formally closed, `WH15-A01` is complete (`RESEARCH COMPLETE — READY FOR WH15-B01`), and `WH15-B01` is the exact next checkpoint.
- **Exact Files Inspected:**
  - `docs/roadmap/phase-status-and-roadmap.md`
  - `docs/research/wh-15/wh15-a01-domain-research-and-existing-state-audit.md`
  - `docs/research/wms-rd-01-operational-research-discovery.md`
  - `docs/research/warehouse-operations-deep-dive-workbook.md`
  - `docs/governance/RBAC_MATRIX.md`
  - `packages/contracts/src/common/roles.ts`
  - `backend/src/modules/wh04/wh04.service.ts` (`createInboundOrder`, `releaseInboundOrder`, `cancelInbound`)
  - `backend/src/modules/wh08/wh08.service.ts` (`createOrder`, `releaseToPicking`, `cancelOrder`)
  - `backend/src/modules/wh11/wh11.service.ts` (`createShipment`, `cancelShipment`, `createLoad`)

---

## 3. A01 Findings Carried Forward

1. Zero `wh15` module, webhook gateway, outbox, DLQ, or background worker exists today.
2. `WH-04` and `WH-11` store free-text `carrier_name` / `tracking_number` / `tracking_reference` without live carrier APIs.
3. Reusable platform primitives exist: append-only `audit_logs` (`0001`/`0002`), `(warehouse_id, idempotency_key) + request_fingerprint` (`WH-04`–`WH-13`), and canonical 9-role RBAC (`roles.ts`).
4. Adjacent candidates (`Gate/Yard`, `Labour/Shift`, `Equipment`, `Product Media`) have zero implementations and are evaluated as separate/deferred modules (`OQ-WH15-01`).

---

## 4. Domain Boundaries & Ownership Matrix

`WH-15` owns integration plumbing only (`connectors`, `credentials`, `inbound_events`, `outbound_outbox`, `delivery_attempts`, `dead_letter_events`). Closed modules (`WH-01`–`WH-14`) retain sole authority over business records:

| External Source / Destination | Trigger | Authoritative Owner | Input Validation | Business Mutation | Idempotency | Failure Handling | Audit | Scope |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **ERP / Marketplace Order Intake** | Inbound webhook / API | `WH-08` (`Wh08Service.createOrder`) | HMAC/API-key auth, Zod schema, SKU/client/warehouse check | Creates `outbound_orders` + lines via `Wh08Service` | `(connector_id, external_event_id)` + `WH-08` `idempotency_key` | `401`/`400` reject on auth/schema; `409` on fingerprint mismatch; DLQ on transient/business hold | `audit_logs` (`wh15_inbound_order` + `WH-08` audit) | Explicit `warehouse_id` + `client_id` on connector |
| **Supplier / ERP ASN Intake** | Inbound webhook / API | `WH-04` (`Wh04Service.createInboundOrder`) | HMAC/API-key auth, Zod schema, SKU/UOM/client check | Creates `inbound_orders` + lines via `Wh04Service` | `(connector_id, external_event_id)` + `WH-04` `idempotency_key` | Reject malformed; DLQ on downstream hold | `audit_logs` (`wh15_inbound_asn` + `WH-04` audit) | Explicit `warehouse_id` + `client_id` |
| **Carrier Tracking / POD Callback** *(if approved in `OQ-WH15-08`)* | Inbound webhook | `WH-11` (`Wh11Service`) | HMAC/API-key auth, `shipment_id`/tracking match | Updates/records callback metadata via `WH-11` boundary | `(connector_id, external_event_id)` | Reject unknown shipment (`404`/`422`); DLQ if transient | `audit_logs` | `warehouse_id` + `client_id` |
| **WMS Outbound Event Webhooks** (`receipt.completed`, `order.dispatched`, `inventory.adjusted`, `return.dispositioned`, `billing.finalized`) | Internal committed transaction (`WH-04`, `WH-06`, `WH-11`, `WH-12`, `WH-13`) | Source module commits business state; `WH-15` owns outbox delivery | Target URL HTTPS + SSRF check; active connector subscription | Zero mutation to source modules; `WH-15` updates `outbound_outbox` status | `event_id` included in outbound header/payload for consumer idempotency | Bounded exponential backoff + jitter → `dead_letter` + manual replay | `audit_logs` on DLQ replay / config change | Filtered strictly by connector's `warehouse_id` + `client_id` |

---

## 5. Integration Configuration Lifecycle

```mermaid
stateDiagram-v2
    [*] --> draft: Create connector
    draft --> active: Validate config & credentials
    active --> paused: Pause delivery/ingestion
    paused --> active: Resume
    active --> disabled: Disable / revoke secret
    paused --> disabled: Disable
    disabled --> retired: Retire permanently
    draft --> retired: Discard
```

- **Creation & Scoping:** Connector requires `warehouse_id`, optional `client_id` (validated against `client_warehouse_allocations`), `connector_type` (`inbound_webhook`, `outbound_webhook`, `bidirectional`), subscribed `event_types[]`, and target `endpoint_url` (HTTPS required; private/loopback IPs blocked).
- **Credentials & Rotation (`OQ-WH15-05`):** Secrets (`signing_secret`, `api_token`) are encrypted at rest and **never** returned in `GET` responses, logs, or errors (only masked suffix / key version). Rotation supports an optional overlap grace window or immediate invalidation, always writing an `audit_logs` entry.
- **Activation Validation:** `draft → active` validates non-empty credentials, valid `endpoint_url` (for outbound), and at least one subscribed event or inbound route.

---

## 6. Inbound Event / Webhook Lifecycle

```mermaid
flowchart LR
    A[received] --> B{HMAC & API Key Valid?}
    B -- No --> R1[rejected_auth 401/403]
    B -- Yes --> C{Timestamp & Replay Window OK?}
    C -- No --> R2[rejected_replay 401]
    C -- Yes --> D{Duplicate external_event_id?}
    D -- Same fingerprint --> DUP[duplicate_ignored 200]
    D -- Different fingerprint --> CONF[conflict 409]
    D -- New --> E{Schema & Tenant Scope Valid?}
    E -- No --> R3[rejected_validation 400/422]
    E -- Yes --> F[accepted / queued]
    F --> G[Authoritative Module Service]
    G -- Success --> P[processed]
    G -- Transient/Business Error --> FL[failed -> retry / dead_letter]
```

- **Transport Acceptance vs. Business Processing:** Returning `202 Accepted` (or `200 OK` on synchronous validated intake) acknowledges signature, replay-window, schema, and idempotency checks. Business execution runs through the owning module (`WH-04`, `WH-08`, `WH-11`) inside an atomic transaction; business failures transition the `WH-15` event record to `failed` / `dead_letter` without losing the payload.

---

## 7. Outbound Event Delivery Lifecycle

- **Transactional Outbox (`OQ-WH15-03`):** When a source module (`WH-04`, `WH-06`, `WH-11`, `WH-12`, `WH-13`) commits a business transition, an outbox row is written in the **same** database transaction (or via an approved non-invasive hook in `D01`), guaranteeing no lost events and no phantom events on rollback.
- **Delivery Guarantees:** **At-least-once** delivery; consumers must deduplicate using `X-WMS-Event-Id` (`event_id`). Strict global ordering is not guaranteed across retries; each payload carries `event_version` (`1`), `occurred_at_utc`, `warehouse_id`, and `client_id`.

---

## 8. Retry, Failure, and Dead-Letter (DLQ) Workflow

- **Failure Classification:**
  - *Transient:* Network timeout, DNS failure, HTTP `408`, `429`, `5xx` → eligible for bounded retry.
  - *Permanent:* HTTP `400`, `401`, `403`, `404`, `422` (unless config-fixed before replay), schema mismatch → immediate `dead_letter` (no wasted retries).
- **Candidate Retry Policy (`OQ-WH15-07` — proposed, not approved):**
  - *Option A:* Max `5` attempts with exponential backoff + jitter (e.g., `30s`, `2m`, `10m`, `30m`, `2h`) before transitioning to `dead_letter`.
  - *Option B:* Max `3` attempts (`1m`, `5m`, `15m`) for faster DLQ escalation.
- **Manual Replay Safeguards:** Only `warehouse_admin` (per `OQ-WH15-09`) may trigger manual replay from `dead_letter`. Replay re-validates connector `status = 'active'`, current warehouse/client scope, and existing `idempotency_key` so replaying a partially completed event never duplicates business mutations, and records an `audit_logs` entry (`wh15_event_replayed`).

---

## 9. Business Invariants

1. Every connector and event is bound to an explicit `warehouse_id` (and `client_id` where client-scoped).
2. No integration may bypass warehouse isolation or `client_warehouse_allocations`.
3. All inbound external payloads are untrusted until signature, timestamp, schema, and tenant checks pass.
4. `WH-15` never mutates `WH-04`–`WH-14` tables directly; all business mutations pass through the owning module's service boundary.
5. Duplicate `(connector_id, external_event_id)` with identical `request_fingerprint` returns idempotent success without re-executing; mismatched fingerprint returns `409 Conflict`.
6. Integration secrets are encrypted at rest and never returned in API responses, logs, or errors.
7. Secret rotation/revocation invalidates old credentials per policy and is audited.
8. Every config change, credential rotation, and DLQ replay writes an append-only `audit_logs` record.
9. Retries are strictly bounded; no infinite retry loops.
10. Replay never bypasses current authorization, connector status, or business validation.

---

## 10. Security & RBAC Proposals (`OQ-WH15-09` — Proposed, Not Approved)

Using strictly the 9 canonical roles in `packages/contracts/src/common/roles.ts`:
- **`WH15_MANAGE_ROLES`:** `['warehouse_admin']` (create/edit/pause/disable connectors, rotate secrets, trigger DLQ replay).
- **`WH15_READ_ROLES`:** `['warehouse_admin', 'warehouse_owner', 'warehouse_manager']` (view connector status, delivery logs, DLQ counts, masked metadata).
- **Excluded Roles:** `operations_supervisor`, `inventory_controller`, `receiving_operator`, `picking_operator`, `finance_manager`, `viewer` (unless PO expands read access).
- **Machine-to-Machine Auth (`OQ-WH15-04`):** Inbound webhooks authenticate via `X-WMS-Connector-Id` + `X-WMS-Signature` (HMAC-SHA256 over `timestamp.rawBody`) + `X-WMS-Timestamp` (replay window e.g. ±5 min), separate from human `ops_session` cookies.

---

## 11. Idempotency & Event Identity Model

- **`event_id` (UUID):** Unique internal `WH-15` event identifier (also sent as `X-WMS-Event-Id` on outbound deliveries).
- **`external_event_id`:** Sender-supplied event ID; unique per `(connector_id, external_event_id)`.
- **`request_fingerprint` (SHA-256):** Canonical hash of normalized payload + target warehouse/client; `409 Conflict` if `external_event_id` repeats with a different payload.

---

## 12. Failure & Exception Matrix

| Failure Mode | Detection | Action | Recovery |
| --- | --- | --- | --- |
| Invalid HMAC / API key | Inbound middleware | Reject `401` + increment auth failure counter | Sender fixes secret / rotates key |
| Stale timestamp (> replay window) | Inbound middleware | Reject `401` | Sender syncs clock & resends |
| Duplicate `external_event_id` (same hash) | Unique index check | Return `200` idempotent ack | None |
| Duplicate `external_event_id` (diff hash) | Fingerprint check | Reject `409 Conflict` | Sender sends new `external_event_id` |
| Downstream business validation error | Owning module throws `400`/`422` | Mark `dead_letter` with error code | Fix master data / payload & replay |
| Outbound HTTP `5xx` / timeout | Outbox worker | Exponential backoff retry → `dead_letter` | Manual replay after target recovers |

---

## 13. Integration Category Prioritization & Adjacent Capabilities

| Category | Direction | Owning Module | Value / Complexity | Phase Recommendation *(Proposed)* |
| --- | --- | --- | --- | --- |
| **Generic Webhook + Outbox + DLQ Platform** | Inbound & Outbound | `WH-15` + `WH-04`/`08`/`11` | High / Medium | **Phase 1 (`WH-15` v1)** |
| **ERP / Marketplace Order & ASN Intake** (via generic REST/webhook) | Inbound | `WH-08`, `WH-04` | High / Medium | **Phase 1 (`WH-15` v1)** |
| **Carrier Tracking / Dispatch Callbacks** | Inbound & Outbound | `WH-11` | High / Medium | **Phase 1 callback hook**; live carrier label APIs **defer** (`OQ-WH15-08`) |
| **EDI / X12 / EDIFACT Translators** | Inbound & Outbound | `WH-04`, `WH-08` | Medium / High | **Defer to v2** |
| **Gate & Yard Management** | N/A (Physical) | Separate module (`WH-05` workbook) | Not integration plumbing | **Defer — Separate Module** (`OQ-WH15-01`) |
| **Labour & Shift Management** | N/A (HR/Workforce) | Separate module (`WH-21` workbook) | HR/PII risk; dilutes `WH-15` | **Defer — Separate Module** (`OQ-WH15-01`) |
| **Equipment & Product Media** | N/A (Assets/Storage) | Separate / Cross-cutting | Hardware/S3 scope | **Defer — Separate Capability** (`OQ-WH15-01`) |

---

## 14. Architecture Options & Trade-Offs

- **Worker Execution (`OQ-WH15-03`):**
  - *Option A (Proposed, not approved):* PostgreSQL `outbound_outbox` table polled via `FOR UPDATE SKIP LOCKED` in `@ops/api` worker loop. Zero new infra, transactional consistency, works in local/CI PostgreSQL. *Trade-off:* Higher DB polling load at very high scale.
  - *Option B:* Redis + BullMQ. *Trade-off:* Requires Redis infra and dual-write/outbox bridge.

---

## 15. Traceability Matrix for `OQ-WH15-01` through `OQ-WH15-10`

> **Status:** All 10 questions remain **UNRESOLVED / NOT LOCKED**. Recommendations are **proposed, not approved**.

| OQ ID | Operational Problem | Viable Options | Trade-offs & Risks | Proposed Recommendation *(Not Approved)* | Decision Required from PO |
| --- | --- | --- | --- | --- | --- |
| `OQ-WH15-01` | Scope boundary vs. Gate/Yard, Labour, Equipment, Media | **A:** External Integrations only<br>**B:** Include Gate/Yard or Media | Option B dilutes focus and adds HR/storage/hardware scope | **Option A** | Confirm `WH-15` v1 excludes Gate/Yard, Labour, Equipment, Media |
| `OQ-WH15-02` | Generic platform vs. live vendor adapters | **A:** Generic Webhook/Outbox/DLQ + REST intake<br>**B:** Vendor adapters (Shopify/FedEx) | Option B blocks acceptance on external paid vendor accounts | **Option A** | Confirm generic platform vs. vendor-specific adapters |
| `OQ-WH15-03` | Worker/queue infrastructure | **A:** PostgreSQL outbox (`SKIP LOCKED`)<br>**B:** Redis/BullMQ | Option B adds Redis ops dependency | **Option A** | Select PostgreSQL outbox vs. external broker |
| `OQ-WH15-04` | Machine-to-machine authentication | **A:** HMAC-SHA256 + timestamp + API key<br>**B:** Reuse user cookies/JWTs | Option B couples machine traffic to human accounts | **Option A** | Approve HMAC + API-key machine auth model |
| `OQ-WH15-05` | Secret storage & encryption | **A:** AES-256-GCM envelope encryption<br>**B:** Cloud KMS only | Option B requires external KMS setup in all envs | **Option A** | Approve AES-256-GCM encrypted secret storage |
| `OQ-WH15-06` | Business-service routing | **A:** Route through `WH-04`/`WH-08`/`WH-11` services<br>**B:** Direct SQL inserts | Option B bypasses module invariants & audit | **Option A** | Confirm authoritative service routing |
| `OQ-WH15-07` | Retry limits & DLQ replay | **A:** Max 5 attempts + exp backoff/jitter → DLQ + manual replay<br>**B:** Max 3 attempts or unlimited | Unlimited risks retry storms; Option A balances recovery | **Option A** | Approve retry count, backoff, and DLQ replay policy |
| `OQ-WH15-08` | Carrier integration scope | **A:** Dispatch webhook + tracking callback only<br>**B:** Live carrier rate/label APIs | Option B requires carrier contracts & ZPL hardware | **Option A** | Confirm tracking callback only vs. live carrier APIs |
| `OQ-WH15-09` | RBAC permissions | **A:** `warehouse_admin` manage/replay; `owner`/`manager` read<br>**B:** New `integration_admin` role | Option B alters canonical 9-role `RBAC_MATRIX.md` | **Option A** | Approve canonical role reuse (`WH15_MANAGE_ROLES` / `WH15_READ_ROLES`) |
| `OQ-WH15-10` | Payload retention & redaction | **A:** 90-day payload retention + header/secret redaction<br>**B:** Indefinite retention | Option B risks DB bloat and PII/secret exposure | **Option A** | Approve payload retention & redaction policy |

---

## 16. Dependencies, Risks & Open Questions

- **Dependencies:** `WH-01`, `WH-02`, `WH-04`, `WH-08`, `WH-11`, `WH-06`/`WH-13` (outbound events), `audit_logs`, `roles.ts`.
- **Key Risks:** SSRF on outbound URLs, secret leakage, out-of-order webhooks, and cross-warehouse connector misconfiguration.
- **Open Questions:** `OQ-WH15-01` through `OQ-WH15-10` (awaiting `WH15-B02` lock).

---

## 17. Proposed Next Checkpoint

- **`WH15-B02` — Product-Owner Decision Lock** (to review and explicitly lock `OQ-WH15-01` through `OQ-WH15-10`).

---

## 18. Readiness Verdict

**`PROPOSAL COMPLETE — READY FOR WH15-B02 PRODUCT OWNER DECISION LOCK`**
