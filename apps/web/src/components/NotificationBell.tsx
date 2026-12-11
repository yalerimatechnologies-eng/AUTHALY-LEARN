import { confirmDialog } from '../services/dialog';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Trash2 } from 'lucide-react';
import { getSupabaseClient } from '../services/authService';

interface Notice {
  id: string;
  title: string;
  body: string;
  tab: string;
  created_at: string;
  read_at: string | null;
}

function readPref(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writePref(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

import { isQuiet } from '../services/quiet';

// Two-tone chime. Browsers stay silent until the user has touched the page.
function chime(volume: number): void {
  if (volume <= 0 || isQuiet()) return;
  try {
    const ctx = new AudioContext();
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.value = volume * 0.3;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.15);
      osc.stop(ctx.currentTime + i * 0.15 + 0.12);
    });
    window.setTimeout(() => void ctx.close(), 600);
  } catch {
    // Audio unavailable; the badge still shows.
  }
}

export const NotificationBell: React.FC<{ onOpen: (tab: string) => void }> = ({ onOpen }) => {
  const [items, setItems] = useState<Notice[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [problem, setProblem] = useState('');
  const [history, setHistory] = useState(false);
  const [volume, setVolume] = useState(() => Number(readPref('authaly.volume') ?? '0.5'));
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxH: number } | null>(null);

  // The list opens right under the bell on every screen: phone, tablet or computer, with or without a notch.
  const place = useCallback(() => {
    const b = btnRef.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const width = Math.min(384, vw - 16);
    const left = Math.min(Math.max(8, r.right - width), vw - width - 8);
    const top = Math.min(Math.max(8, r.bottom + 8), Math.max(8, vh - 160));
    setPos({ top, left, width, maxH: Math.max(160, vh - top - 12) });
  }, []);
  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    place();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsOpen(false); };
    window.addEventListener('resize', place);
    window.addEventListener('orientationchange', place);
    window.addEventListener('scroll', place, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('orientationchange', place);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, place]);

  const load = useCallback(async () => {
    const { client } = getSupabaseClient();
    if (!client) return;
    const [list, unread] = await Promise.all([
      client.from('notifications').select('id, title, body, tab, created_at, read_at').order('created_at', { ascending: false }).limit(30),
      client.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null),
    ]);
    const failure = list.error ?? unread.error;
    if (failure) {
      setProblem(`Notifications unavailable: ${failure.message}`);
      return;
    }
    setProblem('');
    setItems((list.data ?? []) as Notice[]);
    setUnreadCount(unread.count ?? 0);
  }, []);

  useEffect(() => {
    const { client } = getSupabaseClient();
    if (!client) return undefined;
    void load();
    // RLS limits realtime events to this user's own rows.
    const channel = client
      .channel(`notifications-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'notifications' }, () => void load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, () => {
        chime(volumeRef.current);
        void load();
      })
      .subscribe();
    const timer = window.setInterval(() => void load(), 60000);
    return () => {
      window.clearInterval(timer);
      void client.removeChannel(channel);
    };
  }, [load]);

  const markRead = async (id: string | null) => {
    const { client } = getSupabaseClient();
    if (!client) return;
    const { error } = await client.rpc('mark_notifications_read', { p_id: id });
    if (error) setProblem(error.message);
    else await load();
  };

  const remove = async (id: string | null) => {
    const { client } = getSupabaseClient();
    if (!client) return;
    const { error } = await client.rpc('delete_notifications', { p_id: id });
    if (error) setProblem(error.message);
    else await load();
  };

  const shown = items.filter((n) => Boolean(n.read_at) === history);
  const tabStyle = (active: boolean) => `flex-1 rounded-full py-1 text-xs font-bold ${active ? 'bg-[#0055FF] text-white' : 'bg-slate-100'}`;

  return (
    <div className="relative inline-block text-left">
      <button ref={btnRef} type="button" className="relative grid h-10 w-10 place-items-center rounded-full" aria-label={`Notifications, ${unreadCount} unread`} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <Bell className="h-6 w-6" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>
      {isOpen && pos && createPortal(
        <>
          <button type="button" tabIndex={-1} aria-label="Close notifications" className="fixed inset-0 z-40 cursor-default bg-transparent" onClick={() => setIsOpen(false)} />
          <div className="fixed z-50 overflow-y-auto rounded-2xl border border-silver-300 bg-white p-3 text-sm font-normal text-charcoal-950 shadow-xl" style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxH }}>
          <div className="flex items-center justify-between pb-2">
            <span className="font-bold">Notifications</span>
            <button type="button" className="text-xs font-bold text-electric-blue disabled:opacity-40" disabled={unreadCount === 0} onClick={() => void markRead(null)}>Mark all read</button>
          </div>
          <div className="flex items-center gap-2 pb-2 text-xs">
            <label htmlFor="notice-volume">Sound</label>
            <input id="notice-volume" type="range" min="0" max="1" step="0.1" value={volume} onChange={(e) => { setVolume(Number(e.target.value)); writePref('authaly.volume', e.target.value); }} />
            <button type="button" className="font-bold text-electric-blue" onClick={() => chime(volume)}>Test</button>
          </div>
          {problem && <p role="alert" className="py-2 text-red-700">{problem} <button type="button" className="font-bold underline" onClick={() => void load()}>Retry</button></p>}
          <div className="flex gap-2 pb-2">
            <button type="button" className={tabStyle(!history)} onClick={() => setHistory(false)}>New</button>
            <button type="button" className={tabStyle(history)} onClick={() => setHistory(true)}>History</button>
          </div>
          {history && shown.length > 0 && (
            <button type="button" className="pb-2 text-xs font-bold text-red-600" onClick={() => { void confirmDialog({ title: 'Delete history?', message: 'Everything in your notification history will be deleted. This cannot be undone.', confirmLabel: 'Delete', tone: 'danger' }).then((ok) => { if (ok) void remove(null); }); }}>Delete history</button>
          )}
          {!problem && shown.length === 0 && <p className="py-4 text-center text-slate-500">{history ? 'No history.' : 'Nothing new.'}</p>}
          {shown.map((n) => (
            <div key={n.id} className="flex items-start gap-2 border-t border-silver-200 py-2">
              <button
                type="button"
                className={`min-w-0 flex-1 text-left ${n.read_at ? 'opacity-70' : 'font-semibold'}`}
                onClick={() => { void markRead(n.id); setIsOpen(false); onOpen(n.tab); }}
              >
                <span className="block">{n.title}</span>
                {n.body && <span className="block break-words text-xs font-normal">{n.body}</span>}
                <span className="block text-[11px] font-normal text-slate-500">{new Date(n.created_at).toLocaleString()}</span>
              </button>
              <button type="button" aria-label="Delete notification" className="p-1 text-red-600" onClick={() => void remove(n.id)}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
};
