import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { PublicConfig } from './config.js';
import type { AssuranceLevel } from './types.js';

let browserSingleton: SupabaseClient | null = null;

export function createAuthalyClient(config: PublicConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
      storageKey: 'authaly.auth.token',
    },
    global: {
      headers: { 'X-Client-Info': 'authaly-platform/1.0.0' },
    },
  });
}

export function getAuthalyBrowserClient(config: PublicConfig): SupabaseClient {
  if (!browserSingleton) browserSingleton = createAuthalyClient(config);
  return browserSingleton;
}

export function resetAuthalyBrowserClient(): void {
  browserSingleton = null;
}

export async function getAssuranceLevel(client: SupabaseClient): Promise<AssuranceLevel | null> {
  const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return null;
  const lvl = data.currentLevel;
  if (lvl === 'aal1' || lvl === 'aal2') {
    return lvl as AssuranceLevel;
  }
  return null;
}

export async function signOutEverywhere(client: SupabaseClient): Promise<void> {
  await client.auth.signOut({ scope: 'global' });
  resetAuthalyBrowserClient();
}
