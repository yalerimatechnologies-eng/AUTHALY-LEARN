import React, { useCallback, useEffect, useState } from 'react';
import { Hand, Mic, MicOff, X } from 'lucide-react';
import { getSupabaseClient } from '../../services/authService';

interface Raised { user_id: string; name: string; allowed: boolean }

export const RaisedHands: React.FC = () => {
  const [hands, setHands] = useState<Raised[]>([]);
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    const { client } = getSupabaseClient();
    if (!client) return;
    const { data, error } = await client.rpc('live_hand_queue');
    setProblem(error ? 'Raised hands are unavailable. Run the new database file.' : '');
    if (!error) setHands((data ?? []) as Raised[]);
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [load]);

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await getSupabaseClient().client?.rpc(name, args);
    if (result?.error) setProblem('That did not work. Try again.');
    await load();
  };

  return (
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
  );
};
