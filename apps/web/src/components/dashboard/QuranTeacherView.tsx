import { confirmDialog } from '../../services/dialog';
import React, { useCallback, useEffect, useState } from 'react';
import { MessageCircle, Trash2 } from 'lucide-react';
import { deleteRecitation, listRecitations, sendFeedback, type Recitation } from '../../services/quranService';
import { getSupabaseClient } from '../../services/authService';
import { chatEngine } from '../../services/chatService';
import { RowsSkeleton } from './SkeletonLoader';
import { QuranReader } from '../QuranPage';
import { RecitationAudio } from '../RecitationAudio';

export const QuranTeacherView: React.FC<{ onOpenChat: () => void }> = ({ onOpenChat }) => {
  const [items, setItems] = useState<Recitation[] | null>(null);
  const [me, setMe] = useState('');
  const [onlyMine, setOnlyMine] = useState(true);
  const [page, setPage] = useState(1);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');

  const load = useCallback(() => {
    listRecitations().then(setItems, (e: Error) => setMessage(e.message));
  }, []);

  useEffect(() => {
    load();
    void getSupabaseClient().client?.auth.getUser().then(({ data }) => setMe(data.user?.id ?? ''));
    const timer = window.setInterval(load, 20000);
    return () => window.clearInterval(timer);
  }, [load]);

  const shown = (items ?? []).filter((r) => !onlyMine || r.teacher_id === me);
  const act = (task: Promise<void>) => {
    setMessage('');
    task.then(load, (e: Error) => setMessage(e.message));
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-3">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> Sent to me only
        </label>
        {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
        {items === null && !message && <RowsSkeleton rows={3} />}
        {items !== null && shown.length === 0 && <p className="authaly-glass p-6 text-center text-sm text-slate-500">No recitations yet.</p>}
        {shown.map((r) => (
          <div key={r.id} className="authaly-glass space-y-2 p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-bold">{r.student_name}</span>
              <button type="button" className="font-bold text-[#0055FF]" onClick={() => setPage(r.page)}>Page {r.page}</button>
              <button type="button" aria-label="Chat with student" className="p-1" onClick={() => { chatEngine.setActiveRecipient(r.student_id); onOpenChat(); }}><MessageCircle className="h-4 w-4" /></button>
              <button type="button" aria-label="Delete recitation" className="p-1 text-red-600" onClick={() => { void confirmDialog({ title: 'Delete this recitation?', message: 'This cannot be undone.', confirmLabel: 'Delete', tone: 'danger' }).then((ok) => { if (ok) act(deleteRecitation(r)); }); }}><Trash2 className="h-4 w-4" /></button>
            </div>
            <RecitationAudio path={r.audio_path} />
            {r.feedback && <p className="whitespace-pre-wrap rounded-xl bg-emerald-50 p-3 text-emerald-900">{r.feedback}</p>}
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const text = (replies[r.id] ?? '').trim(); if (text) { act(sendFeedback(r.id, text)); setReplies({ ...replies, [r.id]: '' }); } }}>
              <input aria-label={`Reply to ${r.student_name}`} maxLength={2000} value={replies[r.id] ?? ''} onChange={(e) => setReplies({ ...replies, [r.id]: e.target.value })} placeholder="Correction or comment" className="min-w-0 flex-1 rounded-xl border border-[#E2E8F0] px-3 py-2" />
              <button className="rounded-xl bg-[#0055FF] px-4 font-bold text-white">Reply</button>
            </form>
          </div>
        ))}
      </section>
      <section>
        <QuranReader page={page} onPage={setPage} />
      </section>
    </div>
  );
};
