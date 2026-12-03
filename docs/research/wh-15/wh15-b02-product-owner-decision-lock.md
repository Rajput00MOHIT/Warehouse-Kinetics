# WH15-B02 — Product Owner Decision Lock

**Module:** WH-15 — External Integrations & Automation  
**Checkpoint:** `WH15-B02` — Product Owner Decision Lock  
**Decision Authority:** Product Owner (User)  
**Approval Date:** `2026-11-27`  
**Decision Summary:** `10 LOCKED — PRODUCT OWNER APPROVED`, `0 DEFERRED`, `0 PENDING`  
**Final Readiness Verdict:** `WH15-B02 COMPLETE — PRODUCT OWNER DECISIONS LOCKED` (Ready for `WH15-C01`)

---

## 1. Checkpoint Metadata & Preflight Evidence

- **Canonical Roadmap:** `docs/roadmap/phase-status-and-roadmap.md` (`WH12-G01`, `WH13-G01`, `WH14-G01` formally closed; `WH15-A01` and `WH15-B01` complete).
- **Exact Source Files Inspected:**
  - `docs/roadmap/phase-status-and-roadmap.md`
  - `docs/research/wh-15/wh15-a01-domain-research-and-existing-state-audit.md`
  - `docs/research/wh-15/wh15-b01-workflows-and-business-rules-proposal.md`
  - `docs/governance/RBAC_MATRIX.md`
  - `packages/contracts/src/common/roles.ts`
- **Explicit Approval Evidence:** Product Owner message in current conversation (`2026-11-27`): *"I approve Option A for OQ-WH15-01 through OQ-WH15-10, subject to the clarifications listed."*
- **Product Owner Rationale:** `Rationale not supplied` (explicit Option A approval recorded directly from the decision review package).

---

## 2. Locked Decision Matrix (`OQ-WH15-01` through `OQ-WH15-10`)

