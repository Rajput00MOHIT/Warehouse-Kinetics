# WH15-A01 — Domain Research & Existing-State Audit

**Module:** WH-15 — External Integrations & Automation  
**Checkpoint:** `WH15-A01` — Domain Research & Existing-State Audit  
**Execution Type:** Read-only research and existing-state audit (zero implementation)  
**Status:** Complete  
**Readiness Verdict:** `RESEARCH COMPLETE — READY FOR WH15-B01`

---

## 1. Checkpoint & Authorization

- **Authorized Checkpoint:** `WH15-A01 — Domain Research & Existing-State Audit` (explicitly authorized by the Product Owner after formal closure of `WH-14` at `WH14-G01`).
- **Prior Superseded Note:** The earlier `WH12-D01` prompt was superseded because `WH-12` (`0016_wh12_returns_rma.sql`) is already implemented and formally closed at `WH12-G01`. `WH-01`–`WH-14` remain completely untouched.

---

## 2. Canonical Roadmap Evidence

- `docs/roadmap/phase-status-and-roadmap.md` confirms:
  - `WH-14` is formally closed at `WH14-G01` (`FORMALLY CLOSED — ACCEPTED WITH DOCUMENTED LIMITATIONS`, `2026-11-27`).
  - `WH-12` is formally closed at `WH12-G01` (`CLOSED WITH DOCUMENTED LIMITATIONS`, `2026-11-27`).
  - `WH-13` is formally closed at `WH13-G01` (`CLOSED WITH DOCUMENTED LIMITATIONS`, `2026-11-27`).
  - `WH-15` is the exact next authorized module/checkpoint, with zero `WH-15` checkpoints previously started or completed.

---

## 3. Repository Preflight Files Inspected

- `docs/roadmap/phase-status-and-roadmap.md`
- `docs/research/wms-rd-01-operational-research-discovery.md` (lines 53, 64, 173–207)
- `docs/research/warehouse-operations-deep-dive-workbook.md` (references to `WH-05` Gate/Yard, `WH-15`, `WH-21` Labour, `WH-22` Equipment)
- `docs/governance/RBAC_MATRIX.md`
- `packages/contracts/src/common/roles.ts`
- `backend/src/modules/` (`auth`, `health`, `wh01`–`wh14`)
- `frontend/src/features/` (`auth`, `billing`, `clients`, `design-system`, `dispatch`, `foundation`, `inbound`, `inventory`, `movements`, `orders`, `packing`, `picking`, `products`, `putaway`, `reports`, `returns`, `system`, `warehouses`)
- `backend/src/db/migrations/0001`–`0018` (specifically `0007`, `0012`, `0015` for external/carrier/tracking fields, and `0001`–`0005` for `audit_logs` & `auth`)

---

## 4. Existing-State Capability Inventory

| Capability Area | Current Repository Evidence | Classification |
| --- | --- | --- |
| `WH-15` Module / UI / Endpoints | Zero `wh15` backend module, zero `wh15` contracts, zero frontend integration UI | **Missing core capability** |
| Webhook Ingestion & Outbound Event Delivery | Zero `webhook`, `outbox`, `dead_letter`, `cron`, or `scheduler` code in `backend/src/` or `packages/contracts/src/` | **Missing core capability** |
| ERP / Marketplace Order Sync | `WH-08` `outbound_orders` supports manual/API intake with `idempotency_key`; no automated connector/sync | **Missing core capability** |
| Carrier APIs (Labels, Tracking, POD) | `WH-04` (`inbound_orders`/`receipts`) and `WH-11` (`dispatch_loads`/`shipments`) store free-text `carrier_name`, `tracking_reference`, `tracking_number` only | **Partially implemented** |
| Inbound ASN / EDI Exchange | `WH-03` (`wh03.csv.ts`) has manual CSV product import; `WH-04` has manual inbound order intake; no EDI/ASN parser | **Missing core capability** |
| Reusable Security, Audit & Idempotency | Append-only `audit_logs` (`0001`/`0002`), `(warehouse_id, idempotency_key) + request_fingerprint` (`WH-04`–`WH-13`), 9-role RBAC (`roles.ts`) | **Existing and verified** |
| Gate & Yard Operations | Mentioned in `warehouse-operations-deep-dive-workbook.md` (`WH-05` row) and `WMS-RD-01`; zero tables/APIs/UI | **Requires Product Owner decision** *(separate domain candidate)* |
| Labour & Shift Management | Mentioned in `WMS-RD-01` (`WH-21 workbook`); zero tables/APIs/UI | **Out of scope / defer** *(separate HR/workforce domain)* |
| Equipment & Product Media | Mentioned in `WMS-RD-01` (`WH-22 workbook`, `WH-03` media); zero object storage or equipment lifecycle | **Out of scope / defer** *(platform/separate domain)* |

