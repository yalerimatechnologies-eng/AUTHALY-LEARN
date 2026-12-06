import QRCode from 'qrcode';
import { getSupabaseClient, fetchVerifiedRoles } from './authService';

export const OWNER_PATH = '/nexa-entry';

export type OwnerStep =
  | { stage: 'MFA_CHALLENGE'; factorId: string; email: string }
  | { stage: 'MFA_ENROLL'; factorId: string; email: string; qr: string; secret: string }
  | { stage: 'READY'; email: string };

export interface OwnerOverview {
  students: number; teachers: number; suspended: number; pending: number; online: number;
  live: boolean; liveMode: string | null; chatEnabled: boolean; events24h: number; problems24h: number;
}
export interface AuditRow {
  id: string; created_at: string; actor_email: string | null; action: string;
  target_resource: string; ip_address: string | null; outcome: string;
}

function db() {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
}

// A failed log write must never block the owner, but it is reported in the console.
async function log(action: string, outcome: 'success' | 'failure' = 'success'): Promise<void> {
  const { error } = await db().rpc('owner_log', { p_action: action, p_outcome: outcome });
  if (error) console.warn('[authaly:owner_log]', error.message);
}

/** Step 1: password. The role is checked on the server data, never on what the browser claims. */
export async function ownerSignIn(email: string, password: string): Promise<OwnerStep> {
  const client = db();
  const { data, error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.user) throw new Error('Wrong email or password.');
  const roles = await fetchVerifiedRoles(client, data.user.id);
  if (!roles.includes('owner')) {
    await client.rpc('owner_entry_denied');
    await client.auth.signOut();
    throw new Error('This account is not allowed here.');
  }
  const mail = data.user.email ?? email;
  const { data: aal } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === 'aal2') return { stage: 'READY', email: mail };
  const { data: factors } = await client.auth.mfa.listFactors();
  const verified = factors?.totp.find((f) => f.status === 'verified');
  if (verified) return { stage: 'MFA_CHALLENGE', factorId: verified.id, email: mail };
  for (const stale of factors?.totp ?? []) await client.auth.mfa.unenroll({ factorId: stale.id });
  const enrolled = await client.auth.mfa.enroll({ factorType: 'totp', issuer: 'Authaly', friendlyName: `Authaly Owner (${mail})` });
  if (enrolled.error || !enrolled.data) throw new Error('Could not start two-step setup. Try again.');
  const qr = await QRCode.toDataURL(enrolled.data.totp.uri, { width: 220, margin: 1 });
  return { stage: 'MFA_ENROLL', factorId: enrolled.data.id, email: mail, qr, secret: enrolled.data.totp.secret };
}

/** Step 2: the authenticator code. Success is whatever the Auth server says, nothing local. */
export async function ownerVerify(factorId: string, code: string, firstTime: boolean): Promise<void> {
  const client = db();
  const clean = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) throw new Error('Enter the 6-digit code.');
  const challenge = await client.auth.mfa.challenge({ factorId });
  const verified = challenge.data
    ? await client.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code: clean })
    : { error: challenge.error };
  if (verified.error) {
    await log('owner.mfa.failed', 'failure');
    throw new Error('That code is wrong or expired.');
  }
  await log(firstTime ? 'owner.mfa.enrolled' : 'owner.mfa.verified');
  await log('owner.login');
}

/** Restores only when the server confirms the owner role and a completed second step. */
export async function ownerRestore(): Promise<string | null> {
  const client = db();
  const { data: session } = await client.auth.getSession();
  if (!session.session) return null;
  const { data: user, error } = await client.auth.getUser();
  if (error || !user.user) return null;
  const roles = await fetchVerifiedRoles(client, user.user.id);
  if (!roles.includes('owner')) return null;
  const { data: aal } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  return aal?.currentLevel === 'aal2' ? user.user.email ?? '' : null;
}

export async function ownerSignOut(): Promise<void> {
  await log('owner.logout');
  await db().auth.signOut();
}

export async function ownerOverview(): Promise<OwnerOverview> {
  const { data, error } = await db().rpc('owner_overview');
  if (error) throw new Error(error.message);
  return data as OwnerOverview;
}

export async function ownerAudit(offset: number, search: string): Promise<AuditRow[]> {
  const { data, error } = await db().rpc('owner_audit', { p_limit: 50, p_offset: offset, p_search: search || null });
  if (error) throw new Error(error.message);
  return (data ?? []) as AuditRow[];
}

// ---- Site settings: draft, publish, rollback. The database enforces the owner role and checks every value. ----
export interface ConfigVersion { id: number; note: string | null; by: string | null; at: string; current: boolean }
export interface OwnerConfig { defaults: unknown; draft: unknown | null; published: { id: number; config: unknown } | null; history: ConfigVersion[] }

export async function ownerConfigGet(): Promise<OwnerConfig> {
  const { data, error } = await db().rpc('owner_config_get');
  if (error) throw new Error(error.message);
  return data as OwnerConfig;
}
export async function ownerConfigSave(config: unknown): Promise<void> {
  const { error } = await db().rpc('owner_config_save', { p_config: config });
  if (error) throw new Error(error.message);
}
export async function ownerConfigPublish(note: string): Promise<number> {
  const { data, error } = await db().rpc('owner_config_publish', { p_note: note || null });
  if (error) throw new Error(error.message);
  return Number(data);
}
export async function ownerConfigRollback(id: number): Promise<void> {
  const { error } = await db().rpc('owner_config_rollback', { p_id: id });
  if (error) throw new Error(error.message);
}
