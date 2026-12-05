import React, { useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { OWNER_PORTAL_EMAIL } from '@authaly/shared';
import { codeStep, passwordStep, signOutOwner, type SecondFactor } from './ownerService';

export const OwnerLogin: React.FC<{ notice: string; onSuccess: () => void }> = ({ notice, onSuccess }) => {
  const [email, setEmail] = useState<string>(OWNER_PORTAL_EMAIL);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [factor, setFactor] = useState<SecondFactor | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!factor) {
      if (!email.trim() || !password) return setError('Enter your email and password.');
      return void run(async () => { setFactor(await passwordStep(email, password)); setPassword(''); });
    }
    if (!/^\d{6}$/.test(code)) return setError('Enter the 6-digit code from your authenticator app.');
    return void run(async () => { await codeStep(factor.factorId, code); onSuccess(); });
  };

  const cancel = () => void run(async () => { await signOutOwner(); setFactor(null); setCode(''); });

  return (
    <main className="ow-stage">
      <div className="ow-scene">
        <form className="ow-card" onSubmit={submit} noValidate>
          <img className="ow-logo" src="/brand/autar-logo-192.webp" width="88" height="88" alt="Authaly" fetchPriority="high" />
          <h1>{factor ? (factor.setup ? 'Set up two-step verification' : 'Enter your code') : 'Owner Maintenance'}</h1>
          {notice && !factor && <p className="ow-note" role="status">{notice}</p>}

          {!factor && (
            <>
              <label htmlFor="ow-email">Email</label>
              <input id="ow-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
              <label htmlFor="ow-password">Password</label>
              <div className="ow-secret">
                <input id="ow-password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </>
          )}

          {factor?.setup && (
            <div className="ow-setup">
              <img src={factor.setup.qr} width="176" height="176" alt="QR code for your authenticator app" />
              <a href={factor.setup.uri}>Open in an authenticator on this phone</a>
              <span>Or type this key into the app:</span>
              <code>{factor.setup.secret}</code>
            </div>
          )}

          {factor && (
            <>
              <label htmlFor="ow-code">6-digit code</label>
              <input id="ow-code" className="ow-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </>
          )}

          {error && <p className="ow-error" role="alert">{error}</p>}
          <button type="submit" className="ow-btn" disabled={busy}>
            {busy && <Loader2 size={18} className="ow-spin" />}
            {factor ? 'Verify and continue' : 'Login'}
          </button>
          {factor && <button type="button" className="ow-link" disabled={busy} onClick={cancel}>Cancel sign in</button>}
        </form>
      </div>
    </main>
  );
};
