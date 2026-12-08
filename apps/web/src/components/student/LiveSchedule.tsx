import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Clock, Loader2, Mic, Send, Video, X } from 'lucide-react';
import { askForClass, cancelRequest, fromInputValue, inText, listScheduled, myRequests, toInputValue, whenText, type ClassMode, type MyRequest, type ScheduledClass } from '../../services/liveSchedule';
import { confirmDialog } from '../../services/dialog';

const STATUS: Record<MyRequest['status'], { text: string; cls: string }> = {
  pending: { text: 'Waiting for your teacher', cls: 'bg-amber-100 text-amber-800' },
  accepted: { text: 'Accepted', cls: 'bg-emerald-100 text-emerald-800' },
  declined: { text: 'Declined', cls: 'bg-red-100 text-red-800' },
  cancelled: { text: 'Cancelled', cls: 'bg-slate-100 text-slate-700' },
};

// Under the live tab: coming classes, and a form to ask the teacher for a class time.
export const LiveSchedule: React.FC<{ visible: boolean }> = ({ visible }) => {
  const [coming, setComing] = useState<ScheduledClass[]>([]);
  const [mine, setMine] = useState<MyRequest[]>([]);
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState('');
  const [mode, setMode] = useState<ClassMode>('video');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(() => {
    void Promise.all([listScheduled(), myRequests()]).then(([a, b]) => { setComing(a); setMine(b); setProblem(''); }, (e: unknown) => setProblem(e instanceof Error ? e.message : 'Could not load classes.'));
  }, []);
  useEffect(() => {
    if (!visible) return undefined;
    load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') { load(); setNow(Date.now()); } }, 30000);
    return () => window.clearInterval(t);
  }, [visible, load]);

  const send = async () => {
    const iso = fromInputValue(when);
    if (!iso) { setProblem('Choose the day and time you want.'); return; }
    setBusy(true); setProblem('');
    try {
      await askForClass(iso, mode, note.trim());
      setSent(true); setOpen(false); setWhen(''); setNote('');
      load();
    } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not send your request.'); } finally { setBusy(false); }
  };
  const withdraw = async (id: string) => {
    if (!(await confirmDialog({ title: 'Cancel this request?', message: 'Your teacher will not see it any more.', confirmLabel: 'Cancel request', cancelLabel: 'Keep it' }))) return;
    try { await cancelRequest(id); load(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not cancel.'); }
  };
  const minTime = toInputValue(new Date(Date.now() + 6 * 60000));
  const shown = mine.filter((r) => r.status === 'pending' || Date.now() - new Date(r.createdAt).getTime() < 14 * 86400000).slice(0, 6);

  return (
    <div hidden={!visible} className="mt-4 space-y-4 rounded-3xl bg-white p-5 text-[#0A0D14] shadow-xl">
      <h3 className="flex items-center gap-2 text-base font-extrabold"><Calendar className="h-5 w-5 text-[#0055FF]" /> Class times</h3>
      {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{problem}</p>}

      {coming.length === 0 ? (
        <p className="text-sm text-slate-500">No class is planned yet.</p>
      ) : (
        <ul className="space-y-2" aria-label="Coming classes">
          {coming.map((c) => (
            <li key={c.id} className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3 text-left">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0055FF]">{c.mode === 'video' ? <Video className="h-5 w-5" /> : <Mic className="h-5 w-5" />}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold">{c.title}{c.mine && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">For you</span>}</span>
                <span className="block text-xs text-slate-600">{whenText(c.startsAt)} - {inText(c.startsAt, now)}</span>
                {c.note && <span className="mt-1 block text-xs text-slate-500">{c.note}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">The class starts by itself at the time. Your phone will ring when it starts. Keep Authaly open.</p>

      {shown.length > 0 && (
        <ul className="space-y-2" aria-label="Your requests">
          {shown.map((r) => (
            <li key={r.id} className="rounded-2xl border border-slate-200 p-3 text-left">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold">{whenText(r.startsAt ?? r.wantedAt)}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS[r.status].cls}`}>{STATUS[r.status].text}</span>
              </span>
              {r.note && <span className="mt-1 block text-xs text-slate-500">{r.note}</span>}
              {r.reply && <span className="mt-1 block text-xs font-semibold text-slate-700">Teacher: {r.reply}</span>}
              {r.status === 'accepted' && r.startsAt && r.startsAt !== r.wantedAt && <span className="mt-1 block text-xs font-semibold text-emerald-700">Your teacher chose a new time: {whenText(r.startsAt)}</span>}
              {r.status === 'pending' && <button type="button" onClick={() => void withdraw(r.id)} className="mt-2 flex min-h-[40px] items-center gap-1 text-xs font-bold text-red-700"><X className="h-4 w-4" /> Cancel request</button>}
            </li>
          ))}
        </ul>
      )}

      {sent && !open && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">Sent. You will get a message when your teacher answers.</p>}
      {!open ? (
        <button type="button" onClick={() => { setOpen(true); setSent(false); if (!when) setWhen(toInputValue(new Date(Date.now() + 24 * 3600000))); }} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#0055FF] font-bold text-white"><Clock className="h-5 w-5" /> Ask my teacher for a class</button>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="space-y-3 text-left">
          <label className="block text-xs font-bold">Day and time
            <input type="datetime-local" required min={minTime} value={when} onChange={(e) => setWhen(e.target.value)} className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm" />
          </label>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Class type">
            {(['video', 'audio'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl text-sm font-bold ${mode === m ? 'bg-[#0055FF] text-white' : 'bg-slate-100'}`}>
                {m === 'video' ? <Video className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{m === 'video' ? 'Video' : 'Audio (less data)'}
              </button>
            ))}
          </div>
          <label className="block text-xs font-bold">What do you want to learn? (optional)
            <textarea value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setOpen(false)} className="min-h-[48px] rounded-xl bg-slate-100 text-sm font-bold">Close</button>
            <button type="submit" disabled={busy} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0055FF] text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send request</button>
          </div>
        </form>
      )}
    </div>
  );
};
export default LiveSchedule;
