import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Search, UserCheck, Users, X } from 'lucide-react';
import { getSupabaseClient } from '../../services/authService';
import { fetchClientDirectory, type ClientProfile } from '../../services/clientDirectoryService';

export interface AudienceSummary { live: boolean; everyone: boolean; count: number | null }
interface Saved { live: boolean; everyone: boolean; ids: string[] }

const needsFile = (m: string) => /does not exist|schema cache|Could not find/i.test(m);
const FILE_HINT = 'The live-class database file (025) has not been run yet. Run it in Supabase, then try again.';

/** What is chosen now: for the class that is on, or for the one that will start next. */
export async function loadAudience(): Promise<Saved> {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  const { data, error } = await client.rpc('live_audience_get');
  if (error) throw new Error(needsFile(error.message) ? FILE_HINT : error.message);
  const d = data as { live?: boolean; everyone?: boolean; ids?: string[] } | null;
  return { live: Boolean(d?.live), everyone: d?.everyone !== false, ids: Array.isArray(d?.ids) ? d.ids : [] };
}

export const audienceText = (a: AudienceSummary | null): string =>
  !a || a.everyone ? 'Everyone can join' : `${a.count ?? 0} chosen student${a.count === 1 ? '' : 's'} can join`;

// The administrator picks who may join a live class: everyone, or only chosen students (with Select all and Clear).
export const LiveAudienceCard: React.FC<{ open: boolean; onClose: () => void; onSaved: (s: AudienceSummary) => void }> = ({ open, onClose, onSaved }) => {
  const [students, setStudents] = useState<ClientProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState('');
  const [everyone, setEveryone] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [live, setLive] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setLoading(true); setProblem(''); setQ('');
    Promise.all([fetchClientDirectory(), loadAudience()]).then(
      ([list, saved]) => {
        if (!alive) return;
        const active = list.filter((s) => s.accountStatus === 'active');
        setStudents(active);
        setEveryone(saved.everyone);
        setLive(saved.live);
        const known = new Set(active.map((s) => s.id));
        setPicked(new Set(saved.ids.filter((id) => known.has(id))));
        setLoading(false);
      },
      (e: unknown) => { if (alive) { setProblem(e instanceof Error ? e.message : 'Could not load the students.'); setLoading(false); } },
    );
    const timer = window.setTimeout(() => first.current?.focus(), 60);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [open]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return students
      .filter((s) => !t || s.fullName.toLowerCase().includes(t) || s.email.toLowerCase().includes(t))
      .sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || a.fullName.localeCompare(b.fullName));
  }, [students, q]);

  if (!open) return null;

  const allShown = shown.length > 0 && shown.every((s) => picked.has(s.id));
  const setMany = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const toggle = (id: string) => setMany([id], !picked.has(id));
  const canSave = !busy && !loading && (everyone || picked.size > 0);

  const save = async () => {
    const { client } = getSupabaseClient();
    if (!client) return;
    setBusy(true); setProblem('');
    const { data, error } = await client.rpc('live_audience_save', { p_everyone: everyone, p_ids: everyone ? [] : [...picked] });
    setBusy(false);
    if (error) { setProblem(needsFile(error.message) ? FILE_HINT : error.message); return; }
    const d = data as { live?: boolean; everyone?: boolean; count?: number | null } | null;
    onSaved({ live: Boolean(d?.live), everyone: d?.everyone !== false, count: typeof d?.count === 'number' ? d.count : null });
    onClose();
  };

  const seg = (on: boolean) => `flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl text-sm font-bold ${on ? 'bg-white text-[#0055FF] shadow' : 'text-slate-600'}`;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-900/60 p-3 backdrop-blur-sm sm:items-center"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="audience-title" className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white text-[#0A0D14] shadow-[0_30px_80px_-20px_rgba(6,8,12,0.65)]">
        <div className="flex items-start gap-3 bg-gradient-to-b from-[#0055FF]/10 to-transparent p-5 pb-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-[#0055FF]"><UserCheck className="h-6 w-6" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="audience-title" className="text-lg font-extrabold leading-tight">Who can join this class?</h2>
            <p className="mt-0.5 text-xs text-slate-600">{live ? 'The class is on. Changes reach students at once.' : 'Your choice is used when you go live.'}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>

        <div className="space-y-3 overflow-y-auto px-5 pb-4">
          <div role="group" aria-label="Audience" className="flex gap-1 rounded-2xl bg-slate-100 p-1">
            <button ref={first} type="button" aria-pressed={everyone} onClick={() => setEveryone(true)} className={seg(everyone)}><Users className="h-4 w-4" /> Everyone</button>
            <button type="button" aria-pressed={!everyone} onClick={() => setEveryone(false)} className={seg(!everyone)}><UserCheck className="h-4 w-4" /> Chosen students</button>
          </div>

          {loading && <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading students…</p>}

          {!loading && everyone && (
            <p className="rounded-2xl bg-blue-50 p-4 text-sm text-[#0A2A6B]">All {students.length} active student{students.length === 1 ? '' : 's'} can see this class and join it.</p>
          )}

          {!loading && !everyone && (
            <>
              <label className="relative block">
                <span className="sr-only">Search students</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" className="authaly-input min-h-[46px] w-full rounded-xl pl-9 pr-3 text-base text-[#0A0D14]" />
              </label>
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="text-slate-600" role="status">{picked.size} of {students.length} chosen</span>
                <span className="flex gap-2">
                  <button type="button" disabled={shown.length === 0 || allShown} onClick={() => setMany(shown.map((s) => s.id), true)} className="rounded-lg bg-[#0055FF] px-3 py-2 text-white disabled:opacity-40">{q.trim() ? `Select these ${shown.length}` : `Select all ${shown.length}`}</button>
                  <button type="button" disabled={shown.every((s) => !picked.has(s.id))} onClick={() => setMany(shown.map((s) => s.id), false)} className="rounded-lg bg-slate-100 px-3 py-2 text-slate-700 disabled:opacity-40">Clear</button>
                </span>
              </div>
              <ul className="max-h-[38vh] space-y-1 overflow-y-auto rounded-2xl border border-slate-200 p-1.5" aria-label="Students">
                {shown.length === 0 && <li className="p-4 text-center text-sm text-slate-500">{students.length === 0 ? 'No active students yet.' : 'No student matches your search.'}</li>}
                {shown.map((s) => {
                  const on = picked.has(s.id);
                  return (
                    <li key={s.id}>
                      <label className={`flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 ${on ? 'bg-blue-50' : 'hover:bg-slate-50'}`}>
                        <input type="checkbox" checked={on} onChange={() => toggle(s.id)} className="peer sr-only" />
                        <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 peer-focus-visible:ring-4 peer-focus-visible:ring-blue-300 ${on ? 'border-[#0055FF] bg-[#0055FF] text-white' : 'border-slate-300 bg-white'}`}>{on && <Check className="h-4 w-4" />}</span>
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0055FF]/10 text-sm font-extrabold text-[#0055FF]">{(s.fullName || s.email).trim().charAt(0).toUpperCase() || '?'}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold">{s.fullName || 'Student'}</span>
                          <span className="block truncate text-xs text-slate-500">{s.email}</span>
                        </span>
                        {s.isOnline && <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold text-emerald-600"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Online</span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{problem}</p>}
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 bg-slate-50 p-4">
          <button type="button" onClick={onClose} className="min-h-[48px] rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-700">Cancel</button>
          <button type="button" disabled={!canSave} onClick={() => void save()} className="authaly-btn-3d flex min-h-[48px] items-center justify-center gap-2 rounded-xl text-sm font-bold text-white disabled:opacity-40">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : !everyone && picked.size === 0 ? 'Choose a student' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default LiveAudienceCard;
