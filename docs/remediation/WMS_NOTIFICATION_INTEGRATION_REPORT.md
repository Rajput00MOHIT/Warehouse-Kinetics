# WMS Notification Delivery Infrastructure Report (`GAP-06`)

- **Root Cause:** Notifications only wrote to `client_notifications`; no durable outbox, templates, preferences, or SMTP/Twilio/FCM adapters existed.
- **Migration:** `backend/src/db/migrations/0045_file_storage_and_notifications.sql` (`notification_templates`, `notification_preferences`, `notification_outbox`, `notification_delivery_attempts`).
- **Backend:** `backend/src/modules/notifications/notifications.service.ts` & `notifications.routes.ts` (`/api/v1/notifications/outbox`, `/outbox/:outboxId/retry`, `/preferences`).
- **External Limitation:** `in_app` delivery succeeds in PostgreSQL; `email` (`EMAIL_RELAY_URL`), `sms` (`TWILIO_*`), and `push` (`FCM_SERVER_KEY`) are marked `skipped_unconfigured` when provider credentials are absent.
- **Verification:** `backend/test/gap-remediation.postgres.test.ts` (`GAP-06` passed).
