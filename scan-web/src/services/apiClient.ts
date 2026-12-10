import { type ApiErrorEnvelope } from '@ops/contracts';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

const CSRF_STORAGE_KEY = 'ops_scan_csrf_token';
const BEARER_STORAGE_KEY = 'ops_scan_bearer_token';

function readStoredValue(key: string): string | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStoredValue(key: string, value: string | null): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (value) {
        sessionStorage.setItem(key, value);
      } else {
        sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

let inMemoryCsrfToken: string | null = readStoredValue(CSRF_STORAGE_KEY);
let inMemoryBearerToken: string | null = readStoredValue(BEARER_STORAGE_KEY);
let onUnauthorizedCallback: (() => void) | null = null;

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
  writeStoredValue(CSRF_STORAGE_KEY, token);
}

export function setBearerToken(token: string | null): void {
  inMemoryBearerToken = token;
  writeStoredValue(BEARER_STORAGE_KEY, token);
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedCallback = handler;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status: number, code = 'INTERNAL_ERROR') {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<TData>(path: string, init?: RequestInit): Promise<TData> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(inMemoryBearerToken && !path.startsWith('/api/v1/auth/login')
      ? { Authorization: `Bearer ${inMemoryBearerToken}` }
      : {}),
    ...(init?.headers as Record<string, string> | undefined),
  };

  if (
    MUTATING_METHODS.has(method) &&
    !path.startsWith('/api/v1/auth/login') &&
    !inMemoryBearerToken
  ) {
    if (!inMemoryCsrfToken) {
      try {
        const meRes = await fetch('/api/v1/auth/me', { credentials: 'include' });
        if (meRes.ok) {
          const meJson = (await meRes.json()) as {
            success?: boolean;
            data?: { csrfToken?: string };
          };
          if (meJson?.success && meJson.data?.csrfToken) {
            setCsrfToken(meJson.data.csrfToken);
          }
        }
      } catch {
        // Proceed and let the API return the appropriate auth error
      }
    }
    if (inMemoryCsrfToken) {
      headers['x-csrf-token'] = inMemoryCsrfToken;
    }
  }

  const response = await fetch(path, {
    ...init,
    method,
    credentials: 'include',
    headers,
  });

  let body: { success: true; data: TData } | ApiErrorEnvelope | null = null;
  try {
    body = (await response.json()) as { success: true; data: TData } | ApiErrorEnvelope;
  } catch {
    body = null;
  }

  if (
    response.status === 401 &&
    !path.startsWith('/api/v1/auth/login') &&
    !path.startsWith('/api/v1/auth/me')
  ) {
    setBearerToken(null);
    setCsrfToken(null);
    onUnauthorizedCallback?.();
  }

  if (!response.ok || !body || !body.success) {
    const err = body && !body.success ? body.error : null;
    throw new ApiClientError(
      err?.message ?? `Request failed (${response.status})`,
      response.status,
      err?.code ?? 'INTERNAL_ERROR',
    );
  }

  if (
    MUTATING_METHODS.has(method) &&
    typeof window !== 'undefined' &&
    !path.startsWith('/api/v1/auth/') &&
    !path.startsWith('/api/v1/guidance/')
  ) {
    window.dispatchEvent(new CustomEvent('wk:guidance-refresh'));
  }

  return body.data;
}
