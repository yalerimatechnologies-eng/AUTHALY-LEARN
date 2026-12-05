import React, { useCallback, useEffect, useState } from 'react';
import { OwnerLogin } from './OwnerLogin';
import { OwnerConsole } from './OwnerConsole';
import { hasOwnerSession, signOutOwner } from './ownerService';
import './owner.css';

const IDLE_MS = 15 * 60 * 1000;

const OwnerApp: React.FC = () => {
  const [state, setState] = useState<'checking' | 'out' | 'in' | 'error'>('checking');
  const [notice, setNotice] = useState('');

  const check = useCallback(() => {
    setState('checking');
    hasOwnerSession()
      .then((ok) => setState(ok ? 'in' : 'out'))
      .catch((e: Error) => { setNotice(e.message); setState('error'); });
  }, []);

  useEffect(() => { document.title = 'Authaly Owner Maintenance'; check(); }, [check]);

  const signOut = useCallback(async (message: string) => {
    await signOutOwner().catch(() => undefined);
    setNotice(message);
    setState('out');
  }, []);

  // Sign out after 15 minutes without input. Timestamps survive background-tab throttling.
  useEffect(() => {
    if (state !== 'in') return undefined;
    let last = Date.now();
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    const expired = () => Date.now() - last > IDLE_MS;
    const touch = () => { if (expired()) void signOut('Signed out after 15 minutes of inactivity.'); else last = Date.now(); };
    events.forEach((e) => window.addEventListener(e, touch, true));
    const timer = window.setInterval(() => { if (expired()) void signOut('Signed out after 15 minutes of inactivity.'); }, 15000);
    return () => { events.forEach((e) => window.removeEventListener(e, touch, true)); window.clearInterval(timer); };
  }, [state, signOut]);

  if (state === 'checking') return <p role="status" className="ow-wait">Checking your session…</p>;
  if (state === 'error') {
    return (
      <div className="ow-wait" role="alert">
        <p>Could not check your session. {notice}</p>
        <button type="button" className="ow-btn" onClick={check}>Try again</button>
      </div>
    );
  }
  if (state === 'out') return <OwnerLogin notice={notice} onSuccess={() => { setNotice(''); setState('in'); }} />;
  return <OwnerConsole onSignOut={() => void signOut('You are signed out.')} />;
};

export default OwnerApp;
