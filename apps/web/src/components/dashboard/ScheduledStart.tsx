import React, { useEffect, useRef, useState } from 'react';
import { Clock, Loader2, Radio } from 'lucide-react';
import { getSupabaseClient } from '../../services/authService';
import { dueClass, markStarted, type DueClass } from '../../services/liveSchedule';
import type { LiveMode } from '../../services/liveAudio';

const WARN_SECONDS = 10;
const SNOOZE_MS = 10 * 60 * 1000;

// Runs on the teacher's phone while the dashboard is open. When a planned class is due it counts down 10 seconds and
// then starts the class. The teacher can start at once, or wait 10 minutes. The server never starts a class: the sound
// and picture come from this phone, so this phone must be open.
export const ScheduledStart: React.FC<{ isBroadcasting: boolean; onStart: (mode: LiveMode) => Promise<boolean> }> = ({ isBroadcasting, onStart }) => {
  const [due, setDue] = useState<DueClass | null>(null);
  const [left, setLeft] = useState(WARN_SECONDS);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const snoozed = useRef<Map<string, number>>(new Map());
  const held = useRef<string | null>(null); // the class on screen now
  const starting = useRef(false);

  useEffect(() => {
    let alive = true;
    const check = () => {
      if (starting.current || document.visibilityState === 'hidden') return;
      void dueClass().then((d) => {
        if (!alive || starting.current) return;
        if (!d.due || !d.id) { if (!held.current) setDue(null); return; }
        if (held.current === d.id) { setDue((prev) => (prev ? { ...prev, live: d.live } : prev)); return; }
        if ((snoozed.current.get(d.id) ?? 0) > Date.now()) return;
        held.current = d.id;
        setDue(d); setLeft(WARN_SECONDS); setProblem('');
      }, () => undefined);
    };
    check();
    const t = window.setInterval(check, 10000);
    document.addEventListener('visibilitychange', check);
    return () => { alive = false; window.clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, []);

  const id = due?.id ?? null;
  const live = Boolean(due?.live) || isBroadcasting;

  const go = async () => {
    if (!due || !due.id || starting.current) return;
    starting.current = true; setBusy(true); setProblem('');
    try {
      const { client } = getSupabaseClient();
      // A class planned for one student is opened only to that student.
      if (due.onlyUser) await client?.rpc('live_audience_save', { p_everyone: false, p_ids: [due.onlyUser] });
      if (await onStart(due.mode === 'audio' ? 'audio' : 'video')) {
        await markStarted(due.id);
        held.current = null; setDue(null);
      } else setProblem('The class could not start. Allow the microphone and camera, then tap Start now.');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The class could not start.');
    } finally {
      starting.current = false; setBusy(false);
    }
  };
  const goRef = useRef(go);
  goRef.current = go;

  // The countdown stops while a class is on, while starting, and after a problem (the teacher then decides).
  useEffect(() => {
    if (!id || live || problem || busy) return undefined;
    const t = window.setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => window.clearInterval(t);
  }, [id, live, problem, busy]);
  useEffect(() => {
    if (id && !live && !problem && !busy && left === 0) void goRef.current();
  }, [id, live, problem, busy, left]);

  if (!due || !id) return null;
  const later = () => { snoozed.current.set(id, Date.now() + SNOOZE_MS); held.current = null; setDue(null); setProblem(''); };

  return (
    <div role="alertdialog" aria-label="A planned class is starting" className="fixed inset-x-3 top-3 z-[60] mx-auto max-w-md rounded-2xl bg-[#06080C] p-4 text-white shadow-2xl">
      <p className="flex items-center gap-2 text-sm font-bold"><Clock className="h-5 w-5 text-[#00C8FF]" /> {live ? 'A planned class is due' : 'Class starting'}</p>
      <p className="mt-1 text-base font-extrabold">{due.title}</p>
      {live ? (
        <p className="mt-1 text-xs text-white/80">You are already live. End your class when you are ready, then start this one.</p>
      ) : busy ? (
        <p className="mt-1 flex items-center gap-2 text-xs text-white/80"><Loader2 className="h-4 w-4 animate-spin" /> Starting the class…</p>
      ) : problem ? (
        <p role="alert" className="mt-1 text-xs text-amber-300">{problem}</p>
      ) : (
        <p className="mt-1 text-xs text-white/80">Going live in {left} second{left === 1 ? '' : 's'}.</p>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={later} disabled={busy} className="min-h-[44px] rounded-xl bg-white/15 text-sm font-bold disabled:opacity-40">Wait 10 minutes</button>
        {!live && <button type="button" disabled={busy} onClick={() => void go()} className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-red-600 text-sm font-bold disabled:opacity-40"><Radio className="h-4 w-4" /> Start now</button>}
      </div>
    </div>
  );
};
export default ScheduledStart;
