import type {
  ClientShelfLifeRule,
  OrderPromiseEvaluation,
  OrderPromiseOverview,
  OrderReleaseDecision,
  OrderReleasePolicy,
  UpdateOrderCommitmentsInput,
  UpsertClientShelfLifeRuleInput,
  UpsertOrderReleasePolicyInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export function getOrderPromiseOverview(warehouseId: string): Promise<OrderPromiseOverview> {
  return apiFetch(`/api/v1/order-promise/overview?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export function upsertClientShelfLifeRule(
  input: UpsertClientShelfLifeRuleInput,
): Promise<ClientShelfLifeRule> {
  return apiFetch('/api/v1/order-promise/shelf-life-rules', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function upsertOrderReleasePolicy(
  input: UpsertOrderReleasePolicyInput,
): Promise<OrderReleasePolicy> {
  return apiFetch('/api/v1/order-promise/release-policies', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateOrderCommitments(
  orderId: string,
  input: UpdateOrderCommitmentsInput,
): Promise<{ id: string; orderNumber: string; promiseStatus: string }> {
  return apiFetch(`/api/v1/order-promise/orders/${orderId}/commitments`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function evaluateOrderPromise(orderId: string): Promise<OrderPromiseEvaluation> {
  return apiFetch(`/api/v1/order-promise/orders/${orderId}/evaluate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function evaluateAndReleaseOrder(
  orderId: string,
): Promise<{ released: boolean; evaluation: OrderPromiseEvaluation; decision: OrderReleaseDecision }> {
  return apiFetch(`/api/v1/order-promise/orders/${orderId}/release`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function reEvaluateDeferredOrders(
  warehouseId: string,
): Promise<{ evaluatedCount: number; readyCount: number; evaluations: OrderPromiseEvaluation[] }> {
  return apiFetch('/api/v1/order-promise/re-evaluate', {
    method: 'POST',
    body: JSON.stringify({ warehouseId }),
  });
}
