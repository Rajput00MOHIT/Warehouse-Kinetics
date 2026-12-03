# WMS QA Seed & Carrier Configuration Report (`GAP-15`, `GAP-16`)

- **`GAP-15` (QA Seed Fallback SQL & Async Hash Bug):**
  - Fixed `backend/src/db/seed-qa.ts`: added missing `await` on `hashPassword('Admin@12345')`, fixed `user_roles (id, user_id, role_name)` to canonical `(user_id, role)` with `ON CONFLICT (user_id, role) DO NOTHING`, and exported `seedQaDatabase(pool)`.
  - Verified idempotently in `backend/test/gap-remediation.postgres.test.ts` (`GAP-15` passed).
- **`GAP-16` (Live External Carrier Configuration):**
  - Audited `backend/src/modules/carrier/shiprocket.adapter.ts` and added an explicit error guard when `environment === 'production'` without `apiTokenOrKey` so sandbox fixtures can never be reported as live success.
  - Verified in `backend/test/gap-remediation.postgres.test.ts` (`GAP-16` passed). Live Shiprocket API calls remain externally blocked without vendor credentials.
