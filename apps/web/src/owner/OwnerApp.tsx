import React, { useCallback, useEffect, useState } from 'react';
import { OwnerLogin } from './OwnerLogin';
import { OwnerConsole, OverviewSkeleton } from './OwnerConsole';
import { hasOwnerSession, signOutOwner } from './ownerService';
import './owner.css';

const IDLE_MS = 15 * 60 * 1000;
const SEEN = 'authaly.owner.lastSeen';
const readSeen = () => { try { return Number(sessionStorage.getItem(SEEN)) || 0; } catch { return 0; } };
const writeSeen = (t: number) => { try { sessionStorage.setItem(SEEN, String(t)); } catch { /* blocked */ } };

const OwnerApp: React.FC = () => {
  const [state, setState] = useState<'checking' | 'out' | 'in' | 'error'>('checking');
  const [notice, setNotice] = useState('');

  const check = useCallback(() => {
    setState('checking');
    hasOwnerSession()
      .then(async (ok) => {
        // The idle limit also applies across a refresh.
        if (ok && readSeen() && Date.now() - readSeen() > IDLE_MS) {
          await signOutOwner();
          setNotice('Signed out after 15 minutes of inactivity.');
          return setState('out');
        }
        return setState(ok ? 'in' : 'out');
      })
      .catch((e: Error) => { setNotice(e.message); setState('error'); });
  }, []);

  useEffect(() => { document.title = 'Authaly Owner Maintenance'; check(); }, [check]);

  const signOut = useCallback(async (message: string) => {
    writeSeen(0);
    try { sessionStorage.removeItem('authaly.owner.editing'); } catch { /* blocked */ }
    await signOutOwner().catch(() => undefined);
    setNotice(message);
    setState('out');
  }, []);

  // Sign out after 15 minutes without input. Timestamps survive background-tab throttling.
  useEffect(() => {
    if (state !== 'in') return undefined;
    let last = Date.now();
    writeSeen(last);
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    const expired = () => Date.now() - last > IDLE_MS;
    const touch = () => { if (expired()) void signOut('Signed out after 15 minutes of inactivity.'); else { last = Date.now(); writeSeen(last); } };
    events.forEach((e) => window.addEventListener(e, touch, true));
    const timer = window.setInterval(() => { if (expired()) void signOut('Signed out after 15 minutes of inactivity.'); }, 15000);
    return () => { events.forEach((e) => window.removeEventListener(e, touch, true)); window.clearInterval(timer); };
  }, [state, signOut]);

  if (state === 'checking') {
    return (
      <div className="ow-console" role="status" aria-label="Checking your session">
        <div className="ow-nav"><i className="ow-skel" /><i className="ow-skel" /><i className="ow-skel" /></div>
        <div className="ow-main"><OverviewSkeleton /></div>
      </div>
    );
  }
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
