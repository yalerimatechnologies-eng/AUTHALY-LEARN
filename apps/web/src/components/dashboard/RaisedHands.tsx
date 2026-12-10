import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Hand, Mic, MicOff, X } from 'lucide-react';
import { getSupabaseClient } from '../../services/authService';
import { listenHands, signalSpeak } from '../../services/handSignal';

interface Raised { user_id: string; name: string; allowed: boolean }

// A new raised hand shows as a card for this long. After that it waits in the list below.
const CARD_MS = 2000;

export const RaisedHands: React.FC = () => {
  const [hands, setHands] = useState<Raised[]>([]);
  const [cards, setCards] = useState<Raised[]>([]);
  const seen = useRef<Set<string>>(new Set());
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    const { client } = getSupabaseClient();
    if (!client) return;
    const { data, error } = await client.rpc('live_hand_queue');
    setProblem(error ? 'Raised hands are unavailable. Run the new database file.' : '');
    if (!error) {
      const list = (data ?? []) as Raised[];
      setHands(list);
      const now = new Set(list.map((h) => h.user_id));
      const fresh = list.filter((h) => !h.allowed && !seen.current.has(h.user_id));
      seen.current = now;
      if (fresh.length) {
        setCards((c) => [...c, ...fresh.filter((f) => !c.some((x) => x.user_id === f.user_id))]);
        fresh.forEach((f) => window.setTimeout(() => setCards((c) => c.filter((x) => x.user_id !== f.user_id)), CARD_MS));
      }
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 1500);
    // A student raising a hand shows up at once.
    const stop = listenHands({ hand: () => void load() });
    return () => { window.clearInterval(timer); stop(); };
  }, [load]);

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await getSupabaseClient().client?.rpc(name, args);
    if (result?.error) setProblem('That did not work. Try again.');
    else if (typeof args.p_user === 'string') signalSpeak(args.p_user);
    await load();
  };
  const decide = (h: Raised, accept: boolean) => {
    setCards((c) => c.filter((x) => x.user_id !== h.user_id));
    void call(accept ? 'live_allow' : 'live_lower_hand', accept ? { p_user: h.user_id, p_on: true } : { p_user: h.user_id });
  };

  return (
    <>
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[80] flex flex-col items-center gap-2 px-3" aria-live="polite">
      {cards.map((h) => (
        <div key={h.user_id} role="alert" className="pointer-events-auto w-full max-w-sm rounded-3xl bg-white p-4 text-[#0A0D14] shadow-[0_20px_60px_-15px_rgba(6,8,12,0.6)]" style={{ animation: 'authalyPop .2s ease-out' }}>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600"><Hand className="h-6 w-6" /></span>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-extrabold">{h.name}</p><p className="text-xs text-slate-500">raised a hand</p></div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => decide(h, false)} className="min-h-[44px] rounded-xl border border-slate-200 text-sm font-bold text-slate-700">Reject</button>
            <button type="button" onClick={() => decide(h, true)} className="min-h-[44px] rounded-xl bg-emerald-600 text-sm font-bold text-white">Accept</button>
          </div>
        </div>
      ))}
    </div>
    <div className="authaly-glass space-y-2 p-4">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-bold"><Hand className="h-5 w-5 text-amber-500" /> Raised hands ({hands.length})</h3>
        {hands.length > 0 && <button type="button" className="text-xs font-bold text-[#0055FF]" onClick={() => void call('live_lower_hand', { p_user: null })}>Lower all</button>}
      </div>
      {problem && <p role="alert" className="text-xs text-red-700">{problem}</p>}
      {hands.map((h) => (
        <div key={h.user_id} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${h.allowed ? 'bg-emerald-50' : 'bg-amber-50'}`}>
          <span className="min-w-0 flex-1 truncate">{h.name}</span>
          <button type="button" className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold text-white ${h.allowed ? 'bg-red-600' : 'bg-emerald-600'}`} onClick={() => void call('live_allow', { p_user: h.user_id, p_on: !h.allowed })}>
            {h.allowed ? <><MicOff className="h-3.5 w-3.5" /> Stop</> : <><Mic className="h-3.5 w-3.5" /> Let speak</>}
          </button>
          <button type="button" aria-label={`Lower ${h.name}'s hand`} onClick={() => void call('live_lower_hand', { p_user: h.user_id })}><X className="h-4 w-4" /></button>
        </div>
      ))}
    </div>
    </>
  );
};