---

## 5. Operational & Domain Research

1. **External Integrations & Automation (Core `WH-15` Domain):**
   - **ERP / Marketplace Order Sync:** Multi-client 3PLs receive orders from Shopify, Amazon, WooCommerce, SAP, NetSuite, or custom ERPs and push back inventory snapshots, fulfillment confirmations, and return statuses.
   - **Carrier & Shipping Integrations:** Real-world 3PL dispatch (`WH-11`) requires rate shopping, shipping label generation (ZPL/PDF), tracking-number assignment, and delivery/POD webhook updates rather than manual `tracking_number` entry.
   - **Inbound ASN / EDI (`DESADV` / `856`):** Automated pre-advice creation into `WH-04` `inbound_orders` reduces dock bottlenecks and enables blind-vs-expected reconciliation.
   - **Reliability & Recovery Patterns:** External integrations require transactional outbox or durable job queues, HMAC signature verification for inbound webhooks, idempotency keys to absorb duplicate deliveries, exponential backoff retries, and dead-letter queues (DLQ) with manual replay.
   - **Credentials & Secrets:** Connector API keys/OAuth tokens/webhook secrets must be encrypted at rest, masked in UI/logs, and rotatable per client/warehouse without leaking across tenants.
2. **Adjacent Scope Candidates:**
   - **Gate & Yard Operations:** Vehicle check-in/out, dock-door scheduling, trailer/container seal tracking, and yard dwell time. Operationally distinct from external API/webhook plumbing; belongs in a dedicated physical yard module unless PO explicitly folds a lightweight dock-appointment hook into `WH-15`.
   - **Labour & Shift Management:** Shift rosters, clock-in/out, and labour-hours productivity denominators. Carries HR/PII privacy and retention obligations; should not be bundled into `WH-15`.
   - **Product Media & Equipment:** Object storage (S3/GCS) for SKU photos/damage evidence and forklift/scanner asset maintenance are cross-cutting platform or dedicated asset modules, not external-integration plumbing.

---

## 6. WH-15 Scope Candidates

- **Core `WH-15` Candidates (Recommended for `WH-15` v1 Evaluation):**
  1. Integration Connector Registry & Encrypted Credential Metadata (per `warehouse_id` / `client_id`)
  2. Inbound Webhook / Event Ingestion Gateway (HMAC verification, idempotency, schema validation, routing to `WH-04`/`WH-08` via authoritative services)
  3. Outbound Event Outbox & Webhook Dispatcher (emitting `order.dispatched`, `receipt.completed`, `inventory.adjusted`, `return.dispositioned`, `billing.finalized` events)
  4. Retry, Dead-Letter Queue (DLQ), and Manual Replay Console (`warehouse_admin` / `warehouse_manager`)
  5. Optional v1 Adapter Scope: Generic REST/Webhook + 1 reference carrier/order adapter vs. pluggable connector framework only
- **Adjacent Candidates (Recommended to Defer / Separate):**
  - Gate & Yard Management → Separate module
  - Labour & Shift Management → Separate module
  - Equipment Lifecycle & Maintenance → Separate module
  - Product Media / Object Storage → Cross-cutting platform capability (`WH-03` / Damage)

---

## 7. Module-Boundary & Ownership Analysis

- **`WH-15` Owns:** Connector configurations, encrypted secret references, inbound/outbound delivery logs, outbox/retry queue, dead-letter records, and webhook subscriptions.
- **Closed Modules Retain Sole Ownership:**
  - `WH-15` **must never** directly `INSERT`/`UPDATE` `inventory_balances`, `inventory_ledger_entries` (`WH-06`), `billing_statements` (`WH-13`), `inbound_orders` (`WH-04`), `outbound_orders` (`WH-08`), or `shipments` (`WH-11`).
  - Inbound integration payloads must invoke the owning module's authoritative service/validation layer (preserving `client_id`, `warehouse_id`, UOM, and idempotency invariants).
  - Outbound events must read committed state without blocking transactional pick/pack/dispatch commits.
