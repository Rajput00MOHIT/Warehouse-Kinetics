# WMS Physical Thermal Printer Integration Report (`GAP-04`)

- **Root Cause:** `label` module generated SVG/ZPL/HTML and logged `label_print_logs`, but had no printer registry, print job state machine, or TCP/9100 transport.
- **Migration:** `backend/src/db/migrations/0046_printers_and_print_jobs.sql` (`label_printers`, `label_print_jobs`).
- **Backend:** `backend/src/modules/label/printer.adapter.ts` (`dispatchTcp9100Job`, SSRF host guard), `printer.service.ts` (`queued -> submitted -> completed | failed`, retry support), `label.routes.ts` (`/api/v1/labels/printers`, `/api/v1/labels/jobs`, `/api/v1/labels/jobs/:jobId/retry`).
- **Hardware Limitation:** Verified against a live local TCP/9100 test socket in `gap-remediation.postgres.test.ts`; physical Zebra/CUPS hardware verification remains pending when attached to deployment network.
