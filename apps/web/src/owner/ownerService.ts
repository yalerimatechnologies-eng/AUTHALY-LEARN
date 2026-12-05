import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import QRCode from 'qrcode';
import { SUPABASE_PROJECT_URL } from '@authaly/shared';
import type { Theme } from '../services/theme';

let instance: SupabaseClient | null = null;

// Separate session from the student and administrator apps; it ends with the browser tab.
export function ownerClient(): SupabaseClient {
  if (instance) return instance;
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const key = env.VITE_SUPABASE_ANON_KEY;
  if (!key) throw new Error('VITE_SUPABASE_ANON_KEY is missing from .env.local.');
  instance = createClient(env.VITE_SUPABASE_URL || SUPABASE_PROJECT_URL, key, {
    auth: { storageKey: 'authaly.owner.session', storage: window.sessionStorage, detectSessionInUrl: false },
  });
  return instance;
}

function unwrap<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export interface SecondFactor { factorId: string; setup?: { qr: string; secret: string; uri: string } }

// The server decides. True only for the owner role with a verified second factor.
export async function isOwner(): Promise<boolean> {
  return unwrap(await ownerClient().rpc('is_owner')) === true;
}

export async function hasOwnerSession(): Promise<boolean> {
  const { data } = await ownerClient().auth.getSession();
  return data.session ? isOwner() : false;
}

export async function signOutOwner(): Promise<void> {
  await ownerClient().auth.signOut({ scope: 'local' });
}

export async function passwordStep(email: string, password: string): Promise<SecondFactor> {
  const client = ownerClient();
  const signIn = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (signIn.error) throw new Error(signIn.error.message);
  try {
    const roles = unwrap(await client.from('user_roles').select('role').eq('user_id', signIn.data.user.id)) as { role: string }[];
    if (!roles.some((r) => r.role === 'owner')) throw new Error('This account does not have Owner access.');
    const factors = unwrap(await client.auth.mfa.listFactors())!;
    const verified = factors.totp.find((f) => f.status === 'verified');
    if (verified) return { factorId: verified.id };
    for (const f of factors.all.filter((x) => x.factor_type === 'totp' && x.status !== 'verified')) {
      await client.auth.mfa.unenroll({ factorId: f.id });
    }
    const enrolled = unwrap(await client.auth.mfa.enroll({ factorType: 'totp', issuer: 'Authaly', friendlyName: 'Authaly Owner' }))!;
    const qr = await QRCode.toDataURL(enrolled.totp.uri, { width: 220, margin: 1 });
    return { factorId: enrolled.id, setup: { qr, secret: enrolled.totp.secret, uri: enrolled.totp.uri } };
  } catch (e) {
    await signOutOwner();
    throw e;
  }
}

export async function codeStep(factorId: string, code: string): Promise<void> {
  const { error } = await ownerClient().auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw new Error('That code was not accepted. Enter the newest code from your app.');
  if (!(await isOwner())) {
    await signOutOwner();
    throw new Error('The server did not grant Owner access. Check that migration 013 is applied and the account is active.');
  }
  await ownerClient().rpc('log_security_event', { p_action: 'owner.sign_in', p_target_resource: 'owner_portal' });
}

export interface Overview {
  serverTime: string;
  accounts: Record<string, number>;
  suspended: number;
  quizzes: number;
  materials: number;
  messages: number;
  migrations: { name: string; applied: boolean }[];
  audit: { action: string; actor_email: string | null; created_at: string }[];
}
export const loadOverview = async () => unwrap(await ownerClient().rpc('owner_overview')) as Overview;

export interface DesignState {
  draft: Theme | null;
  versions: { version: number; theme: Theme; published_at: string }[];
}
export const loadDesign = async () => unwrap(await ownerClient().rpc('owner_design_state')) as DesignState;
export const saveDraft = async (theme: Theme) => { unwrap(await ownerClient().rpc('owner_save_draft', { p_theme: theme })); };
export const publishDesign = async (theme: Theme) => unwrap(await ownerClient().rpc('owner_publish_design', { p_theme: theme })) as number;
