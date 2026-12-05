import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BookOpen, HelpCircle, Home, MessageCircle, User } from 'lucide-react';
import { StudentAuth, button, field } from './StudentAuth';
import { NotificationBell } from '../components/NotificationBell';
import { voiceNoteRecorder } from '../services/voiceNoteService';
import { uploadVoice } from '../services/voiceStorage';
import { VoiceNote } from '../components/VoiceNote';
import {
  TEACHER_ID, db, errorText, loadContent, loadLearner, loadMessages, materialFile, sendMessage,
  submitQuiz, startQuiz, recordQuizLeave, touchPresence, updateName, countUnread,
  type Content, type Learner, type Material, type Message, type Quiz,
} from '../services/studentService';

function readPref(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writePref(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

const card = 'rounded-2xl border border-silver-200 bg-white p-4 space-y-2';
const muted = 'text-sm text-slate-500';

const Problem: React.FC<{ text: string; onRetry?: () => void }> = ({ text, onRetry }) => (
  <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
    {text}
    {onRetry && <button type="button" className="ml-2 font-bold underline" onClick={onRetry}>Retry</button>}
  </div>
);

const Lessons: React.FC<{ items: Material[] }> = ({ items }) => {
  const [files, setFiles] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const open = async (id: string) => {
    setBusy(id);
    setError('');
    try {
      const url = await materialFile(id);
      setFiles((f) => ({ ...f, [id]: url }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      {error && <Problem text={error} />}
      {items.length === 0 && <p className={muted}>No lessons or notes have been published yet.</p>}
      {items.map((m) => (
        <article key={m.id} className={card}>
          <h3 className="font-bold">{m.title}</h3>
          <p className={muted}>{m.category.replace('_', ' ')} · {Math.ceil(m.sizeBytes / 1024)} KB</p>
          {!m.hasFile && <p className={muted}>No file attached.</p>}
          {m.hasFile && !files[m.id] && (
            <button type="button" className={button} disabled={busy === m.id} onClick={() => void open(m.id)}>
              {busy === m.id ? 'Loading…' : 'Load file'}
            </button>
          )}
          {files[m.id] && m.mimeType.startsWith('audio/') && <audio controls src={files[m.id]} className="w-full" />}
          {files[m.id] && <a className="block text-sm font-bold text-electric-blue underline" href={files[m.id]} download={m.title}>Save to device</a>}
        </article>
      ))}
    </>
  );
};

const Quizzes: React.FC<{ content: Content; onSubmitted: () => void }> = ({ content, onSubmitted }) => {
  const [active, setActive] = useState<Quiz | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);

  const [warning, setWarning] = useState('');
  // Answers survive an accidental refresh; each attempt number has its own draft.
  const draftKey = (id: string) => `authaly.quiz:${id}:${content.attempts.filter((a) => a.quiz_id === id).length}`;

  const begin = async (quiz: Quiz) => {
    setBusy(true);
    setError('');
    setResult('');
    try {
      const seconds = await startQuiz(quiz.id);
      setEndsAt(seconds === null ? null : Date.now() + seconds * 1000);
      setLeft(seconds);
      let draft: Record<string, number> = {};
      try { draft = JSON.parse(sessionStorage.getItem(draftKey(quiz.id)) ?? '{}'); } catch { /* storage blocked */ }
      setAnswers(draft);
      setWarning('');
      setActive(quiz);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!active) return;
    setBusy(true);
    setError('');
    try {
      const r = await submitQuiz(active.id, answers);
      setResult(`${active.title}: you scored ${r.score} of ${r.total}.`);
      try { sessionStorage.removeItem(draftKey(active.id)); } catch { /* storage blocked */ }
      setActive(null);
      onSubmitted();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  // Keep the latest answers available to the timer.
  const submitRef = useRef(submit);
  submitRef.current = submit;

  useEffect(() => {
    if (!active || endsAt === null) return undefined;
    const tick = window.setInterval(() => {
      const remaining = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) {
        window.clearInterval(tick);
        void submitRef.current();
      }
    }, 1000);
    return () => window.clearInterval(tick);
  }, [active, endsAt]);

  useEffect(() => {
    if (!active) return;
    try { sessionStorage.setItem(draftKey(active.id), JSON.stringify(answers)); } catch { /* storage blocked */ }
  }, [active, answers]);

  // Exam rule: report each time the page is hidden. The server counts and decides.
  const answersRef = useRef(answers);
  answersRef.current = answers;
  useEffect(() => {
    if (!active?.maxLeaves) return undefined;
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      recordQuizLeave(active.id, answersRef.current)
        .then((r) => {
          if (r.ended) {
            try { sessionStorage.removeItem(draftKey(active.id)); } catch { /* storage blocked */ }
            setResult(`${active.title}: ended because you left the exam. Score ${r.score} of ${r.total}.`);
            setActive(null);
            onSubmitted();
          } else if (r.remaining) {
            setWarning(`You left the exam. It ends after ${r.remaining} more departure(s).`);
          }
        })
        .catch((e) => setError(errorText(e)));
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [active]);

  if (active) {
    return (
      <>
        <h3 className="font-bold">{active.title}</h3>
        {left !== null && (
          <p role="timer" className="sticky top-0 rounded-xl bg-charcoal-950 p-2 text-center font-bold text-white">
            Time left {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </p>
        )}
        {!!active.maxLeaves && (
          <p role="alert" className="text-sm font-semibold">
            {warning || `Stay on this page. Leaving or refreshing it ${active.maxLeaves} time(s) ends the exam.`}
          </p>
        )}
        {active.questions.map((q, i) => (
          <fieldset key={q.id} className={card}>
            <legend className="font-semibold">{i + 1}. {q.prompt}</legend>
            {q.options.map((o, n) => (
              <label key={n} className="flex items-center gap-3 py-2 text-sm">
                <input type="radio" name={q.id} checked={answers[q.id] === n} onChange={() => setAnswers((a) => ({ ...a, [q.id]: n }))} />
                {o}
              </label>
            ))}
          </fieldset>
        ))}
        {error && <Problem text={error} />}
        <div className="flex gap-2">
          <button type="button" className={button} disabled={busy || Object.keys(answers).length < active.questions.length} onClick={() => { if (window.confirm('Submit your answers? You cannot change them afterwards.')) void submit(); }}>
            {busy ? 'Submitting…' : 'Submit answers'}
          </button>
          {!active.maxLeaves && <button type="button" className="px-3 text-sm font-semibold" onClick={() => setActive(null)}>Cancel</button>}
        </div>
      </>
    );
  }

  return (
    <>
      {result && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{result}</p>}
      {error && <Problem text={error} />}
      {content.quizzes.length === 0 && <p className={muted}>No quizzes are published yet.</p>}
      {content.quizzes.map((q) => (
        <article key={q.id} className={card}>
          <h3 className="font-bold">{q.title}</h3>
          <p className={muted}>{q.topic} · {q.questions.length} questions</p>
          <p className={muted}>
            {q.timeLimitMinutes > 0 ? `${q.timeLimitMinutes} minutes` : 'Untimed'} · attempts {content.attempts.filter((a) => a.quiz_id === q.id).length}
            {q.maxAttempts ? ` of ${q.maxAttempts}` : ''}
            {q.closesAt ? ` · closes ${new Date(q.closesAt).toLocaleString()}` : ''}
            {q.opensAt && Date.parse(q.opensAt) > Date.now() ? ` · opens ${new Date(q.opensAt).toLocaleString()}` : ''}
          </p>
          <button type="button" className={button} disabled={busy || q.questions.length === 0} onClick={() => void begin(q)}>Start quiz</button>
        </article>
      ))}
      <h3 className="pt-3 font-bold">My results</h3>
      {content.attempts.length === 0 && <p className={muted}>You have not submitted a quiz yet.</p>}
      {content.attempts.map((a) => (
        <p key={a.id} className={card}>
          <span className="font-semibold">{a.quiz_title}</span> — {a.score}/{a.total}
          <span className={`block ${muted}`}>{new Date(a.created_at).toLocaleString()}</span>
        </p>
      ))}
    </>
  );
};

const Chat: React.FC<{ me: Learner }> = ({ me }) => {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [draft, setDraft] = useState<{ url: string; blob: Blob; seconds: number; reference?: string } | null>(null);

  useEffect(() => {
    if (!recording || paused) return undefined;
    const tick = window.setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => window.clearInterval(tick);
  }, [recording, paused]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(60);

  const load = useCallback(async () => {
    try {
      setMessages(await loadMessages(limit));
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, [limit]);

  // Release the microphone if the learner leaves mid-recording.
  useEffect(() => () => void voiceNoteRecorder.stopRecording().catch(() => undefined), []);

  useEffect(() => {
    void load();
    const channel = db()
      .channel(`learner-chat-${me.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, () => void load())
      .subscribe();
    const timer = window.setInterval(() => void load(), 60000);
    return () => {
      window.clearInterval(timer);
      void db().removeChannel(channel);
    };
  }, [load, me.id]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const startVoice = () =>
    run(async () => {
      setDraft(null);
      await voiceNoteRecorder.startRecording();
      setSeconds(0);
      setPaused(false);
      setRecording(true);
    });

  const stopVoice = () =>
    run(async () => {
      setRecording(false);
      const note = await voiceNoteRecorder.stopRecording();
      setDraft({ url: URL.createObjectURL(note.blob), blob: note.blob, seconds: Math.max(1, seconds) });
    });

  const togglePause = () => {
    if (paused) voiceNoteRecorder.resume();
    else voiceNoteRecorder.pause();
    setPaused(!paused);
  };

  const sendVoice = () =>
    run(async () => {
      if (!draft) return;
      // The draft is kept if anything fails, so Send can be pressed again.
      const reference = draft.reference ?? (await uploadVoice(me.id, draft.blob));
      setDraft({ ...draft, reference });
      await sendMessage(me, { audio: reference, seconds: draft.seconds });
      setDraft(null);
    });

  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <>
      {error && <Problem text={error} onRetry={() => void load()} />}
      {!messages && !error && <p className={muted}>Loading messages…</p>}
      {messages?.length === 0 && <p className={muted}>No messages yet. Write to your teacher below.</p>}
      {messages && messages.length >= limit && (
        <button type="button" className="w-full text-sm font-bold text-electric-blue" onClick={() => setLimit(limit + 60)}>Load older messages</button>
      )}
      {messages?.map((m) => (
        <div key={m.id} className={`${card} ${m.sender_id === me.id ? 'ml-8' : 'mr-8'}`}>
          <p className="text-xs font-bold">
            {m.sender_id === me.id ? 'You' : m.sender_name}
            {m.sender_id === TEACHER_ID && m.recipient_id === 'ALL_CLIENTS' ? ' · to everyone' : ''}
          </p>
          {m.message_type === 'voice' && m.media_storage_path
            ? <VoiceNote reference={m.media_storage_path} seconds={m.duration_seconds} />
            : <p className="whitespace-pre-wrap break-words text-sm">{m.text_content}</p>}
        </div>
      ))}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void run(async () => { await sendMessage(me, { text: text.trim() }); setText(''); });
        }}
      >
        <input className={field} aria-label="Message" placeholder="Message your teacher" maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
        <button className={button} disabled={busy || !text.trim()}>Send</button>
      </form>
      {!recording && !draft && (
        <button type="button" className={button} disabled={busy} onClick={() => void startVoice()}>Record voice note</button>
      )}
      {recording && (
        <div className={card}>
          <p role="status" className="font-bold">{paused ? 'Paused' : 'Recording'} · {clock}</p>
          <div className="flex gap-2">
            <button type="button" className={button} onClick={togglePause}>{paused ? 'Resume' : 'Pause'}</button>
            <button type="button" className={button} disabled={busy} onClick={() => void stopVoice()}>Stop and preview</button>
          </div>
        </div>
      )}
      {draft && (
        <div className={card}>
          <audio controls src={draft.url} className="w-full" />
          <p className={muted}>{Math.ceil(draft.blob.size / 1024)} KB{busy ? ' · uploading…' : ''}</p>
          <div className="flex gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => void sendVoice()}>Send voice note</button>
            <button type="button" className="px-3 text-sm font-bold text-red-600" onClick={() => setDraft(null)}>Discard</button>
          </div>
        </div>
      )}
    </>
  );
};

const Profile: React.FC<{ me: Learner; onSaved: () => void; onNewPassword: () => void }> = ({ me, onSaved, onNewPassword }) => {
  const [name, setName] = useState(me.fullName);
  const [status, setStatus] = useState('');
  return (
    <form
      className={card}
      onSubmit={(e) => {
        e.preventDefault();
        updateName(me.id, name).then(() => { setStatus('Saved.'); onSaved(); }, (err) => setStatus(errorText(err)));
      }}
    >
      <p className={muted}>{me.email} · account {me.status}</p>
      <input className={field} aria-label="Full name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <button className={button}>Save name</button>
      {status && <p role="status" className={muted}>{status}</p>}
      <button type="button" className="block text-sm font-bold text-electric-blue" onClick={onNewPassword}>Change password</button>
      <button type="button" className="block text-sm font-bold text-red-600" onClick={() => void touchPresence(false).finally(() => db().auth.signOut())}>Sign out</button>
    </form>
  );
};

const TABS = [
  ['home', 'Home', Home],
  ['lessons', 'Lessons', BookOpen],
  ['quizzes', 'Quizzes', HelpCircle],
  ['news', 'News', Bell],
  ['chat', 'Teacher', MessageCircle],
  ['profile', 'Profile', User],
] as const;
type Tab = (typeof TABS)[number][0];

const Dashboard: React.FC<{ userId: string; onNewPassword: () => void }> = ({ userId, onNewPassword }) => {
  const [me, setMe] = useState<Learner | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [tab, setTab] = useState<Tab>('home');
  const [error, setError] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    const key = `authaly.chatSeen.${userId}`;
    const refresh = async () => {
      if (tab === 'chat') {
        writePref(key, new Date().toISOString());
        setUnread(0);
        return;
      }
      try {
        setUnread(await countUnread(readPref(key) ?? new Date(0).toISOString()));
      } catch (e) {
        console.warn('[authaly:unread]', errorText(e));
      }
    };
    void refresh();
    const channel = db()
      .channel(`learner-unread-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (change) => {
        if ((change.new as Message).sender_id !== TEACHER_ID) return;
        void refresh();
      })
      .subscribe();
    return () => {
      // Messages that arrived while the chat was open count as seen.
      if (tab === 'chat') writePref(key, new Date().toISOString());
      void db().removeChannel(channel);
    };
  }, [userId, tab]);

  const load = useCallback(async () => {
    setError('');
    try {
      const learner = await loadLearner(userId);
      setMe(learner);
      if (learner.status === 'active' && learner.roles.includes('student')) setContent(await loadContent());
    } catch (e) {
      setError(errorText(e));
    }
  }, [userId]);

  useEffect(() => {
    void load();
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    void touchPresence(true);
    const timer = window.setInterval(() => void touchPresence(true), 60000);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.clearInterval(timer);
    };
  }, [load]);

  const signOut = <button type="button" className={button} onClick={() => void db().auth.signOut()}>Sign out</button>;

  if (me && !me.roles.includes('student')) {
    return (
      <main className="space-y-3 p-6">
        <p>This is not a learner account.</p>
        <a className="block font-bold text-electric-blue underline" href="/nexa-secure-entry">Go to administrator sign in</a>
        {signOut}
      </main>
    );
  }
  if (me && me.status !== 'active') {
    return <main className="space-y-3 p-6"><p>Your account is {me.status}. Contact your administrator.</p>{signOut}</main>;
  }

  return (
    <div className="mx-auto min-h-screen max-w-2xl pb-24">
      <header className="border-b border-silver-200 bg-white p-4 font-bold">
        Authaly {!online && <span role="status" className="ml-2 text-sm text-red-600">Offline</span>}
        <span className="float-right -my-2">
          <NotificationBell onOpen={(t) => { const match = TABS.find(([id]) => id === t); if (match) setTab(match[0]); }} />
        </span>
      </header>
      <main className="space-y-3 p-4">
        {error && <Problem text={error} onRetry={() => void load()} />}
        {!error && (!me || !content) && <p className={muted}>Loading…</p>}
        {me && content && (
          <>
            {tab === 'home' && (
              <>
                <h2 className="text-xl font-bold">Welcome, {me.fullName || me.email}</h2>
                <p className={card}>{content.materials.length} lessons and notes available</p>
                <p className={card}>
                  {new Set(content.attempts.map((a) => a.quiz_id).filter((id) => content.quizzes.some((q) => q.id === id))).size} of {content.quizzes.length} published quizzes attempted
                </p>
                <p className={card}>{content.announcements[0]?.title ?? 'No announcements yet.'}</p>
                <button type="button" className={button} onClick={() => void load()}>Refresh</button>
              </>
            )}
            {tab === 'lessons' && <Lessons items={content.materials} />}
            {tab === 'quizzes' && <Quizzes content={content} onSubmitted={() => void load()} />}
            {tab === 'news' && (
              <>
                {content.announcements.length === 0 && <p className={muted}>No announcements yet.</p>}
                {content.announcements.map((a) => (
                  <article key={a.id} className={card}>
                    <h3 className="font-bold">{a.title}</h3>
                    <p className="whitespace-pre-wrap text-sm">{a.body}</p>
                    <p className={muted}>{a.priority} · {new Date(a.createdAt).toLocaleString()}</p>
                  </article>
                ))}
              </>
            )}
            {tab === 'chat' && <Chat me={me} />}
            {tab === 'profile' && <Profile me={me} onSaved={() => void load()} onNewPassword={onNewPassword} />}
          </>
        )}
        {error && !me && signOut}
        <p className="pt-6 text-center text-xs text-slate-500">Powered by Yalerima Technologies Limited</p>
      </main>
      <nav className="fixed inset-x-0 bottom-0 grid grid-cols-6 border-t border-silver-200 bg-white">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)} className={`flex flex-col items-center gap-1 py-3 text-[11px] ${tab === id ? 'font-bold text-electric-blue' : 'text-slate-500'}`}>
            <span className="relative">
              <Icon className="h-5 w-5" />
              {id === 'chat' && unread > 0 && (
                <span aria-label={`${unread} unread`} className="absolute -right-3 -top-2 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>
              )}
            </span>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
};

export const StudentApp: React.FC = () => {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [recovering, setRecovering] = useState(() => new URLSearchParams(window.location.search).has('reset'));
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      const { data } = db().auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') setRecovering(true);
        setUserId(session?.user.id ?? null);
      });
      return () => data.subscription.unsubscribe();
    } catch (e) {
      setError(errorText(e));
      return undefined;
    }
  }, []);

  if (error) return <main className="p-6"><Problem text={error} /></main>;
  if (userId === undefined) return <p className="p-6">Loading…</p>;
  if (!userId) return <StudentAuth />;
  if (recovering) {
    return (
      <StudentAuth
        initialMode="newPassword"
        onPasswordSet={() => {
          window.history.replaceState(null, '', '/');
          setRecovering(false);
        }}
      />
    );
  }
  return <Dashboard key={userId} userId={userId} onNewPassword={() => setRecovering(true)} />;
};
