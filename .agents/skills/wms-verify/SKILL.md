---
name: wms-verify
description: Run the standard ECC-style multi-package verification gate for Warehouse Kinetics after code changes.
---

# WMS Verification Gate

Run only the checks relevant to modified packages (or all for cross-cutting changes):

1. If `packages/contracts` changed:
   `npm run build -w @ops/contracts`
2. If `packages/ui` changed:
   `npm run build -w @ops/ui`
3. If `backend` changed:
   `npm run typecheck -w @ops/api && NODE_ENV=test npx -w @ops/api vitest run`
4. If `frontend` changed:
   `npm run typecheck -w @ops/web && npm run build -w @ops/web`
5. If `scan-web` changed:
   `npm run typecheck -w @ops/scan-web && npm run build -w @ops/scan-web`

Report exact pass/fail counts and exit codes. Never claim a build or test passed unless run after the final edit.
