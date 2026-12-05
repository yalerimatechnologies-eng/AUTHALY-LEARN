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
  // Fail closed: a lookup error is an error, never "no roles" and never a metadata fallback.
  const { data, error } = await client.from('user_roles').select('role').eq('user_id', userId);
  if (error) {
    console.warn('[authaly:role_lookup_failed]', error.code, error.message);
    throw new AuthalyError('DB', 'Could not verify your account role. Check your connection and try again.');
  }
  return ((data ?? []) as Array<{ role: string }>).map((r) => r.role as UserRole);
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

export async function signOutSuperAdmin(): Promise<void> {
  const { client } = getSupabaseClient();
  if (client) {
    await client.auth.signOut();
  }
}

// ---------------------------------------------------------------------------
// Session restoration (survives page refresh; server-validated, fails closed)
// ---------------------------------------------------------------------------

export interface RestoredAdminSession {
  userId: string;
  email: string;
  roles: UserRole[];
  assurance: 'aal2';
}

/** Restores an administrator session only if the role AND aal2 are genuinely verified. */
export async function restoreAdminSession(): Promise<RestoredAdminSession | null> {
  const { client } = getSupabaseClient();
  if (!client) return null;
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) return null;
  const { data: userData, error } = await client.auth.getUser(); // validated by the Auth server
  if (error || !userData.user) return null;
  const roles = await fetchVerifiedRoles(client, userData.user.id);
  if (!roles.includes('super_admin')) return null;
  const { data: aal, error: aalError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError || aal.currentLevel !== 'aal2') return null;
  return {
    userId: userData.user.id,
    email: userData.user.email ?? SUPER_ADMIN_EMAIL,
    roles,
    assurance: 'aal2',
  };
}

// ---------------------------------------------------------------------------
// Student authentication
// ---------------------------------------------------------------------------

export interface StudentSession {
  userId: string;
  email: string;
  fullName: string;
}

export type StudentRestoreResult =
  | { kind: 'ok'; session: StudentSession }
  | { kind: 'none' }
  | { kind: 'suspended' | 'pending' }
  | { kind: 'not_student' };

async function loadStudentAccess(client: SupabaseClient, userId: string, email: string): Promise<StudentRestoreResult> {
  const roles = await fetchVerifiedRoles(client, userId);
  if (roles.some((r) => r === 'super_admin' || r === 'owner' || r === 'instructor') || !roles.includes('student')) {
    return { kind: 'not_student' };
  }
  const { data: profile, error } = await client
    .from('profiles')
    .select('status, full_name')
    .eq('id', userId)
    .maybeSingle();
  if (error || !profile) {
    throw new AuthalyError('DB', 'Could not load your profile. Check your connection and try again.');
  }
  const row = profile as { status: string; full_name: string | null };
  if (row.status === 'suspended') return { kind: 'suspended' };
  if (row.status === 'pending') return { kind: 'pending' };
  return { kind: 'ok', session: { userId, email, fullName: row.full_name || email.split('@')[0] } };
}

export async function restoreStudentSession(): Promise<StudentRestoreResult> {
  const { client } = getSupabaseClient();
  if (!client) return { kind: 'none' };
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) return { kind: 'none' };
  const { data: userData, error } = await client.auth.getUser();
  if (error || !userData.user) return { kind: 'none' };
  return loadStudentAccess(client, userData.user.id, userData.user.email ?? '');
}

export async function registerStudent(
  fullName: string,
  email: string,
  password: string
): Promise<{ needsEmailConfirmation: boolean }> {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new AuthalyError('CONFIG_MISSING', configError ?? 'Supabase configuration missing.');

  const name = fullName.trim();
  const mail = email.trim().toLowerCase();
  if (name.length < 2 || name.length > 80) throw new AuthalyError('AUTH_FAILED', 'Enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new AuthalyError('AUTH_FAILED', 'Enter a valid email address.');
  if (password.length < 8) throw new AuthalyError('AUTH_FAILED', 'Use a password of at least 8 characters.');

  // Role is NOT sent: the database assigns "student" to every new account.
  const { data, error } = await client.auth.signUp({
    email: mail,
    password,
    options: { data: { full_name: name } },
  });
  if (error) {
    throw new AuthalyError('AUTH_FAILED', toSafeMessage(error, 'Registration failed. Please try again.'));
  }
  return { needsEmailConfirmation: !data.session };
}

export async function signInStudent(email: string, password: string): Promise<StudentSession> {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new AuthalyError('CONFIG_MISSING', configError ?? 'Supabase configuration missing.');

  const { data, error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.user) {
    throw new AuthalyError('AUTH_FAILED', toSafeMessage(error, 'Invalid email or password.'));
  }

  let access: StudentRestoreResult;
  try {
    access = await loadStudentAccess(client, data.user.id, data.user.email ?? '');
  } catch (e) {
    await client.auth.signOut();
    throw e;
  }
  if (access.kind !== 'ok') {
    await client.auth.signOut();
    const msg =
      access.kind === 'suspended'
        ? 'This account is suspended. Contact the administrator.'
        : access.kind === 'pending'
          ? 'This account is awaiting activation.'
          : 'This sign-in is for students. Administrators use the secure administrator entry.';
    throw new AuthalyError('FORBIDDEN', msg);
  }

  // Students who enrolled an authenticator must complete it (enrolment UI arrives in Stage 3).
  const { data: aal } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
    await client.auth.signOut();
    throw new AuthalyError('MFA_REQUIRED', 'Two-factor verification is required for this account.');
  }
  return access.session;
}

export async function signOutCurrentUser(): Promise<void> {
  const { client } = getSupabaseClient();
  if (client) await client.auth.signOut();
}

/** Calls back when the session ends for any reason (logout elsewhere, expiry, revocation). */
export function onSignedOut(callback: () => void): () => void {
  const { client } = getSupabaseClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') callback();
  });
  return () => data.subscription.unsubscribe();
}
