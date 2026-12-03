# API Conventions (`@ops/api` & `@ops/contracts`)

## 1. Versioning & Base Path
- All REST endpoints are prefixed with `/api/v1/`.
- Breaking changes require a new version prefix (`/api/v2/`).

## 2. Request & Response Envelopes
All JSON contracts are defined in `packages/contracts/` using Zod.

### Success Envelope
```json
{
  "success": true,
  "data": {},
  "meta": {
    "requestId": "req-1",
    "timestamp": "2026-11-25T05:30:00.000Z"
  }
}
```

### Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [
      { "field": "page", "message": "Expected number, received string", "code": "invalid_type" }
    ],
    "requestId": "req-1",
    "timestamp": "2026-11-25T05:30:00.000Z"
  }
}
```

## 3. Request Tracing
- Every response includes the `x-request-id` header matching `meta.requestId` / `error.requestId`.

## 4. Standard Error Codes
- `VALIDATION_ERROR` (HTTP 400)
- `AUTHENTICATION_REQUIRED` (HTTP 401)
- `PERMISSION_DENIED` (HTTP 403)
- `NOT_FOUND` (HTTP 404)
- `CONFLICT` (HTTP 409)
- `RATE_LIMITED` (HTTP 429)
- `INTERNAL_ERROR` (HTTP 500)
- `SERVICE_UNAVAILABLE` (HTTP 503)

## 5. Phase 0 Endpoints
- `GET /api/v1/health` — Returns service metadata, uptime, and database configuration status (`not_configured` in Phase 0).
