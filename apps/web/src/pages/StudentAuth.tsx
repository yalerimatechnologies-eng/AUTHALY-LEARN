import React, { useState } from 'react';
import { db, errorText } from '../services/studentService';

export const field = 'authaly-input w-full rounded-xl px-4 py-3 text-base text-charcoal-950';
export const button = 'rounded-xl bg-electric-blue px-4 py-3 text-sm font-bold text-white disabled:opacity-50';

type Mode = 'login' | 'register' | 'reset' | 'newPassword';

const RULES: [string, (p: string) => boolean][] = [
  ['At least 8 characters', (p) => p.length >= 8],
  ['An uppercase letter', (p) => /[A-Z]/.test(p)],
  ['A lowercase letter', (p) => /[a-z]/.test(p)],
  ['A number', (p) => /[0-9]/.test(p)],
  ['A symbol', (p) => /[^A-Za-z0-9\s]/.test(p)],
];

export const StudentAuth: React.FC<{ initialMode?: Mode; onPasswordSet?: () => void }> = ({
  initialMode = 'login',
  onPasswordSet,
}) => {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [created, setCreated] = useState(false);
  const choosing = mode === 'register' || mode === 'newPassword';
  const passed = RULES.filter(([, test]) => test(password)).length;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const switchTo = (next: Mode) => {
    setMode(next);
    setPassword('');
    setConfirm('');
    setCreated(false);
    setError('');
    setNotice('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (choosing && passed < RULES.length) return setError('Your password does not meet all the requirements yet.');
    if (choosing && password !== confirm) return setError('The passwords do not match.');
    setBusy(true);
    try {
      const auth = db().auth;
      const address = email.trim().toLowerCase();
      if (mode === 'login') {
        const { error: err } = await auth.signInWithPassword({ email: address, password });
        if (err) throw err;
      } else if (mode === 'register') {
        const { data, error: err } = await auth.signUp({
          email: address,
          password,
          options: { data: { full_name: name.trim() }, emailRedirectTo: `${window.location.origin}/` },
        });
        if (err) throw err;
        // With a session, the app opens the dashboard immediately.
        if (!data.session) {
          switchTo('login');
          // Supabase returns no identities when the email is already registered.
          if (data.user?.identities?.length === 0) {
            setNotice('This email may already be registered. Sign in or reset your password.');
          } else {
            setCreated(true);
            setNotice('Verify your email: open the link we sent you, then sign in.');
          }
        }
      } else if (mode === 'reset') {
        const { error: err } = await auth.resetPasswordForEmail(address, {
          redirectTo: `${window.location.origin}/?reset=1`,
        });
        if (err) throw err;
        setNotice('If that account exists, a reset link has been sent. Open it in this same browser.');
      } else {
        const { error: err } = await auth.updateUser({ password });
        if (err) throw err;
        onPasswordSet?.();
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const title = { login: 'Login', register: 'Create your account', reset: 'Reset password', newPassword: 'Set a new password' }[mode];

  return (
    <main className="authaly-client-stage flex min-h-screen flex-col items-center justify-center px-4 py-8">
    <div className="authaly-client-card w-full max-w-md space-y-5 rounded-[32px] p-7 sm:p-10">
      <img src="/brand/autar-logo.png" alt="Authaly" className="mx-auto h-24 w-auto object-contain" />
      <p className="text-center text-3xl font-extrabold tracking-[0.2em] text-charcoal-950">AUTHALY</p>
      {created && (
        <p role="status" className="text-center text-sm font-bold text-emerald-700">
          <span className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full border-4 border-emerald-500 text-2xl">✓</span>
          Account created
        </p>
      )}
      <h1 className="text-center text-xl font-bold">{title}</h1>
      <form onSubmit={submit} className="space-y-3">
        {mode === 'register' && (
          <input className={field} aria-label="Full name" placeholder="Full name" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        )}
        {mode !== 'newPassword' && (
          <input className={field} aria-label="Email" placeholder="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
        {mode !== 'reset' && (
          <div className="relative">
            <input className={`${field} pr-16`} aria-label="Password" placeholder="Password" type={show ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className="absolute inset-y-0 right-3 text-xs font-bold text-electric-blue" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
          </div>
        )}
        {choosing && (
          <>
            <input className={field} aria-label="Confirm password" placeholder="Confirm password" type={show ? 'text' : 'password'} autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            <div className="h-2 overflow-hidden rounded-full bg-silver-200">
              <div className={`h-full transition-all ${passed < 3 ? 'bg-red-500' : passed < 5 ? 'bg-orange-400' : 'bg-emerald-500'}`} style={{ width: `${(passed / RULES.length) * 100}%` }} />
            </div>
            <ul className="text-xs">
              {RULES.map(([label, test]) => (
                <li key={label} className={test(password) ? 'text-emerald-700' : 'text-slate-500'}>{test(password) ? '✓' : '○'} {label}</li>
              ))}
            </ul>
          </>
        )}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        <button className={`${button} authaly-btn-3d flex w-full items-center justify-center gap-2`} disabled={busy}>
          {busy && <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
          {busy ? 'Please wait…' : title}
        </button>
      </form>
      {mode !== 'newPassword' && (
        <div className="flex justify-between text-sm font-semibold text-electric-blue">
          <button type="button" onClick={() => switchTo(mode === 'login' ? 'register' : 'login')}>
            {mode === 'login' ? 'Create account' : 'Back to sign in'}
          </button>
          {mode === 'login' && <button type="button" onClick={() => switchTo('reset')}>Forgot password?</button>}
        </div>
      )}
    </div>
    <p className="mt-6 text-center text-xs text-white/80">Powered by Yalerima Technologies Limited</p>
    </main>
  );
};