- **RBAC & Isolation:** Reuse canonical `roles.ts` (`warehouse_admin` for connector/credential management and DLQ replay; `warehouse_owner` / `warehouse_manager` read/monitor per PO decision), plus strict `warehouse_id` and `client_id` scoping on every connector and delivery log.

---

## 8. Commercial & Customer-Value Assessment

- **High Commercial Value:** Automated order sync (`WH-08`), shipment tracking/webhook callbacks (`WH-11`), and ASN ingestion (`WH-04`) eliminate manual CSV/UI data entry for 3PL clients and are typically table-stakes for mid-market 3PL onboarding.
- **Low Risk / High Leverage:** Building the durable webhook/outbox + DLQ backbone first enables any ERP, marketplace, or carrier adapter to plug in cleanly without rewriting core WMS workflows.

---

## 9. Risks & Dependencies

- **Dependencies:** `WH-01` (`warehouses`), `WH-02` (`clients`, `client_warehouse_allocations`), `WH-04` (`inbound_orders`), `WH-08` (`outbound_orders`), `WH-11` (`shipments`), `WH-06`/`WH-13` (for outbound event notifications), and `Auth/RBAC` (`roles.ts`, `audit_logs`).
- **Technical & Operational Risks:**
  - **Secret Leakage:** Plaintext API keys/webhook secrets in DB or logs.
  - **Duplicate / Out-of-Order Webhooks:** Double-creating `outbound_orders` or `inbound_orders` without strict `(connector_id, external_event_id)` idempotency.
  - **Blocking OLTP Transactions:** Synchronous external HTTP calls inside Fastify request transactions can hang warehouse floor operations; outbound delivery must be asynchronous/decoupled.
  - **SSRF / Untrusted Webhook URLs:** Outbound webhook targets must validate HTTPS and block private/loopback IP ranges in production.

---

## 10. Product Owner Decision Questions (`OQ-WH15-01` through `OQ-WH15-10`)

> **Status:** All 10 questions are **UNRESOLVED / NOT LOCKED**. They will be detailed and proposed in `WH15-B01` and locked in `WH15-B02`.

