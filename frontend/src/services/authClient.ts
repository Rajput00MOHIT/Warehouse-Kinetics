import {
  AuthSessionDataSchema,
  type AuthSessionData,
  type LoginRequest,
} from '@ops/contracts';
import { apiFetch, setCsrfToken } from './apiClient.js';

export async function loginWithCredentials(
  input: LoginRequest & { totpCode?: string | undefined },
): Promise<AuthSessionData> {
  const raw = await apiFetch<unknown>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const parsed = AuthSessionDataSchema.parse(raw);
  setCsrfToken(parsed.csrfToken);
  return parsed;
}

export function enrollMfa(): Promise<{ secret: string; otpauthUri: string }> {
  return apiFetch('/api/v1/auth/mfa/enroll', { method: 'POST' });
}

export function verifyMfaEnrollment(totpCode: string): Promise<{ mfaEnabled: boolean }> {
  return apiFetch('/api/v1/auth/mfa/verify-enroll', {
    method: 'POST',
    body: JSON.stringify({ totpCode }),
  });
}

export function disableMfa(totpCode: string): Promise<{ mfaEnabled: boolean }> {
  return apiFetch('/api/v1/auth/mfa/disable', {
    method: 'POST',
    body: JSON.stringify({ totpCode }),
  });
}

export async function fetchCurrentSession(): Promise<AuthSessionData> {
  const raw = await apiFetch<unknown>('/api/v1/auth/me');
  const parsed = AuthSessionDataSchema.parse(raw);
  setCsrfToken(parsed.csrfToken);
  return parsed;
}

export async function logoutSession(): Promise<void> {
  try {
    await apiFetch<{ loggedOut: boolean }>('/api/v1/auth/logout', {
      method: 'POST',
    });
  } finally {
    setCsrfToken(null);
  }
}
