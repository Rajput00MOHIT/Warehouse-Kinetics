import type { CreateSupplierReturnInput, SupplierReturnOrder } from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export function listSupplierReturns(warehouseId: string): Promise<SupplierReturnOrder[]> {
  return apiFetch(`/api/v1/supplier-returns?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export function createSupplierReturn(input: CreateSupplierReturnInput): Promise<SupplierReturnOrder> {
  return apiFetch('/api/v1/supplier-returns', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function approveSupplierReturn(id: string, version: number): Promise<SupplierReturnOrder> {
  return apiFetch(`/api/v1/supplier-returns/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export function shipSupplierReturn(id: string, version: number): Promise<SupplierReturnOrder> {
  return apiFetch(`/api/v1/supplier-returns/${id}/ship`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export function issueSupplierDebitNote(id: string, version: number): Promise<SupplierReturnOrder> {
  return apiFetch(`/api/v1/supplier-returns/${id}/issue-debit`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export function settleSupplierReturn(id: string, version: number): Promise<SupplierReturnOrder> {
  return apiFetch(`/api/v1/supplier-returns/${id}/settle`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}
