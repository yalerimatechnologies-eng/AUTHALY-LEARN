// AUTHALY — Single Source of Truth Constants
import type { UserRole } from './types.js';

export const APP_NAME = 'Authaly';
export const SUPABASE_PROJECT_URL = 'https://ovaxpkexlbsuwszuyaie.supabase.co';
export const SUPABASE_PROJECT_REF = 'ovaxpkexlbsuwszuyaie';
export const SUPABASE_DB_HOST = 'db.ovaxpkexlbsuwszuyaie.supabase.co';

export const SUPER_ADMIN_EMAIL = 'admin@authaly.com';
export const OWNER_PORTAL_EMAIL = 'autarhaltyta@gmail.com';

export const MFA_REQUIRED_ROLES: readonly UserRole[] = ['super_admin', 'owner'] as const;
export const ELEVATED_ROLES: readonly UserRole[] = ['super_admin', 'owner'] as const;

export const STORAGE_KEYS = {
  supabaseAuth: 'authaly.auth.token',
  lastRoute: 'authaly.last.route',
} as const;

export const ROUTES = {
  superAdminLogin: '/nexa-secure-entry',
  superAdminMfa: '/nexa-secure-entry/mfa',
  superAdminDashboard: '/nexa-console',
  studentLogin: '/login',
  studentRegister: '/register',
  studentHome: '/learn',
} as const;
