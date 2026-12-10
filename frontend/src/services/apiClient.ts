import {
  HealthCheckResponseSchema,
  type ApiErrorEnvelope,
  type HealthCheckResponse,
} from '@ops/contracts';

const API_BASE_URL =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ??
  '';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

let inMemoryCsrfToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedCallback = handler;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
  code?: string;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];

  constructor(
    message: string,
    status: number,
    code = 'INTERNAL_ERROR',
    details?: ApiErrorDetail[],
  ) {
    const formattedDetails = details?.length
      ? details.map((d) => (d.field ? `${d.field}: ${d.message}` : d.message)).join('; ')
      : '';
    const fullMessage =
      formattedDetails && !message.includes(formattedDetails)
        ? `${message} (${formattedDetails})`
        : message;
    super(fullMessage);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

export async function apiFetch<TData>(path: string, init?: RequestInit): Promise<TData> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(init?.headers as Record<string, string> | undefined),
  };

  if (
    MUTATING_METHODS.has(method) &&
    !path.startsWith('/api/v1/auth/login') &&
    inMemoryCsrfToken
  ) {
    headers['x-csrf-token'] = inMemoryCsrfToken;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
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

  if (response.status === 401 && !path.startsWith('/api/v1/auth/login') && !path.startsWith('/api/v1/auth/me')) {
    onUnauthorizedCallback?.();
  }

  if (!response.ok || !body || !body.success) {
    const err = body && !body.success ? body.error : null;
    const rawDetails = (err as { details?: ApiErrorDetail[] } | null)?.details;
    throw new ApiClientError(
      err?.message ?? `Request failed (${response.status})`,
      response.status,
      err?.code ?? 'INTERNAL_ERROR',
      rawDetails,
    );
  }

  if (
    typeof window !== 'undefined' &&
    ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) &&
    !path.startsWith('/api/v1/auth/') &&
    !path.startsWith('/api/v1/guidance/')
  ) {
    window.dispatchEvent(new CustomEvent('wk:guidance-refresh'));
  }

  return body.data;
}

export async function fetchApiHealth(): Promise<HealthCheckResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/health`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!response.ok) {
    throw new ApiClientError(`Health check failed (${response.status})`, response.status);
  }
  const raw = (await response.json()) as unknown;
  return HealthCheckResponseSchema.parse(raw);
}
