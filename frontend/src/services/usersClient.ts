import type {
  AcceptInviteRequest,
  ChangePasswordRequest,
  CreateEmployee,
  EmployeeRecord,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  UpdateEmployee,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface EmployeeListResponse {
  items: EmployeeRecord[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

export interface CreateEmployeeResponse {
  employee: EmployeeRecord;
  onboardingMode: 'invite' | 'temporary_password';
  inviteExpiresAt?: string;
  tempPasswordExpiresAt?: string;
  issuedTemporaryPassword?: string;
  issuedInviteToken?: string;
}

export interface EmployeeActivityItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

export function listEmployees(params: {
  page?: number;
  pageSize?: number;
  search?: string;
  role?: string;
  warehouseId?: string;
  isActive?: boolean;
}): Promise<EmployeeListResponse> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.search) qs.set('search', params.search);
  if (params.role) qs.set('role', params.role);
  if (params.warehouseId) qs.set('warehouseId', params.warehouseId);
  if (params.isActive !== undefined) qs.set('isActive', String(params.isActive));
  return apiFetch<EmployeeListResponse>(`/api/v1/users?${qs.toString()}`);
}

export function getEmployeeDetail(userId: string): Promise<{
  employee: EmployeeRecord;
  activity: EmployeeActivityItem[];
}> {
  return apiFetch(`/api/v1/users/${userId}`);
}

export function createEmployee(payload: CreateEmployee): Promise<CreateEmployeeResponse> {
  return apiFetch<CreateEmployeeResponse>('/api/v1/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateEmployee(userId: string, payload: UpdateEmployee): Promise<EmployeeRecord> {
  return apiFetch<EmployeeRecord>(`/api/v1/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function activateEmployee(userId: string, reason?: string): Promise<EmployeeRecord> {
  return apiFetch<EmployeeRecord>(`/api/v1/users/${userId}/activate`, {
    method: 'POST',
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export function deactivateEmployee(userId: string, reason?: string): Promise<EmployeeRecord> {
  return apiFetch<EmployeeRecord>(`/api/v1/users/${userId}/deactivate`, {
    method: 'POST',
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export function resendEmployeeInvite(userId: string): Promise<{
  userId: string;
  email: string;
  expiresAt: string;
  issuedInviteToken: string;
}> {
  return apiFetch(`/api/v1/users/${userId}/resend-invite`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function issueEmployeeTempPassword(userId: string): Promise<{
  userId: string;
  email: string;
  tempPasswordExpiresAt: string;
  issuedTemporaryPassword: string;
}> {
  return apiFetch(`/api/v1/users/${userId}/issue-temp-password`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function forgotPassword(payload: ForgotPasswordRequest): Promise<{ accepted: true }> {
  return apiFetch('/api/v1/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function resetPassword(payload: ResetPasswordRequest): Promise<{ reset: true }> {
  return apiFetch('/api/v1/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function changePassword(payload: ChangePasswordRequest): Promise<{ changed: true }> {
  return apiFetch('/api/v1/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function acceptInvite(payload: AcceptInviteRequest): Promise<{ accepted: true; email: string }> {
  return apiFetch('/api/v1/auth/accept-invite', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
