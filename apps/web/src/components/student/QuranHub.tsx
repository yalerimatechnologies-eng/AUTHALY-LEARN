import { confirmDialog } from '../../services/dialog';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Mic, Send, Square, Trash2 } from 'lucide-react';
import { voiceNoteRecorder, describeMicError, type RecordedVoiceNote } from '../../services/voiceNoteService';
import { deleteRecitation, listRecitations, listTeachers, sendRecitation, type Recitation } from '../../services/quranService';
import { QuranReader } from '../QuranPage';
import { RecitationAudio } from '../RecitationAudio';

function lastPage(): number {
  try { return Number(localStorage.getItem('authaly.quran.page')) || 1; } catch { return 1; }
}

export const QuranHub: React.FC<{ userId: string; onBack: () => void }> = ({ userId, onBack }) => {
  const [page, setPage] = useState(lastPage);
  const [teachers, setTeachers] = useState<Array<{ id: string; name: string }>>([]);
  const [teacher, setTeacher] = useState('');
  const [mine, setMine] = useState<Recitation[]>([]);
  const [recording, setRecording] = useState(false);
  const [take, setTake] = useState<{ note: RecordedVoiceNote; url: string; page: number } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const ownRecording = useRef(false);

  const load = useCallback(() => {
    listRecitations().then(setMine, () => setMessage('Could not load your recitations.'));
  }, []);

  useEffect(() => {
    load();
    listTeachers().then((list) => {
      setTeachers(list);
      setTeacher(list[0]?.id ?? '');
    }, () => setMessage('Could not load teachers.'));
    // Leaving the screen must release the microphone.
    return () => { if (ownRecording.current) voiceNoteRecorder.cancel(); };
  }, [load]);

  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  const turn = (n: number) => {
    setPage(n);
    try { localStorage.setItem('authaly.quran.page', String(n)); } catch { /* convenience only */ }
  };

  const record = async () => {
    setMessage('');
    try {
      if (!recording) {
        if (voiceNoteRecorder.getState() !== 'idle') {
          setMessage('Finish your chat voice message first.');
          return;
        }
        await voiceNoteRecorder.startRecording();
        setTake(null);
        ownRecording.current = true;
        setRecording(true);
      } else {
        const note = await voiceNoteRecorder.stopRecording();
        ownRecording.current = false;
        setRecording(false);
        setTake({ note, url: URL.createObjectURL(note.blob), page });
      }
    } catch (e) {
      setRecording(false);
      setMessage(describeMicError(e));
    }
  };

  const send = async () => {
    if (!take || !teacher) return;
    setBusy(true);
    setMessage('');
    try {
      await sendRecitation(userId, teacher, take.page, take.note);
      setTake(null);
      setMessage('Sent to your teacher.');
      load();
    } catch {
      setMessage('Not sent. Check your internet and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="authaly-dash min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Back" onClick={onBack} className="rounded-full bg-white p-2 shadow"><ArrowLeft className="h-5 w-5" /></button>
        <h2 className="text-lg font-bold">Quran Hub</h2>
      </div>

      <QuranReader page={page} onPage={turn} />

      <section className="authaly-glass space-y-3 p-4">
        <h3 className="font-bold">Recite to your teacher</h3>
        <select aria-label="Teacher" className="min-h-[46px] w-full rounded-xl border border-[#E2E8F0] bg-white px-3" value={teacher} onChange={(e) => setTeacher(e.target.value)}>
          {teachers.length === 0 && <option value="">No teacher yet</option>}
          {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button type="button" onClick={() => void record()} className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl font-bold text-white ${recording ? 'animate-pulse bg-red-600' : 'bg-[#0055FF]'}`}>
          {recording ? <><Square className="h-5 w-5" /> Stop</> : <><Mic className="h-5 w-5" /> Record page {page}</>}
        </button>
        {take && (
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Delete recording" onClick={() => setTake(null)} className="p-2 text-red-600"><Trash2 className="h-5 w-5" /></button>
            <audio controls src={take.url} className="h-11 min-w-0 flex-1"><track kind="captions" /></audio>
            <button type="button" aria-label="Send recitation" disabled={busy || !teacher} onClick={() => void send()} className="rounded-full bg-[#0055FF] p-3 text-white disabled:opacity-40"><Send className="h-5 w-5" /></button>
          </div>
        )}
        {message && <p role="status" className="text-sm text-slate-700">{message}</p>}
      </section>

      {mine.map((r) => (
        <div key={r.id} className="authaly-glass space-y-2 p-4 text-sm">
          <div className="flex items-center justify-between gap-2">
            <button type="button" className="font-bold text-[#0055FF]" onClick={() => turn(r.page)}>Page {r.page}</button>
            <span className="text-xs text-slate-500">{new Date(r.created_at).toLocaleDateString()}</span>
            <button
              type="button"
              aria-label="Delete recitation"
              className="p-1 text-red-600"
              onClick={() => { void confirmDialog({ title: 'Delete this recitation?', message: 'This cannot be undone.', confirmLabel: 'Delete', tone: 'danger' }).then((ok) => { if (ok) deleteRecitation(r).then(load, () => setMessage('Could not delete.')); }); }}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <RecitationAudio path={r.audio_path} />
          {r.feedback && <p className="whitespace-pre-wrap rounded-xl bg-emerald-50 p-3 text-emerald-900">{r.feedback}</p>}
        </div>
      ))}
    </div>
  );
};
