import React, { useState } from 'react';
import { AuthalyError, toSafeMessage, ROUTES } from '@authaly/shared';
import {
  registerStudent,
  requestPasswordReset,
  restoreStudentSession,
  signInStudent,
  signOutCurrentUser,
  updatePassword,
  type StudentSession,
} from '../services/authService';
import { enabledFactorId, verifyCode } from '../services/securityService';
import { BrandFooter, BrandLogo, BrandName } from '../components/Brand';

type Mode = 'login' | 'register' | 'reset' | 'newPassword' | 'mfa';

interface Props {
  initialMode?: Mode;
  initialNotice?: string | null;
  onSuccess: (session: StudentSession) => void;
}

const RULES: [string, (p: string) => boolean][] = [
  ['At least 8 characters', (p) => p.length >= 8],
  ['An uppercase letter', (p) => /[A-Z]/.test(p)],
  ['A lowercase letter', (p) => /[a-z]/.test(p)],
  ['A number', (p) => /[0-9]/.test(p)],
  ['A symbol', (p) => /[^A-Za-z0-9\s]/.test(p)],
];

const TITLES: Record<Mode, string> = {
  login: 'Login',
  register: 'Create account',
  reset: 'Send reset link',
  newPassword: 'Save new password',
  mfa: 'Verify code',
};

const STAGES = ['Validating your details', 'Creating your account', 'Signing you in'];

const field = 'authaly-input w-full rounded-xl px-4 py-3 text-base text-charcoal-950';
const link = 'min-h-[44px] text-sm font-semibold text-electric-blue';

// The percentage counts finished stages only; the spinner covers time we cannot measure.
const ProgressRing: React.FC<{ stage: number }> = ({ stage }) => {
  const percent = Math.round((stage / STAGES.length) * 100);
  const length = 2 * Math.PI * 34;
  return (
    <div role="status" className="flex flex-col items-center gap-2">
      <div className="relative h-24 w-24">
        <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90">
          <circle cx="40" cy="40" r="34" fill="none" stroke="#E2E8F0" strokeWidth="8" />
          <circle cx="40" cy="40" r="34" fill="none" stroke="#0055FF" strokeWidth="8" strokeLinecap="round"
            strokeDasharray={length} strokeDashoffset={length * (1 - percent / 100)} />
        </svg>
        <span aria-hidden="true" className="absolute inset-3 animate-spin rounded-full border-2 border-transparent border-t-electric-blue motion-reduce:animate-none" />
        <span className="absolute inset-0 flex items-center justify-center text-sm font-bold">{percent}%</span>
      </div>
      <p className="text-sm font-semibold">{STAGES[Math.min(stage, STAGES.length - 1)]}…</p>
    </div>
  );
};