| OQ ID | Exact Question | Canonical Options | Selected Option & Clarifications | Status | Traceability (A01/B01) |
| --- | --- | --- | --- | --- | --- |
| `OQ-WH15-01` | Core `WH-15` Scope Boundary: External Integrations only vs. Gate/Yard, Labour/Shift, Equipment, Media? | **A:** External Integrations & Automation only (defer Gate/Yard, Labour/Shift, Equipment, Media).<br>**B:** Include lightweight Gate/Yard or Media. | **Option A** — External Integrations & Automation only in `WH-15` v1. | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §6, `B01` §8, §13, §15 |
| `OQ-WH15-02` | v1 Integration Foundation: Generic Webhook/Outbox/DLQ platform vs. live vendor adapters? | **A:** Generic Webhook/Outbox/DLQ platform + REST ingestion/callback contracts.<br>**B:** Live vendor-specific adapters (e.g., Shopify/FedEx). | **Option A** — Generic Webhook/Outbox/DLQ + REST intake/callback contracts. | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §6, `B01` §4, §13, §15 |
| `OQ-WH15-03` | Worker & Queue Architecture: PostgreSQL outbox vs. Redis/BullMQ? | **A:** PostgreSQL-backed outbox + worker (`FOR UPDATE SKIP LOCKED`).<br>**B:** Redis/BullMQ external broker. | **Option A** — PostgreSQL outbox + `SKIP LOCKED` worker in `@ops/api`. | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §10, `B01` §7, §14, §15 |
| `OQ-WH15-04` | Machine-to-Machine Authentication: HMAC + API key vs. user cookies/JWTs? | **A:** Per-connector HMAC-SHA256 (`X-WMS-Connector-Id`, `X-WMS-Signature`, `X-WMS-Timestamp` ±5 min) + API key token.<br>**B:** Reuse user cookies/JWTs. | **Option A** — Machine-only HMAC-SHA256 + API key token with replay window. | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §10, `B01` §10, §15 |
| `OQ-WH15-05` | Integration Secret Storage & Encryption: AES-256-GCM vs. Cloud KMS only? | **A:** AES-256-GCM envelope encryption using `INTEGRATION_SECRET_KEY` (masked in API/UI/logs; rotatable).<br>**B:** External KMS/Secret Manager only. | **Option A** — AES-256-GCM with `INTEGRATION_SECRET_KEY`, masked & rotatable. | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §9–10, `B01` §5, §9, §15 |
| `OQ-WH15-06` | Authoritative Business-Service Routing: Invoke `WH-04`/`WH-08`/`WH-11` services vs. direct SQL? | **A:** Invoke existing `WH-04`/`WH-08`/`WH-11` service/repository boundaries.<br>**B:** Direct SQL writes from `WH-15`. | **Option A** — Authoritative module service routing only; zero direct cross-module table writes. | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §7, `B01` §4, §9, §15 |
| `OQ-WH15-07` | Retry, Dead-Letter & Replay Policy: Bounded retries + DLQ + manual replay? | **A:** Bounded exponential backoff + jitter (max `5` attempts: `30s → 2m → 10m → 30m → 2h`) → `dead_letter` + `warehouse_admin` manual replay.<br>**B:** Max 3 attempts or unlimited/drop. | **Option A** — Max `5` attempts (`30s → 2m → 10m → 30m → 2h`) + `dead_letter` + audited manual replay preserving `idempotency_key`. | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §10, `B01` §8, §12, §15 |
| `OQ-WH15-08` | Carrier Integration Scope (`WH-11`): Tracking callback/webhook only vs. live carrier rate/label APIs? | **A:** Dispatch webhook events + tracking callback hook only.<br>**B:** Live carrier rate/label APIs in v1. | **Option A** — Dispatch webhook + tracking callback hook only in v1. | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §5, `B01` §4, §13, §15 |
| `OQ-WH15-09` | Canonical Role Reuse & Permissions: Reuse 9 canonical roles vs. new role? | **A:** `WH15_MANAGE_ROLES = ['warehouse_admin']`, `WH15_READ_ROLES = ['warehouse_admin', 'warehouse_owner', 'warehouse_manager']`.<br>**B:** New `integration_admin` role. | **Option A** — Canonical 9-role reuse (`WH15_MANAGE_ROLES` / `WH15_READ_ROLES`). | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §7, `B01` §10, §15 |
| `OQ-WH15-10` | Payload Retention & Redaction: Bounded purgeable log vs. indefinite retention? | **A:** `90`-day purgeable payload log + header/secret redaction.<br>**B:** Indefinite raw payload retention. | **Option A** — `90`-day retention policy + sensitive header/secret redaction. | `LOCKED — PRODUCT OWNER APPROVED` | `A01` §10, `B01` §9, §15 |

---

## 3. Consequences, Implementation Guardrails & Unresolved Sub-Decisions

1. **Implementation Guardrails for `WH15-C01`:**
   - Design `0019_wh15_integrations_automation.sql` (next after `0018_wh14_reporting_indexes.sql`) owning only `WH-15` tables (connectors, encrypted credentials, inbound events, outbound outbox, delivery attempts / DLQ) with zero alterations to `WH-01`–`WH-14` core schemas.
   - Enforce `(connector_id, external_event_id)` + `request_fingerprint` idempotency, SSRF URL validation (HTTPS + no private/loopback IPs in production), AES-256-GCM secret encryption (`INTEGRATION_SECRET_KEY`), and `audit_logs` on config/secret/replay actions.
   - Keep `roles.ts` canonical 9 roles unchanged; define `WH15_MANAGE_ROLES` and `WH15_READ_ROLES` in `WH-15` contracts.
2. **Deferred Decisions & Revisit Conditions:** None (`0` deferred; Gate/Yard, Labour/Shift, Equipment, Product Media, Redis/BullMQ, and live vendor adapters are explicitly out of `WH-15` v1 scope and require separate future module authorization).

---

## 4. Final Readiness Verdict

**`WH15-B02 COMPLETE — PRODUCT OWNER DECISIONS LOCKED`**  
*(Next checkpoint: `WH15-C01 — Schema & Migration Design`, awaiting explicit Product Owner authorization.)*
