import React, { useCallback, useEffect, useState } from 'react';
import { adminBlock, adminGet, adminGroupOpen, adminHide, adminRecent, adminSet, type PeerAdmin, type PeerRecent } from '../../services/peerChat';
import { fetchClientDirectory, type ClientProfile } from '../../services/clientDirectoryService';

// Administrator: who may chat with whom. Every switch takes effect at once, in the database, not only on the screen.
export const PeerControls: React.FC = () => {
  const [s, setS] = useState<PeerAdmin | null>(null);
  const [recent, setRecent] = useState<PeerRecent[]>([]);
  const [students, setStudents] = useState<ClientProfile[]>([]);
  const [pick, setPick] = useState('');
  const [problem, setProblem] = useState('');

  const load = useCallback(() => {
    adminGet().then(setS, (e: Error) => setProblem(e.message));
    adminRecent().then(setRecent, () => undefined);
  }, []);
  useEffect(() => { load(); fetchClientDirectory().then(setStudents, () => undefined); }, [load]);

  const run = async (job: () => Promise<unknown>) => {
    setProblem('');
    try { await job(); load(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not save.'); }
  };
  if (!s) return <p className="text-sm text-slate-500">{problem || 'Loading student chat controls...'}</p>;
  const blockedIds = new Set(s.blocked.map((b) => b.id));
  const choices = students.filter((c) => !blockedIds.has(c.id));

  return (
    <section aria-label="Student chat controls" className="space-y-3 rounded-2xl bg-white p-4">
      <h3 className="font-bold">Student chat controls</h3>
      {problem && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{problem}</p>}
      <label className="flex items-center justify-between gap-3"><span>Students can chat with each other</span><input type="checkbox" checked={s.dm} onChange={(e) => void run(() => adminSet(e.target.checked, null, null))} /></label>
      <label className="flex items-center justify-between gap-3"><span>Students can chat inside their groups</span><input type="checkbox" checked={s.group} onChange={(e) => void run(() => adminSet(null, e.target.checked, null))} /></label>
      <label className="flex items-center justify-between gap-3"><span>Students can share their screen in class</span><input type="checkbox" checked={s.screenShare} onChange={(e) => void run(() => adminSet(null, null, e.target.checked))} /></label>

      <div>
        <h4 className="text-sm font-bold">Close or open one group's chat</h4>
        {s.groups.length === 0 && <p className="text-sm text-slate-500">No groups yet.</p>}
        {s.groups.map((g) => (
          <label key={g.id} className="flex items-center justify-between gap-3 py-1.5"><span>{g.name}</span><input type="checkbox" checked={g.open} onChange={(e) => void run(() => adminGroupOpen(g.id, e.target.checked))} /></label>
        ))}
      </div>

      <div>
        <h4 className="text-sm font-bold">Stop one student from using student chat</h4>
        <div className="flex gap-2">
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Student to stop" className="min-w-0 flex-1 border border-[#E2E8F0] px-2">
            <option value="">Choose a student</option>
            {choices.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
          </select>
          <button type="button" disabled={!pick} onClick={() => void run(async () => { await adminBlock(pick, true); setPick(''); })} className="rounded-xl bg-red-600 px-4 font-bold text-white disabled:opacity-40">Stop</button>
        </div>
        {s.blocked.map((b) => (
          <div key={b.id} className="flex items-center justify-between py-1.5 text-sm"><span>{b.name}</span><button type="button" className="font-bold text-[#0055FF]" onClick={() => void run(() => adminBlock(b.id, false))}>Allow again</button></div>
        ))}
      </div>

      <div>
        <h4 className="text-sm font-bold">Latest student messages</h4>
        {recent.length === 0 && <p className="text-sm text-slate-500">Nothing yet.</p>}
        {recent.map((m) => (
          <div key={m.id} className="flex items-start justify-between gap-2 border-t border-[#E2E8F0] py-2 text-sm">
            <span className="min-w-0"><b>{m.senderName ?? 'Student'}</b>{m.groupName ? ` in ${m.groupName}` : ''}: <span className="break-words">{m.body}</span></span>
            <button type="button" className="shrink-0 font-bold text-red-600" onClick={() => void run(() => adminHide(m.id))}>Hide</button>
          </div>
        ))}
      </div>
    </section>
  );
};

export default PeerControls;