export const StudentAuth: React.FC<Props> = ({ initialMode, initialNotice = null, onSuccess }) => {
  const [mode, setMode] = useState<Mode>(
    initialMode ?? (window.location.pathname === ROUTES.studentRegister ? 'register' : 'login')
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState(0);
  const [error, setError] = useState<string | null>(initialNotice);
  const [info, setInfo] = useState<string | null>(null);

  const choosing = mode === 'register' || mode === 'newPassword';
  const passed = RULES.filter(([, test]) => test(password)).length;

  const switchTo = (next: Mode) => {
    setMode(next);
    setPassword('');
    setConfirm('');
    setCode('');
    setError(null);
    setInfo(null);
  };

  const validate = (): string | null => {
    if (mode === 'mfa') return /^\d{6}$/.test(code.trim()) ? null : 'Enter the 6-digit code.';
    if (mode === 'register' && fullName.trim().length < 2) return 'Enter your full name.';
    if (mode !== 'newPassword' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a valid email address.';
    if (mode === 'login' && !password) return 'Enter your password.';
    if (choosing && passed < RULES.length) return 'Your password does not meet all the requirements yet.';
    if (choosing && password !== confirm) return 'The passwords do not match.';
    return null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setInfo(null);
    const invalid = validate();
    setError(invalid);
    if (invalid) return;
    setBusy(true);
    try {
      if (mode === 'mfa') {
        const factorId = await enabledFactorId();
        if (!factorId) throw new Error('Two-factor is not set up. Go back and sign in again.');
        await verifyCode(factorId, code);
        const restored = await restoreStudentSession();
        if (restored.kind !== 'ok') throw new Error('Could not open your account. Sign in again.');
        onSuccess(restored.session);
      } else if (mode === 'login') {
        onSuccess(await signInStudent(email, password));
      } else if (mode === 'register') {
        setStage(1);
        const { needsEmailConfirmation } = await registerStudent(fullName, email, password);
        if (needsEmailConfirmation) {
          switchTo('login');
          setInfo('Account created. Open the confirmation link we sent to your email, then sign in here.');
        } else {
          setStage(2);
          onSuccess(await signInStudent(email, password));
        }
      } else if (mode === 'reset') {
        await requestPasswordReset(email);
        setInfo('If that account exists, a reset link has been sent. Open it in this same browser.');
      } else {
        await updatePassword(password);
        window.location.replace('/');
      }
    } catch (err) {
      if (err instanceof AuthalyError && err.code === 'MFA_REQUIRED') switchTo('mfa');
      else if (mode === 'mfa' && err instanceof Error) setError(err.message);
      else setError(err instanceof AuthalyError ? err.safeMessage : toSafeMessage(err));
    } finally {
      setBusy(false);
      setStage(0);
    }
  };

  return (
    <main className="authaly-client-stage authaly-auth flex min-h-screen flex-col items-center justify-center px-4 py-8">
      <div className="authaly-client-card authaly-card-rise w-full max-w-md space-y-5 rounded-[32px] p-7 sm:p-10">
        <BrandLogo alt="" className="authaly-float mx-auto h-24 w-auto object-contain" />
        <p className="text-center text-3xl font-extrabold uppercase tracking-[0.2em] text-charcoal-950"><BrandName /></p>
        <h1 className="text-center text-xl font-bold">
          {mode === 'login' ? 'Login' : mode === 'register' ? 'Create your account' : mode === 'reset' ? 'Reset password' : mode === 'mfa' ? 'Two-factor code' : 'Set a new password'}
        </h1>

        {busy && mode === 'register' && <ProgressRing stage={stage} />}

        <form onSubmit={submit} className="space-y-3" noValidate>
          {mode === 'register' && (
            <input className={field} aria-label="Full name" placeholder="Full name" autoComplete="name" maxLength={80} value={fullName} onChange={(e) => setFullName(e.target.value)} />
          )}
          {mode === 'mfa' && (
            <input className={`${field} text-center tracking-[0.5em]`} aria-label="Authenticator code" placeholder="000000" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          )}
          {mode !== 'newPassword' && mode !== 'mfa' && (
            <input className={field} aria-label="Email" placeholder="Email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          )}
          {mode !== 'reset' && mode !== 'mfa' && (
            <div className="relative">
              <input className={`${field} pr-16`} aria-label="Password" placeholder="Password" type={show ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" className="absolute inset-y-0 right-3 text-xs font-bold text-electric-blue" aria-pressed={show} onClick={() => setShow(!show)}>
                {show ? 'Hide' : 'Show'}
              </button>
            </div>
          )}
          {choosing && (
            <>
              <input className={field} aria-label="Confirm password" placeholder="Confirm password" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              <ul className="text-xs">
                {RULES.map(([label, test]) => (
                  <li key={label} className={test(password) ? 'text-emerald-700' : 'text-slate-500'}>
                    {test(password) ? '✓' : '○'} {label}
                  </li>
                ))}
              </ul>
            </>
          )}

          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {info && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{info}</p>}

          <button type="submit" disabled={busy} className="authaly-btn-3d w-full rounded-xl bg-electric-blue px-4 py-3 text-sm font-bold text-white disabled:opacity-60">
            {busy ? 'Please wait…' : TITLES[mode]}
          </button>
        </form>

        {!busy && (
          <div className="flex flex-wrap justify-between gap-2">
            {mode === 'newPassword' || mode === 'mfa' ? (
              <button type="button" className={link} onClick={() => void (mode === 'mfa' ? signOutCurrentUser() : Promise.resolve()).then(() => window.location.replace('/'))}>Back to sign in</button>
            ) : (
              <button type="button" className={link} onClick={() => switchTo(mode === 'login' ? 'register' : 'login')}>
                {mode === 'login' ? 'Create account' : 'Back to sign in'}
              </button>
            )}
            {mode === 'login' && (
              <button type="button" className={link} onClick={() => switchTo('reset')}>Forgot password?</button>
            )}
          </div>
        )}
      </div>
      <p className="mt-5 flex justify-center gap-4 text-xs font-semibold text-white"><a href="/download" className="underline">Get the app</a><a href="/teacher" className="underline">Teacher sign in</a></p>
      <BrandFooter place="login" className="mt-3 text-center text-xs text-white/80" />
    </main>
  );
};
