import { ELEVATED_ROLES, MFA_REQUIRED_ROLES } from './constants.js';
import type { AssuranceLevel, AuthContext, UserRole } from './types.js';

export function hasRole(ctx: AuthContext | null, role: UserRole): boolean {
  if (!ctx) return false;
  return ctx.roles.includes(role);
}

export function hasAnyRole(ctx: AuthContext | null, roles: readonly UserRole[]): boolean {
  if (!ctx) return false;
  return roles.some((r) => ctx.roles.includes(r));
}

export function isElevated(ctx: AuthContext | null): boolean {
  return hasAnyRole(ctx, ELEVATED_ROLES);
}

export function requiresMfa(role: UserRole): boolean {
  return (MFA_REQUIRED_ROLES as readonly string[]).includes(role);
}

export function satisfiesMfaForRole(role: UserRole, assurance: AssuranceLevel | null): boolean {
  if (!requiresMfa(role)) return true;
  return assurance === 'aal2';
}

export function canAccessSuperAdmin(ctx: AuthContext | null): boolean {
  if (!ctx) return false;
  if (!hasRole(ctx, 'super_admin')) return false;
  return satisfiesMfaForRole('super_admin', ctx.assurance);
}

export function canAccessOwnerMaintenance(ctx: AuthContext | null): boolean {
  if (!ctx) return false;
  if (!hasRole(ctx, 'owner')) return false;
  return satisfiesMfaForRole('owner', ctx.assurance);
}

export function canAccessStudentApp(ctx: AuthContext | null): boolean {
  if (!ctx) return false;
  return ctx.roles.length > 0;
}