| ID | Exact Decision | Viable Options | Trade-offs & Dependencies | Recommended Option | Blocks Design? |
| --- | --- | --- | --- | --- | --- |
| `OQ-WH15-01` | **Core `WH-15` Scope Boundary:** Should `WH-15` focus exclusively on External Integrations & Automation, or include Gate/Yard, Labour, Equipment, or Media? | **A:** External Integrations & Automation only (defer Gate/Yard, Labour, Equipment, Media).<br>**B:** Include lightweight Gate/Yard or Media in `WH-15`. | Option A keeps `WH-15` cohesive and avoids HR/hardware/storage bloat; Option B mixes unrelated domains. | **Option A** | **Yes** |
| `OQ-WH15-02` | **v1 Integration Pattern:** Should v1 deliver a generic Webhook + Outbox + DLQ platform (with REST ingestion for `WH-04`/`WH-08` and outbound event webhooks), or also live third-party carrier/ERP adapters? | **A:** Generic Webhook/Outbox/DLQ platform + REST ingestion/callback contracts (mock/sandbox-testable).<br>**B:** Ship live vendor-specific adapters (e.g., Shopify + FedEx) in v1. | Option A requires zero vendor API keys/accounts to verify; Option B blocks acceptance on external vendor sandboxes. | **Option A** | **Yes** |
| `OQ-WH15-03` | **Background Execution Model:** Should outbound delivery & retries use a PostgreSQL-backed outbox/worker loop in `@ops/api`, or external queue infrastructure (Redis/BullMQ/PubSub)? | **A:** PostgreSQL-backed outbox table + in-process/CLI worker with `FOR UPDATE SKIP LOCKED`.<br>**B:** Add Redis/BullMQ external broker. | Option A adds zero new infra dependencies and works with existing PostgreSQL; Option B requires Redis provisioning. | **Option A** | **Yes** |
| `OQ-WH15-04` | **Inbound Authentication Model:** How should external systems authenticate to `WH-15` inbound endpoints? | **A:** Per-connector HMAC-SHA256 webhook signature + API key token (separate from `ops_session` user cookies).<br>**B:** Reuse user session cookies / JWTs. | Option A isolates machine-to-machine auth from human sessions; Option B couples integrations to user accounts. | **Option A** | **Yes** |
| `OQ-WH15-05` | **Credential & Secret Storage:** How should integration secrets/tokens be stored? | **A:** AES-256-GCM envelope encryption using app-level `INTEGRATION_SECRET_KEY` (masked in all API/UI responses).<br>**B:** External KMS/Secret Manager integration only. | Option A works locally and in CI with zero cloud KMS dependency; Option B requires GCP/AWS KMS setup. | **Option A** | **Yes** |
| `OQ-WH15-06` | **Inbound Order/ASN Routing:** Should inbound webhooks write directly to `WH-04`/`WH-08` tables or invoke existing module services/contracts? | **A:** Invoke existing `WH-04`/`WH-08` service/repository boundaries inside transactions.<br>**B:** Direct SQL writes from `WH-15`. | Option A preserves all `WH-04`/`WH-08` invariants and audit trails; Option B risks data corruption. | **Option A** | **Yes** |
| `OQ-WH15-07` | **Retry & Dead-Letter Policy:** What retry and DLQ behavior should govern failed deliveries? | **A:** Bounded exponential backoff (e.g., max 5 attempts) → `dead_letter` status + manual replay endpoint.<br>**B:** Unlimited retries or drop on failure. | Option A prevents infinite retry storms while guaranteeing zero silent event loss. | **Option A** | **Yes** |
| `OQ-WH15-08` | **Carrier API Scope (`WH-11`):** Should `WH-15` v1 include live carrier label/rate APIs, or only webhook/tracking-callback hooks? | **A:** Tracking/dispatch webhook events + manual/sandbox carrier callback endpoint only.<br>**B:** Live carrier rate/label API integration in v1. | Option A avoids vendor credentials & ZPL hardware scope in v1. | **Option A** | **Yes** |
| `OQ-WH15-09` | **RBAC & Governance:** Which canonical roles may configure connectors, view delivery logs, and replay DLQ items? | **A:** Reuse canonical roles (`warehouse_admin` configure/rotate/replay; `warehouse_owner` & `warehouse_manager` read/monitor; no new `integration_operator` role).<br>**B:** Add a new canonical `integration_admin` role. | Option A preserves `RBAC_MATRIX.md` 9-role stability; Option B requires global RBAC expansion. | **Option A** | **Yes** |
| `OQ-WH15-10` | **Payload Retention & PII:** How long should raw inbound/outbound webhook payloads be retained? | **A:** Bounded retention metadata (e.g., 30/90-day purgeable payload log) + redact sensitive headers/secrets.<br>**B:** Indefinite raw payload retention. | Option A controls DB bloat and limits PII/secret exposure. | **Option A** | **No** |

---

## 11. Explicit Non-Goals (Recommended for `WH-15` v1)

- Gate & Yard management (`WH-05` workbook)
- Labour & Shift scheduling (`WH-21` workbook)
- Equipment asset lifecycle (`WH-22` workbook)
- Product image / media object storage (`WH-03` media)
- Live third-party ERP/marketplace/carrier vendor credentials or paid sandbox accounts
- Modifying closed `WH-01`–`WH-14` schemas or business rules

---

## 12. Research Limitations & Source References

- **Limitations:** No external vendor API sandboxes (Shopify, FedEx, SAP) exist in the repository; all capability findings are grounded in repository inspection (`backend/`, `frontend/`, `packages/contracts/`, `docs/research/`) and established 3PL integration architecture patterns.
- **Internal References:** `docs/roadmap/phase-status-and-roadmap.md`, `docs/research/wms-rd-01-operational-research-discovery.md`, `docs/research/warehouse-operations-deep-dive-workbook.md`, `docs/governance/RBAC_MATRIX.md`, `packages/contracts/src/common/roles.ts`, `backend/src/db/migrations/0001`–`0018`.

---

## 13. Readiness Verdict

**`RESEARCH COMPLETE — READY FOR WH15-B01`**
