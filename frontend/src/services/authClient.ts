import {
  AuthSessionDataSchema,
  type AuthSessionData,
  type LoginRequest,
} from '@ops/contracts';
import { apiFetch, setCsrfToken } from './apiClient.js';

export async function loginWithCredentials(input: LoginRequest): Promise<AuthSessionData> {
  const raw = await apiFetch<unknown>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const parsed = AuthSessionDataSchema.parse(raw);
  setCsrfToken(parsed.csrfToken);
  return parsed;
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
