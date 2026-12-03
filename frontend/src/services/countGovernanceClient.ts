import type {
  CountFreeze,
  CountGovernanceOverview,
  CountPolicy,
  CountTriggerEvent,
  CreateCountFreezeInput,
  CreateCountPolicyInput,
  DualVerification,
  FireCountTriggerInput,
  SubmitDualCountInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function getCountGovernanceOverview(
  warehouseId: string,
): Promise<CountGovernanceOverview> {
  return apiFetch(`/api/v1/count-governance/overview?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export async function listCountPolicies(warehouseId: string): Promise<CountPolicy[]> {
  return apiFetch(`/api/v1/count-governance/policies?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export async function createCountPolicy(input: CreateCountPolicyInput): Promise<CountPolicy> {
  return apiFetch('/api/v1/count-governance/policies', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listCountFreezes(warehouseId: string): Promise<CountFreeze[]> {
  return apiFetch(`/api/v1/count-governance/freezes?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export async function createCountFreeze(input: CreateCountFreezeInput): Promise<CountFreeze> {
  return apiFetch('/api/v1/count-governance/freezes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function releaseCountFreeze(freezeId: string): Promise<CountFreeze> {
  return apiFetch(`/api/v1/count-governance/freezes/${freezeId}/release`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function listCountTriggers(warehouseId: string): Promise<CountTriggerEvent[]> {
  return apiFetch(`/api/v1/count-governance/triggers?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export async function fireCountTrigger(input: FireCountTriggerInput): Promise<CountTriggerEvent> {
  return apiFetch('/api/v1/count-governance/triggers/fire', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listDualVerifications(warehouseId: string): Promise<DualVerification[]> {
  return apiFetch(
    `/api/v1/count-governance/dual-verifications?warehouseId=${encodeURIComponent(warehouseId)}`,
  );
}

export async function submitDualCount(input: SubmitDualCountInput): Promise<DualVerification> {
  return apiFetch('/api/v1/count-governance/dual-verifications', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
