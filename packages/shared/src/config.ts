import { AuthalyConfigError } from './errors.js';
import { OWNER_PORTAL_EMAIL, SUPER_ADMIN_EMAIL, SUPABASE_PROJECT_URL } from './constants.js';

export interface PublicConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  superAdminEmail: string;
  ownerEmail: string;
}

function isValidHttpsUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function isPlausibleAnonKey(v: string): boolean {
  return v.length >= 20 && v.split('.').length === 3;
}

export function resolvePublicEnv(env: Record<string, string | undefined>): PublicConfig {
  const supabaseUrl =
    env['VITE_SUPABASE_URL'] ?? env['EXPO_PUBLIC_SUPABASE_URL'] ?? env['SUPABASE_URL'] ?? SUPABASE_PROJECT_URL;

  const supabaseAnonKey =
    env['VITE_SUPABASE_ANON_KEY'] ?? env['EXPO_PUBLIC_SUPABASE_ANON_KEY'] ?? env['SUPABASE_ANON_KEY'] ?? '';

  const superAdminEmail = env['VITE_SUPER_ADMIN_EMAIL'] ?? SUPER_ADMIN_EMAIL;
  const ownerEmail = env['VITE_OWNER_PORTAL_EMAIL'] ?? OWNER_PORTAL_EMAIL;

  if (!isValidHttpsUrl(supabaseUrl)) {
    throw new AuthalyConfigError('Invalid Supabase URL. Expected https:// URL.');
  }
  if (!supabaseAnonKey || !isPlausibleAnonKey(supabaseAnonKey)) {
    throw new AuthalyConfigError(
      'Missing or invalid public anon key. Set VITE_SUPABASE_ANON_KEY or SUPABASE_ANON_KEY in .env.local.'
    );
  }
  return { supabaseUrl, supabaseAnonKey, superAdminEmail, ownerEmail };
}

export function loadPublicConfigFromProcess(): PublicConfig {
  const proc = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process;
  return resolvePublicEnv(proc?.env ?? {});
}
