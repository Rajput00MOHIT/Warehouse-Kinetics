import type {
  CreateLabelTemplateInput,
  GenerateLabelInput,
  GeneratedLabel,
  LabelPrintLog,
  LabelSummary,
  LabelTemplate,
  ListPrintLogsQuery,
  PaginationMeta,
  PrintLabelInput,
  ReprintReason,
  UpdateLabelTemplateInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function getLabelSummary(warehouseId?: string): Promise<LabelSummary> {
  const qs = warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : '';
  return apiFetch<LabelSummary>(`/api/v1/labels/summary${qs}`);
}

export async function listLabelTemplates(query?: {
  warehouseId?: string;
  entityType?: string;
  isActive?: boolean;
}): Promise<LabelTemplate[]> {
  const qs = new URLSearchParams();
  if (query?.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query?.entityType) qs.set('entityType', query.entityType);
  if (query?.isActive !== undefined) qs.set('isActive', String(query.isActive));
  const queryString = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<LabelTemplate[]>(`/api/v1/labels/templates${queryString}`);
}

export async function getLabelTemplate(id: string): Promise<LabelTemplate> {
  return apiFetch<LabelTemplate>(`/api/v1/labels/templates/${encodeURIComponent(id)}`);
}

export async function createLabelTemplate(
  input: CreateLabelTemplateInput,
): Promise<LabelTemplate> {
  return apiFetch<LabelTemplate>('/api/v1/labels/templates', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateLabelTemplate(
  id: string,
  input: UpdateLabelTemplateInput,
): Promise<LabelTemplate> {
  return apiFetch<LabelTemplate>(`/api/v1/labels/templates/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function previewLabel(input: GenerateLabelInput): Promise<GeneratedLabel> {
  return apiFetch<GeneratedLabel>('/api/v1/labels/preview', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function printLabel(
  input: PrintLabelInput,
): Promise<{ success: boolean; log: LabelPrintLog; generated: GeneratedLabel }> {
  return apiFetch<{ success: boolean; log: LabelPrintLog; generated: GeneratedLabel }>(
    '/api/v1/labels/print',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function reprintLabel(
  id: string,
  input: { reprintReason: ReprintReason; copies?: number },
): Promise<{ success: boolean; log: LabelPrintLog; generated: GeneratedLabel }> {
  return apiFetch<{ success: boolean; log: LabelPrintLog; generated: GeneratedLabel }>(
    `/api/v1/labels/reprint/${encodeURIComponent(id)}`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function listPrintHistory(
  query: Partial<ListPrintLogsQuery> = {},
): Promise<{ items: LabelPrintLog[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.entityType) qs.set('entityType', query.entityType);
  if (query.entityId) qs.set('entityId', query.entityId);
  if (query.isReprint !== undefined) qs.set('isReprint', String(query.isReprint));

  const res = await apiFetch<
    LabelPrintLog[] | { items: LabelPrintLog[]; pagination: PaginationMeta }
  >(`/api/v1/labels/history?${qs.toString()}`);

  if (Array.isArray(res)) {
    return {
      items: res,
      pagination: {
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
        totalItems: res.length,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    };
  }

  return res;
}
