# WMS Persistent Binary File Storage Report (`GAP-05`)

- **Root Cause:** `product_media`, `damage_evidence`, and `rma_evidence` stored URL strings with no binary upload endpoint or persistent storage adapter.
- **Migration:** `backend/src/db/migrations/0045_file_storage_and_notifications.sql` (`stored_files`).
- **Backend:** `backend/src/modules/files/storage.adapter.ts` (`StorageAdapter`, `LocalDiskStorageAdapter` with path-traversal protection), `files.service.ts` (magic-byte signature verification for PNG/JPEG/GIF/WEBP/PDF/CSV/TXT, 10 MB limit, SHA-256 checksum, client/warehouse scope isolation), `files.routes.ts` (`POST /api/v1/files/upload`, `GET /api/v1/files`, `GET /api/v1/files/:fileId/content`, `DELETE /api/v1/files/:fileId`).
- **Frontend:** `frontend/src/services/filesClient.ts` and reusable `frontend/src/components/FileUploadField.tsx`.
- **Verification:** `backend/test/gap-remediation.postgres.test.ts` (`GAP-05` multipart PNG upload & byte-exact authenticated retrieval passed).
