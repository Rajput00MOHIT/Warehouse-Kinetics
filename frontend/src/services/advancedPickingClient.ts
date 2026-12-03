import type {
  AutoBuildWaveInput,
  CreatePickStrategyRuleInput,
  PickerProductivityRow,
  PickStrategyRule,
  PickTaskZoneSegment,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export function listPickStrategyRules(warehouseId: string): Promise<PickStrategyRule[]> {
  return apiFetch(`/api/v1/picking/strategy/rules?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export function createPickStrategyRule(input: CreatePickStrategyRuleInput): Promise<PickStrategyRule> {
  return apiFetch('/api/v1/picking/strategy/rules', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function autoBuildWave(input: AutoBuildWaveInput) {
  return apiFetch('/api/v1/picking/waves/auto-build', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listPickTaskZones(taskId: string): Promise<PickTaskZoneSegment[]> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/zones`);
}

export function initializePickTaskZones(
  taskId: string,
  executionMode: 'parallel' | 'pick_and_pass',
): Promise<PickTaskZoneSegment[]> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/zones/initialize`, {
    method: 'POST',
    body: JSON.stringify({ executionMode }),
  });
}

export function getPickerProductivity(warehouseId: string): Promise<PickerProductivityRow[]> {
  return apiFetch(`/api/v1/picking/productivity?warehouseId=${encodeURIComponent(warehouseId)}`);
}
