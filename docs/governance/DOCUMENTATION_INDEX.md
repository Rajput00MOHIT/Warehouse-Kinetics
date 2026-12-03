# Project Documentation Index

Use this index to locate the single authoritative document for each subject. Do not duplicate technical specifications across files.

## 1. Governance & Execution (Read First)
| Document | Authority / Purpose | When to Read |
|---|---|---|
| [ANTIGRAVITY_MASTER_EXECUTION.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/ANTIGRAVITY_MASTER_EXECUTION.md) | Precedence hierarchy, engineering/security/DB/UI rules, 10-step checkpoint protocol, completion-report format | Every checkpoint task |
| [DOCUMENTATION_INDEX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/DOCUMENTATION_INDEX.md) | Authoritative map of all project documentation | Every checkpoint task |
| [CHECKPOINT_PROMPT_TEMPLATE.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/CHECKPOINT_PROMPT_TEMPLATE.md) | Concise reusable prompt template + WH-07 Phase A example | When authoring new checkpoint prompts |
| [MARKDOWN_INSTRUCTION_AUDIT.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/MARKDOWN_INSTRUCTION_AUDIT.md) | Audit of duplications, stale docs, and easy-to-overlook constraints | Governance reviews |

## 2. Active Roadmap & Module Decisions
| Document | Status | Contents |
|---|---|---|
| [phase-status-and-roadmap.md](file:///Users/webkorps/Desktop/new%20product/docs/roadmap/phase-status-and-roadmap.md) | **Active** | Current module/checkpoint status (Module 00, WH-01–WH-07 Closed) & next authorized checkpoint |
| [RBAC_MATRIX.md](file:///Users/webkorps/Desktop/new%20product/docs/governance/RBAC_MATRIX.md) | **Active** | Canonical 9-role navigation, API permission, and warehouse-scope matrix |
| [wh-08-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/wh-08-domain-research.md) & [wh-08-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-08/wh-08-schema-and-migration-plan.md) | **In Progress (`M08-C01`)** | WH-08 approved `OQ-WH08-01`–`08` and `0012` schema design |
| [wh-07-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-07/wh-07-domain-research.md) & [wh-07-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-07/wh-07-schema-and-migration-plan.md) | **Closed (Approved)** | WH-07 research, workflows, `OQ-WH07-01`–`08`, consolidated schema (`0011`) |
| [wh-06-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-06/wh-06-domain-research.md) | **Closed (Approved)** | WH-06 research, workflows, `OQ-WH06-01`–`07`, consolidated schema (`0010`) |
| [wh-05-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-05/wh-05-domain-research.md) | **Closed (Approved)** | WH-05 research, workflows, `OQ-WH05-01`–`07`, consolidated schema (`0009`) |
| [wh-04-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-04/wh-04-domain-research.md) & [wh-04-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-04/wh-04-schema-and-migration-plan.md) | **Closed (Approved)** | WH-04 inbound/receiving rules & schema (`0007`–`0008`) |
| [wh-03-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-03/wh-03-domain-research.md) & [wh-03-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-03/wh-03-schema-and-migration-plan.md) | **Closed (Approved)** | WH-03 product/UOM/tracking rules & schema (`0006`) |
| [wh-02-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-02/wh-02-domain-research.md) & [wh-02-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-02/wh-02-schema-and-migration-plan.md) | **Closed (Approved)** | WH-02 client/contract rules & schema (`0003`–`0004`) |
| [wh-01-domain-research.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-01/wh-01-domain-research.md) & [wh-01-schema-and-migration-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/research/wh-01/wh-01-schema-and-migration-plan.md) | **Closed (Approved)** | WH-01 warehouse/location/audit rules & schema (`0001`–`0002`) |

## 3. Technical Reference Documents
| Subject | Authoritative Document |
|---|---|
| API Versioning, Envelopes, Error Codes | [api-conventions.md](file:///Users/webkorps/Desktop/new%20product/docs/architecture/api-conventions.md) |
| Identity, Users, Roles, Sessions, CSRF | [identity-and-access-schema-plan.md](file:///Users/webkorps/Desktop/new%20product/docs/architecture/identity-and-access-schema-plan.md) |
| UX & Operational UI Standards | [ux-master-instructions.md](file:///Users/webkorps/Desktop/new%20product/docs/design/ux-master-instructions.md) |
| `@ops/ui` Component APIs & Tokens | [component-inventory.md](file:///Users/webkorps/Desktop/new%20product/docs/design/component-inventory.md) & [design-system.md](file:///Users/webkorps/Desktop/new%20product/docs/design/design-system.md) |
| Local PostgreSQL, Migrations & Seed Users | [development-setup.md](file:///Users/webkorps/Desktop/new%20product/docs/setup/development-setup.md) |
| Phase 0 ADRs & Workspace Overview | [0001-architecture-decisions.md](file:///Users/webkorps/Desktop/new%20product/docs/adr/0001-architecture-decisions.md) & [overview.md](file:///Users/webkorps/Desktop/new%20product/docs/architecture/overview.md) |

## 4. Historical Discovery Evidence (Do Not Treat as Active Module Numbering)
- [warehouse-operations-deep-dive-workbook.md](file:///Users/webkorps/Desktop/new%20product/docs/research/warehouse-operations-deep-dive-workbook.md) — Early domain discovery workbook (uses legacy `WH-06..WH-20` numbering superseded by `WH-01..WH-12` in `phase-status-and-roadmap.md`).
- [mobbin-research-log.md](file:///Users/webkorps/Desktop/new%20product/docs/design/mobbin-research-log.md) — Phase 0 UI benchmarking log (skipped by decision).
