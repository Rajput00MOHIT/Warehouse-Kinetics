-- Step F01 Security Hardening: TOTP MFA columns on users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mfa_totp_secret TEXT;
