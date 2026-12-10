import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { OWNER_PATH } from '../services/ownerService';
import { listenLive, maintenanceStatus, type Maintenance } from '../services/noticeService';
import { BrandFooter, BrandLogo } from './Brand';

// A friendly cat in a hard hat. Pure drawing, nothing to download. Movement stops for people who asked for less motion.
const Cat: React.FC = () => (
  <svg viewBox="0 0 240 250" role="img" aria-label="A cat in a yellow hard hat fixing things" className="mt-cat">
    <g className="mt-gear"><circle cx="190" cy="60" r="26" fill="none" stroke="#3B82F6" strokeWidth="8" strokeDasharray="10 7" /><circle cx="190" cy="60" r="9" fill="#3B82F6" /></g>
    <g className="mt-gear mt-gear-b"><circle cx="46" cy="190" r="18" fill="none" stroke="#38BDF8" strokeWidth="6" strokeDasharray="7 6" /><circle cx="46" cy="190" r="6" fill="#38BDF8" /></g>
    <path className="mt-tail" d="M168 200 C 226 196 232 140 204 128" fill="none" stroke="#B9C4D6" strokeWidth="16" strokeLinecap="round" />
    <ellipse cx="120" cy="196" rx="56" ry="44" fill="#CBD5E4" />
    <ellipse cx="120" cy="206" rx="32" ry="30" fill="#EEF2F8" />
    <ellipse cx="92" cy="236" rx="18" ry="9" fill="#B9C4D6" /><ellipse cx="148" cy="236" rx="18" ry="9" fill="#B9C4D6" />
    <polygon points="76,92 82,44 114,76" fill="#CBD5E4" /><polygon points="164,92 158,44 126,76" fill="#CBD5E4" />
    <polygon points="84,82 87,58 102,74" fill="#7DA7F5" /><polygon points="156,82 153,58 138,74" fill="#7DA7F5" />
    <circle cx="120" cy="112" r="48" fill="#D9E1EE" />
    <path d="M78 74 Q120 24 162 74 Z" fill="#FFC21A" /><rect x="70" y="70" width="100" height="12" rx="6" fill="#F59E0B" /><rect x="112" y="40" width="16" height="30" rx="4" fill="#FFD95A" />
    <g className="mt-eyes"><ellipse cx="102" cy="112" rx="6" ry="9" fill="#0A1224" /><ellipse cx="138" cy="112" rx="6" ry="9" fill="#0A1224" /><circle cx="104" cy="108" r="2" fill="#fff" /><circle cx="140" cy="108" r="2" fill="#fff" /></g>
    <polygon points="114,126 126,126 120,134" fill="#F58BA4" />
    <path d="M120 134 Q112 144 104 138 M120 134 Q128 144 136 138" fill="none" stroke="#0A1224" strokeWidth="2.5" strokeLinecap="round" />
    <g stroke="#8D9BB3" strokeWidth="2" strokeLinecap="round"><path d="M92 130 L62 124 M92 136 L62 140 M148 130 L178 124 M148 136 L178 140" /></g>
    <g className="mt-wrench"><rect x="160" y="150" width="10" height="56" rx="5" fill="#94A3B8" /><circle cx="165" cy="148" r="13" fill="none" stroke="#94A3B8" strokeWidth="8" /></g>
    <circle cx="156" cy="190" r="10" fill="#D9E1EE" />
  </svg>
);

export const MaintenanceScreen: React.FC<{ m: Maintenance; onRetry: () => void; busy: boolean }> = ({ m, onRetry, busy }) => (
  <main className="mt-page" role="alert" aria-live="polite">
    <div className="mt-bg" aria-hidden="true"><span className="mt-orb mt-orb-a" /><span className="mt-orb mt-orb-b" /></div>
    <div className="mt-card">
      <BrandLogo alt="" width={64} height={64} className="mt-logo" />
      <Cat />
      <h1 className="mt-title">{m.title || 'We are in maintenance'}</h1>
      {m.reason && <p className="mt-reason">{m.reason}</p>}
      {m.backAt && <p className="mt-back">Expected back: <b>{m.backAt}</b></p>}
      <p className="mt-small">Your account and your work are safe. This page checks again by itself.</p>
      <button type="button" onClick={onRetry} disabled={busy} className="mt-btn"><RefreshCw className={`mt-btn-icon ${busy ? 'animate-spin' : ''}`} /> Check again</button>
      <BrandFooter place="maintenance" className="mt-foot" />
    </div>
  </main>
);

// While maintenance is on, every dashboard and sign-in page shows the screen above.
// The owner entrance and the download page stay open so the owner can switch it off.
// This blocks the app screens. It is not a lock on the database.
export const MaintenanceGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const path = typeof window !== 'undefined' ? window.location.pathname : '/';
  const open = path === OWNER_PATH || path.startsWith(`${OWNER_PATH}/`) || path === '/download' || path === '/download/' || path === '/release-notes' || path === '/release-notes/';
  const [m, setM] = useState<Maintenance | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    const s = await maintenanceStatus();
    if (s) setM(s);
    setBusy(false);
  }, []);

  useEffect(() => {
    if (open) return undefined;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60000);
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', visible);
    const stop = listenLive((e) => { if (e === 'maintenance') void refresh(); });
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', visible); stop(); };
  }, [open, refresh]);

  if (!open && m?.on) return <MaintenanceScreen m={m} onRetry={() => void refresh()} busy={busy} />;
  return <>{children}</>;
};
export default MaintenanceGate;
