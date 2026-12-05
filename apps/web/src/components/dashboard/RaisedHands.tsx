import React, { useCallback, useEffect, useState } from 'react';
import { Hand } from 'lucide-react';
import { getSupabaseClient } from '../../services/authService';

interface Raised { user_id: string; name: string }

export const RaisedHands: React.FC = () => {
  const [hands, setHands] = useState<Raised[]>([]);
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    const { client } = getSupabaseClient();
    if (!client) return;
    const { data, error } = await client.rpc('live_hands_list');
    setProblem(error ? 'Raised hands are unavailable. Run the version 15 database file.' : '');
    if (!error) setHands((data ?? []) as Raised[]);
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [load]);

  const lower = async (user: string | null) => {
    await getSupabaseClient().client?.rpc('live_lower_hand', { p_user: user });
    await load();
  };

  return (
    <div className="authaly-glass space-y-2 p-4">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-bold"><Hand className="h-5 w-5 text-amber-500" /> Raised hands ({hands.length})</h3>
        {hands.length > 0 && <button type="button" className="text-xs font-bold text-[#0055FF]" onClick={() => void lower(null)}>Lower all</button>}
      </div>
      {problem && <p role="alert" className="text-xs text-red-700">{problem}</p>}
      {hands.map((h) => (
        <div key={h.user_id} className="flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold">
          <span>{h.name}</span>
          <button type="button" className="text-xs font-bold text-[#0055FF]" onClick={() => void lower(h.user_id)}>Lower</button>
        </div>
      ))}
    </div>
  );
};
