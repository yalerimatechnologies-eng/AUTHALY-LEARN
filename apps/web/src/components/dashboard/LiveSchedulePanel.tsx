import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Check, Clock, Loader2, Mic, Plus, Trash2, Video, X } from 'lucide-react';
import {
  cancelScheduled, createScheduled, decideRequest, fromInputValue, listScheduled, studentRequests, toInputValue, whenText,
  type ClassMode, type ScheduledClass, type StudentRequest,
} from '../../services/liveSchedule';
import { confirmDialog, promptDialog } from '../../services/dialog';

const box = 'mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm';

const RequestRow: React.FC<{ r: StudentRequest; onDone: () => void; onProblem: (m: string) => void }> = ({ r, onDone, onProblem }) => {
  const [when, setWhen] = useState(toInputValue(new Date(r.wantedAt)));
  const [everyone, setEveryone] = useState(false);
  const [busy, setBusy] = useState(false);
  const accept = async () => {
    const iso = fromInputValue(when);
    if (!iso) { onProblem('Choose a day and time.'); return; }
    setBusy(true);
    try { await decideRequest(r.id, true, iso, '', everyone); onDone(); } catch (e) { onProblem(e instanceof Error ? e.message : 'Could not accept.'); } finally { setBusy(false); }
  };
  const decline = async () => {
    const why = await promptDialog({ title: 'Decline this request', message: 'Tell the student why (optional).', placeholder: 'For example: I am not free that day. Try Saturday.', confirmLabel: 'Decline', maxLength: 300, multiline: true });
    if (why === null) return;
    setBusy(true);
    try { await decideRequest(r.id, false, null, why, false); onDone(); } catch (e) { onProblem(e instanceof Error ? e.message : 'Could not decline.'); } finally { setBusy(false); }
  };
  return (
    <li className="space-y-2 rounded-2xl bg-white/80 p-3 text-left">
      <p className="text-sm font-bold">{r.studentName} <span className="text-xs font-semibold text-slate-500">asks for {r.mode === 'video' ? 'a video' : 'an audio'} class</span></p>
      <p className="text-xs text-slate-600">Wants: {whenText(r.wantedAt)}</p>
      {r.note && <p className="rounded-lg bg-slate-100 p-2 text-xs">{r.note}</p>}
      <label className="block text-xs font-bold">Class time (you can change it)
        <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={box} />
      </label>
      <label className="flex min-h-[40px] items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Let every student join this class</label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={() => void decline()} className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-slate-200 text-sm font-bold disabled:opacity-50"><X className="h-4 w-4" /> Decline</button>
        <button type="button" disabled={busy} onClick={() => void accept()} className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-emerald-600 text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Accept</button>
      </div>
    </li>
  );
};

// The teacher plans classes here and answers student requests. A planned class starts by itself when its time comes.
export const LiveSchedulePanel: React.FC = () => {
  const [list, setList] = useState<ScheduledClass[]>([]);
  const [reqs, setReqs] = useState<StudentRequest[]>([]);
  const [problem, setProblem] = useState('');
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState('');
  const [mode, setMode] = useState<ClassMode>('video');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    void Promise.all([listScheduled(), studentRequests()]).then(([a, b]) => { setList(a); setReqs(b); }, (e: unknown) => setProblem(e instanceof Error ? e.message : 'Could not load classes.'));
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20000);
    return () => window.clearInterval(t);
  }, [load]);

  const create = async () => {
    const iso = fromInputValue(when);
    if (!iso) { setProblem('Choose the day and time.'); return; }
    setBusy(true); setProblem('');
    try {
      await createScheduled(title.trim(), iso, mode, note.trim());
      setAdding(false); setTitle(''); setNote(''); setWhen('');
      load();
    } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not plan the class.'); } finally { setBusy(false); }
  };
  const cancel = async (c: ScheduledClass) => {
    if (!(await confirmDialog({ title: 'Cancel this class?', message: `${c.title} (${whenText(c.startsAt)}). Students will be told.`, confirmLabel: 'Cancel class', cancelLabel: 'Keep it', tone: 'danger' }))) return;
    try { await cancelScheduled(c.id); load(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not cancel.'); }
  };
  const pending = reqs.filter((r) => r.status === 'pending');

  return (
    <div className="authaly-glass space-y-4 p-5">
      <h3 className="flex items-center gap-2 text-base font-bold"><Calendar className="h-5 w-5 text-[#0055FF]" /> Planned classes</h3>
      {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{problem}</p>}

      {pending.length > 0 && (
        <section aria-label="Student requests" className="space-y-2">
          <p className="text-sm font-bold">Students are asking ({pending.length})</p>
          <ul className="space-y-2">{pending.map((r) => <RequestRow key={r.id} r={r} onDone={load} onProblem={setProblem} />)}</ul>
        </section>
      )}

      {list.length === 0 ? <p className="text-sm text-slate-500">No class is planned.</p> : (
        <ul className="space-y-2" aria-label="Planned classes">
          {list.map((c) => (
            <li key={c.id} className="flex items-start gap-3 rounded-2xl bg-white/80 p-3 text-left">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0055FF]">{c.mode === 'video' ? <Video className="h-5 w-5" /> : <Mic className="h-5 w-5" />}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold">{c.title}</span>
                <span className="block text-xs text-slate-600">{whenText(c.startsAt)}{c.private ? ` - only ${c.forName ?? 'one student'}` : ' - every student'}</span>
              </span>
              <button type="button" aria-label={`Cancel ${c.title}`} onClick={() => void cancel(c)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-red-700 hover:bg-red-50"><Trash2 className="h-5 w-5" /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">When the time comes, this app starts the class by itself (with a 10 second warning). Keep Authaly open on this phone.</p>

      {!adding ? (
        <button type="button" onClick={() => { setAdding(true); if (!when) setWhen(toInputValue(new Date(Date.now() + 3600000))); }} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#0055FF] font-bold text-white"><Plus className="h-5 w-5" /> Plan a class</button>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void create(); }} className="space-y-3 text-left">
          <label className="block text-xs font-bold">Class title
            <input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: Tajweed lesson 4" className={box} />
          </label>
          <label className="block text-xs font-bold">Day and time
            <input type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} className={box} />
          </label>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Class type">
            {(['video', 'audio'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl text-sm font-bold ${mode === m ? 'bg-[#0055FF] text-white' : 'bg-white'}`}>
                {m === 'video' ? <Video className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{m === 'video' ? 'Video' : 'Audio'}
              </button>
            ))}
          </div>
          <label className="block text-xs font-bold">Note for students (optional)
            <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setAdding(false)} className="min-h-[48px] rounded-xl bg-white text-sm font-bold">Close</button>
            <button type="submit" disabled={busy} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0055FF] text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />} Save class</button>
          </div>
        </form>
      )}
    </div>
  );
};
export default LiveSchedulePanel;
