import { getCsrfToken } from './apiClient.js';

export interface StoredFileRecord {
  id: string;
  originalFilename: string;
  sanitizedFilename: string;
  mimeType: string;
  sizeBytes: number;
  entityType: string;
  entityId: string | null;
  url: string;
  createdAt: string;
}

const API_BASE = (import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL ?? 'http://localhost:4000';

export async function uploadBinaryFile(params: {
  file: File;
  entityType: 'product_media' | 'damage_evidence' | 'rma_evidence' | 'client_document' | 'receiving_photo' | 'operational_attachment';
  entityId?: string;
  clientId?: string;
  warehouseId?: string;
}): Promise<StoredFileRecord> {
  const form = new FormData();
  form.append('entityType', params.entityType);
  if (params.entityId) form.append('entityId', params.entityId);
  if (params.clientId) form.append('clientId', params.clientId);
  if (params.warehouseId) form.append('warehouseId', params.warehouseId);
  form.append('file', params.file);

  const csrf = getCsrfToken();
  const headers: Record<string, string> = {};
  if (csrf) {
    headers['x-csrf-token'] = csrf;
  }

  const res = await fetch(`${API_BASE}/api/v1/files/upload`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: form,
  });
  const json = (await res.json()) as { success: boolean; data?: StoredFileRecord; error?: { message?: string } };
  if (!res.ok || !json.success || !json.data) {
    throw new Error(json.error?.message ?? `Upload failed (${res.status})`);
  }
  return json.data;
}

export function resolveFileContentUrl(url: string): string {
  if (url.startsWith('/api/')) {
    return `${API_BASE}${url}`;
  }
  return url;
}
