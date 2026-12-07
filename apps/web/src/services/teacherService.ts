import { siteOrigin } from './siteOrigin';
import { getSupabaseClient } from './authService';

function db() {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
}

const friendly = (m: string) => (/invalid login/i.test(m) ? 'Wrong email or password.' : /already registered|already been/i.test(m) ? 'This email is already registered. Sign in instead.' : /rate|too many/i.test(m) ? 'Too many tries. Wait a minute and try again.' : m);

export async function currentTeacherUser(): Promise<{ id: string; email: string; fullName: string } | null> {
  const { data } = await db().auth.getSession();
  const u = data.session?.user;
  const meta = u?.user_metadata as { full_name?: unknown } | undefined;
  return u ? { id: u.id, email: u.email ?? '', fullName: typeof meta?.full_name === 'string' ? meta.full_name : '' } : null;
}

export async function teacherSignIn(email: string, password: string): Promise<void> {
  const { error } = await db().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw new Error(friendly(error.message));
}

// The role is never sent from the browser. Teaching access is granted only when the owner approves the application.
export async function teacherRegister(fullName: string, email: string, password: string): Promise<{ needsEmailConfirmation: boolean }> {
  const name = fullName.trim();
  const mail = email.trim().toLowerCase();
  if (name.length < 2 || name.length > 80) throw new Error('Enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Error('Enter a valid email address.');
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new Error('Use at least 8 characters with letters and a number.');
  const { data, error } = await db().auth.signUp({ email: mail, password, options: { data: { full_name: name }, emailRedirectTo: `${siteOrigin()}/teacher` } });
  if (error) throw new Error(friendly(error.message));
  if (!data.session && data.user?.identities?.length === 0) throw new Error('This email may already be registered. Sign in instead.');
  return { needsEmailConfirmation: !data.session };
}

export async function teacherSignOut(): Promise<void> {
  await db().auth.signOut();
}
