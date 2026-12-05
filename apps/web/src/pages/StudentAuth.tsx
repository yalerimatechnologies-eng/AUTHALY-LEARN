import React, { useState } from 'react';
import { AuthalyError, toSafeMessage, ROUTES } from '@authaly/shared';
import { registerStudent, signInStudent, type StudentSession } from '../services/authService';

interface Props {
  initialNotice?: string | null;
  onSuccess: (session: StudentSession) => void;
}

export const StudentAuth: React.FC<Props> = ({ initialNotice = null, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>(
    window.location.pathname === ROUTES.studentRegister ? 'register' : 'login'
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialNotice);
  const [info, setInfo] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === 'register') {
        const { needsEmailConfirmation } = await registerStudent(fullName, email, password);
        if (needsEmailConfirmation) {
          setInfo('Account created. Check your email to confirm it, then sign in.');
          setMode('login');
          setPassword('');
          return;
        }
      }
      onSuccess(await signInStudent(email, password));
    } catch (err) {
      setError(err instanceof AuthalyError ? err.safeMessage : toSafeMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const field =
    'w-full min-h-[48px] rounded-xl border border-[#E2E8F0] bg-white px-4 text-base text-[#0A0D14] focus:outline-none focus:ring-2 focus:ring-[#0055FF]';

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-4">
      <div className="w-full max-w-md rounded-3xl bg-white border border-[#E2E8F0] shadow-sm p-6 sm:p-8">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-extrabold tracking-tight text-[#06080C]">Authaly</h1>
          <p className="text-sm text-[#64748B] mt-1">
            {mode === 'login' ? 'Sign in to your learning space' : 'Create your student account'}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4" noValidate>
          {mode === 'register' && (
            <label className="block">
              <span className="text-xs font-semibold text-[#0A0D14]">Full name</span>
              <input className={field} value={fullName} autoComplete="name" onChange={(e) => setFullName(e.target.value)} />
            </label>
          )}
          <label className="block">
            <span className="text-xs font-semibold text-[#0A0D14]">Email</span>
            <input className={field} type="email" value={email} autoComplete="email" inputMode="email" onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-[#0A0D14]">Password</span>
            <input
              className={field}
              type="password"
              value={password}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {error && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
          {info && <p role="status" className="text-sm text-[#0A0D14] bg-[#EEF4FF] rounded-xl px-3 py-2">{info}</p>}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] rounded-xl bg-[#0055FF] text-white font-semibold disabled:opacity-60"
          >
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError(null);
            setInfo(null);
          }}
          className="mt-4 w-full min-h-[44px] text-sm font-semibold text-[#0055FF]"
        >
          {mode === 'login' ? 'New here? Create an account' : 'Already registered? Sign in'}
        </button>
        <p className="mt-4 text-center text-[11px] text-[#64748B]">Powered by Yalerima Technologies Limited</p>
      </div>
    </main>
  );
};
