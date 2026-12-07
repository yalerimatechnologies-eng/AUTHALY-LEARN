import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { fetchLatestRelease, isCompatible, isNativeApp, isNewer, logReleaseEvent, type LatestRelease } from '../services/releaseService';

const LAST = 'authaly.update.lastcheck';
const SKIP = 'authaly.update.skipped';

// Inside the Android app only. A small bar, never a pop-up, so a class or a quiz is never interrupted.
// Android does not allow silent installs, so the person always taps through to the download page.
export const UpdateBanner: React.FC = () => {
  const [release, setRelease] = useState<LatestRelease | null>(null);
  const [mandatory, setMandatory] = useState(false);

  useEffect(() => {
    if (!isNativeApp()) return;
    let off = false;
    void (async () => {
      const r = await fetchLatestRelease(false);
      if (off) return;
      if (r.kind === 'error') { logReleaseEvent('check_fail', null, r.reason); return; } // offline: stay quiet, nothing is blocked
      if (r.kind !== 'ok') return;
      const p = r.policy;
      if (p && (!p.updatesEnabled || !p.checkOnStart)) {
        let last = 0; try { last = Number(localStorage.getItem(LAST) ?? 0); } catch { /* optional */ }
        if (!p.updatesEnabled || Date.now() - last < (p.checkIntervalHours ?? 12) * 3600000) return;
      }
      try { localStorage.setItem(LAST, String(Date.now())); } catch { /* optional */ }
      logReleaseEvent('check', r.release);
      if (!isNewer(r.release)) return;
      if (!isCompatible(r.release)) { logReleaseEvent('incompatible', r.release); return; }
      let skipped = ''; try { skipped = localStorage.getItem(SKIP) ?? ''; } catch { /* optional */ }
      if (skipped === r.release.tag && !r.release.mandatory) return;
      setMandatory(Boolean(r.release.mandatory));
      setRelease(r.release);
    })();
    return () => { off = true; };
  }, []);

  if (!release) return null;
  const hide = () => { try { localStorage.setItem(SKIP, release.tag); } catch { /* optional */ } setRelease(null); };
  return (
    <div role="status" className="flex items-center gap-2 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-900">
      <Download className="h-4 w-4 shrink-0" />
      <span className="flex-1">{mandatory ? 'Please update: ' : 'New version '}{release.tag} is ready.</span>
      <a href="https://authaly-learn-yalerima-2026.web.app/download" target="_blank" rel="noreferrer" className="rounded-lg bg-[#0055FF] px-3 py-1.5 text-xs font-bold text-white">Update</a>
      {!mandatory && <button type="button" aria-label="Hide update notice" onClick={hide} className="p-1"><X className="h-4 w-4" /></button>}
    </div>
  );
};
export default UpdateBanner;
