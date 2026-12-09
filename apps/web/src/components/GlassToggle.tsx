import React, { useEffect, useState } from 'react';
import { Droplets } from 'lucide-react';
import { applyGlass, currentGlass } from '../services/liquidGlass';

function useGlass(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(currentGlass() === 'on');
  useEffect(() => {
    const sync = () => setOn(currentGlass() === 'on');
    window.addEventListener('authaly-glass', sync);
    return () => window.removeEventListener('authaly-glass', sync);
  }, []);
  return [on, (v: boolean) => applyGlass(v ? 'on' : 'off')];
}

/** Small icon for the top bar of every dashboard. */
export const GlassToggle: React.FC = () => {
  const [on, set] = useGlass();
  return (
    <button type="button" aria-label={on ? 'Liquid Glass is on. Turn it off' : 'Liquid Glass is off. Turn it on'} aria-pressed={on} onClick={() => set(!on)}
      className={`flex h-9 w-9 items-center justify-center rounded-full ${on ? 'text-[#0055FF]' : 'text-slate-400'}`}>
      <Droplets className="h-5 w-5" />
    </button>
  );
};

/** Clear labelled setting for the profile page. */
export const GlassSetting: React.FC = () => {
  const [on, set] = useGlass();
  return (
    <section className="authaly-glass space-y-2 p-5" aria-label="Liquid Glass">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#0055FF]/10 text-[#0055FF]"><Droplets className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">Liquid Glass: {on ? 'ON' : 'OFF'}</h2>
          <p className="text-xs text-slate-500">{on ? 'See-through glass surfaces with soft motion.' : 'Plain solid surfaces. Same layout and features.'}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label="Liquid Glass" onClick={() => set(!on)}
          className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${on ? 'bg-[#0055FF]' : 'bg-slate-300'}`}>
          <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-7' : 'left-1'}`} />
        </button>
      </div>
    </section>
  );
};
