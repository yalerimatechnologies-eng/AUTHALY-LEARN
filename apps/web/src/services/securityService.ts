// Student two-factor (authenticator app) and attendance.
import QRCode from 'qrcode';
import { getSupabaseClient } from './authService';

function db() {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
}

async function totpFactors() {
  const { data, error } = await db().auth.mfa.listFactors();
  if (error) throw new Error(error.message);
  return data.all.filter((f) => f.factor_type === 'totp');
}

export async function enabledFactorId(): Promise<string | null> {
  return (await totpFactors()).find((f) => f.status === 'verified')?.id ?? null;
}

export async function startEnrolment(): Promise<{ factorId: string; qr: string; secret: string }> {
  for (const f of await totpFactors()) {
    if (f.status !== 'verified') await db().auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await db().auth.mfa.enroll({ factorType: 'totp', issuer: 'Authaly', friendlyName: `Authaly ${Date.now()}` });
  if (error || !data) throw new Error(error?.message ?? 'Could not start two-factor setup.');
  return { factorId: data.id, qr: await QRCode.toDataURL(data.totp.uri, { width: 220, margin: 1 }), secret: data.totp.secret };
}

export async function verifyCode(factorId: string, code: string): Promise<void> {
  const clean = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) throw new Error('Enter the 6-digit code from your authenticator app.');
  const { error } = await db().auth.mfa.challengeAndVerify({ factorId, code: clean });
  if (error) throw new Error('That code was not accepted. Try the newest code.');
}

export async function disableFactor(factorId: string): Promise<void> {
  const { error } = await db().auth.mfa.unenroll({ factorId });
  if (error) throw new Error(error.message);
  await db().auth.refreshSession();
}

export async function recordVisit(joinedClass = false): Promise<{ days: number; classes: number }> {
  const { data, error } = await db().rpc('record_visit', { p_class: joinedClass });
  if (error) throw new Error(error.message);
  return data as { days: number; classes: number };
}
