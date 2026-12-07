import React, { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { alertState, turnOnAlerts, type AlertState } from '../services/alerts';

const SKIP = 'authaly.alerts.skip';

// One small bar that asks, once, to show new messages on the phone while the app is in the background.
export const AlertsPrompt: React.FC = () => {
  const [state, setState] = useState<AlertState | null>(null);
  const [skip, setSkip] = useState(() => { try { return localStorage.getItem(SKIP) === '1'; } catch { return false; } });
  useEffect(() => { void alertState().then(setState); }, []);
  if (state !== 'off' || skip) return null;
  return (
    <div role="status" className="flex items-center gap-2 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900">
      <BellRing className="h-4 w-4 shrink-0" />
      <span className="flex-1">Get an alert when a new message comes.</span>
      <button type="button" onClick={() => void turnOnAlerts().then(setState)} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white">Turn on</button>
      <button type="button" aria-label="Not now" onClick={() => { try { localStorage.setItem(SKIP, '1'); } catch { /* optional */ } setSkip(true); }} className="p-1"><X className="h-4 w-4" /></button>
    </div>
  );
};
export default AlertsPrompt;
