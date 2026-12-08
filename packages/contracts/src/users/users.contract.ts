import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { PaginationQuerySchema } from '../common/pagination.js';
import { RoleSchema } from '../common/roles.js';

export const InternalRoleSchema = RoleSchema.exclude(['client_user']);
export type InternalRole = z.infer<typeof InternalRoleSchema>;

export const EmployeeOnboardingModeSchema = z.enum(['invite', 'temporary_password']);
export type EmployeeOnboardingMode = z.infer<typeof EmployeeOnboardingModeSchema>;

export const EmployeeRecordSchema = z.object({
  id: UuidSchema,
  email: z.string().email(),
  fullName: z.string(),
  employeeId: z.string().nullable(),
  department: z.string().nullable(),
  isActive: z.boolean(),
  hasGlobalWarehouseAccess: z.boolean(),
  roles: z.array(RoleSchema),
  warehouseIds: z.array(UuidSchema),
  mustChangePassword: z.boolean(),
  tempPasswordExpiresAt: IsoTimestampSchema.nullable(),
  passwordChangedAt: IsoTimestampSchema.nullable(),
  lastLoginAt: IsoTimestampSchema.nullable(),
  invitedAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type EmployeeRecord = z.infer<typeof EmployeeRecordSchema>;

export const ListEmployeesQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().optional(),
  role: RoleSchema.optional(),
  warehouseId: UuidSchema.optional(),
  isActive: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional(),
});
export type ListEmployeesQuery = z.infer<typeof ListEmployeesQuerySchema>;

export const CreateEmployeeSchema = z.object({
  email: z.string().trim().email(),
  fullName: z.string().trim().min(2).max(120),
  employeeId: z.string().trim().max(64).nullable().optional(),
  department: z.string().trim().max(80).nullable().optional(),
  roles: z.array(InternalRoleSchema).min(1),
  hasGlobalWarehouseAccess: z.boolean().default(false),
  warehouseIds: z.array(UuidSchema).default([]),
  onboardingMode: EmployeeOnboardingModeSchema.default('invite'),
  temporaryPassword: z.string().min(8).max(128).optional(),
  isActive: z.boolean().default(true),
});
export type CreateEmployee = z.infer<typeof CreateEmployeeSchema>;

export const UpdateEmployeeSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  employeeId: z.string().trim().max(64).nullable().optional(),
  department: z.string().trim().max(80).nullable().optional(),
  roles: z.array(InternalRoleSchema).min(1).optional(),
  hasGlobalWarehouseAccess: z.boolean().optional(),
  warehouseIds: z.array(UuidSchema).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateEmployee = z.infer<typeof UpdateEmployeeSchema>;

export const EmployeeStatusReasonSchema = z.object({
  reason: z.string().trim().min(3).max(500).optional(),
});
export type EmployeeStatusReason = z.infer<typeof EmployeeStatusReasonSchema>;
