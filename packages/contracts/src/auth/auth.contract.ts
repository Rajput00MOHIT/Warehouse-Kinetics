import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';
import { createApiSuccessSchema } from '../common/responses.js';
import { RoleSchema } from '../common/roles.js';

export const LoginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(256),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthUserSchema = z.object({
  id: UuidSchema,
  email: z.string().email(),
  fullName: z.string(),
  roles: z.array(RoleSchema),
  hasGlobalWarehouseAccess: z.boolean(),
  warehouseIds: z.array(UuidSchema),
  clientIds: z.array(UuidSchema).optional(),
  mustChangePassword: z.boolean().optional(),
  employeeId: z.string().nullable().optional(),
  department: z.string().nullable().optional(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().trim().email(),
});
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: z.string().min(8).max(128),
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(8).max(128),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const AcceptInviteRequestSchema = z.object({
  token: z.string().trim().min(16).max(256),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120).optional(),
});
export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequestSchema>;

export const AuthSessionDataSchema = z.object({
  user: AuthUserSchema,
  csrfToken: z.string(),
  expiresAt: IsoTimestampSchema,
  bearerToken: z.string().optional(),
});
export type AuthSessionData = z.infer<typeof AuthSessionDataSchema>;

export const AuthSessionResponseSchema = createApiSuccessSchema(AuthSessionDataSchema);
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;
