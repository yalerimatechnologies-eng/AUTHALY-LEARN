import {
  createAuthalyClient,
  SUPABASE_PROJECT_URL,
  SUPER_ADMIN_EMAIL,
  OWNER_PORTAL_EMAIL,
  AuthalyError,
  toSafeMessage,
  type UserRole,
} from '@authaly/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import QRCode from 'qrcode';

export interface MfaEnrollmentPayload {
  factorId: string;
  qrCodeDataUrl: string;
  secret: string;
  uri: string;
}

export interface AuthStepResult {
  stage: 'MFA_CHALLENGE_REQUIRED' | 'MFA_ENROLL_REQUIRED' | 'AUTHENTICATED_AAL2';
  userId: string;
  email: string;
  roles: UserRole[];
  factorId?: string;
  enrollment?: MfaEnrollmentPayload;
}

function getEnvVar(key: string): string {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  return metaEnv[key] ?? '';
}

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): { client: SupabaseClient | null; configError: string | null } {
  if (clientInstance) return { client: clientInstance, configError: null };

  const supabaseUrl = getEnvVar('VITE_SUPABASE_URL') || SUPABASE_PROJECT_URL;
  const supabaseAnonKey = getEnvVar('VITE_SUPABASE_ANON_KEY');

  if (!supabaseAnonKey || supabaseAnonKey.includes('paste_your') || supabaseAnonKey.length < 30) {
    return {
      client: null,
      configError: 'Public Supabase key (VITE_SUPABASE_ANON_KEY) is not configured in .env.local.',
    };
  }

  clientInstance = createAuthalyClient({
    supabaseUrl,
    supabaseAnonKey,
    superAdminEmail: SUPER_ADMIN_EMAIL,
    ownerEmail: OWNER_PORTAL_EMAIL,
  });

  return { client: clientInstance, configError: null };
}

export async function fetchVerifiedRoles(client: SupabaseClient, userId: string): Promise<UserRole[]> {
  const { data, error } = await client.from('user_roles').select('role').eq('user_id', userId);
  if (error) {
    throw new AuthalyError('AUTH_FAILED', `Could not read account roles: ${error.message}`);
  }
  return (data ?? []).map((r: { role: string }) => r.role as UserRole);
}

export async function signInSuperAdminPrimary(email: string, password: string): Promise<AuthStepResult> {
  const { client, configError } = getSupabaseClient();
  if (!client) {
    throw new AuthalyError('CONFIG_MISSING', configError ?? 'Supabase configuration missing.');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const { data, error } = await client.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error || !data.user) {
    throw new AuthalyError('AUTH_FAILED', toSafeMessage(error, 'Invalid administrator credentials.'));
  }

  const userId = data.user.id;
  const userEmail = data.user.email ?? normalizedEmail;

  let roles = await fetchVerifiedRoles(client, userId);

  if (!roles.includes('super_admin')) {
    await client.auth.signOut();
    throw new AuthalyError(
      'FORBIDDEN',
      'Access denied. This account does not hold Super Administrator privileges in the database.'
    );
  }

  const { data: aalData, error: aalError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError) {
    throw new AuthalyError('MFA_REQUIRED', 'Unable to verify multi-factor assurance status.');
  }

  if (aalData.currentLevel === 'aal2') {
    return {
      stage: 'AUTHENTICATED_AAL2',
      userId,
      email: userEmail,
      roles,
    };
  }

  const { data: factorsData, error: factorsError } = await client.auth.mfa.listFactors();
  if (factorsError) {
    throw new AuthalyError('MFA_REQUIRED', 'Unable to retrieve registered MFA factors.');
  }

  const verifiedTotp = factorsData.totp.find((f) => f.status === 'verified');
  if (verifiedTotp) {
    return {
      stage: 'MFA_CHALLENGE_REQUIRED',
      userId,
      email: userEmail,
      roles,
      factorId: verifiedTotp.id,
    };
  }

  for (const unverified of factorsData.totp.filter((f) => f.status !== 'verified')) {
    await client.auth.mfa.unenroll({ factorId: unverified.id });
  }

  const { data: enrollData, error: enrollError } = await client.auth.mfa.enroll({
    factorType: 'totp',
    issuer: 'Authaly',
    friendlyName: `Authaly Admin (${userEmail})`,
  });

  if (enrollError || !enrollData) {
    throw new AuthalyError('MFA_REQUIRED', 'Failed to initialize TOTP two-factor enrollment.');
  }

  const qrCodeDataUrl = await QRCode.toDataURL(enrollData.totp.uri, {
    width: 220,
    margin: 1,
    color: { dark: '#06080C', light: '#FFFFFF' },
  });

  return {
    stage: 'MFA_ENROLL_REQUIRED',
    userId,
    email: userEmail,
    roles,
    factorId: enrollData.id,
    enrollment: {
      factorId: enrollData.id,
      qrCodeDataUrl,
      secret: enrollData.totp.secret,
      uri: enrollData.totp.uri,
    },
  };
}

export async function verifySuperAdminTotp(factorId: string, code: string): Promise<{
  assurance: 'aal2';
  userId: string;
  email: string;
  roles: UserRole[];
}> {
  const { client, configError } = getSupabaseClient();
  if (!client) {
    throw new AuthalyError('CONFIG_MISSING', configError ?? 'Supabase configuration missing.');
  }

  const sanitizedCode = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(sanitizedCode)) {
    throw new AuthalyError('MFA_INVALID', 'Enter a valid 6-digit verification code.');
  }

  const { data: challengeData, error: challengeError } = await client.auth.mfa.challenge({ factorId });
  if (challengeError || !challengeData) {
    throw new AuthalyError('MFA_INVALID', 'Could not initiate MFA verification challenge.');
  }

  const { error: verifyError } = await client.auth.mfa.verify({
    factorId,
    challengeId: challengeData.id,
    code: sanitizedCode,
  });

  if (verifyError) {
    throw new AuthalyError('MFA_INVALID', 'Invalid TOTP code. Please check your authenticator application.');
  }

  const { data: userData } = await client.auth.getUser();
  if (!userData?.user) {
    throw new AuthalyError('AUTH_FAILED', 'Failed to refresh administrator security profile.');
  }

  const roles = await fetchVerifiedRoles(client, userData.user.id);
  if (!roles.includes('super_admin')) {
    await client.auth.signOut();
    throw new AuthalyError('FORBIDDEN', 'Administrative role verification failed.');
  }

  return {
    assurance: 'aal2',
    userId: userData.user.id,
    email: userData.user.email ?? SUPER_ADMIN_EMAIL,
    roles,
  };
}

// Rebuilds the admin session after a reload from the stored Supabase session.
// Never signs out: a network failure throws so the caller can offer a retry.
export async function restoreSuperAdmin(): Promise<{
  assurance: 'aal2';
  userId: string;
  email: string;
  roles: UserRole[];
} | null> {
  const { client } = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const user = data.session?.user;
  if (!user) return null;
  const { data: aal, error: aalError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError) throw aalError;
  if (aal.currentLevel !== 'aal2') return null;
  const roles = await fetchVerifiedRoles(client, user.id);
  if (!roles.includes('super_admin')) return null;
  return { assurance: 'aal2', userId: user.id, email: user.email ?? SUPER_ADMIN_EMAIL, roles };
}

export async function signOutSuperAdmin(): Promise<void> {
  const { client } = getSupabaseClient();
  if (client) {
    await client.auth.signOut();
  }
}
